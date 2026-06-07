import { and, desc, eq, gt, inArray, isNotNull, isNull, sql } from 'drizzle-orm';

import pool, { db } from '@/db/client.js';
import {
  citizens,
  debtTierThresholds,
  guilds,
  pendingNotifications,
  reportBatches,
  scoreEvents,
  tradelineUpdates,
  tradelines,
} from '@/db/schema.js';
import logger, { shutdownLogger } from '@/logger.js';
import {
  errorsTotal,
  reportProcessingRuns,
  tradelineUpdatesFlaggedTotal,
  scoreEventsTotal,
} from '@/metrics.js';
import { DebtTier, GuildStatus, PaymentStatus, ScoreEventType } from '@/types/index.js';
import { clampScore } from '@/utils/scoreTier.js';

import { DebtTierThreshold, PlanItem, planScoring, ScoreDelta } from './report-processing-logic.js';

const log = logger.child({ component: 'report-processing' });

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

type TradelineUpdateRow = {
  id: number;
  batchId: number;
  tradelineId: number;
  paymentStatus: PaymentStatus;
  outstandingBal: number;
  originalBal: number;
  qualifiesForSbb: boolean;
  citizenId: string;
  notify: boolean;
};

// Every month that has at least one unprocessed tradeline update, including the current
// month. The worker runs daily and scores incrementally, so the current month is eligible (a
// weekly payment submitted today is scored tonight rather than deferred to month-end).
async function fetchMonthsWithUnprocessed(): Promise<string[]> {
  const rows = await db
    .selectDistinct({ month: reportBatches.month })
    .from(tradelineUpdates)
    .innerJoin(reportBatches, eq(reportBatches.id, tradelineUpdates.batchId))
    .innerJoin(guilds, eq(guilds.id, reportBatches.guildId))
    .where(and(isNull(tradelineUpdates.processedAt), eq(guilds.status, GuildStatus.APPROVED)))
    .orderBy(reportBatches.month);
  return rows.map(r => r.month);
}

async function fetchUpdatesForMonth(month: string): Promise<TradelineUpdateRow[]> {
  const rows = await db
    .select({
      id: tradelineUpdates.id,
      batchId: tradelineUpdates.batchId,
      tradelineId: tradelineUpdates.tradelineId,
      paymentStatus: tradelineUpdates.paymentStatus,
      outstandingBal: tradelineUpdates.outstandingBal,
      qualifiesForSbb: tradelineUpdates.qualifiesForSbb,
      citizenId: tradelines.citizenId,
      originalBal: tradelines.originalBal,
      notify: citizens.notifyOnScoreChange,
    })
    .from(tradelineUpdates)
    .innerJoin(reportBatches, eq(reportBatches.id, tradelineUpdates.batchId))
    .innerJoin(guilds, eq(guilds.id, reportBatches.guildId))
    .innerJoin(tradelines, eq(tradelines.id, tradelineUpdates.tradelineId))
    .innerJoin(citizens, eq(citizens.id, tradelines.citizenId))
    .where(
      and(
        isNull(tradelineUpdates.processedAt),
        eq(reportBatches.month, month),
        eq(guilds.status, GuildStatus.APPROVED),
      ),
    );
  // Drizzle infers the pgEnum column as a string union; cast to align with PlanItem.
  return rows as TradelineUpdateRow[];
}

// Most recent non-zero outstanding_bal per tradeline from any prior PROCESSED line item
// (across all months), used to resolve the tier for a zero-balance entry. Ordered by month
// then created_at then id so the latest processed payment wins. In-batch (same-run) priors
// are handled separately by planScoring's carry-forward. One query for all tradelines
// (replaces the previous per-item N+1).
async function fetchPriorBalances(tradelineIds: number[]): Promise<Map<number, number>> {
  if (tradelineIds.length === 0) return new Map();
  const rows = await db
    .selectDistinctOn([tradelineUpdates.tradelineId], {
      tradelineId: tradelineUpdates.tradelineId,
      outstandingBal: tradelineUpdates.outstandingBal,
    })
    .from(tradelineUpdates)
    .innerJoin(reportBatches, eq(reportBatches.id, tradelineUpdates.batchId))
    .where(
      and(
        inArray(tradelineUpdates.tradelineId, tradelineIds),
        gt(tradelineUpdates.outstandingBal, 0),
        isNotNull(tradelineUpdates.processedAt),
      ),
    )
    .orderBy(
      tradelineUpdates.tradelineId,
      desc(reportBatches.month),
      desc(tradelineUpdates.createdAt),
      desc(tradelineUpdates.id),
    );
  return new Map(rows.map(r => [r.tradelineId, r.outstandingBal]));
}

async function fetchThresholds(): Promise<DebtTierThreshold[]> {
  const rows = await db
    .select({
      tierName: debtTierThresholds.tierName,
      minBal: debtTierThresholds.minBal,
      maxBal: debtTierThresholds.maxBal,
    })
    .from(debtTierThresholds)
    .orderBy(debtTierThresholds.minBal);
  return rows.map(r => ({
    tierName: r.tierName as DebtTier,
    minBal: r.minBal,
    maxBal: r.maxBal ?? null,
  }));
}

