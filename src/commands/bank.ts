import {
  ActionRowBuilder,
  ButtonBuilder,
  SlashCommandSubcommandBuilder,
} from '@discordjs/builders';
import { Subcommand } from '@sapphire/plugin-subcommands';
import { ButtonStyle, MessageFlags } from 'discord-api-types/v10';
import { AttachmentBuilder } from 'discord.js';

import { notifyGuildInSystemChannel } from '@/api/discord.js';
import { emitAuditEvent } from '@/audit/emit.js';
import {
  approveGuild,
  createGuild,
  getGuild,
  rejectGuild,
  resubmitGuild,
} from '@/db/queries/guilds.js';
import logger from '@/logger.js';
import { AuditEventType, GuildStatus } from '@/types/index.js';
import {
  buildBankInfoCard,
  buildBankRegistrationCard,
  buildBankStatusChangeCard,
} from '@/ui/cards/bank.js';
import { successEmbed, warningEmbed } from '@/ui/embeds.js';
import { requireGovernorInBoA } from '@/utils/permissions.js';

export class BankCommand extends Subcommand {
  public constructor(context: Subcommand.LoaderContext, options: Subcommand.Options) {
    super(context, {
      ...options,
      name: 'bank',
      description: 'Bank registration and management commands',
      subcommands: [
        { name: 'approve', chatInputRun: 'chatInputApprove' },
        { name: 'reject', chatInputRun: 'chatInputReject' },
        { name: 'register', chatInputRun: 'chatInputRegister' },
        { name: 'info', chatInputRun: 'chatInputInfo' },
      ],
    });
  }

  public override registerApplicationCommands(registry: Subcommand.Registry): void {
    registry.registerChatInputCommand(builder =>
      builder
        .setName('bank')
        .setDescription('Bank registration and management commands')
        .setDMPermission(false)
        .addSubcommand((sub: SlashCommandSubcommandBuilder) =>
          sub
            .setName('approve')
            .setDescription(
              'Approve a bank registration. Manual override, can re-approve a rejected bank.',
            )
            .addStringOption(option =>
              option.setName('guild-id').setDescription('Guild ID to approve').setRequired(true),
            ),
        )
        .addSubcommand((sub: SlashCommandSubcommandBuilder) =>
          sub
            .setName('reject')
            .setDescription(
              'Reject a bank registration. Manual override, can reject an already-approved bank.',
            )
            .addStringOption(option =>
              option.setName('guild-id').setDescription('Guild ID to reject').setRequired(true),
            ),
        )
        .addSubcommand((sub: SlashCommandSubcommandBuilder) =>
          sub
            .setName('register')
            .setDescription('Register this server as a bank with the Bank of Azalea')
            .addStringOption(option =>
              option.setName('bank-name').setDescription('Name of your bank').setRequired(true),
            )
            .addRoleOption(option =>
              option
                .setName('staff-role')
                .setDescription('Role that grants Bank Staff permissions')
                .setRequired(true),
            ),
        )
        .addSubcommand((sub: SlashCommandSubcommandBuilder) =>
          sub.setName('info').setDescription('Show registration info for this server'),
        ),
    );
  }

