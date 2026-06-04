import pool from '@/db/client.js';
import logger, { shutdownLogger } from '@/logger.js';
import { errorsTotal, reportLineItemsFlaggedTotal, reportProcessingRuns, scoreEventsTotal } from '@/metrics.js';
import { DebtTier, PaymentStatus, ScoreEventType } from '@/types/index.js';
import { clampScore } from '@/utils/scoreTier.js';

import type { PoolClient } from 'pg';

import { DebtTierThreshold, PlanItem, planScoring, ScoreDelta } from './report-processing-logic.js';

const log = logger.child({ component: 'report-processing' });

// ---------------------------------------------------------------------------
// Row types returned by pg queries
// ---------------------------------------------------------------------------

type RawLineItemRow = {
  id: number;
  report_id: number;
  tradeline_id: number;
  payment_status: PaymentStatus;
  outstanding_bal: string; // NUMERIC(14,2) returned as string by pg
  qualifies_for_sbb: boolean;
  citizen_id: string;
  tradeline_original_bal: string;
  notify_on_score_change: boolean;
};

type ThresholdRow = {
  tier_name: DebtTier;
  min_bal: string;
  max_bal: string | null;
};

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

// Every month that has at least one unprocessed line item, including the current month.
// The worker runs daily and scores incrementally, so the current month is eligible (a
// weekly payment submitted today is scored tonight rather than deferred to month-end).
async function fetchMonthsWithUnprocessed(): Promise<string[]> {
  const { rows } = await pool.query<{ month: string }>(
    `SELECT DISTINCT mr.month
     FROM report_line_items rli
     JOIN monthly_reports mr ON mr.id = rli.report_id
     JOIN guilds g            ON g.id = mr.guild_id
     WHERE rli.processed_at IS NULL
       AND g.status = 'APPROVED'
     ORDER BY mr.month ASC`,
  );
  return rows.map(r => r.month);
}

async function fetchLineItemsForMonth(month: string): Promise<RawLineItemRow[]> {
  const { rows } = await pool.query<RawLineItemRow>(
    `SELECT
       rli.id,
       rli.report_id,
       rli.tradeline_id,
       rli.payment_status,
       rli.outstanding_bal,
       rli.qualifies_for_sbb,
       t.citizen_id,
       t.original_bal       AS tradeline_original_bal,
       c.notify_on_score_change
     FROM report_line_items rli
     JOIN monthly_reports mr ON mr.id = rli.report_id
     JOIN guilds g            ON g.id = mr.guild_id
     JOIN tradelines t        ON t.id  = rli.tradeline_id
     JOIN citizens c          ON c.id  = t.citizen_id
     WHERE rli.processed_at IS NULL
       AND mr.month = $1
       AND g.status = 'APPROVED'`,
    [month],
  );
  return rows;
}

// Most recent non-zero outstanding_bal per tradeline from any prior PROCESSED line item
// (across all months), used to resolve the tier for a zero-balance entry. Ordered by month
// then created_at then id so the latest processed payment wins. In-batch (same-run) priors
// are handled separately by planScoring's carry-forward. One query for all tradelines
// (replaces the previous per-item N+1).
async function fetchPriorBalances(tradelineIds: number[]): Promise<Map<number, number>> {
  if (tradelineIds.length === 0) return new Map();
  const { rows } = await pool.query<{ tradeline_id: number; outstanding_bal: string }>(
    `SELECT DISTINCT ON (rli.tradeline_id) rli.tradeline_id, rli.outstanding_bal
     FROM report_line_items rli
     JOIN monthly_reports mr ON mr.id = rli.report_id
     WHERE rli.tradeline_id = ANY($1)
       AND rli.outstanding_bal > 0
       AND rli.processed_at IS NOT NULL
     ORDER BY rli.tradeline_id, mr.month DESC, rli.created_at DESC, rli.id DESC`,
    [tradelineIds],
  );
  return new Map(rows.map(r => [r.tradeline_id, Number(r.outstanding_bal)]));
}

async function fetchThresholds(): Promise<DebtTierThreshold[]> {
  const { rows } = await pool.query<ThresholdRow>(
    'SELECT tier_name, min_bal, max_bal FROM debt_tier_thresholds ORDER BY min_bal ASC',
  );
  return rows.map(r => ({
    tierName: r.tier_name,
    minBal: Number(r.min_bal),
    maxBal: r.max_bal !== null ? Number(r.max_bal) : null,
  }));
}

