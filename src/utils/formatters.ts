import { PaymentStatus } from '@/types/index.js';

export function formatPaymentStatus(status: PaymentStatus | string): string {
  switch (status) {
    case PaymentStatus.ON_TIME: return 'On Time';
    case PaymentStatus.LATE: return 'Late';
    case PaymentStatus.DEFAULT: return 'Default';
    default: return status;
  }
}

/**
 * Formats a dollar amount with thousands separators and up to `precision` decimal places.
 * Trailing zeros in the fractional part are stripped (e.g. 12500.00 -> $12,500, 1250.50 -> $1,250.50).
 */
export function formatMoney(
  amount: number,
  { precision = 2, thousands = ',', decimal = '.' }: { precision?: number; thousands?: string; decimal?: string } = {},
): string {
  const fixed = amount.toFixed(precision);
  const [intPart, fracPart] = fixed.split('.');
  // Inserts `thousands` before every group of 3 digits preceded by at least one digit.
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, thousands);
  const trimmedFrac = fracPart?.replace(/\.?0+$/, '') ?? '';
  return trimmedFrac.length > 0
    ? `$${formattedInt}${decimal}${trimmedFrac}`
    : `$${formattedInt}`;
}
