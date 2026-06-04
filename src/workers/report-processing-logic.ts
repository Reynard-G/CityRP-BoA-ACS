import { DebtTier, PaymentStatus, ScoreEventType } from '@/types/index.js';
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
  eventType: ScoreEventType;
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

export interface ScorePlan {
  deltas: ScoreDelta[];
  flagged: FlaggedItem[];
  scoredLabels: Array<{ payment_status: PaymentStatus; tier: DebtTier }>;
}

// Produces the full ordered list of score changes for a batch of (unprocessed) line items,
// plus any items that could not be tiered (flagged, never scored). The caller hands in one
// month's worth of items at a time, since the month is the scope for AP dedup and the
// prior-balance lookup. EVERY tierable line item is scored (no cap), so a tradeline reported
// weekly yields one delta per report. Loan deltas come first so the per-citizen Active
// Participant bonus clamps against the post-loan score.
//
// Zero-balance substitution is chronological: items are processed in id order (a monotonic
// proxy for submission time) and the last non-zero balance seen in this batch is carried
// forward, so a final weekly payment that zeroes the balance is tiered against the prior
// week even when both are scored in the same run. `priorBalByTradeline` supplies the most
// recent non-zero balance from earlier, already-processed runs/months.
//
// AP is awarded at most once per citizen per month to anyone carrying active debt
// (outstanding_bal > 0), including a flagged (un-tierable) balance -- only the loan delta is
// skipped for a flagged item, not its AP. `alreadyAwardedAp` excludes citizens who already
// have an AP event for this month from a prior run; in-batch duplicates are deduped by
// selectActiveParticipants. Pure: all DB state arrives as arguments.
export function planScoring(
  items: PlanItem[],
  thresholds: DebtTierThreshold[],
  priorBalByTradeline: Map<number, number>,
  alreadyAwardedAp: Set<string>,
): ScorePlan {
  const ordered = [...items].sort((a, b) => a.id - b.id);

  const flagged: FlaggedItem[] = [];
  const scoredLabels: ScorePlan['scoredLabels'] = [];
  const loanDeltas: ScoreDelta[] = [];
  const lastNonZeroByTradeline = new Map<number, number>();

  for (const item of ordered) {
    const prior = lastNonZeroByTradeline.get(item.tradelineId)
      ?? priorBalByTradeline.get(item.tradelineId)
      ?? null;
    const effectiveBal = resolveBalance(item.outstandingBal, prior, item.originalBal);
    if (item.outstandingBal > 0) lastNonZeroByTradeline.set(item.tradelineId, item.outstandingBal);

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

    scoredLabels.push({ payment_status: item.paymentStatus, tier });
    loanDeltas.push({
      citizenId: item.citizenId,
      nominalDelta: calculateDelta(item.paymentStatus, tier, item.qualifiesForSbb),
      eventType: ScoreEventType.LOAN,
      reason: `${formatPaymentStatus(item.paymentStatus)} payment (${tier} debt)`,
      reportId: item.reportId,
      notify: item.notify,
    });
  }

  // AP is awarded to any citizen carrying active debt (outstanding_bal > 0) this month,
  // including a flagged (un-tierable) balance -- it is still real debt; only the loan delta
  // is skipped. Citizens already awarded AP this month (a prior daily run) are excluded so
  // the once-per-month rule holds across runs. selectActiveParticipants keys on
  // outstanding_bal > 0 and dedups per citizen.
  const apInputs: ActiveParticipantInput[] = ordered
    .filter(item => !alreadyAwardedAp.has(item.citizenId))
    .map(item => ({
      citizenId: item.citizenId,
      outstandingBal: item.outstandingBal,
      reportId: item.reportId,
      notify: item.notify,
    }));
  const apDeltas: ScoreDelta[] = selectActiveParticipants(apInputs).map(ap => ({
    citizenId: ap.citizenId,
    nominalDelta: ACTIVE_PARTICIPANT_POINTS,
    eventType: ScoreEventType.ACTIVE_PARTICIPANT,
    reason: ACTIVE_PARTICIPANT_REASON,
    reportId: ap.reportId,
    notify: ap.notify,
  }));

  return { deltas: [...loanDeltas, ...apDeltas], flagged, scoredLabels };
}
