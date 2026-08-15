import { SlashCommandSubcommandBuilder } from '@discordjs/builders';
import { Subcommand } from '@sapphire/plugin-subcommands';
import { MessageFlags } from 'discord-api-types/v10';
import { AttachmentBuilder } from 'discord.js';
import { DateTime } from 'luxon';

import { resolveIGN } from '@/api/minecraft.js';
import { emitAuditEvent } from '@/audit/emit.js';
import { getCitizen, getCitizensByIds } from '@/db/queries/citizens.js';
import {
  getAvailableMonths,
  getReportBatch,
  getTradelineUpdatesForBatch,
} from '@/db/queries/reports.js';
import {
  closeTradeline,
  getOpenTradelines,
  getTradeline,
  openTradeline,
} from '@/db/queries/tradelines.js';
import { buildReportModal } from '@/interaction-handlers/modals/reportSubmit.js';
import logger from '@/logger.js';
import { AuditEventType } from '@/types/index.js';
import { buildReportViewCard } from '@/ui/cards/report.js';
import { pendingEmbed, warningEmbed } from '@/ui/embeds.js';
import { PermissionError } from '@/utils/errors.js';
import { formatMoney } from '@/utils/formatters.js';
import { isBankStaff, isGovernor, requireBankStaff } from '@/utils/permissions.js';

export class ReportCommand extends Subcommand {
  public constructor(context: Subcommand.LoaderContext, options: Subcommand.Options) {
    super(context, {
      ...options,
      name: 'report',
      description: 'Monthly borrower report commands',
      subcommands: [
        { name: 'submit', chatInputRun: 'chatInputSubmit' },
        { name: 'view', chatInputRun: 'chatInputView' },
        {
          name: 'loan',
          type: 'group',
          entries: [
            { name: 'open', chatInputRun: 'chatInputLoanOpen' },
            { name: 'close', chatInputRun: 'chatInputLoanClose' },
            { name: 'list', chatInputRun: 'chatInputLoanList' },
          ],
        },
      ],
    });
  }

  public override registerApplicationCommands(registry: Subcommand.Registry): void {
    registry.registerChatInputCommand(builder =>
      builder
        .setName('report')
        .setDescription('Monthly borrower report commands')
        .setDMPermission(false)
        .addSubcommand((sub: SlashCommandSubcommandBuilder) =>
          sub.setName('submit').setDescription('Submit a borrower report for this month'),
        )
        .addSubcommand((sub: SlashCommandSubcommandBuilder) =>
          sub
            .setName('view')
            .setDescription('View a monthly borrower report')
            .addStringOption(option =>
              option
                .setName('month')
                .setDescription('Month to view (YYYY-MM format, defaults to current month)')
                .setRequired(false)
                .setAutocomplete(true),
            ),
        )
        .addSubcommandGroup(group =>
          group
            .setName('loan')
            .setDescription('Manage loan tradelines for this bank')
            .addSubcommand(sub =>
              sub
                .setName('open')
                .setDescription('Open a new loan tradeline for a borrower')
                .addUserOption(opt =>
                  opt.setName('citizen').setDescription('The borrowing citizen').setRequired(true),
                )
                .addNumberOption(opt =>
                  opt
                    .setName('amount')
                    .setDescription('Original loan principal in dollars')
                    .setRequired(true)
                    .setMinValue(0.01),
                ),
            )
            .addSubcommand(sub =>
              sub
                .setName('close')
                .setDescription('Close a fully repaid loan tradeline')
                .addIntegerOption(opt =>
                  opt
                    .setName('tradeline_id')
                    .setDescription('Tradeline ID to close')
                    .setRequired(true)
                    .setAutocomplete(true),
                ),
            )
            .addSubcommand(sub =>
              sub.setName('list').setDescription('List open loan tradelines for this bank'),
            ),
        ),
    );
  }

