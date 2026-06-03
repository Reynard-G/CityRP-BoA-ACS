import { DebtTier, PaymentStatus } from '@/types/index.js';
import { ValidationError } from '@/utils/errors.js';
import { formatPaymentStatus } from '@/utils/formatters.js';

export interface DebtTierThreshold {
  tierName: DebtTier;
  minBal: number;
  maxBal: number | null;
}

export function deriveTier(bal: number, thresholds: DebtTierThreshold[]): DebtTier | null {
  if (thresholds.length === 0) throw new ValidationError('No debt tier thresholds configured');
  const sorted = [...thresholds].sort((a, b) => b.minBal - a.minBal);
  const match = sorted.find(t => bal >= t.minBal);
  return match ? match.tierName : null;
}

export interface ProcessedItem {
  id: number;
  reportId: number;
  citizenId: string;
  paymentStatus: PaymentStatus;
  effectiveBal: number;
  qualifiesForSbb: boolean;
  tier: DebtTier;
  notifyOnScoreChange: boolean;
}

export function resolveBalance(
  outstandingBal: number,
  priorBal: number | null,
  originalBal: number,
): number {
  if (outstandingBal > 0) return outstandingBal;
  return priorBal ?? originalBal;
}

const BASE_POINTS: Record<PaymentStatus, Record<DebtTier, number>> = {
  [PaymentStatus.ON_TIME]: {
    [DebtTier.MICRO]: 10,
    [DebtTier.STANDARD]: 20,
    [DebtTier.MAJOR]: 30,
  },
  [PaymentStatus.LATE]: {
    [DebtTier.MICRO]: -10,
    [DebtTier.STANDARD]: -30,
    [DebtTier.MAJOR]: -50,
  },
  [PaymentStatus.DEFAULT]: {
    [DebtTier.MICRO]: -50,
    [DebtTier.STANDARD]: -100,
    [DebtTier.MAJOR]: -200,
  },
};

const SBB_POINTS: Record<DebtTier, number> = {
  [DebtTier.MICRO]: 5,
  [DebtTier.STANDARD]: 10,
  [DebtTier.MAJOR]: 15,
};

// Active Participant: a flat per-citizen monthly bonus (PDF Monthly Performance
// Matrix). Unlike the other rows it is awarded once per citizen rather than per
// line item, so it is applied in the worker (see selectActiveParticipants), not
// folded into calculateDelta.
export const ACTIVE_PARTICIPANT_POINTS = 5;

export function calculateDelta(
  paymentStatus: PaymentStatus,
  tier: DebtTier,
  qualifiesForSbb: boolean,
): number {
  const base = BASE_POINTS[paymentStatus][tier];
  if (paymentStatus !== PaymentStatus.ON_TIME) return base;
  const sbb = qualifiesForSbb ? SBB_POINTS[tier] : 0;
  return base + sbb;
}

const TIER_ORDER: Record<DebtTier, number> = {
  [DebtTier.MAJOR]: 3,
  [DebtTier.STANDARD]: 2,
  [DebtTier.MICRO]: 1,
};

export function applyTierCap(items: ProcessedItem[]): ProcessedItem[] {
  const byCitizen = new Map<string, ProcessedItem[]>();
  for (const item of items) {
    const group = byCitizen.get(item.citizenId) ?? [];
    group.push(item);
    byCitizen.set(item.citizenId, group);
  }

  const surviving: ProcessedItem[] = [];
  for (const [, group] of byCitizen) {
    const sorted = [...group].sort((a, b) => {
      const tierDiff = TIER_ORDER[b.tier] - TIER_ORDER[a.tier];
      return tierDiff !== 0 ? tierDiff : b.effectiveBal - a.effectiveBal;
    });

    const major = sorted.find(i => i.tier === DebtTier.MAJOR);
    // Tier order takes precedence over balance for the non-MAJOR slot:
    // a STANDARD item always beats a MICRO item regardless of raw balance,
    // because tier reflects the category of debt responsibility, not size alone.
    const nonMajor = sorted.find(i => i.tier !== DebtTier.MAJOR);

    if (major) surviving.push(major);
    if (nonMajor) surviving.push(nonMajor);
  }

  return surviving;
}

export interface ActiveParticipantInput {
  citizenId: string;
  outstandingBal: number;
  reportId: number;
  notify: boolean;
}

export interface ActiveParticipantAward {
  citizenId: string;
  reportId: number;
  notify: boolean;
}