// Citizens who already have an Active Participant score event attributed to this month, so
// the worker does not award it a second time across the multiple daily runs that now touch
// a single (still-open) month.
async function fetchCitizensWithApThisMonth(month: string): Promise<Set<string>> {
  const rows = await db
    .selectDistinct({ citizenId: scoreEvents.citizenId })
    .from(scoreEvents)
    .innerJoin(reportBatches, eq(reportBatches.id, scoreEvents.batchId))
    .where(
      and(eq(reportBatches.month, month), eq(scoreEvents.eventType, ScoreEventType.ACTIVE_PARTICIPANT)),
    );
  return new Set(rows.map(r => r.citizenId));
}

async function acquireWorkerLock(): Promise<boolean> {
  const result = await db.execute<{ acquired: boolean }>(
    sql`SELECT pg_try_advisory_lock(hashtext('report-processing-worker')) AS acquired`,
  );
  return result.rows[0].acquired;
}

// Applies a single score change within an open transaction: clamps the nominal
// delta against the citizen's current score, records the event (the
// apply_score_event trigger maintains current_score from effective_delta), and
// queues a DM if the citizen opted in.
async function applyScoreDelta(tx: Tx, delta: ScoreDelta): Promise<void> {
  const { citizenId, nominalDelta, eventType, reason, batchId, notify } = delta;

  const [citizenRow] = await tx
    .select({ currentScore: citizens.currentScore })
    .from(citizens)
    .where(eq(citizens.id, citizenId))
    .for('update');
  if (!citizenRow) throw new Error(`Citizen ${citizenId} not found during score update`);

  const newScore = clampScore(citizenRow.currentScore + nominalDelta);
  const effectiveDelta = newScore - citizenRow.currentScore;

  await tx.insert(scoreEvents).values({ citizenId, nominalDelta, effectiveDelta, eventType, reason, batchId });

  if (notify) {
    await tx.insert(pendingNotifications).values({ citizenId, delta: effectiveDelta, newScore, reason });
  }
}

function decode(raw: TradelineUpdateRow): PlanItem {
  return {
    id: raw.id,
    batchId: raw.batchId,
    tradelineId: raw.tradelineId,
    citizenId: raw.citizenId,
    paymentStatus: raw.paymentStatus,
    outstandingBal: raw.outstandingBal,
    originalBal: raw.originalBal,
    qualifiesForSbb: raw.qualifiesForSbb,
    notify: raw.notify,
  };
}

async function processMonth(month: string, thresholds: DebtTierThreshold[]): Promise<void> {
  const rawItems = await fetchUpdatesForMonth(month);
  if (rawItems.length === 0) {
    log.info({ month }, 'No unprocessed items for month');
    return;
  }

  const items = rawItems.map(decode);
  const zeroBalTradelineIds = items.filter(i => i.outstandingBal === 0).map(i => i.tradelineId);
  const priorBals = await fetchPriorBalances(zeroBalTradelineIds);
  const alreadyAwardedAp = await fetchCitizensWithApThisMonth(month);

  const plan = planScoring(items, thresholds, priorBals, alreadyAwardedAp);
  const allIds = rawItems.map(r => r.id);

  try {
    await db.transaction(async tx => {
      for (const delta of plan.deltas) {
        await applyScoreDelta(tx, delta);
      }

      // Flagged (un-tierable) items get no score event. They are still stamped
      // processed_at below so they cannot resurface and double-award AP.

      // Stamp ALL items processed -- scored items AND flagged items.
      await tx
        .update(tradelineUpdates)
        .set({ processedAt: sql`now()` })
        .where(inArray(tradelineUpdates.id, allIds));
    });

    for (const labels of plan.scoredLabels) scoreEventsTotal.inc(labels);
    if (plan.flagged.length > 0) tradelineUpdatesFlaggedTotal.inc(plan.flagged.length);
    for (const f of plan.flagged) {
      log.warn(
        { month, updateId: f.updateId, citizenId: f.citizenId, batchId: f.batchId, reason: f.reason },
        'Skipped un-tierable tradeline update (no score event emitted)',
      );
    }

    log.info(
      {
        month,
        total: rawItems.length,
        scored: plan.scoredLabels.length,
        flagged: plan.flagged.length,
        activeParticipants: plan.deltas.length - plan.scoredLabels.length,
      },
      'Month processed successfully',
    );
  } catch (err) {
    log.error({ month, err }, 'Failed to process month, transaction rolled back');
    throw err;
  }
}

async function run(): Promise<void> {
  const locked = await acquireWorkerLock();
  if (!locked) {
    log.warn('Another report processing worker is already running, exiting');
    return;
  }

  const months = await fetchMonthsWithUnprocessed();
  log.info({ count: months.length }, 'Report processing worker started');

  if (months.length === 0) {
    log.info({ count: 0, failed: 0 }, 'Report processing worker complete');
    return;
  }

  const thresholds = await fetchThresholds();
  const failures: Array<{ month: string; err: unknown }> = [];
  for (const month of months) {
    try {
      await processMonth(month, thresholds);
    } catch (err) {
      log.error({ month, err }, 'Month failed; continuing with remaining months');
      failures.push({ month, err });
    }
  }

  log.info({ count: months.length, failed: failures.length }, 'Report processing worker complete');

  if (failures.length > 0) {
    throw new AggregateError(
      failures.map(f => f.err),
      `${failures.length} of ${months.length} month(s) failed`,
    );
  }
}

try {
  await run();
  reportProcessingRuns.inc({ status: 'success' });
} catch (err) {
  reportProcessingRuns.inc({ status: 'failure' });
  errorsTotal.inc({ component: 'report-processing' });
  throw err;
} finally {
  await pool.end();
  await shutdownLogger();
}
