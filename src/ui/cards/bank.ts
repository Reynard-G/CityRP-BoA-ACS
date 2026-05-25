import { GuildStatus } from '@/types/index.js';
import { CardBuilder, TOKENS } from '@/ui/CardBuilder.js';

export interface BankInfoCardOpts {
  bankName: string;
  guildId: string;
  status: GuildStatus;
  approvedAt?: string;
}

export async function buildBankInfoCard(opts: BankInfoCardOpts): Promise<Buffer> {
  const WIDTH = TOKENS.SPACING.CARD_W;
  const rows = 3 + (opts.status === GuildStatus.APPROVED && opts.approvedAt ? 1 : 0);
  const TOTAL_H =
    TOKENS.SPACING.BORDER_H +
    TOKENS.SPACING.HEADER_H +
    TOKENS.SPACING.LEDGER_PAD +
    rows * TOKENS.SPACING.ROW_H +
    TOKENS.SPACING.LEDGER_PAD +
    TOKENS.SPACING.FOOTER_H;

  const card = new CardBuilder(WIDTH, TOTAL_H);
  await card.drawHeader('BANK REGISTRATION', 'Bank of Azalea');

  card.skip(TOKENS.SPACING.LEDGER_PAD);
  card.drawLedger([
    { key: 'BANK', value: opts.bankName },
    { key: 'GUILD', value: opts.guildId, color: TOKENS.COLORS.HEADER_MUTED },
    {
      key: 'STATUS',
      value:
        opts.status === GuildStatus.APPROVED
          ? 'Approved'
          : opts.status === GuildStatus.PENDING
            ? 'Pending'
            : 'Rejected',
      color:
        opts.status === GuildStatus.APPROVED
          ? TOKENS.COLORS.VALUE_GREEN
          : opts.status === GuildStatus.PENDING
            ? TOKENS.COLORS.VALUE_AMBER
            : TOKENS.COLORS.VALUE_RED,
    },
    ...(opts.status === GuildStatus.APPROVED && opts.approvedAt
      ? [{ key: 'SINCE', value: opts.approvedAt }]
      : []),
  ]);

  card.drawFooter();
  return card.toBuffer();
}

export interface BankRegistrationCardOpts {
  guildName: string;
  guildId: string;
  bankName: string;
  staffRoleName: string;
  staffRoleId: string;
  requestedBy: string;
}

export async function buildBankRegistrationCard(opts: BankRegistrationCardOpts): Promise<Buffer> {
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
  await card.drawHeader('BANK REGISTRATION REQUEST', 'Bank of Azalea');

  card.skip(TOKENS.SPACING.LEDGER_PAD);
  card.drawLedger([
    { key: 'SERVER', value: opts.guildName },
    { key: 'GUILD ID', value: opts.guildId, color: TOKENS.COLORS.HEADER_MUTED },
    { key: 'BANK NAME', value: opts.bankName, color: TOKENS.COLORS.VALUE_GOLD },
    { key: 'STAFF ROLE', value: opts.staffRoleName },
    { key: 'REQUESTED BY', value: opts.requestedBy, color: TOKENS.COLORS.HEADER_MUTED },
  ]);

  card.drawFooter();
  return card.toBuffer();
}

export interface BankStatusChangeCardOpts {
  guildLabel: string;
  status: GuildStatus.APPROVED | GuildStatus.REJECTED;
  processedBy: string;
}

export async function buildBankStatusChangeCard(opts: BankStatusChangeCardOpts): Promise<Buffer> {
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
  await card.drawHeader('REGISTRATION STATUS UPDATED', 'Bank of Azalea');

  card.skip(TOKENS.SPACING.LEDGER_PAD);
  card.drawLedger([
    { key: 'GUILD', value: opts.guildLabel, color: TOKENS.COLORS.HEADER_MUTED },
    {
      key: 'STATUS',
      value: opts.status === GuildStatus.APPROVED ? 'Approved' : 'Rejected',
      color:
        opts.status === GuildStatus.APPROVED ? TOKENS.COLORS.VALUE_GREEN : TOKENS.COLORS.VALUE_RED,
    },
    { key: 'BY GOVERNOR', value: opts.processedBy },
  ]);

  card.drawFooter();
  return card.toBuffer();
}