  public async chatInputApprove(
    interaction: Subcommand.ChatInputCommandInteraction,
  ): Promise<void> {
    requireGovernorInBoA(interaction);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const guildId = interaction.options.getString('guild-id', true);
    const guild = await getGuild(guildId);

    if (!guild) {
      await interaction.editReply({
        embeds: [warningEmbed('Not Found', `No guild registration found for ID: ${guildId}`)],
      });
      return;
    }

    const guildLabel = `${guild.bankName} (${guildId})`;

    if (guild.status === GuildStatus.APPROVED) {
      await interaction.editReply({
        embeds: [
          warningEmbed(
            'Already Approved',
            `**${guildLabel}** is already approved. No action needed.`,
          ),
        ],
      });
      return;
    }

    if (guild.status !== GuildStatus.PENDING) {
      const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(`bank_override_approve_${guildId}`)
          .setLabel('Approve Anyway')
          .setStyle(ButtonStyle.Secondary)
          .setEmoji({ name: 'shield_check', id: '1497349032320831610' }),
        new ButtonBuilder()
          .setCustomId('bank_override_cancel')
          .setLabel('Cancel')
          .setStyle(ButtonStyle.Secondary)
          .setEmoji({ name: 'x_mark', id: '1497349030210965626' }),
      );

      await interaction.editReply({
        embeds: [
          warningEmbed(
            'Manual Override',
            `**${guildLabel}** is currently **${guild.status}**, not PENDING.\n\nThis is a manual override. Are you sure you want to approve it?`,
          ),
        ],
        components: [row],
      });
      return;
    }

    await approveGuild(guildId, interaction.user.id);

    await emitAuditEvent({
      type: AuditEventType.BANK_APPROVED,
      actorId: interaction.user.id,
      guildId,
      bankName: guild.bankName,
    });

    const statusBuffer = await buildBankStatusChangeCard({
      guildLabel,
      status: GuildStatus.APPROVED,
      processedBy: interaction.user.username,
    });
    const statusAttachment = new AttachmentBuilder(statusBuffer, { name: 'bank-status.webp' });

    await notifyGuildInSystemChannel(interaction.client, guildId, { files: [statusAttachment] });

    await interaction.editReply({ files: [statusAttachment], embeds: [] });

