import { DateTime } from 'luxon';
import type { PoolClient } from 'pg';

import pool from '@/db/client.js';
import { clampScore } from '@/utils/scoreTier.js';
import type { PendingNotification, ScoreEvent } from '@/types/index.js';

type ScoreEventRow = {
  id: number;
  citizen_id: string;
  delta: number;
  reason: string;
  report_id: number | null;
  adjusted_by: string | null;
  created_at: Date;
};

type PendingNotificationRow = {
  id: number;
  citizen_id: string;
  delta: number;
  new_score: number;
  reason: string;
  created_at: Date;
};

function rowToScoreEvent(row: ScoreEventRow): ScoreEvent {
  return {
    id: row.id,
    citizenId: row.citizen_id,
    delta: row.delta,
    reason: row.reason,
    reportId: row.report_id,
    adjustedBy: row.adjusted_by,
    createdAt: DateTime.fromJSDate(row.created_at),
  };
}

function rowToPendingNotification(row: PendingNotificationRow): PendingNotification {
  return {
    id: row.id,
    citizenId: row.citizen_id,
    delta: row.delta,
    newScore: row.new_score,
    reason: row.reason,
    createdAt: DateTime.fromJSDate(row.created_at),
  };
}

export async function insertScoreEvent(
  citizenId: string,
  delta: number,
  reason: string,
  reportId: number | null,
  adjustedBy: string | null,
): Promise<ScoreEvent> {
  const result = await pool.query<ScoreEventRow>(
    `INSERT INTO score_events (citizen_id, delta, reason, report_id, adjusted_by)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [citizenId, delta, reason, reportId, adjustedBy],
  );

  return rowToScoreEvent(result.rows[0]);
}

export async function getActiveHardInquiryCount(citizenId: string): Promise<number> {
  const result = await pool.query<{ count: string }>(
    `SELECT COUNT(*) AS count FROM hard_inquiries
     WHERE citizen_id = $1 AND restored = FALSE AND expires_at > NOW()`,
    [citizenId],
  );

  return parseInt(result.rows[0].count, 10);
}

export async function insertPendingNotification(
  citizenId: string,
  delta: number,
  newScore: number,
  reason: string,
): Promise<void> {
  await pool.query(
    `INSERT INTO pending_notifications (citizen_id, delta, new_score, reason)
     VALUES ($1, $2, $3, $4)`,
    [citizenId, delta, newScore, reason],
  );
}

export async function getPendingNotificationById(id: number): Promise<PendingNotification | null> {
  const result = await pool.query<PendingNotificationRow>(
    'SELECT * FROM pending_notifications WHERE id = $1',
    [id],
  );

  return result.rows[0] ? rowToPendingNotification(result.rows[0]) : null;
}

export async function getPendingNotifications(): Promise<PendingNotification[]> {
  const result = await pool.query<PendingNotificationRow>(
    'SELECT * FROM pending_notifications ORDER BY created_at',
  );

  return result.rows.map(rowToPendingNotification);
}

export async function getScoreHistoryWithCount(
  citizenId: string,
  limit: number,
  offset: number,
): Promise<{ events: ScoreEvent[]; total: number }> {
  const result = await pool.query<ScoreEventRow & { total_count: string }>(
    `SELECT *, COUNT(*) OVER() AS total_count
     FROM score_events
     WHERE citizen_id = $1
     ORDER BY created_at DESC
     LIMIT $2 OFFSET $3`,
    [citizenId, limit, offset],
  );
  const total = result.rows.length > 0 ? parseInt(result.rows[0].total_count, 10) : 0;
  
  return { events: result.rows.map(rowToScoreEvent), total };
}

export async function deletePendingNotifications(ids: number[]): Promise<void> {
  if (ids.length === 0) return;
  
  await pool.query('DELETE FROM pending_notifications WHERE id = ANY($1)', [ids]);
}

async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');

    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

type ScoreAdjustmentResult = {
  oldScore: number;
  newScore: number;
  effectiveDelta: number;
};

export async function applyScoreAdjustment(
  citizenId: string,
  nominalDelta: number,
  reason: string,
  reportId: number | null,
  adjustedBy: string | null,
): Promise<ScoreAdjustmentResult> {
  return withTransaction(async client => {
    const { rows: [citizenRow] } = await client.query<{ current_score: number }>(
      'SELECT current_score FROM citizens WHERE id = $1 FOR UPDATE',
      [citizenId],
    );
    if (!citizenRow) throw new Error(`Citizen ${citizenId} not found during score adjustment`);

    const oldScore = citizenRow.current_score;
    const newScore = clampScore(oldScore + nominalDelta);
    const effectiveDelta = newScore - oldScore;

    await client.query(
      `INSERT INTO score_events (citizen_id, delta, reason, report_id, adjusted_by)
       VALUES ($1, $2, $3, $4, $5)`,
      [citizenId, effectiveDelta, reason, reportId, adjustedBy],
    );
    await client.query('UPDATE citizens SET current_score = $1 WHERE id = $2', [
      newScore,
      citizenId,
    ]);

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
  return withTransaction(async client => {
    const { rows: [citizenRow] } = await client.query<{ current_score: number }>(
      'SELECT current_score FROM citizens WHERE id = $1 FOR UPDATE',
      [citizenId],
    );
    if (!citizenRow) throw new Error(`Citizen ${citizenId} not found during hard inquiry`);

    const oldScore = citizenRow.current_score;
    const newScore = clampScore(oldScore + HARD_INQUIRY_DELTA);
    const effectiveDelta = newScore - oldScore;

    const { rows } = await client.query<{ expires_at: Date }>(
      `INSERT INTO hard_inquiries (citizen_id, guild_id) VALUES ($1, $2) RETURNING expires_at`,
      [citizenId, guildId],
    );
    const expiresAt = DateTime.fromJSDate(rows[0].expires_at);

    await client.query(
      `INSERT INTO score_events (citizen_id, delta, reason, report_id, adjusted_by)
       VALUES ($1, $2, 'Hard Inquiry', NULL, NULL)`,
      [citizenId, effectiveDelta],
    );
    await client.query('UPDATE citizens SET current_score = $1 WHERE id = $2', [
      newScore,
      citizenId,
    ]);

    return { expiresAt, oldScore, newScore, effectiveDelta };
  });
}