// Citizens who already have an Active Participant score event attributed to this month, so
// the worker does not award it a second time across the multiple daily runs that now touch
// a single (still-open) month.
async function fetchCitizensWithApThisMonth(month: string): Promise<Set<string>> {
  const { rows } = await pool.query<{ citizen_id: string }>(
    `SELECT DISTINCT se.citizen_id
     FROM score_events se
     JOIN monthly_reports mr ON mr.id = se.report_id
     WHERE mr.month = $1
       AND se.event_type = $2`,
    [month, ScoreEventType.ACTIVE_PARTICIPANT],
  );
  return new Set(rows.map(r => r.citizen_id));
}

// ---------------------------------------------------------------------------
// Core processing
// ---------------------------------------------------------------------------

async function acquireWorkerLock(): Promise<boolean> {
  const { rows } = await pool.query<{ acquired: boolean }>(
    "SELECT pg_try_advisory_lock(hashtext('report-processing-worker')) AS acquired",
  );
  return rows[0]!.acquired;
}

// Applies a single score change within an open transaction: clamps the nominal
// delta against the citizen's current score, records the event (the
// apply_score_event trigger maintains current_score from effective_delta), and
// queues a DM if the citizen opted in.
async function applyScoreDelta(client: PoolClient, delta: ScoreDelta): Promise<void> {
  const { citizenId, nominalDelta, eventType, reason, reportId, notify } = delta;

  const { rows: [citizenRow] } = await client.query<{ current_score: number }>(
    'SELECT current_score FROM citizens WHERE id = $1 FOR UPDATE',
    [citizenId],
  );
  if (!citizenRow) throw new Error(`Citizen ${citizenId} not found during score update`);

  const newScore = clampScore(citizenRow.current_score + nominalDelta);
  const effectiveDelta = newScore - citizenRow.current_score;

  await client.query(
    `INSERT INTO score_events (citizen_id, nominal_delta, effective_delta, event_type, reason, report_id)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [citizenId, nominalDelta, effectiveDelta, eventType, reason, reportId],
  );

  if (notify) {
    await client.query(
      `INSERT INTO pending_notifications (citizen_id, delta, new_score, reason)
       VALUES ($1, $2, $3, $4)`,
      [citizenId, effectiveDelta, newScore, reason],
    );
  }
}

function decode(raw: RawLineItemRow): PlanItem {
  return {
    id: raw.id,
    reportId: raw.report_id,
    tradelineId: raw.tradeline_id,
    citizenId: raw.citizen_id,
    paymentStatus: raw.payment_status,
    outstandingBal: Number(raw.outstanding_bal),
    originalBal: Number(raw.tradeline_original_bal),
    qualifiesForSbb: raw.qualifies_for_sbb,
    notify: raw.notify_on_score_change,
  };
}

async function processMonth(month: string, thresholds: DebtTierThreshold[]): Promise<void> {
  const rawItems = await fetchLineItemsForMonth(month);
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

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    for (const delta of plan.deltas) {
      await applyScoreDelta(client, delta);
    }

    // Flagged (un-tierable) items get no score event. They are NOT written to a DB column --
    // they are surfaced after commit via a warn log + the flagged counter. They are still
    // stamped processed_at below so they cannot resurface and double-award AP.

    // Stamp ALL items processed -- scored items AND flagged items.
    await client.query(
      'UPDATE report_line_items SET processed_at = NOW() WHERE id = ANY($1)',
      [allIds],
    );

    await client.query('COMMIT');

    for (const labels of plan.scoredLabels) scoreEventsTotal.inc(labels);
    if (plan.flagged.length > 0) reportLineItemsFlaggedTotal.inc(plan.flagged.length);
    for (const f of plan.flagged) {
      log.warn(
        { month, lineItemId: f.lineItemId, citizenId: f.citizenId, reportId: f.reportId, reason: f.reason },
        'Skipped un-tierable line item (no score event emitted)',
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
    await client.query('ROLLBACK');
    log.error({ month, err }, 'Failed to process month, transaction rolled back');
    throw err;
  } finally {
    client.release();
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
