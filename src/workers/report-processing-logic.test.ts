import { beforeEach, describe, expect, it } from 'vitest';

import { DebtTier, PaymentStatus } from '@/types/index.js';
import { ACTIVE_PARTICIPANT_REASON, applyTierCap, calculateDelta, deriveTier, planMonth, resolveBalance, selectActiveParticipants } from './report-processing-logic.js';
import type { ActiveParticipantInput, DebtTierThreshold, PlanItem, ProcessedItem } from './report-processing-logic.js';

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

// --- deriveTier --------------------------------------------------------------

const THRESHOLDS: DebtTierThreshold[] = [
  { tierName: DebtTier.MICRO, minBal: 1, maxBal: 5000 },
  { tierName: DebtTier.STANDARD, minBal: 5001, maxBal: 24999 },
  { tierName: DebtTier.MAJOR, minBal: 25000, maxBal: null },
];

describe('deriveTier', () => {
  it('MICRO at the floor', () => expect(deriveTier(1, THRESHOLDS)).toBe(DebtTier.MICRO));
  it('MICRO mid-range', () => expect(deriveTier(2500, THRESHOLDS)).toBe(DebtTier.MICRO));
  it('STANDARD lower bound', () => expect(deriveTier(5001, THRESHOLDS)).toBe(DebtTier.STANDARD));
  it('MAJOR lower bound', () => expect(deriveTier(25000, THRESHOLDS)).toBe(DebtTier.MAJOR));
  it('5000.50 falls to MICRO (lower-bound wins)', () => expect(deriveTier(5000.50, THRESHOLDS)).toBe(DebtTier.MICRO));
  it('24999.50 falls to STANDARD', () => expect(deriveTier(24999.50, THRESHOLDS)).toBe(DebtTier.STANDARD));
  it('0.50 is un-tierable (null)', () => expect(deriveTier(0.50, THRESHOLDS)).toBeNull());
  it('0 is un-tierable (null)', () => expect(deriveTier(0, THRESHOLDS)).toBeNull());
  it('negative is un-tierable (null)', () => expect(deriveTier(-100, THRESHOLDS)).toBeNull());
  it('empty thresholds is a config error (throws)', () => expect(() => deriveTier(2500, [])).toThrow());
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

// --- selectActiveParticipants ------------------------------------------------

describe('selectActiveParticipants', () => {
  function apItem(overrides: Partial<ActiveParticipantInput> & Pick<ActiveParticipantInput, 'citizenId' | 'outstandingBal'>): ActiveParticipantInput {
    return { reportId: 1, notify: false, ...overrides };
  }

  it('returns empty for no input', () => {
    expect(selectActiveParticipants([])).toHaveLength(0);
  });

  it('awards a citizen with a positive outstanding balance', () => {
    const result = selectActiveParticipants([apItem({ citizenId: 'c1', outstandingBal: 3000 })]);
    expect(result).toEqual([{ citizenId: 'c1', reportId: 1, notify: false }]);
  });

  it('does not award a citizen whose only loan is fully repaid ($0)', () => {
    expect(selectActiveParticipants([apItem({ citizenId: 'c1', outstandingBal: 0 })])).toHaveLength(0);
  });

  it('awards a citizen once even when they have multiple positive-balance loans', () => {
    const result = selectActiveParticipants([
      apItem({ citizenId: 'c1', outstandingBal: 5000, reportId: 10 }),
      apItem({ citizenId: 'c1', outstandingBal: 2000, reportId: 11 }),
    ]);
    expect(result).toHaveLength(1);
    expect(result[0]!.reportId).toBe(10); // attributed to the first qualifying item
  });

  it('awards when a citizen has a mix of $0 and positive-balance loans', () => {
    const result = selectActiveParticipants([
      apItem({ citizenId: 'c1', outstandingBal: 0, reportId: 10 }),
      apItem({ citizenId: 'c1', outstandingBal: 4000, reportId: 11 }),
    ]);
    expect(result).toHaveLength(1);
    expect(result[0]!.reportId).toBe(11); // skips the $0 item, attributes to the positive one
  });

  it('applies independently per citizen and propagates notify', () => {
    const result = selectActiveParticipants([
      apItem({ citizenId: 'c1', outstandingBal: 1000, notify: true }),
      apItem({ citizenId: 'c2', outstandingBal: 0 }),
      apItem({ citizenId: 'c3', outstandingBal: 9000, notify: false }),
    ]);
    expect(result.map(r => r.citizenId)).toEqual(['c1', 'c3']);
    expect(result.find(r => r.citizenId === 'c1')!.notify).toBe(true);
  });
});

// --- planMonth ---------------------------------------------------------------

let _pid = 0;
function makePlanItem(
  overrides: Partial<PlanItem> & Pick<PlanItem, 'citizenId' | 'outstandingBal'>,
): PlanItem {
  return {
    id: ++_pid,
    reportId: 1,
    tradelineId: 1,
    paymentStatus: PaymentStatus.ON_TIME,
    originalBal: 0,
    qualifiesForSbb: false,
    notify: false,
    ...overrides,
  };
}

describe('planMonth', () => {
  beforeEach(() => { _pid = 0; });

  it('emits a loan delta then an AP delta for an on-time borrower with active debt', () => {
    const plan = planMonth(
      [makePlanItem({ citizenId: 'c1', outstandingBal: 2500, tradelineId: 10 })],
      THRESHOLDS,
      new Map(),
    );
    expect(plan.flagged).toHaveLength(0);
    expect(plan.deltas).toEqual([
      { citizenId: 'c1', nominalDelta: 10, reason: 'On Time payment (MICRO debt)', reportId: 1, notify: false },
      { citizenId: 'c1', nominalDelta: 5, reason: ACTIVE_PARTICIPANT_REASON, reportId: 1, notify: false },
    ]);
    expect(plan.scoredLabels).toEqual([{ payment_status: PaymentStatus.ON_TIME, tier: DebtTier.MICRO }]);
  });

  it('flags an un-tierable balance and scores nothing for it', () => {
    const plan = planMonth(
      [makePlanItem({ id: 7, citizenId: 'c1', outstandingBal: 0.5, tradelineId: 10 })],
      THRESHOLDS,
      new Map(),
    );
    expect(plan.deltas).toHaveLength(0);
    expect(plan.flagged).toEqual([{ lineItemId: 7, citizenId: 'c1', reportId: 1, reason: 'Un-tierable balance: 0.5' }]);
  });

  it('substitutes the prior balance for a zero-balance item before tiering', () => {
    const plan = planMonth(
      [makePlanItem({ citizenId: 'c1', outstandingBal: 0, originalBal: 8000, tradelineId: 10 })],
      THRESHOLDS,
      new Map([[10, 3000]]), // prior non-zero -> MICRO, not STANDARD-from-original
    );
    expect(plan.scoredLabels).toEqual([{ payment_status: PaymentStatus.ON_TIME, tier: DebtTier.MICRO }]);
    expect(plan.deltas.some(d => d.reason === ACTIVE_PARTICIPANT_REASON)).toBe(false); // zero balance -> not AP
  });

  it('attributes AP deterministically regardless of input order', () => {
    const items = [
      makePlanItem({ id: 30, citizenId: 'c1', outstandingBal: 5000, reportId: 30, tradelineId: 1 }),
      makePlanItem({ id: 10, citizenId: 'c1', outstandingBal: 2000, reportId: 10, tradelineId: 2 }),
    ];
    const plan = planMonth(items, THRESHOLDS, new Map());
    const ap = plan.deltas.find(d => d.reason === ACTIVE_PARTICIPANT_REASON);
    expect(ap?.reportId).toBe(10); // lowest id wins, not input order
  });

  it('still applies the tier cap (1 MAJOR + 1 non-MAJOR per citizen)', () => {
    const items = [
      makePlanItem({ citizenId: 'c1', outstandingBal: 50000, tradelineId: 1 }), // MAJOR
      makePlanItem({ citizenId: 'c1', outstandingBal: 10000, tradelineId: 2 }), // STANDARD
      makePlanItem({ citizenId: 'c1', outstandingBal: 2000, tradelineId: 3 }),  // MICRO (capped out)
    ];
    const plan = planMonth(items, THRESHOLDS, new Map());
    expect(plan.scoredLabels).toHaveLength(2); // MAJOR + STANDARD
  });
});
