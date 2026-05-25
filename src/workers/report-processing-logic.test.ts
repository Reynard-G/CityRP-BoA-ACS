import { beforeEach, describe, expect, it } from 'vitest';

import { DebtTier, PaymentStatus } from '@/types/index.js';
import { applyTierCap, calculateDelta, resolveBalance } from './report-processing-logic.js';
import type { ProcessedItem } from './report-processing-logic.js';

// --- Fixtures ----------------------------------------------------------------

let _id = 0;
function makeItem(overrides: Partial<ProcessedItem> & Pick<ProcessedItem, 'citizenId' | 'tier' | 'effectiveBal'>): ProcessedItem {
  return {
    id: ++_id,
    reportId: 1,
    paymentStatus: PaymentStatus.ON_TIME,
    qualifiesForSbb: false,
    notifyOnScoreChange: false,
    ...overrides,
  };
}

beforeEach(() => {
  _id = 0;
});

// --- resolveBalance ----------------------------------------------------------

describe('resolveBalance', () => {
  it('returns outstanding balance when greater than zero', () => {
    expect(resolveBalance(5000, null, 10000)).toBe(5000);
  });

  it('returns prior balance when outstanding is zero and prior exists', () => {
    expect(resolveBalance(0, 3000, 10000)).toBe(3000);
  });

  it('falls back to original balance when outstanding is zero and no prior exists', () => {
    expect(resolveBalance(0, null, 10000)).toBe(10000);
  });
});

// --- calculateDelta ----------------------------------------------------------

describe('calculateDelta', () => {
  describe('ON_TIME without SBB', () => {
    it('MICRO: +10', () => expect(calculateDelta(PaymentStatus.ON_TIME, DebtTier.MICRO, false)).toBe(10));
    it('STANDARD: +20', () => expect(calculateDelta(PaymentStatus.ON_TIME, DebtTier.STANDARD, false)).toBe(20));
    it('MAJOR: +30', () => expect(calculateDelta(PaymentStatus.ON_TIME, DebtTier.MAJOR, false)).toBe(30));
  });

  describe('ON_TIME with SBB', () => {
    it('MICRO: +10 base + 5 SBB = +15', () => expect(calculateDelta(PaymentStatus.ON_TIME, DebtTier.MICRO, true)).toBe(15));
    it('STANDARD: +20 base + 10 SBB = +30', () => expect(calculateDelta(PaymentStatus.ON_TIME, DebtTier.STANDARD, true)).toBe(30));
    it('MAJOR: +30 base + 15 SBB = +45', () => expect(calculateDelta(PaymentStatus.ON_TIME, DebtTier.MAJOR, true)).toBe(45));
  });

  describe('LATE (SBB ignored)', () => {
    it('MICRO: -10', () => expect(calculateDelta(PaymentStatus.LATE, DebtTier.MICRO, false)).toBe(-10));
    it('STANDARD: -30', () => expect(calculateDelta(PaymentStatus.LATE, DebtTier.STANDARD, false)).toBe(-30));
    it('MAJOR: -50', () => expect(calculateDelta(PaymentStatus.LATE, DebtTier.MAJOR, false)).toBe(-50));
    it('qualifies_for_sbb is ignored on LATE', () => expect(calculateDelta(PaymentStatus.LATE, DebtTier.MAJOR, true)).toBe(-50));
  });

  describe('DEFAULT (SBB ignored)', () => {
    it('MICRO: -50', () => expect(calculateDelta(PaymentStatus.DEFAULT, DebtTier.MICRO, false)).toBe(-50));
    it('STANDARD: -100', () => expect(calculateDelta(PaymentStatus.DEFAULT, DebtTier.STANDARD, false)).toBe(-100));
    it('MAJOR: -200', () => expect(calculateDelta(PaymentStatus.DEFAULT, DebtTier.MAJOR, false)).toBe(-200));
    it('qualifies_for_sbb is ignored on DEFAULT', () => expect(calculateDelta(PaymentStatus.DEFAULT, DebtTier.MAJOR, true)).toBe(-200));
  });
});

