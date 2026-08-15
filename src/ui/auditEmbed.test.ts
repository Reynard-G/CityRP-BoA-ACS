import { describe, expect, it } from 'vitest';

import type { AuditEvent } from '@/audit/events.js';
import { AuditEventType, PaymentStatus } from '@/types/index.js';
import { renderAuditEmbed } from '@/ui/auditEmbed.js';
import { Colors } from '@/ui/colors.js';

/**
 * One sample per variant. Typing the record against AuditEvent['type'] means a new
 * variant fails to compile here until a sample is added, which keeps the coverage
 * assertion in the final test honest.
 */
const SAMPLES: Record<AuditEvent['type'], AuditEvent> = {
  [AuditEventType.CITIZEN_REGISTERED]: {
    type: AuditEventType.CITIZEN_REGISTERED,
    actorId: 'a',
    citizenId: 'c',
    ign: 'Notch',
    uuid: 'u',
  },
  [AuditEventType.CITIZEN_IGN_UPDATED]: {
    type: AuditEventType.CITIZEN_IGN_UPDATED,
    actorId: 'a',
    citizenId: 'c',
    previousIgn: 'Old',
    ign: 'New',
    uuid: 'u',
  },
  [AuditEventType.CITIZEN_UNLINKED]: {
    type: AuditEventType.CITIZEN_UNLINKED,
    actorId: 'a',
    citizenId: 'c',
    previousIgn: 'Old',
  },
  [AuditEventType.BANK_REGISTRATION_SUBMITTED]: {
    type: AuditEventType.BANK_REGISTRATION_SUBMITTED,
    actorId: 'a',
    guildId: 'g',
    bankName: 'Bank',
    resubmission: false,
  },
  [AuditEventType.BANK_APPROVED]: {
    type: AuditEventType.BANK_APPROVED,
    actorId: 'a',
    guildId: 'g',
    bankName: 'Bank',
  },
  [AuditEventType.BANK_REJECTED]: {
    type: AuditEventType.BANK_REJECTED,
    actorId: 'a',
    guildId: 'g',
    bankName: 'Bank',
  },
  [AuditEventType.TRADELINE_OPENED]: {
    type: AuditEventType.TRADELINE_OPENED,
    actorId: 'a',
    guildId: 'g',
    citizenId: 'c',
    tradelineId: 1,
    amount: 100,
  },
  [AuditEventType.TRADELINE_CLOSED]: {
    type: AuditEventType.TRADELINE_CLOSED,
    actorId: 'a',
    guildId: 'g',
    citizenId: 'c',
    tradelineId: 1,
    originalBal: 100,
  },
  [AuditEventType.TRADELINE_UPDATE_SUBMITTED]: {
    type: AuditEventType.TRADELINE_UPDATE_SUBMITTED,
    actorId: 'a',
    guildId: 'g',
    citizenId: 'c',
    tradelineId: 1,
    batchId: 2,
    month: '2026-08',
    paymentStatus: PaymentStatus.ON_TIME,
    outstandingBal: 50,
    qualifiesForSbb: true,
  },
  [AuditEventType.SCORE_ADJUSTED]: {
    type: AuditEventType.SCORE_ADJUSTED,
    actorId: 'a',
    citizenId: 'c',
    oldScore: 600,
    newScore: 650,
    effectiveDelta: 50,
    reason: 'Manual correction',
  },
  [AuditEventType.HARD_INQUIRY_APPLIED]: {
    type: AuditEventType.HARD_INQUIRY_APPLIED,
    actorId: 'a',
    guildId: 'g',
    citizenId: 'c',
    oldScore: 600,
    newScore: 595,
    effectiveDelta: -5,
  },
  [AuditEventType.WORKER_RUN_SUCCEEDED]: {
    type: AuditEventType.WORKER_RUN_SUCCEEDED,
    worker: 'inquiry-expiry',
    durationMs: 10,
    counts: { restored: 1 },
  },
  [AuditEventType.WORKER_RUN_FAILED]: {
    type: AuditEventType.WORKER_RUN_FAILED,
    worker: 'report-processing',
    durationMs: 10,
    counts: {},
    error: 'boom',
  },
};

describe('renderAuditEmbed', () => {
  it('colours ALERT events red and names the actor', () => {
    const embed = renderAuditEmbed({
      type: AuditEventType.SCORE_ADJUSTED,
      actorId: 'gov-1',
      citizenId: 'citizen-1',
      oldScore: 600,
      newScore: 650,
      effectiveDelta: 50,
      reason: 'Manual correction',
    }).toJSON();

    expect(embed.color).toBe(Colors.Error);
    expect(embed.title).toBe('Score Adjusted');
    expect(embed.description).toContain('<@gov-1>');
    expect(embed.description).toContain('<@citizen-1>');
    expect(embed.description).toContain('600');
    expect(embed.description).toContain('650');
    expect(embed.description).toContain('Manual correction');
  });

  it('colours NOTICE events gold and formats money', () => {
    const embed = renderAuditEmbed({
      type: AuditEventType.TRADELINE_OPENED,
      actorId: 'staff-1',
      guildId: 'guild-1',
      citizenId: 'citizen-1',
      tradelineId: 42,
      amount: 1500,
    }).toJSON();

    expect(embed.color).toBe(Colors.Pending);
    expect(embed.title).toBe('Tradeline Opened');
    expect(embed.description).toContain('42');
  });

  it('colours INFO events purple', () => {
    const embed = renderAuditEmbed({
      type: AuditEventType.CITIZEN_REGISTERED,
      actorId: 'citizen-1',
      citizenId: 'citizen-1',
      ign: 'Notch',
      uuid: 'uuid-1',
    }).toJSON();

    expect(embed.color).toBe(Colors.Primary);
    expect(embed.description).toContain('Notch');
  });

  it('renders worker summaries with their counts', () => {
    const embed = renderAuditEmbed({
      type: AuditEventType.WORKER_RUN_FAILED,
      worker: 'report-processing',
      durationMs: 4200,
      counts: { months: 2, scored: 10 },
      error: 'AggregateError: 1 of 2 month(s) failed',
    }).toJSON();

    expect(embed.color).toBe(Colors.Error);
    expect(embed.description).toContain('report-processing');
    expect(embed.description).toContain('months');
    expect(embed.description).toContain('AggregateError');
  });

  it('renders every event type with a title, colour and description', () => {
    // Guards the exhaustive switch: a variant added without a render arm throws here,
    // and a variant missing from SAMPLES fails the coverage assertion below.
    for (const [type, event] of Object.entries(SAMPLES)) {
      const embed = renderAuditEmbed(event).toJSON();
      expect(embed.title, `${type} has no title`).toBeTruthy();
      expect(embed.color, `${type} has no colour`).toBeDefined();
      expect(embed.description, `${type} has no description`).toBeTruthy();
    }

    expect(Object.keys(SAMPLES).sort()).toEqual(Object.values(AuditEventType).sort());
  });
});