  public override async autocompleteRun(
    interaction: Subcommand.AutocompleteInteraction,
  ): Promise<void> {
    const focusedOption = interaction.options.getFocused(true);

    const guildId = interaction.guildId;
    if (!guildId) {
      await interaction.respond([]);
      return;
    }

    if (focusedOption.name === 'month') {
      const availableMonths = await getAvailableMonths(guildId);
      const filtered = availableMonths
        .filter(month => month.includes(focusedOption.value))
        .map(month => ({ name: month, value: month }));

      await interaction.respond(filtered.slice(0, 25));
      return;
    }

    if (focusedOption.name === 'tradeline_id') {
      const tradelines = await getOpenTradelines(guildId, 25);
      const query = focusedOption.value.toLowerCase();
      const filtered = tradelines.filter(t => {
        const name = (t.citizenIgn ?? t.citizenUsername).toLowerCase();
        return String(t.id).includes(query) || name.includes(query);
      });

      await interaction.respond(
        filtered.slice(0, 25).map(t => ({
          name: `#${t.id} · ${t.citizenIgn ?? `@${t.citizenUsername}`} · ${formatMoney(t.originalBal)}`,
          value: t.id,
        })),
      );
    }
  }

  public async chatInputSubmit(interaction: Subcommand.ChatInputCommandInteraction): Promise<void> {
    // Permission check must come before showModal, cannot deferReply before showModal
    await requireBankStaff(interaction);

    const guildId = interaction.guildId!;
    const openTradelines = await getOpenTradelines(guildId, 25);

    if (openTradelines.length === 0) {
      await interaction.reply({
        flags: MessageFlags.Ephemeral,
        embeds: [
          warningEmbed(
            'No Open Tradelines',
            'This bank has no open loan tradelines. Use `/report loan open` to create one before submitting a report.',
          ),
        ],
      });
      return;
    }

    await interaction.showModal(buildReportModal(openTradelines));
  }

  public async chatInputView(interaction: Subcommand.ChatInputCommandInteraction): Promise<void> {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const month = interaction.options.getString('month') ?? DateTime.utc().toFormat('yyyy-MM');

    // Validate month format
    if (!/^\d{4}-\d{2}$/.test(month)) {
      await interaction.editReply({
        embeds: [
          warningEmbed('Invalid Month Format', 'Month must be in YYYY-MM format (e.g. 2026-03).'),
        ],
      });
      return;
    }

    // Skip the DB hit in isBankStaff when already confirmed Governor
    const isGov = isGovernor(interaction);
    const isStaff = !isGov && (await isBankStaff(interaction));

    if (!isGov && !isStaff) {
      throw new PermissionError(
        'You need Bank Staff or Governor permissions to view monthly reports.',
      );
    }

    const guildId = interaction.guildId!;

    const report = await getReportBatch(guildId, month);

    if (report === null) {
      await interaction.editReply({
        embeds: [warningEmbed('No Report Found', `No report found for ${month} in this guild.`)],
      });
      return;
    }

    const lineItems = await getTradelineUpdatesForBatch(report.id);

    const statusStr = report.processedAt
      ? `✓ Processed · ${report.processedAt.toUTC().toFormat('yyyy-MM-dd')}`
      : '⏳ Pending';

    const guarantorIds = lineItems.map(i => i.guarantorId);
    const citizens = await getCitizensByIds(guarantorIds);
    const citizenMap = new Map(citizens.map(c => [c.id, c]));

    // Multiple line items can share the same guarantor/UUID. Deduplicate before
    // resolving so we only hit the PlayerDB API once per UUID after cache expiry.
    const uuidSet = new Set(
      lineItems
        .map(i => citizenMap.get(i.guarantorId)?.minecraftUuid)
        .filter((uuid): uuid is string => uuid != null),
    );

    const ignByUuid = new Map(
      await Promise.all([...uuidSet].map(async uuid => [uuid, await resolveIGN(uuid)] as const)),
    );

    const resolvedNames = await Promise.all(
      lineItems.map(async i => {
        const citizen = citizenMap.get(i.guarantorId);

        if (citizen?.minecraftUuid) {
          return ignByUuid.get(citizen.minecraftUuid) ?? '[Unknown IGN]';
        }

        const discordUser = await interaction.client.users.fetch(i.guarantorId);
        return discordUser ? `@${discordUser.username}` : i.guarantorId;
      }),
    );

    const buffer = await buildReportViewCard({
      month,
      guildName: interaction.guild?.name ?? guildId,
      statusLabel: statusStr,
      isProcessed: report.processedAt !== null,
      lineItems: lineItems.map((i, idx) => ({
        guarantorName: resolvedNames[idx],
        paymentStatus: i.paymentStatus,
        outstandingBal: i.outstandingBal,
        qualifiesForSbb: i.qualifiesForSbb,
      })),
    });
    const attachment = new AttachmentBuilder(buffer, { name: 'report.webp' });

    await interaction.editReply({ files: [attachment] });
  }

