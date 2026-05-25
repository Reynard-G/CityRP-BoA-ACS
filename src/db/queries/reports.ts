import { DateTime } from 'luxon';

import pool from '@/db/client.js';
import { PaymentStatus } from '@/types/index.js';
import type { MonthlyReport, ReportLineItem } from '@/types/index.js';

type ReportRow = {
  id: number;
  guild_id: string;
  month: string;
  processed_at: Date | null; // computed: MAX(rli.processed_at) when all line items are processed
  created_at: Date;
};

type LineItemRow = {
  id: number;
  report_id: number;
  tradeline_id: number;
  guarantor_id: string;
  submitted_by: string;
  payment_status: PaymentStatus;
  outstanding_bal: string;
  qualifies_for_sbb: boolean;
  created_at: Date;
};

function rowToReport(row: ReportRow): MonthlyReport {
  return {
    id: row.id,
    guildId: row.guild_id,
    month: row.month,
    processedAt: row.processed_at ? DateTime.fromJSDate(row.processed_at) : null,
    createdAt: DateTime.fromJSDate(row.created_at),
  };
}

function rowToLineItem(row: LineItemRow): ReportLineItem {
  return {
    id: row.id,
    reportId: row.report_id,
    tradelineId: row.tradeline_id,
    guarantorId: row.guarantor_id,
    submittedBy: row.submitted_by,
    paymentStatus: row.payment_status,
    outstandingBal: parseFloat(row.outstanding_bal),
    qualifiesForSbb: row.qualifies_for_sbb,
    createdAt: DateTime.fromJSDate(row.created_at),
  };
}

// processed_at is NULL until every line item in the report has been processed,
// at which point it reflects the timestamp of the last item stamped.
const REPORT_SELECT = `
  SELECT mr.id, mr.guild_id, mr.month, mr.created_at,
         CASE
           WHEN COUNT(rli.id) > 0 AND COUNT(rli.id) = COUNT(rli.processed_at)
           THEN MAX(rli.processed_at)
           ELSE NULL
         END AS processed_at
  FROM monthly_reports mr
  LEFT JOIN report_line_items rli ON rli.report_id = mr.id`;

export async function getOrCreateReport(
  guildId: string,
  month: string,
): Promise<MonthlyReport> {
  await pool.query(
    `INSERT INTO monthly_reports (guild_id, month)
     VALUES ($1, $2)
     ON CONFLICT (guild_id, month) DO NOTHING`,
    [guildId, month],
  );

  const result = await pool.query<ReportRow>(
    `${REPORT_SELECT}
     WHERE mr.guild_id = $1 AND mr.month = $2
     GROUP BY mr.id, mr.guild_id, mr.month, mr.created_at`,
    [guildId, month],
  );

  return rowToReport(result.rows[0]);
}

export async function getReport(guildId: string, month: string): Promise<MonthlyReport | null> {
  const result = await pool.query<ReportRow>(
    `${REPORT_SELECT}
     WHERE mr.guild_id = $1 AND mr.month = $2
     GROUP BY mr.id, mr.guild_id, mr.month, mr.created_at`,
    [guildId, month],
  );

  return result.rows[0] ? rowToReport(result.rows[0]) : null;
}

export async function getReportById(id: number): Promise<MonthlyReport | null> {
  const result = await pool.query<ReportRow>(
    `${REPORT_SELECT}
     WHERE mr.id = $1
     GROUP BY mr.id, mr.guild_id, mr.month, mr.created_at`,
    [id],
  );

  return result.rows[0] ? rowToReport(result.rows[0]) : null;
}

export async function getAvailableMonths(guildId: string): Promise<string[]> {
  const result = await pool.query<{ month: string }>(
    'SELECT month FROM monthly_reports WHERE guild_id = $1 ORDER BY month DESC LIMIT 25',
    [guildId],
  );

  return result.rows.map(row => row.month);
}

export async function insertLineItem(
  reportId: number,
  tradelineId: number,
  submittedBy: string,
  paymentStatus: PaymentStatus,
  outstandingBal: number,
  qualifiesForSbb: boolean,
): Promise<ReportLineItem | null> {
  const result = await pool.query<LineItemRow>(
    `INSERT INTO report_line_items
       (report_id, tradeline_id, submitted_by, payment_status, outstanding_bal, qualifies_for_sbb)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (report_id, tradeline_id) DO NOTHING
     RETURNING *`,
    [reportId, tradelineId, submittedBy, paymentStatus, outstandingBal, qualifiesForSbb],
  );
  return result.rows[0] ? rowToLineItem(result.rows[0]) : null;
}

export async function getLineItemsByReport(reportId: number): Promise<ReportLineItem[]> {
  const result = await pool.query<LineItemRow>(
    `SELECT rli.id, rli.report_id, rli.tradeline_id, rli.submitted_by,
            rli.payment_status, rli.outstanding_bal, rli.qualifies_for_sbb, rli.created_at,
            t.citizen_id AS guarantor_id
     FROM report_line_items rli
     JOIN tradelines t ON t.id = rli.tradeline_id
     WHERE rli.report_id = $1
     ORDER BY rli.created_at`,
    [reportId],
  );

  return result.rows.map(rowToLineItem);
}

export async function hasActiveDebt(citizenId: string): Promise<boolean> {
  const result = await pool.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM report_line_items rli
       JOIN tradelines t ON t.id = rli.tradeline_id
       JOIN monthly_reports mr ON mr.id = rli.report_id
       JOIN guilds g ON g.id = mr.guild_id
       WHERE t.citizen_id = $1
         AND rli.processed_at IS NULL
         AND g.status = 'APPROVED'
     )`,
    [citizenId],
  );

  return result.rows[0].exists;
}
