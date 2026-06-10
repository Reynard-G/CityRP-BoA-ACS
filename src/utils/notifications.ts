import { AttachmentBuilder } from 'discord.js';
import type { Client } from 'discord.js';

import { sendDirectMessage } from '@/api/discord.js';
import { insertPendingNotification } from '@/db/queries/scores.js';
import logger from '@/logger.js';
import { buildScoreUpdateCard } from '@/ui/cards/notification.js';
import { scoreTierLabel } from '@/utils/scoreTier.js';

export async function notifyScoreChange(
  client: Client,
  citizenId: string,
  delta: number,
  newScore: number,
  reason: string,
): Promise<void> {
  try {
    const buffer = await buildScoreUpdateCard({
      delta,
      newScore,
      tierLabel: scoreTierLabel(newScore),
    });
    const attachment = new AttachmentBuilder(buffer, { name: 'score-update.webp' });
    const user = await client.users.fetch(citizenId);
    await sendDirectMessage(user, { files: [attachment] });
  } catch (err) {
    logger.warn({ citizenId, err }, 'Direct DM failed, queuing to pending_notifications');
    try {
      await insertPendingNotification(citizenId, delta, newScore, reason);
    } catch (dbErr) {
      logger.error({ citizenId, dbErr }, 'Failed to queue pending notification');
    }
  }
}
