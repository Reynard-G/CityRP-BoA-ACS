import { describe, expect, it } from 'vitest';

import {
  SCORE_MAX,
  SCORE_MIN,
  clampScore,
  scoreTierColor,
  scoreTierLabel,
} from '@/utils/scoreTier.js';

describe('clampScore', () => {
  it('passes through values within range', () => {
    expect(clampScore(600)).toBe(600);
  });

  it('passes through minimum', () => {
    expect(clampScore(SCORE_MIN)).toBe(SCORE_MIN);
  });

  it('passes through maximum', () => {
    expect(clampScore(SCORE_MAX)).toBe(SCORE_MAX);
  });

  it('clamps below minimum', () => {
    expect(clampScore(SCORE_MIN - 1)).toBe(SCORE_MIN);
  });

  it('clamps above maximum', () => {
    expect(clampScore(SCORE_MAX + 1)).toBe(SCORE_MAX);
  });
});

describe('scoreTierLabel', () => {
  it('returns Perfect label at exact maximum (850)', () => {
    expect(scoreTierLabel(850)).toBe('Perfect (Prime)');
  });

  it('returns Excellent label just below maximum (849)', () => {
    expect(scoreTierLabel(849)).toBe('Excellent (Prime)');
  });

  it('returns Excellent label at Prime lower boundary (750)', () => {
    expect(scoreTierLabel(750)).toBe('Excellent (Prime)');
  });

  it('returns Standard label just below Prime (749)', () => {
    expect(scoreTierLabel(749)).toBe('Standard (Good Standing)');
  });

  it('returns Standard label at Standard lower boundary (600)', () => {
    expect(scoreTierLabel(600)).toBe('Standard (Good Standing)');
  });

  it('returns Fair label just below Standard (599)', () => {
    expect(scoreTierLabel(599)).toBe('Fair (Elevated Risk)');
  });

  it('returns Fair label at Fair lower boundary (500)', () => {
    expect(scoreTierLabel(500)).toBe('Fair (Elevated Risk)');
  });

  it('returns Subprime label just below Fair (499)', () => {
    expect(scoreTierLabel(499)).toBe('Subprime (High Risk)');
  });

  it('returns Subprime label at minimum (300)', () => {
    expect(scoreTierLabel(300)).toBe('Subprime (High Risk)');
  });
});

describe('scoreTierColor', () => {
  it('returns gold at exact maximum (850)', () => {
    expect(scoreTierColor(850)).toBe('#ffd700');
  });

  it('returns Prime color just below maximum (849)', () => {
    expect(scoreTierColor(849)).toBe('#c9a84c');
  });

  it('returns Prime color at Prime lower boundary (750)', () => {
    expect(scoreTierColor(750)).toBe('#c9a84c');
  });

  it('returns Standard color just below Prime (749)', () => {
    expect(scoreTierColor(749)).toBe('#27ae60');
  });

  it('returns Standard color at Standard lower boundary (600)', () => {
    expect(scoreTierColor(600)).toBe('#27ae60');
  });

  it('returns Fair color just below Standard (599)', () => {
    expect(scoreTierColor(599)).toBe('#e6a817');
  });

  it('returns Fair color at Fair lower boundary (500)', () => {
    expect(scoreTierColor(500)).toBe('#e6a817');
  });

  it('returns Subprime color just below Fair (499)', () => {
    expect(scoreTierColor(499)).toBe('#c0392b');
  });

  it('returns Subprime color at minimum (300)', () => {
    expect(scoreTierColor(300)).toBe('#c0392b');
  });
});
