import { and, asc, desc, eq, gt, inArray, sql } from 'drizzle-orm';
import { DateTime } from 'luxon';

import { db } from '@/db/client.js';
import { citizens, hardInquiries, pendingNotifications, scoreEvents } from '@/db/schema.js';
import { ScoreEventType } from '@/types/index.js';
import type { PendingNotification, ScoreEvent } from '@/types/index.js';
import { clampScore } from '@/utils/scoreTier.js';

export async function getActiveHardInquiryCount(citizenId: string): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(hardInquiries)
    .where(
      and(
        eq(hardInquiries.citizenId, citizenId),
        eq(hardInquiries.restored, false),
        gt(hardInquiries.expiresAt, sql`now()`),
      ),
    );
  return row?.count ?? 0;
}

export async function insertPendingNotification(
  citizenId: string,
  delta: number,
  newScore: number,
  reason: string,
): Promise<void> {
  await db.insert(pendingNotifications).values({ citizenId, delta, newScore, reason });
}

export async function getPendingNotificationById(id: number): Promise<PendingNotification | null> {
  const [row] = await db.select().from(pendingNotifications).where(eq(pendingNotifications.id, id));
  return row ?? null;
}

export async function getPendingNotifications(): Promise<PendingNotification[]> {
  return db.select().from(pendingNotifications).orderBy(asc(pendingNotifications.createdAt));
}

export async function getScoreHistoryWithCount(
  citizenId: string,
  limit: number,
  offset: number,
): Promise<{ events: ScoreEvent[]; total: number }> {
  const rows = await db
    .select({
      id: scoreEvents.id,
      citizenId: scoreEvents.citizenId,
      nominalDelta: scoreEvents.nominalDelta,
      effectiveDelta: scoreEvents.effectiveDelta,
      eventType: scoreEvents.eventType,
      reason: scoreEvents.reason,
      batchId: scoreEvents.batchId,
      adjustedBy: scoreEvents.adjustedBy,
      createdAt: scoreEvents.createdAt,
      totalCount: sql<string>`count(*) over()`,
    })
    .from(scoreEvents)
    .where(eq(scoreEvents.citizenId, citizenId))
    .orderBy(desc(scoreEvents.createdAt))
    .limit(limit)
    .offset(offset);

  const total = rows.length > 0 ? Number(rows[0].totalCount) : 0;
  const events = rows.map(({ totalCount: _omit, ...e }) => e) as ScoreEvent[];
  return { events, total };
}

export async function deletePendingNotifications(ids: number[]): Promise<void> {
  if (ids.length === 0) return;
  await db.delete(pendingNotifications).where(inArray(pendingNotifications.id, ids));
}

type ScoreAdjustmentResult = { oldScore: number; newScore: number; effectiveDelta: number };

export async function applyScoreAdjustment(
  citizenId: string,
  nominalDelta: number,
  reason: string,
  batchId: number | null,
  adjustedBy: string | null,
): Promise<ScoreAdjustmentResult> {
  return db.transaction(async tx => {
    const [citizenRow] = await tx
      .select({ currentScore: citizens.currentScore })
      .from(citizens)
      .where(eq(citizens.id, citizenId))
      .for('update');
    if (!citizenRow) throw new Error(`Citizen ${citizenId} not found during score adjustment`);

    const oldScore = citizenRow.currentScore;
    const newScore = clampScore(oldScore + nominalDelta);
    const effectiveDelta = newScore - oldScore;

    await tx.insert(scoreEvents).values({
      citizenId,
      nominalDelta,
      effectiveDelta,
      eventType: ScoreEventType.MANUAL_ADJUST,
      reason,
      batchId,
      adjustedBy,
    });
    // current_score is updated by the apply_score_event trigger; do not write it here.

    return { oldScore, newScore, effectiveDelta };
  });
}

type HardInquiryResult = {
  expiresAt: DateTime;
  oldScore: number;
  newScore: number;
  effectiveDelta: number;
};

const HARD_INQUIRY_DELTA = -5;

export async function applyHardInquiry(
  citizenId: string,
  guildId: string,
): Promise<HardInquiryResult> {
  return db.transaction(async tx => {
    const [citizenRow] = await tx
      .select({ currentScore: citizens.currentScore })
      .from(citizens)
      .where(eq(citizens.id, citizenId))
      .for('update');
    if (!citizenRow) throw new Error(`Citizen ${citizenId} not found during hard inquiry`);

    const oldScore = citizenRow.currentScore;
    const newScore = clampScore(oldScore + HARD_INQUIRY_DELTA);
    const effectiveDelta = newScore - oldScore;

    const [inq] = await tx
      .insert(hardInquiries)
      .values({ citizenId, guildId })
      .returning({ expiresAt: hardInquiries.expiresAt });

    await tx.insert(scoreEvents).values({
      citizenId,
      nominalDelta: HARD_INQUIRY_DELTA,
      effectiveDelta,
      eventType: ScoreEventType.INQUIRY,
      reason: 'Hard inquiry',
    });

    return { expiresAt: inq.expiresAt, oldScore, newScore, effectiveDelta };
  });
}