  public async chatInputLoanOpen(
    interaction: Subcommand.ChatInputCommandInteraction,
  ): Promise<void> {
    // No deferReply here: the success reply is intentionally public, while error replies are
    // ephemeral. Deferring locks the reply to a single visibility, so all paths use reply().

    await requireBankStaff(interaction);

    const guildId = interaction.guildId!;
    const target = interaction.options.getUser('citizen', true);
    const amount = interaction.options.getNumber('amount', true);

    const citizen = await getCitizen(target.id);
    if (!citizen) {
      await interaction.reply({
        flags: MessageFlags.Ephemeral,
        embeds: [
          warningEmbed(
            'Citizen Not Registered',
            `<@${target.id}> must register with \`/citizen register\` before a tradeline can be opened.`,
          ),
        ],
      });
      return;
    }

    const tradeline = await openTradeline(guildId, citizen.id, amount, interaction.user.id);

    await interaction.reply({
      embeds: [
        pendingEmbed('Tradeline Opened').setDescription(
          [
            `**Tradeline ID:** \`${tradeline.id}\``,
            `**Borrower:** <@${citizen.id}>`,
            `**Original Principal:** ${formatMoney(amount)}`,
            '',
            'Use this ID to close the tradeline when the loan is repaid.',
          ].join('\n'),
        ),
      ],
    });

    await emitAuditEvent({
      type: AuditEventType.TRADELINE_OPENED,
      actorId: interaction.user.id,
      guildId,
      citizenId: citizen.id,
      tradelineId: tradeline.id,
      amount,
    });

    logger.info(
      { tradelineId: tradeline.id, guildId, citizenId: citizen.id, amount },
      'Tradeline opened',
    );
  }

  public async chatInputLoanClose(
    interaction: Subcommand.ChatInputCommandInteraction,
  ): Promise<void> {
    await requireBankStaff(interaction);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const guildId = interaction.guildId!;
    const tradelineId = interaction.options.getInteger('tradeline_id', true);

    const tradeline = await getTradeline(tradelineId);

    if (!tradeline || tradeline.guildId !== guildId) {
      await interaction.editReply({
        embeds: [
          warningEmbed(
            'Tradeline Not Found',
            `No tradeline with ID \`${tradelineId}\` belongs to this bank.`,
          ),
        ],
      });
      return;
    }

    if (tradeline.closedAt !== null) {
      await interaction.editReply({
        embeds: [warningEmbed('Already Closed', `Tradeline \`${tradelineId}\` is already closed.`)],
      });
      return;
    }

    const closed = await closeTradeline(tradelineId, interaction.user.id);
    if (!closed) {
      await interaction.editReply({
        embeds: [
          warningEmbed('Already Closed', `Tradeline \`${tradelineId}\` was already closed.`),
        ],
      });
      return;
    }

    await emitAuditEvent({
      type: AuditEventType.TRADELINE_CLOSED,
      actorId: interaction.user.id,
      guildId,
      citizenId: tradeline.citizenId,
      tradelineId,
      originalBal: tradeline.originalBal,
    });

    await interaction.editReply({
      embeds: [
        pendingEmbed('Tradeline Closed').setDescription(
          `Tradeline \`${tradelineId}\` (borrower: <@${tradeline.citizenId}>, original principal: ${formatMoney(tradeline.originalBal)}) has been closed.`,
        ),
      ],
    });

    logger.info({ tradelineId, guildId, citizenId: tradeline.citizenId }, 'Tradeline closed');
  }

  public async chatInputLoanList(
    interaction: Subcommand.ChatInputCommandInteraction,
  ): Promise<void> {
    await requireBankStaff(interaction);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const guildId = interaction.guildId!;
    const tradelines = await getOpenTradelines(guildId);

    if (tradelines.length === 0) {
      await interaction.editReply({
        embeds: [warningEmbed('No Open Tradelines', 'This bank has no open loan tradelines.')],
      });
      return;
    }

    const lines = tradelines.map(
      t =>
        `\`${t.id}\` · **${t.citizenIgn ?? `@${t.citizenUsername}`}** · ${formatMoney(t.originalBal)} · opened ${t.openedAt.toFormat('yyyy-MM-dd')}`,
    );

    const embed = pendingEmbed('Open Tradelines').setDescription(lines.join('\n'));

    await interaction.editReply({ embeds: [embed] });
  }
}
