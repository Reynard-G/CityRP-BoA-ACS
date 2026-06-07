import { and, asc, desc, eq, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { DateTime } from 'luxon';

import { db } from '@/db/client.js';
import { reportBatches, tradelineUpdates, tradelines } from '@/db/schema.js';
import type { ReportBatch, PaymentStatus, TradelineUpdate } from '@/types/index.js';

type ReportBatchRow = {
  id: number;
  guildId: string;
  month: string;
  createdAt: DateTime;
  processedAtRaw: string | null;
};

// processed_at is NULL until every tradeline update in the batch has been processed, then it
// is the timestamp of the last update stamped. Computed via aggregate, so the column's Luxon
// custom type does not apply: we cast the aggregate to text (deterministic regardless of the
// driver's timestamp parsing) and parse it with DateTime.fromSQL in toReportBatch.
async function fetchReportBatches(filter: SQL | undefined): Promise<ReportBatchRow[]> {
  return db
    .select({
      id: reportBatches.id,
      guildId: reportBatches.guildId,
      month: reportBatches.month,
      createdAt: reportBatches.createdAt,
      processedAtRaw: sql<string | null>`
        CASE
          WHEN COUNT(${tradelineUpdates.id}) > 0
           AND COUNT(${tradelineUpdates.id}) = COUNT(${tradelineUpdates.processedAt})
          THEN MAX(${tradelineUpdates.processedAt})::text
          ELSE NULL
        END`,
    })
    .from(reportBatches)
    .leftJoin(tradelineUpdates, eq(tradelineUpdates.batchId, reportBatches.id))
    .where(filter)
    .groupBy(
      reportBatches.id,
      reportBatches.guildId,
      reportBatches.month,
      reportBatches.createdAt,
    );
}

function toReportBatch(r: ReportBatchRow): ReportBatch {
  return {
    id: r.id,
    guildId: r.guildId,
    month: r.month,
    createdAt: r.createdAt,
    processedAt:
      r.processedAtRaw === null ? null : DateTime.fromSQL(r.processedAtRaw, { zone: 'utc' }),
  };
}

export async function getOrCreateReportBatch(guildId: string, month: string): Promise<ReportBatch> {
  await db
    .insert(reportBatches)
    .values({ guildId, month })
    .onConflictDoNothing({ target: [reportBatches.guildId, reportBatches.month] });

  const [row] = await fetchReportBatches(
    and(eq(reportBatches.guildId, guildId), eq(reportBatches.month, month)),
  );
  return toReportBatch(row);
}

export async function getReportBatch(guildId: string, month: string): Promise<ReportBatch | null> {
  const [row] = await fetchReportBatches(
    and(eq(reportBatches.guildId, guildId), eq(reportBatches.month, month)),
  );
  return row ? toReportBatch(row) : null;
}

export async function getReportBatchById(id: number): Promise<ReportBatch | null> {
  const [row] = await fetchReportBatches(eq(reportBatches.id, id));
  return row ? toReportBatch(row) : null;
}

export async function getAvailableMonths(guildId: string): Promise<string[]> {
  const rows = await db
    .select({ month: reportBatches.month })
    .from(reportBatches)
    .where(eq(reportBatches.guildId, guildId))
    .orderBy(desc(reportBatches.month))
    .limit(25);
  return rows.map(r => r.month);
}

export async function recordTradelineUpdate(
  batchId: number,
  tradelineId: number,
  submittedBy: string,
  paymentStatus: PaymentStatus,
  outstandingBal: number,
  qualifiesForSbb: boolean,
): Promise<void> {
  await db
    .insert(tradelineUpdates)
    .values({ batchId, tradelineId, submittedBy, paymentStatus, outstandingBal, qualifiesForSbb });
}

export async function getTradelineUpdatesForBatch(batchId: number): Promise<TradelineUpdate[]> {
  const rows = await db
    .select({
      id: tradelineUpdates.id,
      batchId: tradelineUpdates.batchId,
      tradelineId: tradelineUpdates.tradelineId,
      submittedBy: tradelineUpdates.submittedBy,
      paymentStatus: tradelineUpdates.paymentStatus,
      outstandingBal: tradelineUpdates.outstandingBal,
      qualifiesForSbb: tradelineUpdates.qualifiesForSbb,
      processedAt: tradelineUpdates.processedAt,
      createdAt: tradelineUpdates.createdAt,
      guarantorId: tradelines.citizenId,
    })
    .from(tradelineUpdates)
    .innerJoin(tradelines, eq(tradelines.id, tradelineUpdates.tradelineId))
    .where(eq(tradelineUpdates.batchId, batchId))
    .orderBy(asc(tradelineUpdates.createdAt));
  return rows as TradelineUpdate[];
}

export async function hasActiveDebt(citizenId: string): Promise<boolean> {
  const result = await db.execute<{ present: boolean }>(sql`
    SELECT EXISTS (
      SELECT 1 FROM tradeline_updates tu
      JOIN tradelines t ON t.id = tu.tradeline_id
      JOIN report_batches rb ON rb.id = tu.batch_id
      JOIN guilds g ON g.id = rb.guild_id
      WHERE t.citizen_id = ${citizenId}
        AND tu.processed_at IS NULL
        AND g.status = 'APPROVED'
    ) AS present
  `);
  return Boolean(result.rows[0]?.present);
}
