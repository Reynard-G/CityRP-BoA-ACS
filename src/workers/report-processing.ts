import pool from '@/db/client.js';
import logger, { shutdownLogger } from '@/logger.js';
import { errorsTotal, reportProcessingRuns, scoreEventsTotal } from '@/metrics.js';
import { DebtTier, PaymentStatus } from '@/types/index.js';
import { formatPaymentStatus } from '@/utils/formatters.js';
import { clampScore } from '@/utils/scoreTier.js';

import type { PoolClient } from 'pg';

import {
  ACTIVE_PARTICIPANT_POINTS,
  ActiveParticipantInput,
  applyTierCap,
  calculateDelta,
  deriveTier,
  DebtTierThreshold,
  ProcessedItem,
  resolveBalance,
  selectActiveParticipants,
} from './report-processing-logic.js';

const ACTIVE_PARTICIPANT_REASON = 'Active participant';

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

async function fetchPastMonths(): Promise<string[]> {
  const { rows } = await pool.query<{ month: string }>(
    `SELECT DISTINCT mr.month
     FROM report_line_items rli
     JOIN monthly_reports mr ON mr.id = rli.report_id
     JOIN guilds g            ON g.id = mr.guild_id
     WHERE rli.processed_at IS NULL
       AND mr.month < to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM')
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

// Returns the most recent non-zero outstanding_bal for a tradeline from any
// prior processed month, used to resolve the tier for a zero-balance entry.
async function fetchPriorBal(tradelineId: number, beforeMonth: string): Promise<number | null> {
  const { rows } = await pool.query<{ outstanding_bal: string }>(
    `SELECT rli.outstanding_bal
     FROM report_line_items rli
     JOIN monthly_reports mr ON mr.id = rli.report_id
     WHERE rli.tradeline_id    = $1
       AND rli.outstanding_bal > 0
       AND rli.processed_at IS NOT NULL
       AND mr.month < $2
     ORDER BY mr.month DESC
     LIMIT 1`,
    [tradelineId, beforeMonth],
  );
  return rows[0] ? Number(rows[0].outstanding_bal) : null;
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
async function applyScoreDelta(
  client: PoolClient,
  params: { citizenId: string; nominalDelta: number; reason: string; reportId: number; notify: boolean },
): Promise<void> {
  const { citizenId, nominalDelta, reason, reportId, notify } = params;

  const { rows: [citizenRow] } = await client.query<{ current_score: number }>(
    'SELECT current_score FROM citizens WHERE id = $1 FOR UPDATE',
    [citizenId],
  );
  if (!citizenRow) throw new Error(`Citizen ${citizenId} not found during score update`);

  const newScore = clampScore(citizenRow.current_score + nominalDelta);
  const effectiveDelta = newScore - citizenRow.current_score;

  await client.query(
    `INSERT INTO score_events (citizen_id, nominal_delta, effective_delta, reason, report_id)
     VALUES ($1, $2, $3, $4, $5)`,
    [citizenId, nominalDelta, effectiveDelta, reason, reportId],
  );

  if (notify) {
    await client.query(
      `INSERT INTO pending_notifications (citizen_id, delta, new_score, reason)
       VALUES ($1, $2, $3, $4)`,
      [citizenId, effectiveDelta, newScore, reason],
    );
  }
}

async function processMonth(month: string, thresholds: DebtTierThreshold[]): Promise<void> {
  const rawItems = await fetchLineItemsForMonth(month);
  if (rawItems.length === 0) {
    log.info({ month }, 'No unprocessed items for month');
    return;
  }

  // Resolve balances and derive tiers outside the transaction to keep
  // the transaction short (these are read-only lookups).
  const processedItems: ProcessedItem[] = [];
  for (const raw of rawItems) {
    const outstandingBal = Number(raw.outstanding_bal);
    const originalBal = Number(raw.tradeline_original_bal);
    const priorBal = outstandingBal === 0
      ? await fetchPriorBal(raw.tradeline_id, month)
      : null;
    const effectiveBal = resolveBalance(outstandingBal, priorBal, originalBal);
    const tier = deriveTier(effectiveBal, thresholds);
    processedItems.push({
      id: raw.id,
      reportId: raw.report_id,
      citizenId: raw.citizen_id,
      paymentStatus: raw.payment_status,
      effectiveBal,
      qualifiesForSbb: raw.qualifies_for_sbb,
      tier,
      notifyOnScoreChange: raw.notify_on_score_change,
    });
  }

  const surviving = applyTierCap(processedItems);
  const allIds = rawItems.map(r => r.id);

  const apInputs: ActiveParticipantInput[] = rawItems.map(r => ({
    citizenId: r.citizen_id,
    outstandingBal: Number(r.outstanding_bal),
    reportId: r.report_id,
    notify: r.notify_on_score_change,
  }));
  const activeParticipants = selectActiveParticipants(apInputs);

  const scoredLabels: Array<{ payment_status: PaymentStatus; tier: DebtTier }> = [];

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    for (const item of surviving) {
      const nominalDelta = calculateDelta(item.paymentStatus, item.tier, item.qualifiesForSbb);
      const reason = `${formatPaymentStatus(item.paymentStatus)} payment (${item.tier} debt)`;

      await applyScoreDelta(client, {
        citizenId: item.citizenId,
        nominalDelta,
        reason,
        reportId: item.reportId,
        notify: item.notifyOnScoreChange,
      });

      scoredLabels.push({ payment_status: item.paymentStatus, tier: item.tier });
    }

    // Active Participant: a flat +5 awarded once to each citizen carrying active
    // debt this month. Applied after the loan events so it clamps against the
    // post-loan score.
    for (const ap of activeParticipants) {
      await applyScoreDelta(client, {
        citizenId: ap.citizenId,
        nominalDelta: ACTIVE_PARTICIPANT_POINTS,
        reason: ACTIVE_PARTICIPANT_REASON,
        reportId: ap.reportId,
        notify: ap.notify,
      });
    }

    // Stamp ALL items processed -- including those filtered by the tier cap.
    await client.query(
      'UPDATE report_line_items SET processed_at = NOW() WHERE id = ANY($1)',
      [allIds],
    );

    await client.query('COMMIT');

    for (const labels of scoredLabels) {
      scoreEventsTotal.inc(labels);
    }

    log.info(
      {
        month,
        total: rawItems.length,
        scored: surviving.length,
        capped: rawItems.length - surviving.length,
        activeParticipants: activeParticipants.length,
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

  const months = await fetchPastMonths();
  log.info({ count: months.length }, 'Report processing worker started');

  if (months.length > 0) {
    const thresholds = await fetchThresholds();
    for (const month of months) {
      await processMonth(month, thresholds);
    }
  }

  log.info({ count: months.length }, 'Report processing worker complete');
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
