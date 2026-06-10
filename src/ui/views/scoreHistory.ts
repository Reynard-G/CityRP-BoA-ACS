import { ActionRowBuilder, ButtonBuilder } from '@discordjs/builders';
import { ButtonStyle } from 'discord-api-types/v10';
import { AttachmentBuilder, type RepliableInteraction } from 'discord.js';

import { buildHeadUrl, fetchDisplayName } from '@/api/discord.js';
import { getCitizen } from '@/db/queries/citizens.js';
import { getScoreHistoryWithCount } from '@/db/queries/scores.js';
import { buildScoreHistoryCard } from '@/ui/cards/score.js';

export const ROWS_PER_PAGE = 10;

export function buildHistoryRow(
  targetId: string,
  page: number,
  totalPages: number,
): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`score_history_first_${targetId}_${page}`)
      .setStyle(ButtonStyle.Secondary)
      .setEmoji({ name: 'arrow_left_dash', id: '1496590835217862807' })
      .setDisabled(page === 0),
    new ButtonBuilder()
      .setCustomId(`score_history_prev_${targetId}_${page}`)
      .setStyle(ButtonStyle.Secondary)
      .setEmoji({ name: 'arrow_left', id: '1496590833540141247' })
      .setDisabled(page === 0),
    new ButtonBuilder()
      .setCustomId(`score_history_next_${targetId}_${page}`)
      .setStyle(ButtonStyle.Secondary)
      .setEmoji({ name: 'arrow_right', id: '1496590836366835734' })
      .setDisabled(page >= totalPages - 1),
    new ButtonBuilder()
      .setCustomId(`score_history_last_${targetId}_${totalPages}`)
      .setStyle(ButtonStyle.Secondary)
      .setEmoji({ name: 'arrow_right_dash', id: '1496590837751087284' })
      .setDisabled(page >= totalPages - 1),
  );
}

export async function renderScoreHistoryPage(
  interaction: RepliableInteraction,
  targetId: string,
  page: number,
  fallback = targetId,
): Promise<void> {
  const citizen = await getCitizen(targetId);
  const displayName = await fetchDisplayName(interaction, targetId, fallback);
  const headUrl = buildHeadUrl(citizen?.minecraftUuid ?? null);

  const { events, total } = await getScoreHistoryWithCount(
    targetId,
    ROWS_PER_PAGE,
    page * ROWS_PER_PAGE,
  );

  const totalPages = Math.max(1, Math.ceil(total / ROWS_PER_PAGE));
  const startIndex = page * ROWS_PER_PAGE + 1;
  const endIndex = Math.min(page * ROWS_PER_PAGE + events.length, total);

  const buffer = await buildScoreHistoryCard({
    displayName,
    headUrl,
    events: events.map(e => ({
      date: e.createdAt.toUTC().toFormat('yyyy-MM-dd'),
      reason: e.reason,
      nominalDelta: e.nominalDelta,
      effectiveDelta: e.effectiveDelta,
    })),
    page: page + 1,
    totalPages,
    totalEvents: total,
    startIndex,
    endIndex,
  });

  const attachment = new AttachmentBuilder(buffer, { name: 'score-history.webp' });
  const components = totalPages > 1 ? [buildHistoryRow(targetId, page, totalPages)] : [];

  await interaction.editReply({ files: [attachment], components, embeds: [] });
}
