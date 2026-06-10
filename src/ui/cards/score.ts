import { DateTime } from 'luxon';

import { CardBuilder, TOKENS } from '@/ui/CardBuilder.js';
import { scoreTierColor } from '@/utils/scoreTier.js';

export interface ScoreCheckCardOpts {
  username: string;
  ign: string | null;
  headUrl: string;
  score: number;
  tierLabel: string;
  statusLabel: string;
  inquiryCount: number;
  notificationsOn: boolean;
}

export async function buildScoreCheckCard(opts: ScoreCheckCardOpts): Promise<Buffer> {
  const WIDTH = TOKENS.SPACING.CARD_W;
  const ledgerCount = 5;
  const TOTAL_H =
    TOKENS.SPACING.BORDER_H +
    TOKENS.SPACING.HEADER_H +
    TOKENS.SPACING.IDENTITY_H +
    ledgerCount * TOKENS.SPACING.ROW_H +
    TOKENS.SPACING.LEDGER_PAD +
    TOKENS.SPACING.FOOTER_H;

  const card = new CardBuilder(WIDTH, TOTAL_H);
  await card.drawHeader('BANK OF AZALEA', 'Official Credit Record');
  await card.drawIdentity({ ign: opts.ign, username: opts.username, headUrl: opts.headUrl });

  card.drawLedger([
    { key: 'SCORE', value: `${opts.score} pts`, color: TOKENS.COLORS.VALUE_GOLD },
    { key: 'TIER', value: opts.tierLabel, color: scoreTierColor(opts.score) },
    { key: 'STATUS', value: opts.statusLabel, color: TOKENS.COLORS.HEADER_MUTED },
    {
      key: 'INQUIRIES',
      value: opts.inquiryCount > 0 ? `${opts.inquiryCount} active` : 'None',
      color: opts.inquiryCount > 0 ? TOKENS.COLORS.VALUE_AMBER : TOKENS.COLORS.VALUE_MUTED,
    },
    {
      key: 'NOTIFS',
      value: opts.notificationsOn ? 'On' : 'Off',
      color: opts.notificationsOn ? TOKENS.COLORS.VALUE_GREEN : TOKENS.COLORS.VALUE_MUTED,
    },
  ]);

  card.drawFooter();
  return card.toBuffer();
}

export interface ScoreHistoryCardOpts {
  displayName: string;
  headUrl: string;
  events: Array<{ date: string; reason: string; nominalDelta: number; effectiveDelta: number }>;
  page: number;
  totalPages: number;
  totalEvents: number;
  startIndex: number;
  endIndex: number;
}

export async function buildScoreHistoryCard(opts: ScoreHistoryCardOpts): Promise<Buffer> {
  const WIDTH = TOKENS.SPACING.CARD_W;
  const rowsCount = Math.max(1, opts.events.length);
  const TOTAL_H =
    TOKENS.SPACING.BORDER_H +
    TOKENS.SPACING.HEADER_H +
    TOKENS.SPACING.PROFILE_H +
    6 +
    TOKENS.SPACING.ROW_H +
    rowsCount * TOKENS.SPACING.TABLE_ROW_H +
    TOKENS.SPACING.TABLE_SPACER_H +
    TOKENS.SPACING.FOOTER_H;

  const card = new CardBuilder(WIDTH, TOTAL_H);
  await card.drawHeader('SCORE HISTORY', 'Event Log');
  await card.drawProfileRow({
    name: opts.displayName,
    headUrl: opts.headUrl,
    rightText: `Page ${opts.page} of ${opts.totalPages}`,
  });

  card.skip(6);

  card.drawTable({
    columns: [
      { header: 'DATE', x: 0 },
      { header: 'REASON', x: 140 },
      { header: 'DELTA', x: 0, align: 'right' },
    ],
    rows: opts.events.map(ev => [
      { text: ev.date, color: TOKENS.COLORS.HEADER_MUTED },
      { text: ev.reason },
      {
        text:
          (ev.nominalDelta >= 0 ? '+' : '') +
          ev.nominalDelta +
          (ev.nominalDelta !== ev.effectiveDelta ? ' (capped)' : ''),
        color: ev.nominalDelta >= 0 ? TOKENS.COLORS.VALUE_GREEN : TOKENS.COLORS.VALUE_RED,
        bold: true,
      },
    ]),
    emptyText: '(no events yet)',
  });

  card.drawFooter(`${opts.totalEvents} events · Showing ${opts.startIndex}-${opts.endIndex}`);
  return card.toBuffer();
}

