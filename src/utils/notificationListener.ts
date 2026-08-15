import { AttachmentBuilder, type Client } from 'discord.js';

import { sendDirectMessage } from '@/api/discord.js';
import {
  deletePendingNotifications,
  getPendingNotificationById,
  getPendingNotifications,
} from '@/db/queries/scores.js';
import logger from '@/logger.js';
import type { PendingNotification } from '@/types/index.js';
import { buildScoreUpdateCard } from '@/ui/cards/notification.js';
import { createPgListener } from '@/utils/pgListener.js';
import { scoreTierLabel } from '@/utils/scoreTier.js';

async function deliver(discordClient: Client<true>, notif: PendingNotification): Promise<boolean> {
  try {
    const buffer = await buildScoreUpdateCard({
      delta: notif.delta,
      newScore: notif.newScore,
      tierLabel: scoreTierLabel(notif.newScore),
    });
    const attachment = new AttachmentBuilder(buffer, { name: 'score-update.webp' });
    const user = await discordClient.users.fetch(notif.citizenId);
    await sendDirectMessage(user, { files: [attachment] });
    return true;
  } catch (err) {
    logger.warn(
      { citizenId: notif.citizenId, err },
      'Failed to deliver notification, will retry on reconnect',
    );
    return false;
  }
}

async function flushPending(discordClient: Client<true>): Promise<void> {
  const pending = await getPendingNotifications();
  if (pending.length === 0) return;

  logger.info({ count: pending.length }, 'Flushing pending notifications');

  const results = await Promise.all(
    pending.map(notif => deliver(discordClient, notif).then(ok => (ok ? notif.id : null))),
  );
  const delivered = results.filter((id): id is number => id !== null);

  if (delivered.length > 0) {
    await deletePendingNotifications(delivered);
    logger.debug({ count: delivered.length }, 'Flushed and cleared pending notifications');
  }
}

export function startNotificationListener(discordClient: Client<true>): void {
  createPgListener({
    channel: 'pending_notifications',
    onConnect: () => flushPending(discordClient),
    onNotification: async payload => {
      const id = parseInt(payload, 10);
      if (isNaN(id)) return;

      const notif = await getPendingNotificationById(id);
      if (!notif) return; // already delivered or deleted

      if (await deliver(discordClient, notif)) {
        await deletePendingNotifications([notif.id]);
      }
    },
  });
}
