import pg from 'pg';

import logger from '@/logger.js';

const RECONNECT_BASE_MS = 5_000;
export const RECONNECT_MAX_MS = 5 * 60 * 1000;

/** Exponential backoff, capped. Attempt 0 means "first retry after a good connection". */
export function reconnectDelayMs(attempt: number): number {
  return Math.min(RECONNECT_BASE_MS * 2 ** attempt, RECONNECT_MAX_MS);
}

export type PgListenerOptions = {
  channel: string;
  onConnect: () => Promise<void>;
  onNotification: (payload: string) => Promise<void>;
};

async function connect(options: PgListenerOptions, attempt: number): Promise<void> {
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
    scheduleReconnect(options, nextAttempt);
  };

  try {
    await db.connect();
    logger.info({ channel: options.channel }, 'Postgres listener connected');

    // Flush anything that arrived while we were offline before starting to listen
    await options.onConnect();

    await db.query(`LISTEN ${pg.escapeIdentifier(options.channel)}`);
    logger.debug({ channel: options.channel }, 'Listening on channel');

    db.on('notification', msg => {
      void (async (): Promise<void> => {
        if (!msg.payload) return;
        await options.onNotification(msg.payload);
      })().catch(err =>
        logger.error({ err, channel: options.channel }, 'Failed to handle notification'),
      );
    });

    db.on('error', err => {
      logger.warn({ err, channel: options.channel }, 'Postgres listener connection error');
      db.end().catch(() => undefined);
    });

    db.on('end', () => {
      logger.warn(
        { channel: options.channel },
        'Postgres listener connection closed, reconnecting',
      );
      // This connection established successfully, so restart the backoff from zero.
      // Only consecutive failed connect attempts (the catch below) escalate the delay.
      triggerReconnect(0);
    });
  } catch (err) {
    await db.end().catch(() => undefined);
    logger.warn(
      { err, attempt, channel: options.channel },
      'Postgres listener failed to connect, retrying',
    );
    triggerReconnect(attempt);
  }
}

function scheduleReconnect(options: PgListenerOptions, attempt: number): void {
  const delay = reconnectDelayMs(attempt);
  logger.debug({ delay, attempt, channel: options.channel }, 'Scheduling reconnect');
  setTimeout(() => void connect(options, attempt + 1), delay);
}

export function createPgListener(options: PgListenerOptions): void {
  void connect(options, 0);
}
