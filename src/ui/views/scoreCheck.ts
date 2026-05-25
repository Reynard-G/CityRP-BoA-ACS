import { ActionRowBuilder, ButtonBuilder } from '@discordjs/builders';
import { ButtonStyle } from 'discord-api-types/v10';
import { AttachmentBuilder, type RepliableInteraction } from 'discord.js';

import { hasActiveDebt } from '@/db/queries/reports.js';
import { getActiveHardInquiryCount } from '@/db/queries/scores.js';
import type { Citizen } from '@/types/index.js';
import { buildScoreCheckCard } from '@/ui/cards/score.js';
import { buildHeadUrl } from '@/api/discord.js';
import { scoreTierLabel } from '@/utils/scoreTier.js';

export function buildNotifRow(
  targetId: string,
  notificationsOn: boolean,
): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    notificationsOn
      ? new ButtonBuilder()
          .setCustomId(`score_notif_off_${targetId}`)
          .setLabel('Disable Notifications')
          .setStyle(ButtonStyle.Secondary)
          .setEmoji({ name: 'bell_off', id: '1497347269949788321' })
      : new ButtonBuilder()
          .setCustomId(`score_notif_on_${targetId}`)
          .setLabel('Enable Notifications')
          .setStyle(ButtonStyle.Secondary)
          .setEmoji({ name: 'bell', id: '1497347271728042157' }),
  );
}

export async function renderScoreCheck(
  interaction: RepliableInteraction,
  citizen: Citizen,
  notificationsOn: boolean,
): Promise<void> {
  const [inquiryCount, activeDebt] = await Promise.all([
    getActiveHardInquiryCount(citizen.id),
    hasActiveDebt(citizen.id),
  ]);

  const buffer = await buildScoreCheckCard({
    username: citizen.username,
    ign: citizen.minecraftIgn,
    headUrl: buildHeadUrl(citizen.minecraftUuid),
    score: citizen.currentScore,
    tierLabel: scoreTierLabel(citizen.currentScore),
    statusLabel: activeDebt ? 'Active Debt' : 'Frozen · No active debt',
    inquiryCount,
    notificationsOn,
  });
  const attachment = new AttachmentBuilder(buffer, { name: 'score-check.webp' });

  await interaction.editReply({
    files: [attachment],
    components: [buildNotifRow(citizen.id, notificationsOn)],
  });
}
