import pool from '@/db/client.js';
import logger, { shutdownLogger } from '@/logger.js';
import { errorsTotal } from '@/metrics.js';
import { ScoreEventType } from '@/types/index.js';
import { clampScore } from '@/utils/scoreTier.js';

const log = logger.child({ component: 'inquiry-expiry' });

type ExpiredInquiryRow = {
  id: number;
  citizen_id: string;
  citizen_notify: boolean;
};

const INQUIRY_RESTORE_DELTA = 5;

async function run(): Promise<void> {
  const result = await pool.query<ExpiredInquiryRow>(`
    SELECT
      hi.id,
      hi.citizen_id,
      c.notify_on_score_change AS citizen_notify
    FROM hard_inquiries hi
    JOIN citizens c ON c.id = hi.citizen_id
    WHERE hi.expires_at <= NOW() AND hi.restored = FALSE
  `);

  const expired = result.rows;
  log.info({ count: expired.length }, 'Processing expired hard inquiries');

  for (const inquiry of expired) {
    const client = await pool.connect();

    try {
      await client.query('BEGIN');

      const markResult = await client.query(
        `UPDATE hard_inquiries SET restored = TRUE WHERE id = $1 AND restored = FALSE`,
        [inquiry.id],
      );

      if (markResult.rowCount === 0) {
        await client.query('ROLLBACK');
        log.info({ inquiryId: inquiry.id }, 'Inquiry already restored by another process, skipping');
        continue;
      }

      const { rows: [citizenRow] } = await client.query<{ current_score: number }>(
        'SELECT current_score FROM citizens WHERE id = $1 FOR UPDATE',
        [inquiry.citizen_id],
      );
      if (!citizenRow) throw new Error(`Citizen ${inquiry.citizen_id} not found during inquiry restore`);

      const newScore = clampScore(citizenRow.current_score + INQUIRY_RESTORE_DELTA);
      const effectiveDelta = newScore - citizenRow.current_score;

      await client.query(
        `INSERT INTO score_events (citizen_id, nominal_delta, effective_delta, event_type, reason)
         VALUES ($1, $2, $3, $4, 'Hard inquiry restored')`,
        [inquiry.citizen_id, INQUIRY_RESTORE_DELTA, effectiveDelta, ScoreEventType.INQUIRY_RESTORE],
      );
      // current_score is updated by the apply_score_event trigger; do not write it here.

      if (inquiry.citizen_notify) {
        await client.query(
          `INSERT INTO pending_notifications (citizen_id, delta, new_score, reason)
           VALUES ($1, $2, $3, 'Hard inquiry restored')`,
          [inquiry.citizen_id, effectiveDelta, newScore],
        );
      }

      await client.query('COMMIT');
      log.info(
        { inquiryId: inquiry.id, citizenId: inquiry.citizen_id, newScore },
        'Inquiry restored',
      );
    } catch (err) {
      await client.query('ROLLBACK');
      log.error(
        { inquiryId: inquiry.id, citizenId: inquiry.citizen_id, err },
        'Failed to restore inquiry, rolled back',
      );
    } finally {
      client.release();
    }
  }

  log.info({ count: expired.length }, 'Inquiry expiry run complete');
}

try {
  await run();
} catch (err) {
  errorsTotal.inc({ component: 'inquiry-expiry' });
  throw err;
} finally {
  await pool.end();
  await shutdownLogger();
}
