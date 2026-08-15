import { sql } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  serial,
  text,
  unique,
} from 'drizzle-orm/pg-core';

import { luxonTimestamp } from '@/db/columns.js';
import {
  AuditEventType,
  AuditSeverity,
  DebtTier,
  GuildStatus,
  PaymentStatus,
  ScoreEventType,
} from '@/types/index.js';

const enumValues = <T extends Record<string, string>>(e: T): [T[keyof T], ...T[keyof T][]] =>
  Object.values(e) as [T[keyof T], ...T[keyof T][]];

export const debtTier = pgEnum('debt_tier', enumValues(DebtTier));
export const paymentStatus = pgEnum('payment_status', enumValues(PaymentStatus));
export const guildStatus = pgEnum('guild_status', enumValues(GuildStatus));
export const scoreEventType = pgEnum('score_event_type', enumValues(ScoreEventType));
export const auditEventType = pgEnum('audit_event_type', enumValues(AuditEventType));
export const auditSeverity = pgEnum('audit_severity', enumValues(AuditSeverity));

export const citizens = pgTable(
  'citizens',
  {
    id: text().primaryKey(),
    username: text().notNull(),
    currentScore: integer('current_score').default(600).notNull(),
    notifyOnScoreChange: boolean('notify_on_score_change').default(false).notNull(),
    minecraftUuid: text('minecraft_uuid'),
    minecraftIgn: text('minecraft_ign'),
    ignUpdatedAt: luxonTimestamp('ign_updated_at'),
    createdAt: luxonTimestamp('created_at')
      .default(sql`now()`)
      .notNull(),
  },
  table => [unique('citizens_minecraft_uuid_key').on(table.minecraftUuid)],
);

export const debtTierThresholds = pgTable(
  'debt_tier_thresholds',
  {
    id: serial().primaryKey(),
    tierName: debtTier('tier_name').notNull(),
    minBal: numeric('min_bal', { precision: 14, scale: 2, mode: 'number' }).notNull(),
    maxBal: numeric('max_bal', { precision: 14, scale: 2, mode: 'number' }),
    updatedAt: luxonTimestamp('updated_at')
      .default(sql`now()`)
      .notNull(),
  },
  table => [unique('debt_tier_thresholds_tier_name_key').on(table.tierName)],
);

export const guilds = pgTable('guilds', {
  id: text().primaryKey(),
  bankName: text('bank_name').notNull(),
  staffRoleId: text('staff_role_id').notNull(),
  status: guildStatus().default(GuildStatus.PENDING).notNull(),
  actionedBy: text('actioned_by'),
  actionedAt: luxonTimestamp('actioned_at'),
  createdAt: luxonTimestamp('created_at')
    .default(sql`now()`)
    .notNull(),
});

export const hardInquiries = pgTable(
  'hard_inquiries',
  {
    id: serial().primaryKey(),
    citizenId: text('citizen_id')
      .notNull()
      .references(() => citizens.id),
    guildId: text('guild_id')
      .notNull()
      .references(() => guilds.id),
    appliedAt: luxonTimestamp('applied_at')
      .default(sql`now()`)
      .notNull(),
    expiresAt: luxonTimestamp('expires_at')
      .default(sql`(now() + '90 days'::interval)`)
      .notNull(),
    restored: boolean().default(false).notNull(),
  },
  table => [
    index('idx_hard_inquiries_expiry')
      .using('btree', table.expiresAt.asc().nullsLast())
      .where(sql`(restored = false)`),
  ],
);

export const reportBatches = pgTable(
  'report_batches',
  {
    id: serial().primaryKey(),
    guildId: text('guild_id')
      .notNull()
      .references(() => guilds.id),
    month: text().notNull(),
    createdAt: luxonTimestamp('created_at')
      .default(sql`now()`)
      .notNull(),
  },
  table => [unique('report_batches_guild_id_month_key').on(table.guildId, table.month)],
);

