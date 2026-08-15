import { MessageFlags } from 'discord-api-types/v10';
import { AttachmentBuilder, type ButtonInteraction } from 'discord.js';

import { notifyGuildInSystemChannel } from '@/api/discord.js';
import { emitAuditEvent } from '@/audit/emit.js';
import { approveGuild, getGuild, rejectGuild } from '@/db/queries/guilds.js';
import logger from '@/logger.js';
import { AuditEventType, GuildStatus } from '@/types/index.js';
import { buildBankStatusChangeCard } from '@/ui/cards/bank.js';
import { warningEmbed } from '@/ui/embeds.js';

export async function processBankRegistration(
  interaction: ButtonInteraction,
  targetGuildId: string,
  targetStatus: GuildStatus.APPROVED | GuildStatus.REJECTED,
  allowOverride: boolean,
): Promise<void> {
  const guild = await getGuild(targetGuildId);
  if (!guild) {
    await interaction.followUp({
      flags: MessageFlags.Ephemeral,
      embeds: [warningEmbed('Not Found', `No registration found for guild ID: ${targetGuildId}`)],
    });
    return;
  }

  const guildLabel = `${guild.bankName} (${targetGuildId})`;

  // Registration card buttons only expect PENDING guilds. Any other state means the
  // bank was actioned externally, remove the buttons and inform the Governor.
  if (!allowOverride && guild.status !== GuildStatus.PENDING) {
    const statusBuffer = await buildBankStatusChangeCard({
      guildLabel,
      status: guild.status,
      processedBy: '(already processed)',
    });
    const statusAttachment = new AttachmentBuilder(statusBuffer, { name: 'bank-status.webp' });
    await interaction.editReply({ files: [statusAttachment], components: [], embeds: [] });
    await interaction.followUp({
      flags: MessageFlags.Ephemeral,
      embeds: [
        warningEmbed(
          `Already ${guild.status === GuildStatus.APPROVED ? 'Approved' : 'Rejected'}`,
          `**${guildLabel}** was already ${guild.status.toLowerCase()} externally. No action taken.`,
        ),
      ],
    });
    return;
  }

  // Guard against same-state repeats on the override path (race between prompt and click).
  if (guild.status === targetStatus) {
    const label = targetStatus === GuildStatus.APPROVED ? 'Approved' : 'Rejected';
    const statusBuffer = await buildBankStatusChangeCard({
      guildLabel,
      status: targetStatus,
      processedBy: '(already processed)',
    });
    const statusAttachment = new AttachmentBuilder(statusBuffer, { name: 'bank-status.webp' });
    await interaction.editReply({ files: [statusAttachment], components: [], embeds: [] });
    await interaction.followUp({
      flags: MessageFlags.Ephemeral,
      embeds: [
        warningEmbed(
          `Already ${label}`,
          `**${guildLabel}** is already ${label.toLowerCase()}. No action taken.`,
        ),
      ],
    });
    return;
  }

  if (targetStatus === GuildStatus.APPROVED) {
    await approveGuild(targetGuildId, interaction.user.id);
    await emitAuditEvent({
      type: AuditEventType.BANK_APPROVED,
      actorId: interaction.user.id,
      guildId: targetGuildId,
      bankName: guild.bankName,
    });
  } else {
    await rejectGuild(targetGuildId, interaction.user.id);
    await emitAuditEvent({
      type: AuditEventType.BANK_REJECTED,
      actorId: interaction.user.id,
      guildId: targetGuildId,
      bankName: guild.bankName,
    });
  }

  logger.info(
    { guildId: targetGuildId, governorId: interaction.user.id },
    `Guild ${targetStatus.toLowerCase()}d`,
  );

  const statusBuffer = await buildBankStatusChangeCard({
    guildLabel,
    status: targetStatus,
    processedBy: interaction.user.username,
  });
  const statusAttachment = new AttachmentBuilder(statusBuffer, { name: 'bank-status.webp' });

  await notifyGuildInSystemChannel(interaction.client, targetGuildId, {
    files: [statusAttachment],
  });
  await interaction.editReply({ files: [statusAttachment], components: [], embeds: [] });
}