    logger.info({ guildId, governorId: interaction.user.id }, 'Guild approved');
  }

  public async chatInputReject(interaction: Subcommand.ChatInputCommandInteraction): Promise<void> {
    requireGovernorInBoA(interaction);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const guildId = interaction.options.getString('guild-id', true);
    const guild = await getGuild(guildId);

    if (!guild) {
      await interaction.editReply({
        embeds: [warningEmbed('Not Found', `No guild registration found for ID: ${guildId}`)],
      });
      return;
    }

    const guildLabel = `${guild.bankName} (${guildId})`;

    if (guild.status === GuildStatus.REJECTED) {
      await interaction.editReply({
        embeds: [
          warningEmbed(
            'Already Rejected',
            `**${guildLabel}** is already rejected. No action needed.`,
          ),
        ],
      });
      return;
    }

    if (guild.status !== GuildStatus.PENDING) {
      const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(`bank_override_reject_${guildId}`)
          .setLabel('Reject Anyway')
          .setStyle(ButtonStyle.Secondary)
          .setEmoji({ name: 'shield_x', id: '149736196470630410' }),
        new ButtonBuilder()
          .setCustomId('bank_override_cancel')
          .setLabel('Cancel')
          .setStyle(ButtonStyle.Secondary)
          .setEmoji({ name: 'x_mark', id: '1497349030210965626' }),
      );

      await interaction.editReply({
        embeds: [
          warningEmbed(
            'Manual Override',
            `**${guildLabel}** is currently **${guild.status}**, not PENDING.\n\nThis is a manual override. Are you sure you want to reject it?`,
          ),
        ],
        components: [row],
      });
      return;
    }

    await rejectGuild(guildId, interaction.user.id);

    await emitAuditEvent({
      type: AuditEventType.BANK_REJECTED,
      actorId: interaction.user.id,
      guildId,
      bankName: guild.bankName,
    });

    const statusBuffer = await buildBankStatusChangeCard({
      guildLabel,
      status: GuildStatus.REJECTED,
      processedBy: interaction.user.username,
    });
    const statusAttachment = new AttachmentBuilder(statusBuffer, { name: 'bank-status.webp' });

    await notifyGuildInSystemChannel(interaction.client, guildId, { files: [statusAttachment] });

    await interaction.editReply({ files: [statusAttachment], embeds: [] });

    logger.info({ guildId, governorId: interaction.user.id }, 'Guild rejected');
  }

  public async chatInputRegister(
    interaction: Subcommand.ChatInputCommandInteraction,
  ): Promise<void> {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const guildId = interaction.guildId!;
    const existing = await getGuild(guildId);

    if (existing) {
      if (existing.status === GuildStatus.APPROVED) {
        await interaction.editReply({
          embeds: [warningEmbed('Already Registered', 'This server is already an approved bank.')],
        });
        return;
      }
      if (existing.status === GuildStatus.PENDING) {
        await interaction.editReply({
          embeds: [
            warningEmbed('Registration Pending', 'This server already has a pending registration.'),
          ],
        });
        return;
      }
    }

    const bankName = interaction.options.getString('bank-name', true);
    const staffRole = interaction.options.getRole('staff-role', true);
    const staffRoleId = staffRole.id;

    if (existing?.status === GuildStatus.REJECTED) {
      await resubmitGuild(guildId, bankName, staffRoleId);
    } else {
      await createGuild(guildId, bankName, staffRoleId);
    }

    await emitAuditEvent({
      type: AuditEventType.BANK_REGISTRATION_SUBMITTED,
      actorId: interaction.user.id,
      guildId,
      bankName,
      resubmission: existing?.status === GuildStatus.REJECTED,
    });

    const approvalChannelId = process.env.BOA_AUDIT_LOG_CHANNEL_ID!;
    const approvalChannel = await interaction.client.channels.fetch(approvalChannelId);

    if (!approvalChannel || !approvalChannel.isSendable()) {
      logger.warn({ approvalChannelId }, 'Approval channel not found or not a text channel');
      await interaction.editReply({
        embeds: [
          warningEmbed(
            'Configuration Error',
            'Could not find the approval channel. Please contact a Governor.',
          ),
        ],
      });
      return;
    }

    const registrationBuffer = await buildBankRegistrationCard({
      guildName: interaction.guild!.name,
      guildId,
      bankName,
      staffRoleName: staffRole.name,
      staffRoleId,
      requestedBy: interaction.user.username,
    });
    const registrationAttachment = new AttachmentBuilder(registrationBuffer, {
      name: 'bank-registration.webp',
    });

    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId(`bank_approve_${guildId}`)
        .setLabel('Approve')
        .setStyle(ButtonStyle.Secondary)
        .setEmoji({ name: 'check', id: '1497349032320831610' }),
      new ButtonBuilder()
        .setCustomId(`bank_reject_${guildId}`)
        .setLabel('Reject')
        .setStyle(ButtonStyle.Secondary)
        .setEmoji({ name: 'x_mark', id: '1497349030210965626' }),
    );

    await approvalChannel.send({ files: [registrationAttachment], components: [row] });

    await interaction.editReply({
      embeds: [
        successEmbed(
          'Registration Submitted',
          'Your bank registration has been submitted for review by the Bank of Azalea.',
        ),
      ],
    });

    logger.info({ guildId, bankName }, 'Guild registered');
  }

  public async chatInputInfo(interaction: Subcommand.ChatInputCommandInteraction): Promise<void> {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const guildId = interaction.guildId!;
    const guild = await getGuild(guildId);

    if (!guild) {
      await interaction.editReply({
        embeds: [warningEmbed('Not Registered', 'This server is not registered as a bank.')],
      });
      return;
    }

    const approvedAt =
      guild.status === GuildStatus.APPROVED && guild.actionedAt
        ? guild.actionedAt.toUTC().toFormat('yyyy-MM-dd')
        : undefined;

    const buffer = await buildBankInfoCard({
      bankName: guild.bankName,
      guildId: guild.id,
      status: guild.status,
      approvedAt,
    });
    const attachment = new AttachmentBuilder(buffer, { name: 'bank-info.webp' });

    await interaction.editReply({ files: [attachment] });
  }
}
