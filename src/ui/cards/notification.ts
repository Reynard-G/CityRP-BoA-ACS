import { CardBuilder, TOKENS } from '@/ui/CardBuilder.js';
import { scoreTierColor } from '@/utils/scoreTier.js';

export interface ScoreUpdateCardOpts {
  delta: number;
  newScore: number;
  tierLabel: string;
}

export async function buildScoreUpdateCard(opts: ScoreUpdateCardOpts): Promise<Buffer> {
  const WIDTH = TOKENS.SPACING.CARD_W;
  const rows = 3;
  const TOTAL_H =
    TOKENS.SPACING.BORDER_H +
    TOKENS.SPACING.HEADER_H +
    TOKENS.SPACING.LEDGER_PAD +
    rows * TOKENS.SPACING.ROW_H +
    TOKENS.SPACING.LEDGER_PAD +
    TOKENS.SPACING.FOOTER_H;

  const card = new CardBuilder(WIDTH, TOTAL_H);
  await card.drawHeader('SCORE UPDATE', 'Azalea Credit System');

  card.skip(TOKENS.SPACING.LEDGER_PAD);
  card.drawLedger([
    {
      key: 'CHANGE',
      value: (opts.delta >= 0 ? '+' : '') + opts.delta + ' pts',
      color: opts.delta >= 0 ? TOKENS.COLORS.VALUE_GREEN : TOKENS.COLORS.VALUE_RED,
    },
    {
      key: 'SCORE',
      value: `${opts.newScore} pts`,
      color: TOKENS.COLORS.VALUE_GOLD,
    },
    {
      key: 'TIER',
      value: opts.tierLabel,
      color: scoreTierColor(opts.newScore),
    },
  ]);

  card.drawFooter();
  return card.toBuffer();
}
