import { AuditEventType, AuditSeverity } from '@/types/index.js';
import type { PaymentStatus } from '@/types/index.js';

/**
 * One variant per audit event. The `actorId` / `guildId` / `citizenId` keys are
 * lifted into dedicated columns by the emitter; everything else is render data.
 * Worker events have no actor.
 */
export type AuditEvent =
  | {
      type: AuditEventType.CITIZEN_REGISTERED;
      actorId: string;
      citizenId: string;
      ign: string;
      uuid: string;
    }
  | {
      type: AuditEventType.CITIZEN_IGN_UPDATED;
      actorId: string;
      citizenId: string;
      previousIgn: string | null;
      ign: string;
      uuid: string;
    }
  | {
      type: AuditEventType.CITIZEN_UNLINKED;
      actorId: string;
      citizenId: string;
      previousIgn: string | null;
    }
  | {
      type: AuditEventType.BANK_REGISTRATION_SUBMITTED;
      actorId: string;
      guildId: string;
      bankName: string;
      resubmission: boolean;
    }
  | { type: AuditEventType.BANK_APPROVED; actorId: string; guildId: string; bankName: string }
  | { type: AuditEventType.BANK_REJECTED; actorId: string; guildId: string; bankName: string }
  | {
      type: AuditEventType.TRADELINE_OPENED;
      actorId: string;
      guildId: string;
      citizenId: string;
      tradelineId: number;
      amount: number;
    }
  | {
      type: AuditEventType.TRADELINE_CLOSED;
      actorId: string;
      guildId: string;
      citizenId: string;
      tradelineId: number;
      originalBal: number;
    }
  | {
      type: AuditEventType.TRADELINE_UPDATE_SUBMITTED;
      actorId: string;
      guildId: string;
      citizenId: string;
      tradelineId: number;
      batchId: number;
      month: string;
      paymentStatus: PaymentStatus;
      outstandingBal: number;
      qualifiesForSbb: boolean;
    }
  | {
      type: AuditEventType.SCORE_ADJUSTED;
      actorId: string;
      citizenId: string;
      oldScore: number;
      newScore: number;
      effectiveDelta: number;
      reason: string;
    }
  | {
      type: AuditEventType.HARD_INQUIRY_APPLIED;
      actorId: string;
      guildId: string;
      citizenId: string;
      oldScore: number;
      newScore: number;
      effectiveDelta: number;
    }
  | {
      type: AuditEventType.WORKER_RUN_SUCCEEDED;
      worker: string;
      durationMs: number;
      counts: Record<string, number>;
    }
  | {
      type: AuditEventType.WORKER_RUN_FAILED;
      worker: string;
      durationMs: number;
      counts: Record<string, number>;
      error: string;
    };

/**
 * Typing against AuditEvent['type'] makes a missing entry a compile error, so this
 * map and the union cannot drift.
 */
export const AUDIT_SEVERITY: Record<AuditEvent['type'], AuditSeverity> = {
  [AuditEventType.CITIZEN_REGISTERED]: AuditSeverity.INFO,
  [AuditEventType.CITIZEN_IGN_UPDATED]: AuditSeverity.INFO,
  [AuditEventType.BANK_REGISTRATION_SUBMITTED]: AuditSeverity.INFO,
  [AuditEventType.WORKER_RUN_SUCCEEDED]: AuditSeverity.INFO,
  [AuditEventType.HARD_INQUIRY_APPLIED]: AuditSeverity.NOTICE,
  [AuditEventType.BANK_APPROVED]: AuditSeverity.NOTICE,
  [AuditEventType.TRADELINE_OPENED]: AuditSeverity.NOTICE,
  [AuditEventType.TRADELINE_CLOSED]: AuditSeverity.NOTICE,
  [AuditEventType.TRADELINE_UPDATE_SUBMITTED]: AuditSeverity.NOTICE,
  [AuditEventType.SCORE_ADJUSTED]: AuditSeverity.ALERT,
  [AuditEventType.CITIZEN_UNLINKED]: AuditSeverity.ALERT,
  [AuditEventType.BANK_REJECTED]: AuditSeverity.ALERT,
  [AuditEventType.WORKER_RUN_FAILED]: AuditSeverity.ALERT,
};