export interface ScoreAdjustCardOpts {
  displayName: string;
  username: string;
  ign: string | null;
  headUrl: string;
  oldScore: number;
  newScore: number;
  delta: number;
  reason: string;
  clamped: boolean;
}

export async function buildScoreAdjustCard(opts: ScoreAdjustCardOpts): Promise<Buffer> {
  const WIDTH = TOKENS.SPACING.CARD_W;
  const rows = 3 + (opts.clamped ? 1 : 0);
  const TOTAL_H =
    TOKENS.SPACING.BORDER_H +
    TOKENS.SPACING.HEADER_H +
    TOKENS.SPACING.IDENTITY_H +
    rows * TOKENS.SPACING.ROW_H +
    TOKENS.SPACING.LEDGER_PAD +
    TOKENS.SPACING.FOOTER_H;

  const card = new CardBuilder(WIDTH, TOTAL_H);
  await card.drawHeader('SCORE ADJUSTED', 'Azalea Credit System');
  await card.drawIdentity({ ign: opts.ign, username: opts.username, headUrl: opts.headUrl });

  card.drawLedger([
    {
      key: 'SCORE',
      value: `${opts.oldScore} → ${opts.newScore} pts`,
      color: TOKENS.COLORS.VALUE_GOLD,
    },
    {
      key: 'DELTA',
      value: (opts.delta >= 0 ? '+' : '') + opts.delta,
      color: opts.delta >= 0 ? TOKENS.COLORS.VALUE_GREEN : TOKENS.COLORS.VALUE_RED,
    },
    ...(opts.clamped
      ? [{ key: 'STATUS', value: 'Clamped', color: TOKENS.COLORS.VALUE_AMBER }]
      : []),
    { key: 'REASON', value: opts.reason },
  ]);

  card.drawFooter();
  return card.toBuffer();
}

export interface ScoreInquiryCardOpts {
  username: string;
  ign: string | null;
  headUrl: string;
  oldScore: number;
  newScore: number;
  delta: number;
  inquiryCount: number;
  expiresAt: DateTime;
}

export async function buildScoreInquiryCard(opts: ScoreInquiryCardOpts): Promise<Buffer> {
  const WIDTH = TOKENS.SPACING.CARD_W;
  const rows = 4;
  const TOTAL_H =
    TOKENS.SPACING.BORDER_H +
    TOKENS.SPACING.HEADER_H +
    TOKENS.SPACING.IDENTITY_H +
    rows * TOKENS.SPACING.ROW_H +
    TOKENS.SPACING.LEDGER_PAD +
    TOKENS.SPACING.FOOTER_H;

  const card = new CardBuilder(WIDTH, TOTAL_H);
  await card.drawHeader('HARD INQUIRY RECORDED', 'Azalea Credit System');
  await card.drawIdentity({ ign: opts.ign, username: opts.username, headUrl: opts.headUrl });

  const expiresOn = opts.expiresAt.toISODate()!;

  card.drawLedger([
    {
      key: 'SCORE',
      value: `${opts.oldScore} → ${opts.newScore} pts`,
      color: TOKENS.COLORS.VALUE_RED,
    },
    {
      key: 'DELTA',
      value: `${opts.delta >= 0 ? '+' : ''}${opts.delta} pts`,
      color: TOKENS.COLORS.VALUE_RED,
    },
    {
      key: 'INQUIRIES',
      value: `${opts.inquiryCount} active`,
      color: opts.inquiryCount > 1 ? TOKENS.COLORS.VALUE_AMBER : TOKENS.COLORS.HEADER_MUTED,
    },
    { key: 'EXPIRES', value: expiresOn, color: TOKENS.COLORS.HEADER_MUTED },
  ]);

  card.drawFooter();
  return card.toBuffer();
}
