import { CardBuilder, TOKENS } from '@/ui/CardBuilder.js';
import { formatMoney, formatPaymentStatus } from '@/utils/formatters.js';

export interface ReportViewCardOpts {
  month: string;
  guildName: string;
  statusLabel: string;
  isProcessed: boolean;
  lineItems: Array<{
    guarantorName: string;
    paymentStatus: string;
    outstandingBal: number;
    qualifiesForSbb: boolean;
  }>;
}

export async function buildReportViewCard(opts: ReportViewCardOpts): Promise<Buffer> {
  const WIDTH = TOKENS.SPACING.CARD_W;
  const itemCount = Math.max(1, opts.lineItems.length);
  const TOTAL_H =
    TOKENS.SPACING.BORDER_H +
    TOKENS.SPACING.HEADER_H +
    TOKENS.SPACING.LEDGER_PAD +
    2 * TOKENS.SPACING.ROW_H +
    TOKENS.SPACING.LEDGER_PAD +
    TOKENS.SPACING.TABLE_HEADER_H +
    itemCount * TOKENS.SPACING.TABLE_ROW_H +
    TOKENS.SPACING.TABLE_SPACER_H +
    TOKENS.SPACING.FOOTER_H;

  const card = new CardBuilder(WIDTH, TOTAL_H);
  await card.drawHeader(`${opts.month} MONTHLY REPORT`, 'Bank of Azalea Reporting System');

  card.skip(TOKENS.SPACING.LEDGER_PAD);
  card.drawLedger([
    { key: 'BANK', value: opts.guildName },
    {
      key: 'STATUS',
      value: opts.statusLabel,
      color: opts.isProcessed ? TOKENS.COLORS.VALUE_GREEN : TOKENS.COLORS.VALUE_AMBER,
    },
  ]);

  const colWidth = WIDTH / 4;
  card.skip(TOKENS.SPACING.LEDGER_PAD);
  card.drawTable({
    columns: [
      { header: 'BORROWER', x: 0 },
      { header: 'STATUS', x: colWidth },
      { header: 'BALANCE', x: colWidth * 2 },
      { header: 'SBB', x: 0, align: 'right' },
    ],
    rows: opts.lineItems.map(i => [
      { text: i.guarantorName, color: TOKENS.COLORS.HEADER_MUTED },
      {
        text: formatPaymentStatus(i.paymentStatus),
        color:
          i.paymentStatus === 'ON_TIME'
            ? TOKENS.COLORS.VALUE_GREEN
            : i.paymentStatus === 'LATE'
              ? TOKENS.COLORS.VALUE_AMBER
              : TOKENS.COLORS.VALUE_RED,
      },
      { text: formatMoney(i.outstandingBal) },
      {
        text: i.qualifiesForSbb ? 'Yes' : 'No',
        color: i.qualifiesForSbb ? TOKENS.COLORS.VALUE_GREEN : TOKENS.COLORS.VALUE_MUTED,
      },
    ]),
  });

  card.drawFooter(`${opts.lineItems.length} LINE ITEM(S) · UPDATED DAILY AT 00:00 UTC`);
  return card.toBuffer();
}

export interface ReportSubmissionCardOpts {
  borrowerName: string;
  paymentStatus: string;
  outstandingBal: number;
  qualifiesSbb: boolean;
  month: string;
  submittedBy: string;
}

export async function buildReportSubmissionCard(opts: ReportSubmissionCardOpts): Promise<Buffer> {
  const WIDTH = TOKENS.SPACING.CARD_W;
  const rows = 5;
  const TOTAL_H =
    TOKENS.SPACING.BORDER_H +
    TOKENS.SPACING.HEADER_H +
    TOKENS.SPACING.LEDGER_PAD +
    rows * TOKENS.SPACING.ROW_H +
    TOKENS.SPACING.LEDGER_PAD +
    TOKENS.SPACING.FOOTER_H;

  const card = new CardBuilder(WIDTH, TOTAL_H);
  await card.drawHeader('REPORT LINE SUBMITTED', 'Bank of Azalea Reporting System');

  card.skip(TOKENS.SPACING.LEDGER_PAD);
  card.drawLedger([
    { key: 'BORROWER', value: opts.borrowerName },
    {
      key: 'STATUS',
      value: formatPaymentStatus(opts.paymentStatus),
      color:
        opts.paymentStatus === 'ON_TIME'
          ? TOKENS.COLORS.VALUE_GREEN
          : opts.paymentStatus === 'LATE'
            ? TOKENS.COLORS.VALUE_AMBER
            : TOKENS.COLORS.VALUE_RED,
    },
    { key: 'BALANCE', value: formatMoney(opts.outstandingBal) },
    {
      key: 'SBB',
      value: opts.qualifiesSbb ? 'Qualified' : 'Not Qualified',
      color: opts.qualifiesSbb ? TOKENS.COLORS.VALUE_GREEN : TOKENS.COLORS.VALUE_MUTED,
    },
    { key: 'MONTH', value: opts.month, color: TOKENS.COLORS.VALUE_GOLD },
  ]);

  card.drawFooter(`SUBMITTED BY ${opts.submittedBy}`);
  return card.toBuffer();
}