// A citizen earns the Active Participant bonus once per month if they carry any
// active debt: at least one reported line item with a positive outstanding
// balance. Fully repaid ($0) loans do not count, matching the policy's "Active
// Use" principle. Attribution (reportId) is taken from the citizen's first
// qualifying line item; notify reflects their preference.
export function selectActiveParticipants(items: ActiveParticipantInput[]): ActiveParticipantAward[] {
  const byCitizen = new Map<string, ActiveParticipantAward>();
  for (const item of items) {
    if (item.outstandingBal > 0 && !byCitizen.has(item.citizenId)) {
      byCitizen.set(item.citizenId, {
        citizenId: item.citizenId,
        reportId: item.reportId,
        notify: item.notify,
      });
    }
  }
  return [...byCitizen.values()];
}

export const ACTIVE_PARTICIPANT_REASON = 'Active participant';

export interface ScoreDelta {
  citizenId: string;
  nominalDelta: number;
  reason: string;
  reportId: number;
  notify: boolean;
}

export interface FlaggedItem {
  lineItemId: number;
  citizenId: string;
  reportId: number;
  reason: string;
}

export interface PlanItem {
  id: number;
  reportId: number;
  tradelineId: number;
  citizenId: string;
  paymentStatus: PaymentStatus;
  outstandingBal: number;
  originalBal: number;
  qualifiesForSbb: boolean;
  notify: boolean;
}

export interface MonthPlan {
  deltas: ScoreDelta[];
  flagged: FlaggedItem[];
  scoredLabels: Array<{ payment_status: PaymentStatus; tier: DebtTier }>;
}

// Produces the full ordered list of score changes for one month's line items, plus any
// items that could not be tiered (flagged, never scored). Loan deltas come first so the
// per-citizen Active Participant bonus clamps against the post-loan score. Pure: prior
// balances arrive as a Map so this function performs no I/O.
export function planMonth(
  items: PlanItem[],
  thresholds: DebtTierThreshold[],
  priorBalByTradeline: Map<number, number>,
): MonthPlan {
  const ordered = [...items].sort((a, b) => a.id - b.id);

  const flagged: FlaggedItem[] = [];
  const tierable: ProcessedItem[] = [];

  for (const item of ordered) {
    const effectiveBal = resolveBalance(
      item.outstandingBal,
      priorBalByTradeline.get(item.tradelineId) ?? null,
      item.originalBal,
    );
    const tier = deriveTier(effectiveBal, thresholds);
    if (tier === null) {
      flagged.push({
        lineItemId: item.id,
        citizenId: item.citizenId,
        reportId: item.reportId,
        reason: `Un-tierable balance: ${String(effectiveBal)}`,
      });
      continue;
    }
    tierable.push({
      id: item.id,
      reportId: item.reportId,
      citizenId: item.citizenId,
      paymentStatus: item.paymentStatus,
      effectiveBal,
      qualifiesForSbb: item.qualifiesForSbb,
      tier,
      notifyOnScoreChange: item.notify,
    });
  }

  const scoredLabels: MonthPlan['scoredLabels'] = [];
  const loanDeltas: ScoreDelta[] = applyTierCap(tierable).map(item => {
    scoredLabels.push({ payment_status: item.paymentStatus, tier: item.tier });
    return {
      citizenId: item.citizenId,
      nominalDelta: calculateDelta(item.paymentStatus, item.tier, item.qualifiesForSbb),
      reason: `${formatPaymentStatus(item.paymentStatus)} payment (${item.tier} debt)`,
      reportId: item.reportId,
      notify: item.notifyOnScoreChange,
    };
  });

  const flaggedIds = new Set(flagged.map(f => f.lineItemId));
  const apInputs: ActiveParticipantInput[] = ordered
    .filter(item => !flaggedIds.has(item.id))
    .map(item => ({
      citizenId: item.citizenId,
      outstandingBal: item.outstandingBal,
      reportId: item.reportId,
      notify: item.notify,
    }));
  const apDeltas: ScoreDelta[] = selectActiveParticipants(apInputs).map(ap => ({
    citizenId: ap.citizenId,
    nominalDelta: ACTIVE_PARTICIPANT_POINTS,
    reason: ACTIVE_PARTICIPANT_REASON,
    reportId: ap.reportId,
    notify: ap.notify,
  }));

  return { deltas: [...loanDeltas, ...apDeltas], flagged, scoredLabels };
}
