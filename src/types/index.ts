import type { DateTime } from 'luxon';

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
// Postgres ENUM in schema.sql.
export enum ScoreEventType {
  LOAN = 'LOAN',
  ACTIVE_PARTICIPANT = 'ACTIVE_PARTICIPANT',
  MANUAL_ADJUST = 'MANUAL_ADJUST',
  INQUIRY = 'INQUIRY',
  INQUIRY_RESTORE = 'INQUIRY_RESTORE',
}

export interface Citizen {
  id: string;
  username: string;
  currentScore: number;
  notifyOnScoreChange: boolean;
  minecraftUuid: string | null;
  minecraftIgn: string | null;
  ignUpdatedAt: DateTime | null;
  createdAt: DateTime;
}

export interface ScoreEvent {
  id: number;
  citizenId: string;
  nominalDelta: number;
  effectiveDelta: number;
  reason: string;
  reportId: number | null;
  adjustedBy: string | null;
  createdAt: DateTime;
}

export interface MonthlyReport {
  id: number;
  guildId: string;
  month: string;
  processedAt: DateTime | null;
  createdAt: DateTime;
}

export interface ReportLineItem {
  id: number;
  reportId: number;
  tradelineId: number;
  guarantorId: string;
  submittedBy: string;
  paymentStatus: PaymentStatus;
  outstandingBal: number;
  qualifiesForSbb: boolean;
  createdAt: DateTime;
}

export interface HardInquiry {
  id: number;
  citizenId: string;
  guildId: string;
  appliedAt: DateTime;
  expiresAt: DateTime;
  restored: boolean;
}

export interface Guild {
  id: string;
  bankName: string;
  staffRoleId: string;
  status: GuildStatus;
  actionedBy: string | null;
  actionedAt: DateTime | null;
  createdAt: DateTime;
}

export interface Tradeline {
  id: number;
  guildId: string;
  citizenId: string;
  originalBal: number;
  openedAt: DateTime;
  openedBy: string;
  closedAt: DateTime | null;
  closedBy: string | null;
}

export interface TradelineWithCitizen extends Tradeline {
  citizenUsername: string;
  citizenIgn: string | null;
}

export interface PendingNotification {
  id: number;
  citizenId: string;
  delta: number;
  newScore: number;
  reason: string;
  createdAt: DateTime;
}
