import { AUDIT_SEVERITY, type AuditEvent } from '@/audit/events.js';
import { db } from '@/db/client.js';
import { auditEvents } from '@/db/schema.js';
import logger from '@/logger.js';
import { AuditEventType } from '@/types/index.js';

/**
 * Extracts identity fields from an AuditEvent variant using exhaustive pattern
 * matching. This ensures compile-time errors if a variant is missing or renamed.
 */
function extractIdentity(event: AuditEvent): {
  actorId: string | null;
  guildId: string | null;
  subjectId: string | null;
} {
  switch (event.type) {
    case AuditEventType.CITIZEN_REGISTERED:
    case AuditEventType.CITIZEN_IGN_UPDATED:
    case AuditEventType.CITIZEN_UNLINKED:
      return {
        actorId: event.actorId ?? null,
        guildId: null,
        subjectId: event.citizenId ?? null,
      };

    case AuditEventType.BANK_REGISTRATION_SUBMITTED:
    case AuditEventType.BANK_APPROVED:
    case AuditEventType.BANK_REJECTED:
      return {
        actorId: event.actorId ?? null,
        guildId: event.guildId ?? null,
        subjectId: null,
      };

    case AuditEventType.TRADELINE_OPENED:
    case AuditEventType.TRADELINE_CLOSED:
    case AuditEventType.TRADELINE_UPDATE_SUBMITTED:
    case AuditEventType.HARD_INQUIRY_APPLIED:
      return {
        actorId: event.actorId ?? null,
        guildId: event.guildId ?? null,
        subjectId: event.citizenId ?? null,
      };

    case AuditEventType.SCORE_ADJUSTED:
      return {
        actorId: event.actorId ?? null,
        guildId: null,
        subjectId: event.citizenId ?? null,
      };

    case AuditEventType.WORKER_RUN_SUCCEEDED:
    case AuditEventType.WORKER_RUN_FAILED:
      return {
        actorId: null,
        guildId: null,
        subjectId: null,
      };

    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
}

/**
 * Records an audit event. Deliberately swallows every failure: audit_events is a
 * delivery layer, and score_events/tradelines already hold the authoritative record,
 * so a failed emit must never break the command that triggered it.
 */
export async function emitAuditEvent(event: AuditEvent): Promise<void> {
  try {
    const { actorId, guildId, subjectId } = extractIdentity(event);

    await db.insert(auditEvents).values({
      eventType: event.type,
      severity: AUDIT_SEVERITY[event.type],
      actorId,
      guildId,
      subjectId,
      payload: event,
    });
  } catch (err) {
    try {
      logger.warn({ err, eventType: event.type }, 'Failed to emit audit event');
    } catch {
      // logger failure - do not propagate
    }
  }
}
