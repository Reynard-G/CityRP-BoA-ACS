import { AttachmentBuilder, type Client } from 'discord.js';
import pg from 'pg';

import { sendDirectMessage } from '@/api/discord.js';
import {
  deletePendingNotifications,
  getPendingNotificationById,
  getPendingNotifications,
} from '@/db/queries/scores.js';
import logger from '@/logger.js';
import type { PendingNotification } from '@/types/index.js';
import { buildScoreUpdateCard } from '@/ui/cards/notification.js';
import { scoreTierLabel } from '@/utils/scoreTier.js';

const RECONNECT_BASE_MS = 5_000;
const RECONNECT_MAX_MS = 5 * 60 * 1000;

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

async function connect(discordClient: Client<true>, attempt: number): Promise<void> {
  const { Client: PgClient } = pg;
  const db = new PgClient({
    connectionString: process.env.DATABASE_URL,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
  });

  let reconnectScheduled = false;
  const triggerReconnect = (nextAttempt: number): void => {
    if (reconnectScheduled) return;
    reconnectScheduled = true;
    scheduleReconnect(discordClient, nextAttempt);
  };

  try {
    await db.connect();
    logger.info('Notification listener connected');

    // Flush anything that arrived while we were offline before starting to listen
    await flushPending(discordClient);

    await db.query('LISTEN pending_notifications');
    logger.debug('Listening on pending_notifications channel');

    db.on('notification', msg => {
      void (async (): Promise<void> => {
        if (!msg.payload) return;
        const id = parseInt(msg.payload, 10);
        if (isNaN(id)) return;

        const notif = await getPendingNotificationById(id);
        if (!notif) return; // already delivered or deleted

        if (await deliver(discordClient, notif)) {
          await deletePendingNotifications([notif.id]);
        }
      })().catch(err =>
        logger.error({ err }, 'Failed to handle pending notification'),
      );
    });

    db.on('error', err => {
      logger.warn({ err }, 'Notification listener connection error');
      db.end().catch(() => undefined);
    });

    db.on('end', () => {
      logger.warn('Notification listener connection closed, reconnecting');
      // This connection established successfully, so restart the backoff from zero.
      // Only consecutive failed connect attempts (the catch below) escalate the delay.
      triggerReconnect(0);
    });
  } catch (err) {
    await db.end().catch(() => undefined);
    logger.warn({ err, attempt }, 'Notification listener failed to connect, retrying');
    triggerReconnect(attempt);
  }
}

function scheduleReconnect(discordClient: Client<true>, attempt: number): void {
  const delay = Math.min(RECONNECT_BASE_MS * 2 ** attempt, RECONNECT_MAX_MS);
  logger.debug({ delay, attempt }, 'Scheduling reconnect');
  setTimeout(() => void connect(discordClient, attempt + 1), delay);
}

export function startNotificationListener(discordClient: Client<true>): void {
  void connect(discordClient, 0);
}
