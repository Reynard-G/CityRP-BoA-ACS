import { AUDIT_SEVERITY, type AuditEvent } from '@/audit/events.js';
import { db } from '@/db/client.js';
import { auditEvents } from '@/db/schema.js';
import logger from '@/logger.js';

type IdentityKeys = { actorId?: string; guildId?: string; citizenId?: string };

/**
 * Records an audit event. Deliberately swallows every failure: audit_events is a
 * delivery layer, and score_events/tradelines already hold the authoritative record,
 * so a failed emit must never break the command that triggered it.
 */
export async function emitAuditEvent(event: AuditEvent): Promise<void> {
  try {
    const { actorId, guildId, citizenId } = event as AuditEvent & IdentityKeys;

    await db.insert(auditEvents).values({
      eventType: event.type,
      severity: AUDIT_SEVERITY[event.type],
      actorId: actorId ?? null,
      guildId: guildId ?? null,
      subjectId: citizenId ?? null,
      payload: event,
    });
  } catch (err) {
    logger.warn({ err, eventType: event.type }, 'Failed to emit audit event');
  }
}
