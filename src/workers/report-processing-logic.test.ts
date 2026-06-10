import { beforeEach, describe, expect, it } from 'vitest';

import { DebtTier, PaymentStatus, ScoreEventType } from '@/types/index.js';

import {
  ACTIVE_PARTICIPANT_REASON,
  calculateDelta,
  deriveTier,
  planScoring,
  resolveBalance,
  selectActiveParticipants,
} from '@/workers/report-processing-logic.js';
import type {
  ActiveParticipantInput,
  DebtTierThreshold,
  PlanItem,
} from '@/workers/report-processing-logic.js';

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
  it('5000.50 falls to MICRO (lower-bound wins)', () =>
    expect(deriveTier(5000.5, THRESHOLDS)).toBe(DebtTier.MICRO));
  it('24999.50 falls to STANDARD', () =>
    expect(deriveTier(24999.5, THRESHOLDS)).toBe(DebtTier.STANDARD));
  it('0.50 is un-tierable (null)', () => expect(deriveTier(0.5, THRESHOLDS)).toBeNull());
  it('0 is un-tierable (null)', () => expect(deriveTier(0, THRESHOLDS)).toBeNull());
  it('negative is un-tierable (null)', () => expect(deriveTier(-100, THRESHOLDS)).toBeNull());
  it('empty thresholds is a config error (throws)', () =>
    expect(() => deriveTier(2500, [])).toThrow());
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
    it('MICRO: +10', () =>
      expect(calculateDelta(PaymentStatus.ON_TIME, DebtTier.MICRO, false)).toBe(10));
    it('STANDARD: +20', () =>
      expect(calculateDelta(PaymentStatus.ON_TIME, DebtTier.STANDARD, false)).toBe(20));
    it('MAJOR: +30', () =>
      expect(calculateDelta(PaymentStatus.ON_TIME, DebtTier.MAJOR, false)).toBe(30));
  });

  describe('ON_TIME with SBB', () => {
    it('MICRO: +10 base + 5 SBB = +15', () =>
      expect(calculateDelta(PaymentStatus.ON_TIME, DebtTier.MICRO, true)).toBe(15));
    it('STANDARD: +20 base + 10 SBB = +30', () =>
      expect(calculateDelta(PaymentStatus.ON_TIME, DebtTier.STANDARD, true)).toBe(30));
    it('MAJOR: +30 base + 15 SBB = +45', () =>
      expect(calculateDelta(PaymentStatus.ON_TIME, DebtTier.MAJOR, true)).toBe(45));
  });

  describe('LATE (SBB ignored)', () => {
    it('MICRO: -10', () =>
      expect(calculateDelta(PaymentStatus.LATE, DebtTier.MICRO, false)).toBe(-10));
    it('STANDARD: -30', () =>
      expect(calculateDelta(PaymentStatus.LATE, DebtTier.STANDARD, false)).toBe(-30));
    it('MAJOR: -50', () =>
      expect(calculateDelta(PaymentStatus.LATE, DebtTier.MAJOR, false)).toBe(-50));
    it('qualifies_for_sbb is ignored on LATE', () =>
      expect(calculateDelta(PaymentStatus.LATE, DebtTier.MAJOR, true)).toBe(-50));
  });

  describe('DEFAULT (SBB ignored)', () => {
    it('MICRO: -50', () =>
      expect(calculateDelta(PaymentStatus.DEFAULT, DebtTier.MICRO, false)).toBe(-50));
    it('STANDARD: -100', () =>
      expect(calculateDelta(PaymentStatus.DEFAULT, DebtTier.STANDARD, false)).toBe(-100));
    it('MAJOR: -200', () =>
      expect(calculateDelta(PaymentStatus.DEFAULT, DebtTier.MAJOR, false)).toBe(-200));
    it('qualifies_for_sbb is ignored on DEFAULT', () =>
      expect(calculateDelta(PaymentStatus.DEFAULT, DebtTier.MAJOR, true)).toBe(-200));
  });
});

// --- selectActiveParticipants ------------------------------------------------

