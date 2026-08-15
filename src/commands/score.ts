import { SlashCommandSubcommandBuilder } from '@discordjs/builders';
import { Subcommand } from '@sapphire/plugin-subcommands';
import { MessageFlags } from 'discord-api-types/v10';
import { AttachmentBuilder } from 'discord.js';

import { buildHeadUrl, fetchDisplayName } from '@/api/discord.js';
import { emitAuditEvent } from '@/audit/emit.js';
import { getOrCreateCitizen } from '@/db/queries/citizens.js';
import {
  applyHardInquiry,
  applyScoreAdjustment,
  getActiveHardInquiryCount,
} from '@/db/queries/scores.js';
import logger from '@/logger.js';
import { hardInquiriesTotal } from '@/metrics.js';
import { AuditEventType } from '@/types/index.js';
import { buildScoreAdjustCard, buildScoreInquiryCard } from '@/ui/cards/score.js';
import { infoEmbed, warningEmbed } from '@/ui/embeds.js';
import { renderScoreCheck } from '@/ui/views/scoreCheck.js';
import { renderScoreHistoryPage } from '@/ui/views/scoreHistory.js';
import { PermissionError } from '@/utils/errors.js';
import { notifyScoreChange } from '@/utils/notifications.js';
import { isGovernor, requireBankStaff, requireGovernorInBoA } from '@/utils/permissions.js';
import { SCORE_MAX, SCORE_MIN } from '@/utils/scoreTier.js';

export class ScoreCommand extends Subcommand {
  public constructor(context: Subcommand.LoaderContext, options: Subcommand.Options) {
    super(context, {
      ...options,
      name: 'score',
      description: 'ACS credit score commands',
      subcommands: [
        { name: 'check', chatInputRun: 'chatInputCheck' },
        { name: 'history', chatInputRun: 'chatInputHistory' },
        { name: 'adjust', chatInputRun: 'chatInputAdjust' },
        { name: 'inquiry', chatInputRun: 'chatInputInquiry' },
      ],
    });
  }

  public override registerApplicationCommands(registry: Subcommand.Registry): void {
    registry.registerChatInputCommand(builder =>
      builder
        .setName('score')
        .setDescription('ACS credit score commands')
        .setDMPermission(false)
        .addSubcommand((sub: SlashCommandSubcommandBuilder) =>
          sub
            .setName('check')
            .setDescription('Check an ACS credit score')
            .addUserOption(option =>
              option
                .setName('user')
                .setDescription('The user to check (defaults to yourself)')
                .setRequired(false),
            ),
        )
        .addSubcommand((sub: SlashCommandSubcommandBuilder) =>
          sub
            .setName('history')
            .setDescription('View ACS credit score history')
            .addUserOption(option =>
              option
                .setName('user')
                .setDescription('The user whose history to view (defaults to yourself)')
                .setRequired(false),
            ),
        )
        .addSubcommand((sub: SlashCommandSubcommandBuilder) =>
          sub
            .setName('adjust')
            .setDescription("Manually adjust a citizen's ACS credit score (Governor only)")
            .addUserOption(option =>
              option.setName('user').setDescription('The citizen to adjust').setRequired(true),
            )
            .addIntegerOption(option =>
              option
                .setName('delta')
                .setDescription('Points to add or subtract (negative to subtract)')
                .setRequired(true)
                .setMinValue(-550)
                .setMaxValue(550),
            )
            .addStringOption(option =>
              option
                .setName('reason')
                .setDescription('Reason for the adjustment')
                .setRequired(true),
            ),
        )
        .addSubcommand((sub: SlashCommandSubcommandBuilder) =>
          sub
            .setName('inquiry')
            .setDescription(
              "Record a hard inquiry against a citizen's score when evaluating a loan application (Bank Staff only)",
            )
            .addUserOption(option =>
              option
                .setName('user')
                .setDescription('The citizen applying for debt')
                .setRequired(true),
            ),
        ),
    );
  }

  public async chatInputCheck(interaction: Subcommand.ChatInputCommandInteraction): Promise<void> {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const targetUser = interaction.options.getUser('user') ?? interaction.user;
    const isSelf = targetUser.id === interaction.user.id;

    if (targetUser.bot) {
      await interaction.editReply({
        embeds: [
          warningEmbed('Invalid User', 'This account is not allowed to have a credit score.'),
        ],
      });
      return;
    }

    if (!isSelf && !isGovernor(interaction)) {
      throw new PermissionError("Only BoA Governors can view another user's credit score.");
    }

    const targetId = targetUser.id;

    const citizen = await getOrCreateCitizen(targetId, targetUser.username);

    await renderScoreCheck(interaction, citizen, citizen.notifyOnScoreChange);
  }

  public async chatInputHistory(
    interaction: Subcommand.ChatInputCommandInteraction,
  ): Promise<void> {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const targetUser = interaction.options.getUser('user') ?? interaction.user;
    const targetId = targetUser.id;
    const isSelf = targetId === interaction.user.id;

    if (targetUser.bot) {
      await interaction.editReply({
        embeds: [
          warningEmbed('Invalid User', 'This account is not allowed to have a credit score.'),
        ],
      });
      return;
    }

    if (!isSelf && !isGovernor(interaction)) {
      throw new PermissionError("Only BoA Governors can view another user's score history.");
    }

    await renderScoreHistoryPage(interaction, targetId, 0, targetUser.username);
  }

