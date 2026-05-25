import pool from '@/db/client.js';
import logger from '@/logger.js';

type ExpiredInquiryRow = {
  id: number;
  citizen_id: string;
  citizen_current_score: number;
  citizen_notify: boolean;
};

const INQUIRY_RESTORE_DELTA = 5;

async function run(): Promise<void> {
  const result = await pool.query<ExpiredInquiryRow>(`
    SELECT
      hi.id,
      hi.citizen_id,
      c.current_score          AS citizen_current_score,
      c.notify_on_score_change AS citizen_notify
    FROM hard_inquiries hi
    JOIN citizens c ON c.id = hi.citizen_id
    WHERE hi.expires_at <= NOW() AND hi.restored = FALSE
  `);

  const expired = result.rows;
  logger.info({ count: expired.length }, 'Processing expired hard inquiries');

  for (const inquiry of expired) {
    const client = await pool.connect();

    try {
      await client.query('BEGIN');

      await client.query(
        `INSERT INTO score_events (citizen_id, delta, reason)
         VALUES ($1, $2, 'HARD_INQUIRY_RESTORED')`,
        [inquiry.citizen_id, INQUIRY_RESTORE_DELTA],
      );

      const { rows: [updated] } = await client.query<{ current_score: number }>(
        `UPDATE citizens SET current_score = LEAST(current_score + $1, 850)
         WHERE id = $2
         RETURNING current_score`,
        [INQUIRY_RESTORE_DELTA, inquiry.citizen_id],
      );
      const committedScore = updated!.current_score;

      const markResult = await client.query(
        `UPDATE hard_inquiries SET restored = TRUE WHERE id = $1 AND restored = FALSE`,
        [inquiry.id],
      );

      if (markResult.rowCount === 0) {
        await client.query('ROLLBACK');
        logger.info({ inquiryId: inquiry.id }, 'Inquiry already restored by another process, skipping');
        continue;
      }

      if (inquiry.citizen_notify) {
        await client.query(
          `INSERT INTO pending_notifications (citizen_id, delta, new_score, reason)
           VALUES ($1, $2, $3, 'HARD_INQUIRY_RESTORED')`,
          [inquiry.citizen_id, INQUIRY_RESTORE_DELTA, committedScore],
        );
      }

      await client.query('COMMIT');
      logger.info(
        { inquiryId: inquiry.id, citizenId: inquiry.citizen_id, newScore: committedScore },
        'Inquiry restored',
      );
    } catch (err) {
      await client.query('ROLLBACK');
      logger.error(
        { inquiryId: inquiry.id, citizenId: inquiry.citizen_id, err },
        'Failed to restore inquiry, rolled back',
      );
    } finally {
      client.release();
    }
  }

  logger.info({ count: expired.length }, 'Inquiry expiry run complete');
}

try {
  await run();
} finally {
  await pool.end();
}
