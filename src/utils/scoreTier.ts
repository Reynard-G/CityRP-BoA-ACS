import { Colors, toHex } from '@/ui/colors.js';

export const SCORE_MIN = 300;
export const SCORE_MAX = 850;

export function clampScore(score: number): number {
  return Math.min(SCORE_MAX, Math.max(SCORE_MIN, score));
}

export function scoreTierColor(score: number): string {
  if (score === SCORE_MAX) return toHex(Colors.ScorePerfect); // Exceptional
  if (score >= 750) return toHex(Colors.Pending); // Prime
  if (score >= 600) return toHex(Colors.Success); // Standard (good standing)
  if (score >= 500) return toHex(Colors.Warning); // Fair (elevated risk)
  return toHex(Colors.Error); // Subprime (high risk)
}

export function scoreTierLabel(score: number): string {
  if (score === SCORE_MAX) return 'Perfect (Prime)';
  if (score >= 750) return 'Excellent (Prime)';
  if (score >= 600) return 'Standard (Good Standing)';
  if (score >= 500) return 'Fair (Elevated Risk)';
  return 'Subprime (High Risk)';
}