describe('selectActiveParticipants', () => {
  function apItem(
    overrides: Partial<ActiveParticipantInput> &
      Pick<ActiveParticipantInput, 'citizenId' | 'outstandingBal'>,
  ): ActiveParticipantInput {
    return { batchId: 1, notify: false, ...overrides };
  }

  it('returns empty for no input', () => {
    expect(selectActiveParticipants([])).toHaveLength(0);
  });

  it('awards a citizen with a positive outstanding balance', () => {
    const result = selectActiveParticipants([apItem({ citizenId: 'c1', outstandingBal: 3000 })]);
    expect(result).toEqual([{ citizenId: 'c1', batchId: 1, notify: false }]);
  });

  it('does not award a citizen whose only loan is fully repaid ($0)', () => {
    expect(selectActiveParticipants([apItem({ citizenId: 'c1', outstandingBal: 0 })])).toHaveLength(
      0,
    );
  });

  it('awards a citizen once even when they have multiple positive-balance loans', () => {
    const result = selectActiveParticipants([
      apItem({ citizenId: 'c1', outstandingBal: 5000, batchId: 10 }),
      apItem({ citizenId: 'c1', outstandingBal: 2000, batchId: 11 }),
    ]);
    expect(result).toHaveLength(1);
    expect(result[0].batchId).toBe(10); // attributed to the first qualifying item
  });

  it('awards when a citizen has a mix of $0 and positive-balance loans', () => {
    const result = selectActiveParticipants([
      apItem({ citizenId: 'c1', outstandingBal: 0, batchId: 10 }),
      apItem({ citizenId: 'c1', outstandingBal: 4000, batchId: 11 }),
    ]);
    expect(result).toHaveLength(1);
    expect(result[0].batchId).toBe(11); // skips the $0 item, attributes to the positive one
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

// --- planScoring ---------------------------------------------------------------

let _pid = 0;
function makePlanItem(
  overrides: Partial<PlanItem> & Pick<PlanItem, 'citizenId' | 'outstandingBal'>,
): PlanItem {
  return {
    id: ++_pid,
    batchId: 1,
    tradelineId: 1,
    paymentStatus: PaymentStatus.ON_TIME,
    originalBal: 0,
    qualifiesForSbb: false,
    notify: false,
    ...overrides,
  };
}

describe('planScoring', () => {
  beforeEach(() => {
    _pid = 0;
  });

  it('emits a loan delta then an AP delta for an on-time borrower with active debt', () => {
    const plan = planScoring(
      [makePlanItem({ citizenId: 'c1', outstandingBal: 2500, tradelineId: 10 })],
      THRESHOLDS,
      new Map(),
      new Set(),
    );
    expect(plan.flagged).toHaveLength(0);
    expect(plan.deltas).toEqual([
      {
        citizenId: 'c1',
        nominalDelta: 10,
        eventType: ScoreEventType.LOAN,
        reason: 'On Time payment (MICRO debt)',
        batchId: 1,
        notify: false,
      },
      {
        citizenId: 'c1',
        nominalDelta: 5,
        eventType: ScoreEventType.ACTIVE_PARTICIPANT,
        reason: ACTIVE_PARTICIPANT_REASON,
        batchId: 1,
        notify: false,
      },
    ]);
    expect(plan.scoredLabels).toEqual([
      { payment_status: PaymentStatus.ON_TIME, tier: DebtTier.MICRO },
    ]);
  });

  it('flags an un-tierable balance (no loan delta) but still awards AP for the active debt', () => {
    const plan = planScoring(
      [makePlanItem({ id: 7, citizenId: 'c1', outstandingBal: 0.5, tradelineId: 10 })],
      THRESHOLDS,
      new Map(),
      new Set(),
    );
    expect(plan.scoredLabels).toHaveLength(0); // un-tierable -> no loan delta
    expect(plan.flagged).toEqual([
      { updateId: 7, citizenId: 'c1', batchId: 1, reason: 'Un-tierable balance: 0.5' },
    ]);
    // outstanding_bal 0.5 > 0 is active debt, so the citizen still earns Active Participant
    expect(plan.deltas).toEqual([
      {
        citizenId: 'c1',
        nominalDelta: 5,
        eventType: ScoreEventType.ACTIVE_PARTICIPANT,
        reason: ACTIVE_PARTICIPANT_REASON,
        batchId: 1,
        notify: false,
      },
    ]);
  });

  it('substitutes the DB prior balance for a zero-balance item before tiering', () => {
    const plan = planScoring(
      [makePlanItem({ citizenId: 'c1', outstandingBal: 0, originalBal: 8000, tradelineId: 10 })],
      THRESHOLDS,
      new Map([[10, 3000]]), // DB prior non-zero -> MICRO, not STANDARD-from-original
      new Set(),
    );
    expect(plan.scoredLabels).toEqual([
      { payment_status: PaymentStatus.ON_TIME, tier: DebtTier.MICRO },
    ]);
    expect(plan.deltas.some(d => d.reason === ACTIVE_PARTICIPANT_REASON)).toBe(false); // zero balance -> not AP
  });

  it('scores EVERY tierable line item for a citizen (no tier cap)', () => {
    const items = [
      makePlanItem({ citizenId: 'c1', outstandingBal: 50000, tradelineId: 1 }), // MAJOR
      makePlanItem({ citizenId: 'c1', outstandingBal: 10000, tradelineId: 2 }), // STANDARD
      makePlanItem({ citizenId: 'c1', outstandingBal: 2000, tradelineId: 3 }), // MICRO
    ];
    const plan = planScoring(items, THRESHOLDS, new Map(), new Set());
    expect(plan.scoredLabels).toHaveLength(3); // all three, no cap
    const loanDeltas = plan.deltas.filter(d => d.reason !== ACTIVE_PARTICIPANT_REASON);
    expect(loanDeltas).toHaveLength(3);
  });

  it('scores four weekly on-time MICRO payments on one tradeline as four +10 deltas', () => {
    const items = [
      makePlanItem({ citizenId: 'c1', outstandingBal: 2000, tradelineId: 7 }),
      makePlanItem({ citizenId: 'c1', outstandingBal: 1500, tradelineId: 7 }),
      makePlanItem({ citizenId: 'c1', outstandingBal: 1000, tradelineId: 7 }),
      makePlanItem({ citizenId: 'c1', outstandingBal: 500, tradelineId: 7 }),
    ];
    const plan = planScoring(items, THRESHOLDS, new Map(), new Set());
    const loanDeltas = plan.deltas.filter(d => d.reason !== ACTIVE_PARTICIPANT_REASON);
    expect(loanDeltas).toHaveLength(4);
    expect(loanDeltas.every(d => d.nominalDelta === 10)).toBe(true);
    // AP still once for the citizen
    expect(plan.deltas.filter(d => d.reason === ACTIVE_PARTICIPANT_REASON)).toHaveLength(1);
  });

  it('excludes a citizen already awarded AP this month from a second AP', () => {
    const plan = planScoring(
      [makePlanItem({ citizenId: 'c1', outstandingBal: 2500, tradelineId: 10 })],
      THRESHOLDS,
      new Map(),
      new Set(['c1']), // c1 already got AP earlier this month
    );
    // loan delta still emitted; NO AP delta
    expect(plan.deltas).toEqual([
      {
        citizenId: 'c1',
        nominalDelta: 10,
        eventType: ScoreEventType.LOAN,
        reason: 'On Time payment (MICRO debt)',
        batchId: 1,
        notify: false,
      },
    ]);
  });

  it('carries forward the in-batch prior balance for a same-batch zeroing payment', () => {
    // week 3 ($1,200, MICRO) then week 4 ($0): week 4 tiers against $1,200, not originalBal.
    const items = [
      makePlanItem({
        id: 1,
        citizenId: 'c1',
        outstandingBal: 1200,
        originalBal: 8000,
        tradelineId: 5,
      }),
      makePlanItem({
        id: 2,
        citizenId: 'c1',
        outstandingBal: 0,
        originalBal: 8000,
        tradelineId: 5,
      }),
    ];
    const plan = planScoring(items, THRESHOLDS, new Map(), new Set());
    // both tier to MICRO ($1,200 and the carried-forward $1,200); NOT STANDARD ($8,000 original)
    expect(plan.scoredLabels).toEqual([
      { payment_status: PaymentStatus.ON_TIME, tier: DebtTier.MICRO },
      { payment_status: PaymentStatus.ON_TIME, tier: DebtTier.MICRO },
    ]);
  });

  it('attributes AP deterministically regardless of input order', () => {
    const items = [
      makePlanItem({ id: 30, citizenId: 'c1', outstandingBal: 5000, batchId: 30, tradelineId: 1 }),
      makePlanItem({ id: 10, citizenId: 'c1', outstandingBal: 2000, batchId: 10, tradelineId: 2 }),
    ];
    const plan = planScoring(items, THRESHOLDS, new Map(), new Set());
    const ap = plan.deltas.find(d => d.reason === ACTIVE_PARTICIPANT_REASON);
    expect(ap?.batchId).toBe(10); // lowest id wins
  });
});
