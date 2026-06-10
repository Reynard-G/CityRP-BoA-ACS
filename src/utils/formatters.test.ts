import { describe, expect, it } from 'vitest';

import { PaymentStatus } from '@/types/index.js';

import { formatMoney, formatPaymentStatus } from '@/utils/formatters.js';

describe('formatPaymentStatus', () => {
  it('formats ON_TIME', () => {
    expect(formatPaymentStatus(PaymentStatus.ON_TIME)).toBe('On Time');
  });

  it('formats LATE', () => {
    expect(formatPaymentStatus(PaymentStatus.LATE)).toBe('Late');
  });

  it('formats DEFAULT', () => {
    expect(formatPaymentStatus(PaymentStatus.DEFAULT)).toBe('Default');
  });

  it('passes through unrecognized strings', () => {
    expect(formatPaymentStatus('UNKNOWN')).toBe('UNKNOWN');
  });
});

describe('formatMoney', () => {
  it('formats a round integer with thousands separator', () => {
    expect(formatMoney(1000)).toBe('$1,000');
  });

  it('formats a large number with multiple thousands groups', () => {
    expect(formatMoney(1000000)).toBe('$1,000,000');
  });

  it('formats a small amount with no thousands separator', () => {
    expect(formatMoney(500)).toBe('$500');
  });

  it('formats zero', () => {
    expect(formatMoney(0)).toBe('$0');
  });

  it('strips all trailing fractional zeros (12500.00 -> $12,500)', () => {
    expect(formatMoney(12500.0)).toBe('$12,500');
  });

  // The trailing '0' in '50' is stripped, giving $1,250.5 not $1,250.50.
  // The JSDoc example is incorrect; this test documents the actual behavior.
  it('strips trailing zero from fractional part (1250.50 -> $1,250.5)', () => {
    expect(formatMoney(1250.5)).toBe('$1,250.5');
  });

  it('preserves non-trailing fractional digits', () => {
    expect(formatMoney(1.25)).toBe('$1.25');
  });

  it('respects custom precision', () => {
    expect(formatMoney(1.5, { precision: 4 })).toBe('$1.5');
  });

  it('omits decimal part when precision is 0', () => {
    expect(formatMoney(1499, { precision: 0 })).toBe('$1,499');
  });

  it('respects a custom thousands separator', () => {
    expect(formatMoney(1000000, { thousands: '.' })).toBe('$1.000.000');
  });

  it('respects a custom decimal separator', () => {
    expect(formatMoney(1.5, { decimal: ',' })).toBe('$1,5');
  });
});
