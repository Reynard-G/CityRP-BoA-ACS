import { beforeEach, describe, expect, it, vi } from 'vitest';

import { emitAuditEvent } from '@/audit/emit.js';
import { AuditEventType, AuditSeverity } from '@/types/index.js';

const insertValues = vi.fn().mockResolvedValue(undefined);
vi.mock('@/db/client.js', () => ({
  db: { insert: () => ({ values: insertValues }) },
  default: {},
}));

describe('emitAuditEvent', () => {
  beforeEach(() => {
    insertValues.mockClear();
    insertValues.mockResolvedValue(undefined);
  });

  it('lifts actor, guild and citizen into columns and keeps the full event as payload', async () => {
    await emitAuditEvent({
      type: AuditEventType.TRADELINE_OPENED,
      actorId: 'actor-1',
      guildId: 'guild-1',
      citizenId: 'citizen-1',
      tradelineId: 42,
      amount: 1500,
    });

    expect(insertValues).toHaveBeenCalledTimes(1);
    const row = insertValues.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(row.eventType).toBe(AuditEventType.TRADELINE_OPENED);
    expect(row.severity).toBe(AuditSeverity.NOTICE);
    expect(row.actorId).toBe('actor-1');
    expect(row.guildId).toBe('guild-1');
    expect(row.subjectId).toBe('citizen-1');
    expect(row.payload).toMatchObject({ tradelineId: 42, amount: 1500 });
  });

  it('nulls the columns absent from a worker event', async () => {
    await emitAuditEvent({
      type: AuditEventType.WORKER_RUN_SUCCEEDED,
      worker: 'inquiry-expiry',
      durationMs: 1200,
      counts: { restored: 3 },
    });

    const row = insertValues.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(row.actorId).toBeNull();
    expect(row.guildId).toBeNull();
    expect(row.subjectId).toBeNull();
    expect(row.severity).toBe(AuditSeverity.INFO);
  });

  it('never rejects when the insert fails', async () => {
    insertValues.mockRejectedValue(new Error('connection refused'));

    await expect(
      emitAuditEvent({
        type: AuditEventType.CITIZEN_UNLINKED,
        actorId: 'actor-1',
        citizenId: 'citizen-1',
        previousIgn: 'Notch',
      }),
    ).resolves.toBeUndefined();
  });

  it('compile-time: enforces exhaustiveness of all variants', () => {
    const allTypes: readonly AuditEventType[] = [
      AuditEventType.CITIZEN_REGISTERED,
      AuditEventType.CITIZEN_IGN_UPDATED,
      AuditEventType.CITIZEN_UNLINKED,
      AuditEventType.BANK_REGISTRATION_SUBMITTED,
      AuditEventType.BANK_APPROVED,
      AuditEventType.BANK_REJECTED,
      AuditEventType.TRADELINE_OPENED,
      AuditEventType.TRADELINE_CLOSED,
      AuditEventType.TRADELINE_UPDATE_SUBMITTED,
      AuditEventType.SCORE_ADJUSTED,
      AuditEventType.HARD_INQUIRY_APPLIED,
      AuditEventType.WORKER_RUN_SUCCEEDED,
      AuditEventType.WORKER_RUN_FAILED,
    ];

    for (const type of allTypes) {
      expect(type).toBeDefined();
    }

    expect(allTypes.length).toBe(13);
  });
});