export const pendingNotifications = pgTable(
  'pending_notifications',
  {
    id: serial().primaryKey(),
    citizenId: text('citizen_id')
      .notNull()
      .references(() => citizens.id),
    delta: integer().notNull(),
    newScore: integer('new_score').notNull(),
    reason: text().notNull(),
    createdAt: luxonTimestamp('created_at')
      .default(sql`now()`)
      .notNull(),
  },
  table => [index('idx_pending_notifications').using('btree', table.citizenId.asc().nullsLast())],
);

export const tradelines = pgTable(
  'tradelines',
  {
    id: serial().primaryKey(),
    guildId: text('guild_id')
      .notNull()
      .references(() => guilds.id),
    citizenId: text('citizen_id')
      .notNull()
      .references(() => citizens.id),
    originalBal: numeric('original_bal', { precision: 14, scale: 2, mode: 'number' }).notNull(),
    openedAt: luxonTimestamp('opened_at')
      .default(sql`now()`)
      .notNull(),
    openedBy: text('opened_by').notNull(),
    closedAt: luxonTimestamp('closed_at'),
    closedBy: text('closed_by'),
  },
  table => [
    index('idx_tradelines_citizen').using('btree', table.citizenId.asc().nullsLast()),
    index('idx_tradelines_guild')
      .using('btree', table.guildId.asc().nullsLast())
      .where(sql`(closed_at IS NULL)`),
  ],
);

export const tradelineUpdates = pgTable(
  'tradeline_updates',
  {
    id: serial().primaryKey(),
    batchId: integer('batch_id')
      .notNull()
      .references(() => reportBatches.id),
    paymentStatus: paymentStatus('payment_status').notNull(),
    outstandingBal: numeric('outstanding_bal', {
      precision: 14,
      scale: 2,
      mode: 'number',
    }).notNull(),
    qualifiesForSbb: boolean('qualifies_for_sbb').notNull(),
    createdAt: luxonTimestamp('created_at')
      .default(sql`now()`)
      .notNull(),
    tradelineId: integer('tradeline_id')
      .notNull()
      .references(() => tradelines.id),
    submittedBy: text('submitted_by').notNull(),
    processedAt: luxonTimestamp('processed_at'),
  },
  table => [
    index('idx_tradeline_updates_batch').using('btree', table.batchId.asc().nullsLast()),
    index('idx_tradeline_updates_unprocessed')
      .using('btree', table.id.asc().nullsLast())
      .where(sql`(processed_at IS NULL)`),
  ],
);

export const scoreEvents = pgTable(
  'score_events',
  {
    id: serial().primaryKey(),
    citizenId: text('citizen_id')
      .notNull()
      .references(() => citizens.id),
    effectiveDelta: integer('effective_delta').notNull(),
    reason: text().notNull(),
    batchId: integer('batch_id'),
    adjustedBy: text('adjusted_by'),
    createdAt: luxonTimestamp('created_at')
      .default(sql`now()`)
      .notNull(),
    nominalDelta: integer('nominal_delta').notNull(),
    eventType: scoreEventType('event_type').notNull(),
  },
  table => [
    index('idx_score_events_citizen').using('btree', table.citizenId.asc().nullsLast()),
    index('idx_score_events_batch').using('btree', table.batchId.asc().nullsLast()),
  ],
);

export const auditEvents = pgTable(
  'audit_events',
  {
    id: serial().primaryKey(),
    eventType: auditEventType('event_type').notNull(),
    severity: auditSeverity().notNull(),
    // actor/guild/subject duplicate values also present inside payload. The columns
    // exist for indexing and ad-hoc queries; payload stays the render source of truth.
    actorId: text('actor_id'),
    guildId: text('guild_id'),
    subjectId: text('subject_id'),
    payload: jsonb().notNull(),
    createdAt: luxonTimestamp('created_at')
      .default(sql`now()`)
      .notNull(),
    deliveredAt: luxonTimestamp('delivered_at'),
    attempts: integer().default(0).notNull(),
  },
  table => [
    index('idx_audit_events_undelivered')
      .using('btree', table.id.asc().nullsLast())
      .where(sql`(delivered_at IS NULL)`),
    index('idx_audit_events_subject').using('btree', table.subjectId.asc().nullsLast()),
  ],
);