// --- applyTierCap ------------------------------------------------------------

describe('applyTierCap', () => {
  it('returns empty array for empty input', () => {
    expect(applyTierCap([])).toHaveLength(0);
  });

  it('passes a single item through unchanged', () => {
    const items = [makeItem({ citizenId: 'c1', tier: DebtTier.MICRO, effectiveBal: 1000 })];
    expect(applyTierCap(items)).toHaveLength(1);
  });

  it('keeps one MAJOR and one non-MAJOR per citizen', () => {
    const items = [
      makeItem({ id: 1, citizenId: 'c1', tier: DebtTier.MAJOR, effectiveBal: 30000 }),
      makeItem({ id: 2, citizenId: 'c1', tier: DebtTier.STANDARD, effectiveBal: 10000 }),
      makeItem({ id: 3, citizenId: 'c1', tier: DebtTier.MICRO, effectiveBal: 1000 }),
    ];
    const result = applyTierCap(items);
    expect(result).toHaveLength(2);
    const ids = result.map(i => i.id);
    expect(ids).toContain(1); // MAJOR kept
    expect(ids).toContain(2); // STANDARD beats MICRO for non-MAJOR slot
    expect(ids).not.toContain(3);
  });

  it('when two MAJOR items exist, keeps the higher-balance one', () => {
    const items = [
      makeItem({ id: 1, citizenId: 'c1', tier: DebtTier.MAJOR, effectiveBal: 30000 }),
      makeItem({ id: 2, citizenId: 'c1', tier: DebtTier.MAJOR, effectiveBal: 50000 }),
    ];
    const result = applyTierCap(items);
    expect(result).toHaveLength(1);
    expect(result[0]!.id).toBe(2);
  });

  it('when two MICRO items exist, keeps the higher-balance one', () => {
    const items = [
      makeItem({ id: 1, citizenId: 'c1', tier: DebtTier.MICRO, effectiveBal: 1000 }),
      makeItem({ id: 2, citizenId: 'c1', tier: DebtTier.MICRO, effectiveBal: 4000 }),
    ];
    const result = applyTierCap(items);
    expect(result).toHaveLength(1);
    expect(result[0]!.id).toBe(2);
  });

  it('citizen with only a MAJOR item: only MAJOR kept, no phantom non-MAJOR', () => {
    const items = [makeItem({ id: 1, citizenId: 'c1', tier: DebtTier.MAJOR, effectiveBal: 30000 })];
    expect(applyTierCap(items)).toHaveLength(1);
  });

  it('applies the cap independently per citizen', () => {
    const items = [
      makeItem({ id: 1, citizenId: 'c1', tier: DebtTier.MAJOR, effectiveBal: 30000 }),
      makeItem({ id: 2, citizenId: 'c1', tier: DebtTier.MAJOR, effectiveBal: 50000 }), // capped for c1
      makeItem({ id: 3, citizenId: 'c2', tier: DebtTier.STANDARD, effectiveBal: 10000 }),
      makeItem({ id: 4, citizenId: 'c2', tier: DebtTier.MICRO, effectiveBal: 500 }), // capped for c2
    ];
    const result = applyTierCap(items);
    expect(result).toHaveLength(2);
    const ids = result.map(i => i.id);
    expect(ids).toContain(2); // higher MAJOR for c1
    expect(ids).toContain(3); // higher non-MAJOR for c2
  });

  it('STANDARD beats MICRO for the non-MAJOR slot even if MICRO has higher balance', () => {
    const items = [
      makeItem({ id: 1, citizenId: 'c1', tier: DebtTier.STANDARD, effectiveBal: 8000 }),
      makeItem({ id: 2, citizenId: 'c1', tier: DebtTier.MICRO, effectiveBal: 9000 }),
    ];
    const result = applyTierCap(items);
    expect(result).toHaveLength(1);
    expect(result[0]!.id).toBe(1); // STANDARD wins, not the higher-balance MICRO
  });
});
