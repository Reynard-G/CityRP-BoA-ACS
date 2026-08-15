import type { Client } from 'discord.js';

import type { AuditEvent } from '@/audit/events.js';
import { shouldRetry } from '@/audit/retry.js';
import {
  bumpAuditEventAttempts,
  getAuditEventById,
  getUndeliveredAuditEvents,
  markAuditEventDelivered,
} from '@/db/queries/auditEvents.js';
import logger from '@/logger.js';
import type { AuditEventRow } from '@/types/index.js';
import { renderAuditEmbed } from '@/ui/auditEmbed.js';
import { createPgListener } from '@/utils/pgListener.js';

async function post(discordClient: Client<true>, row: AuditEventRow): Promise<void> {
  const channelId = process.env.BOA_AUDIT_LOG_CHANNEL_ID;
  if (!channelId) return;

  try {
    const channel = await discordClient.channels.fetch(channelId);
    if (!channel?.isSendable()) {
      logger.warn({ channelId }, 'Audit log channel not found or not sendable');
      await bumpAuditEventAttempts(row.id);
      return;
    }

    await channel.send({ embeds: [renderAuditEmbed(row.payload as AuditEvent)] });
    await markAuditEventDelivered(row.id);
  } catch (err) {
    logger.warn({ err, auditEventId: row.id }, 'Failed to deliver audit event');
    await bumpAuditEventAttempts(row.id);
  }
}

async function flushUndelivered(discordClient: Client<true>): Promise<void> {
  const pending = await getUndeliveredAuditEvents();
  if (pending.length === 0) return;

  logger.info({ count: pending.length }, 'Flushing undelivered audit events');

  // Sequential, not Promise.all: the channel must read in chronological order.
  for (const row of pending) {
    await post(discordClient, row);
  }
}

export function startAuditListener(discordClient: Client<true>): void {
  createPgListener({
    channel: 'audit_events',
    onConnect: () => flushUndelivered(discordClient),
    onNotification: async payload => {
      const id = parseInt(payload, 10);
      if (isNaN(id)) return;

      const row = await getAuditEventById(id);
      if (!row || row.deliveredAt !== null) return;
      if (!shouldRetry(row.severity, row.attempts)) return;

      await post(discordClient, row);
    },
  });
}
