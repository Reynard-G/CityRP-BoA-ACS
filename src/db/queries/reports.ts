import { and, asc, desc, eq, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { DateTime } from 'luxon';

import { db } from '@/db/client.js';
import { monthlyReports, reportLineItems, tradelines } from '@/db/schema.js';
import type { MonthlyReport, PaymentStatus, ReportLineItem } from '@/types/index.js';

type ReportSelectRow = {
  id: number;
  guildId: string;
  month: string;
  createdAt: DateTime;
  processedAtRaw: string | null;
};

// processed_at is NULL until every line item in the report has been processed, then it is
// the timestamp of the last item stamped. Computed via aggregate, so the column's Luxon
// custom type does not apply: we cast the aggregate to text (deterministic regardless of the
// driver's timestamp parsing) and parse it with DateTime.fromSQL in toReport.
async function fetchReports(filter: SQL | undefined): Promise<ReportSelectRow[]> {
  return db
    .select({
      id: monthlyReports.id,
      guildId: monthlyReports.guildId,
      month: monthlyReports.month,
      createdAt: monthlyReports.createdAt,
      processedAtRaw: sql<string | null>`
        CASE
          WHEN COUNT(${reportLineItems.id}) > 0
           AND COUNT(${reportLineItems.id}) = COUNT(${reportLineItems.processedAt})
          THEN MAX(${reportLineItems.processedAt})::text
          ELSE NULL
        END`,
    })
    .from(monthlyReports)
    .leftJoin(reportLineItems, eq(reportLineItems.reportId, monthlyReports.id))
    .where(filter)
    .groupBy(
      monthlyReports.id,
      monthlyReports.guildId,
      monthlyReports.month,
      monthlyReports.createdAt,
    );
}

function toReport(r: ReportSelectRow): MonthlyReport {
  return {
    id: r.id,
    guildId: r.guildId,
    month: r.month,
    createdAt: r.createdAt,
    processedAt:
      r.processedAtRaw === null ? null : DateTime.fromSQL(r.processedAtRaw, { zone: 'utc' }),
  };
}

export async function getOrCreateReport(guildId: string, month: string): Promise<MonthlyReport> {
  await db
    .insert(monthlyReports)
    .values({ guildId, month })
    .onConflictDoNothing({ target: [monthlyReports.guildId, monthlyReports.month] });

  const [row] = await fetchReports(
    and(eq(monthlyReports.guildId, guildId), eq(monthlyReports.month, month)),
  );
  return toReport(row);
}

export async function getReport(guildId: string, month: string): Promise<MonthlyReport | null> {
  const [row] = await fetchReports(
    and(eq(monthlyReports.guildId, guildId), eq(monthlyReports.month, month)),
  );
  return row ? toReport(row) : null;
}

export async function getReportById(id: number): Promise<MonthlyReport | null> {
  const [row] = await fetchReports(eq(monthlyReports.id, id));
  return row ? toReport(row) : null;
}

export async function getAvailableMonths(guildId: string): Promise<string[]> {
  const rows = await db
    .select({ month: monthlyReports.month })
    .from(monthlyReports)
    .where(eq(monthlyReports.guildId, guildId))
    .orderBy(desc(monthlyReports.month))
    .limit(25);
  return rows.map(r => r.month);
}

export async function insertLineItem(
  reportId: number,
  tradelineId: number,
  submittedBy: string,
  paymentStatus: PaymentStatus,
  outstandingBal: number,
  qualifiesForSbb: boolean,
): Promise<void> {
  await db
    .insert(reportLineItems)
    .values({ reportId, tradelineId, submittedBy, paymentStatus, outstandingBal, qualifiesForSbb });
}

export async function getLineItemsByReport(reportId: number): Promise<ReportLineItem[]> {
  const rows = await db
    .select({
      id: reportLineItems.id,
      reportId: reportLineItems.reportId,
      tradelineId: reportLineItems.tradelineId,
      submittedBy: reportLineItems.submittedBy,
      paymentStatus: reportLineItems.paymentStatus,
      outstandingBal: reportLineItems.outstandingBal,
      qualifiesForSbb: reportLineItems.qualifiesForSbb,
      processedAt: reportLineItems.processedAt,
      createdAt: reportLineItems.createdAt,
      guarantorId: tradelines.citizenId,
    })
    .from(reportLineItems)
    .innerJoin(tradelines, eq(tradelines.id, reportLineItems.tradelineId))
    .where(eq(reportLineItems.reportId, reportId))
    .orderBy(asc(reportLineItems.createdAt));
  return rows as ReportLineItem[];
}

export async function hasActiveDebt(citizenId: string): Promise<boolean> {
  const result = await db.execute<{ present: boolean }>(sql`
    SELECT EXISTS (
      SELECT 1 FROM report_line_items rli
      JOIN tradelines t ON t.id = rli.tradeline_id
      JOIN monthly_reports mr ON mr.id = rli.report_id
      JOIN guilds g ON g.id = mr.guild_id
      WHERE t.citizen_id = ${citizenId}
        AND rli.processed_at IS NULL
        AND g.status = 'APPROVED'
    ) AS present
  `);
  return Boolean(result.rows[0]?.present);
}
