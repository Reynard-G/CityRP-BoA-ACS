import type { DateTime } from 'luxon';

import type {
  citizens,
  guilds,
  hardInquiries,
  monthlyReports,
  pendingNotifications,
  reportLineItems,
  scoreEvents,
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

export type Citizen = typeof citizens.$inferSelect;
export type Guild = typeof guilds.$inferSelect;
export type Tradeline = typeof tradelines.$inferSelect;
export type ScoreEvent = typeof scoreEvents.$inferSelect;
export type HardInquiry = typeof hardInquiries.$inferSelect;
export type PendingNotification = typeof pendingNotifications.$inferSelect;

// MonthlyReport.processedAt is a computed CASE/MAX aggregate, not a stored column, so it is
// added on top of the table's inferred shape (id, guildId, month, createdAt).
export type MonthlyReport = typeof monthlyReports.$inferSelect & {
  processedAt: DateTime | null;
};

// ReportLineItem carries guarantorId from the tradelines join (not a column on the table).
export type ReportLineItem = typeof reportLineItems.$inferSelect & {
  guarantorId: string;
};

export interface TradelineWithCitizen extends Tradeline {
  citizenUsername: string;
  citizenIgn: string | null;
}