  public async chatInputAdjust(interaction: Subcommand.ChatInputCommandInteraction): Promise<void> {
    requireGovernorInBoA(interaction);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const targetUser = interaction.options.getUser('user', true);

    if (targetUser.bot) {
      await interaction.editReply({
        embeds: [
          warningEmbed('Invalid User', 'This account is not allowed to have a credit score.'),
        ],
      });
      return;
    }

    const delta = interaction.options.getInteger('delta', true);
    const reason = interaction.options.getString('reason', true);
    const targetId = targetUser.id;

    if (delta === 0) {
      logger.debug(
        { requestedBy: interaction.user.id, targetId },
        'Zero-delta adjustment rejected',
      );
      await interaction.editReply({
        embeds: [warningEmbed('No Change', 'Delta must be non-zero.')],
      });
      return;
    }

    const citizen = await getOrCreateCitizen(targetId, targetUser.username);

    const { oldScore, newScore, effectiveDelta } = await applyScoreAdjustment(
      targetId,
      delta,
      reason,
      null,
      interaction.user.id,
    );

    await emitAuditEvent({
      type: AuditEventType.SCORE_ADJUSTED,
      actorId: interaction.user.id,
      citizenId: citizen.id,
      oldScore,
      newScore,
      effectiveDelta,
      reason,
    });

    if (effectiveDelta === 0) {
      const boundary = delta > 0 ? SCORE_MAX : SCORE_MIN;
      await interaction.editReply({
        embeds: [
          infoEmbed(
            'No Change Applied',
            `The score is already at the ${boundary === SCORE_MAX ? 'maximum' : 'minimum'} boundary (${boundary}). No adjustment was made.`,
          ),
        ],
      });
      return;
    }

    const headUrl = buildHeadUrl(citizen.minecraftUuid);
    const displayName = await fetchDisplayName(interaction, targetId, targetUser.username);

    const buffer = await buildScoreAdjustCard({
      displayName,
      username: targetUser.username,
      ign: citizen.minecraftIgn,
      headUrl,
      oldScore,
      newScore,
      delta: effectiveDelta,
      reason,
      clamped: oldScore + delta !== newScore,
    });
    const attachment = new AttachmentBuilder(buffer, { name: 'score-adjust.webp' });

    logger.info(
      { citizenId: targetId, delta: effectiveDelta, reason, adjustedBy: interaction.user.id },
      'Score adjusted by Governor',
    );

    await interaction.editReply({ files: [attachment] });

    if (citizen.notifyOnScoreChange) {
      await notifyScoreChange(interaction.client, targetId, effectiveDelta, newScore, reason);
    }
  }

  public async chatInputInquiry(
    interaction: Subcommand.ChatInputCommandInteraction,
  ): Promise<void> {
    await requireBankStaff(interaction);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const targetUser = interaction.options.getUser('user', true);

    if (targetUser.bot) {
      await interaction.editReply({
        embeds: [
          warningEmbed('Invalid User', 'This account is not allowed to have a credit score.'),
        ],
      });
      return;
    }

    if (targetUser.id === interaction.user.id) {
      await interaction.editReply({
        embeds: [
          warningEmbed('Invalid Target', 'You cannot record a hard inquiry against yourself.'),
        ],
      });
      return;
    }

    const targetId = targetUser.id;
    const citizen = await getOrCreateCitizen(targetId, targetUser.username);

    const { expiresAt, oldScore, newScore, effectiveDelta } = await applyHardInquiry(
      targetId,
      interaction.guildId!,
    );

    await emitAuditEvent({
      type: AuditEventType.HARD_INQUIRY_APPLIED,
      actorId: interaction.user.id,
      guildId: interaction.guildId!,
      citizenId: citizen.id,
      oldScore,
      newScore,
      effectiveDelta,
    });

    hardInquiriesTotal.inc();

    if (citizen.notifyOnScoreChange && effectiveDelta !== 0) {
      await notifyScoreChange(
        interaction.client,
        targetId,
        effectiveDelta,
        newScore,
        'Hard Inquiry',
      );
    }

    const inquiryCount = await getActiveHardInquiryCount(targetId);
    const headUrl = buildHeadUrl(citizen.minecraftUuid);

    const buffer = await buildScoreInquiryCard({
      username: targetUser.username,
      ign: citizen.minecraftIgn,
      headUrl,
      oldScore,
      newScore,
      delta: effectiveDelta,
      inquiryCount,
      expiresAt,
    });
    const attachment = new AttachmentBuilder(buffer, { name: 'score-inquiry.webp' });

    logger.info(
      { citizenId: targetId, staffId: interaction.user.id, guildId: interaction.guildId },
      'Hard Inquiry recorded',
    );

    await interaction.editReply({ files: [attachment] });
  }
}
