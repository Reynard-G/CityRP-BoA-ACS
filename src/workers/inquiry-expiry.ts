import { and, eq, lte, sql } from 'drizzle-orm';

import pool, { db } from '@/db/client.js';
import { citizens, hardInquiries, pendingNotifications, scoreEvents } from '@/db/schema.js';
import logger, { shutdownLogger } from '@/logger.js';
import { errorsTotal } from '@/metrics.js';
import { ScoreEventType } from '@/types/index.js';
import { clampScore } from '@/utils/scoreTier.js';

const log = logger.child({ component: 'inquiry-expiry' });

const INQUIRY_RESTORE_DELTA = 5;

async function run(): Promise<void> {
  const expired = await db
    .select({
      id: hardInquiries.id,
      citizenId: hardInquiries.citizenId,
      citizenNotify: citizens.notifyOnScoreChange,
    })
    .from(hardInquiries)
    .innerJoin(citizens, eq(citizens.id, hardInquiries.citizenId))
    .where(and(lte(hardInquiries.expiresAt, sql`now()`), eq(hardInquiries.restored, false)));

  log.info({ count: expired.length }, 'Processing expired hard inquiries');

  for (const inquiry of expired) {
    try {
      await db.transaction(async tx => {
        const marked = await tx
          .update(hardInquiries)
          .set({ restored: true })
          .where(and(eq(hardInquiries.id, inquiry.id), eq(hardInquiries.restored, false)))
          .returning({ id: hardInquiries.id });

        if (marked.length === 0) {
          log.info(
            { inquiryId: inquiry.id },
            'Inquiry already restored by another process, skipping',
          );
          return;
        }

        const [citizenRow] = await tx
          .select({ currentScore: citizens.currentScore })
          .from(citizens)
          .where(eq(citizens.id, inquiry.citizenId))
          .for('update');
        if (!citizenRow)
          throw new Error(`Citizen ${inquiry.citizenId} not found during inquiry restore`);

        const newScore = clampScore(citizenRow.currentScore + INQUIRY_RESTORE_DELTA);
        const effectiveDelta = newScore - citizenRow.currentScore;

        await tx.insert(scoreEvents).values({
          citizenId: inquiry.citizenId,
          nominalDelta: INQUIRY_RESTORE_DELTA,
          effectiveDelta,
          eventType: ScoreEventType.INQUIRY_RESTORE,
          reason: 'Hard inquiry restored',
        });

        if (inquiry.citizenNotify) {
          await tx.insert(pendingNotifications).values({
            citizenId: inquiry.citizenId,
            delta: effectiveDelta,
            newScore,
            reason: 'Hard inquiry restored',
          });
        }

        log.info(
          { inquiryId: inquiry.id, citizenId: inquiry.citizenId, newScore },
          'Inquiry restored',
        );
      });
    } catch (err) {
      log.error(
        { inquiryId: inquiry.id, citizenId: inquiry.citizenId, err },
        'Failed to restore inquiry, rolled back',
      );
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
