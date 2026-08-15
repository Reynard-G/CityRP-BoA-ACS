import type { Client } from 'discord.js';

import type { AuditEvent } from '@/audit/events.js';
import { shouldRetry } from '@/audit/retry.js';
import {
  FLUSH_LIMIT,
  bumpAuditEventAttempts,
  getAuditEventById,
  getUndeliveredAuditEvents,
  markAuditEventDelivered,
} from '@/db/queries/auditEvents.js';
import logger from '@/logger.js';
import type { AuditEventRow } from '@/types/index.js';
import { renderAuditEmbed } from '@/ui/auditEmbed.js';
import { createPgListener } from '@/utils/pgListener.js';

// post() must never reject: a rejection from the flush loop aborts the rest of
// the backlog, and a rejection from onConnect is treated by pgListener as a
// failed connect (it tears down the socket and reconnects with escalating
// backoff). Bumping attempts is a courtesy, not the primary outcome, so its own
// failure is logged and swallowed rather than allowed to propagate.
async function safeBumpAttempts(id: number): Promise<void> {
  try {
    await bumpAuditEventAttempts(id);
  } catch (err) {
    logger.warn({ err, auditEventId: id }, 'Failed to bump audit event attempts');
  }
}

// Returns whether the row was actually delivered, so callers can distinguish a
// real delivery from a swallowed failure (used by the flush loop's safety valve).
async function post(discordClient: Client<true>, row: AuditEventRow): Promise<boolean> {
  const channelId = process.env.BOA_AUDIT_LOG_CHANNEL_ID;
  if (!channelId) {
    logger.error(
      { auditEventId: row.id },
      'BOA_AUDIT_LOG_CHANNEL_ID is unset, dropping audit event delivery attempt',
    );
    return false;
  }

  try {
    const channel = await discordClient.channels.fetch(channelId);
    if (!channel?.isSendable()) {
      logger.warn({ channelId }, 'Audit log channel not found or not sendable');
      await safeBumpAttempts(row.id);
      return false;
    }

    const embed = renderAuditEmbed(row.payload as AuditEvent).setFooter({
      text: `Audit #${row.id}`,
    });
    await channel.send({ embeds: [embed] });
    await markAuditEventDelivered(row.id);
    return true;
  } catch (err) {
    logger.warn({ err, auditEventId: row.id }, 'Failed to deliver audit event');
    await safeBumpAttempts(row.id);
    return false;
  }
}

async function flushUndelivered(discordClient: Client<true>): Promise<void> {
  // A backlog larger than FLUSH_LIMIT needs more than one pass: each row's
  // NOTIFY was already consumed, so rows past the first page have no other
  // delivery path until the next reconnect. Loop until a pass comes back under
  // the page size. If a full pass delivers nothing, everything remaining is
  // failing (e.g. the channel is down) — stop rather than spin.
  for (;;) {
    const pending = await getUndeliveredAuditEvents();
    if (pending.length === 0) return;

    logger.info({ count: pending.length }, 'Flushing undelivered audit events');

    let delivered = 0;
    // Sequential, not Promise.all: the channel must read in chronological order.
    for (const row of pending) {
      if (await post(discordClient, row)) delivered++;
    }

    if (pending.length < FLUSH_LIMIT) return;
    if (delivered === 0) {
      logger.warn('Audit event flush pass delivered nothing, stopping to avoid spinning');
      return;
    }
  }
}

export function startAuditListener(discordClient: Client<true>): void {
  createPgListener({
    channel: 'audit_events',
    onConnect: () => flushUndelivered(discordClient),
    onNotification: enqueueNotification(discordClient),
  });
}

// pgListener fires each notification as an independent, un-awaited async chain,
// so two events inserted back-to-back can race through getAuditEventById on
// separate pooled connections and reach the channel out of order. Chaining every
// notification behind a single module-level promise serialises the live path to
// match the flush loop's chronological guarantee. The .catch keeps a single
// failure from poisoning the chain for events queued behind it.
function enqueueNotification(discordClient: Client<true>): (payload: string) => Promise<void> {
  let queue = Promise.resolve();

  return (payload: string): Promise<void> => {
    queue = queue
      .then(() => handleNotification(discordClient, payload))
      .catch(err => logger.error({ err, payload }, 'Failed to handle audit event notification'));
    return queue;
  };
}

async function handleNotification(discordClient: Client<true>, payload: string): Promise<void> {
  const id = parseInt(payload, 10);
  if (isNaN(id)) return;

  const row = await getAuditEventById(id);
  if (!row || row.deliveredAt !== null) return;
  if (!shouldRetry(row.severity, row.attempts)) return;

  await post(discordClient, row);
}
