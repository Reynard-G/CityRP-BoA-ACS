import { CardBuilder, TOKENS } from '@/ui/CardBuilder.js';

export interface CitizenAccountCardOpts {
  title: string;
  displayName: string;
  username: string;
  ign: string;
  uuid: string;
  uuidChanged?: boolean;
  headUrl: string;
}

export async function buildCitizenAccountCard(opts: CitizenAccountCardOpts): Promise<Buffer> {
  const WIDTH = TOKENS.SPACING.CARD_W;
  const rows = 3 + (opts.uuidChanged ? 1 : 0);
  const TOTAL_H =
    TOKENS.SPACING.BORDER_H +
    TOKENS.SPACING.HEADER_H +
    TOKENS.SPACING.IDENTITY_H +
    rows * TOKENS.SPACING.ROW_H +
    TOKENS.SPACING.LEDGER_PAD +
    TOKENS.SPACING.FOOTER_H;

  const card = new CardBuilder(WIDTH, TOTAL_H);
  await card.drawHeader(opts.title, 'Azalea Credit System');
  await card.drawIdentity({ ign: opts.ign, username: opts.username, headUrl: opts.headUrl });

  const ledger: Array<{ key: string; value: string; color?: string }> = [
    { key: 'IGN', value: opts.ign },
    { key: 'UUID', value: opts.uuid, color: TOKENS.COLORS.VALUE_GOLD },
    { key: 'DISCORD', value: `@${opts.username}` },
  ];
  if (opts.uuidChanged)
    ledger.push({ key: 'CHANGE', value: 'New UUID', color: TOKENS.COLORS.VALUE_AMBER });

  card.drawLedger(ledger);
  card.drawFooter();
  return card.toBuffer();
}

export interface CitizenUnlinkCardOpts {
  username: string;
  targetId: string;
  unlinkedBy: string;
}

export async function buildCitizenUnlinkCard(opts: CitizenUnlinkCardOpts): Promise<Buffer> {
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
  await card.drawHeader('MINECRAFT UNLINKED', 'Azalea Credit System');

  card.skip(TOKENS.SPACING.LEDGER_PAD);
  card.drawLedger([
    { key: 'USER', value: `@${opts.username}` },
    { key: 'DISCORD ID', value: opts.targetId, color: TOKENS.COLORS.HEADER_MUTED },
    { key: 'UNLINKED BY', value: `@${opts.unlinkedBy}` },
  ]);

  card.drawFooter();
  return card.toBuffer();
}

export interface CitizenConfirmCardOpts {
  title: string;
  ign: string;
  username: string;
  uuid: string;
  bodyUrl: string;
  uuidChanged?: boolean;
}

export async function buildCitizenConfirmCard(opts: CitizenConfirmCardOpts): Promise<Buffer> {
  const WIDTH = TOKENS.SPACING.CARD_W;
  const rows = 3 + (opts.uuidChanged ? 1 : 0);
  const TOTAL_H =
    TOKENS.SPACING.BORDER_H +
    TOKENS.SPACING.HEADER_H +
    TOKENS.SPACING.LEDGER_PAD +
    TOKENS.SPACING.BODY_H +
    TOKENS.SPACING.LEDGER_PAD +
    rows * TOKENS.SPACING.ROW_H +
    TOKENS.SPACING.LEDGER_PAD +
    TOKENS.SPACING.FOOTER_H;

  const card = new CardBuilder(WIDTH, TOTAL_H);
  await card.drawHeader(opts.title, 'Azalea Credit System');

  card.skip(TOKENS.SPACING.LEDGER_PAD);
  await card.drawBody(opts.bodyUrl, TOKENS.SPACING.BODY_H);
  card.skip(TOKENS.SPACING.LEDGER_PAD);

  const ledger: Array<{ key: string; value: string; color?: string }> = [
    { key: 'IGN', value: opts.ign },
    { key: 'UUID', value: opts.uuid, color: TOKENS.COLORS.VALUE_GOLD },
    { key: 'DISCORD', value: `@${opts.username}` },
  ];
  if (opts.uuidChanged)
    ledger.push({ key: 'CHANGE', value: 'New UUID', color: TOKENS.COLORS.VALUE_AMBER });

  card.drawLedger(ledger);
  card.drawFooter();
  return card.toBuffer();
}
