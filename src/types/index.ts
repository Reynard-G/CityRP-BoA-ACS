import type { DateTime } from 'luxon';

import type {
  auditEvents,
  citizens,
  guilds,
  hardInquiries,
  pendingNotifications,
  reportBatches,
  scoreEvents,
  tradelineUpdates,
  tradelines,
} from '@/db/schema.js';

export enum PaymentStatus {
  ON_TIME = 'ON_TIME',
  LATE = 'LATE',
  DEFAULT = 'DEFAULT',
}

export enum GuildStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
}

export enum DebtTier {
  MICRO = 'MICRO',
  STANDARD = 'STANDARD',
  MAJOR = 'MAJOR',
}

// Machine-readable discriminator for a score_events row. This is the semantic key
// (e.g. Active Participant idempotency matches on ACTIVE_PARTICIPANT); score_events.reason
// is free-text display copy and must never be queried on. Mirrors the score_event_type
// Postgres enum defined in src/db/schema.ts.
export enum ScoreEventType {
  LOAN = 'LOAN',
  ACTIVE_PARTICIPANT = 'ACTIVE_PARTICIPANT',
  MANUAL_ADJUST = 'MANUAL_ADJUST',
  INQUIRY = 'INQUIRY',
  INQUIRY_RESTORE = 'INQUIRY_RESTORE',
}

// Machine-readable discriminator for an audit_events row. Mirrors the audit_event_type
// Postgres enum in src/db/schema.ts and the AuditEvent union in src/audit/events.ts.
export enum AuditEventType {
  CITIZEN_REGISTERED = 'CITIZEN_REGISTERED',
  CITIZEN_IGN_UPDATED = 'CITIZEN_IGN_UPDATED',
  CITIZEN_UNLINKED = 'CITIZEN_UNLINKED',
  BANK_REGISTRATION_SUBMITTED = 'BANK_REGISTRATION_SUBMITTED',
  BANK_APPROVED = 'BANK_APPROVED',
  BANK_REJECTED = 'BANK_REJECTED',
  TRADELINE_OPENED = 'TRADELINE_OPENED',
  TRADELINE_CLOSED = 'TRADELINE_CLOSED',
  TRADELINE_UPDATE_SUBMITTED = 'TRADELINE_UPDATE_SUBMITTED',
  SCORE_ADJUSTED = 'SCORE_ADJUSTED',
  HARD_INQUIRY_APPLIED = 'HARD_INQUIRY_APPLIED',
  WORKER_RUN_SUCCEEDED = 'WORKER_RUN_SUCCEEDED',
  WORKER_RUN_FAILED = 'WORKER_RUN_FAILED',
}

// Delivery policy tier. Controls retry behaviour in the audit listener and embed
// colour in the renderer. INFO is droppable; NOTICE and ALERT are retried forever.
export enum AuditSeverity {
  INFO = 'INFO',
  NOTICE = 'NOTICE',
  ALERT = 'ALERT',
}

export type Citizen = typeof citizens.$inferSelect;
export type Guild = typeof guilds.$inferSelect;
export type Tradeline = typeof tradelines.$inferSelect;
export type ScoreEvent = typeof scoreEvents.$inferSelect;
export type HardInquiry = typeof hardInquiries.$inferSelect;
export type PendingNotification = typeof pendingNotifications.$inferSelect;
export type AuditEventRow = typeof auditEvents.$inferSelect;

// ReportBatch.processedAt is a computed CASE/MAX aggregate, not a stored column, so it is
// added on top of the table's inferred shape (id, guildId, month, createdAt).
export type ReportBatch = typeof reportBatches.$inferSelect & {
  processedAt: DateTime | null;
};

// TradelineUpdate carries guarantorId from the tradelines join (not a column on the table).
export type TradelineUpdate = typeof tradelineUpdates.$inferSelect & {
  guarantorId: string;
};

export interface TradelineWithCitizen extends Tradeline {
  citizenUsername: string;
  citizenIgn: string | null;
}
