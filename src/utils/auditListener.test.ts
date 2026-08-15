import type { Client } from 'discord.js';
import { DateTime } from 'luxon';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type AuditEventRow, AuditEventType, AuditSeverity } from '@/types/index.js';
import { flushUndelivered } from '@/utils/auditListener.js';

const FLUSH_LIMIT = 100;

// vi.hoisted() is required here (not a plain top-level const) because vi.mock
// factories are hoisted above all other module-level code; a bare const
// referenced inside the factory below would hit the temporal dead zone.
const {
  getUndeliveredAuditEvents,
  getAuditEventById,
  markAuditEventDelivered,
  bumpAuditEventAttempts,
} = vi.hoisted(() => ({
  getUndeliveredAuditEvents: vi.fn(),
  getAuditEventById: vi.fn(),
  markAuditEventDelivered: vi.fn().mockResolvedValue(undefined),
  bumpAuditEventAttempts: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/db/queries/auditEvents.js', () => ({
  FLUSH_LIMIT: 100,
  getUndeliveredAuditEvents,
  getAuditEventById,
  markAuditEventDelivered,
  bumpAuditEventAttempts,
}));

vi.mock('@/ui/auditEmbed.js', () => ({
  renderAuditEmbed: vi.fn(() => ({
    setFooter: vi.fn().mockReturnThis(),
    setTimestamp: vi.fn().mockReturnThis(),
  })),
}));

function makeRow(id: number): AuditEventRow {
  return {
    id,
    eventType: AuditEventType.WORKER_RUN_SUCCEEDED,
    severity: AuditSeverity.INFO,
    actorId: null,
    guildId: null,
    subjectId: null,
    payload: { type: AuditEventType.WORKER_RUN_SUCCEEDED, worker: 'w', durationMs: 1, counts: {} },
    createdAt: DateTime.fromISO('2026-01-01T00:00:00Z'),
    deliveredAt: null,
    attempts: 0,
  };
}

function makeFullPage(): AuditEventRow[] {
  return Array.from({ length: FLUSH_LIMIT }, (_, i) => makeRow(i + 1));
}

describe('flushUndelivered', () => {
  const originalChannelId = process.env.BOA_AUDIT_LOG_CHANNEL_ID;

  beforeEach(() => {
    getUndeliveredAuditEvents.mockReset();
    getAuditEventById.mockReset();
    markAuditEventDelivered.mockReset().mockResolvedValue(undefined);
    bumpAuditEventAttempts.mockReset().mockResolvedValue(undefined);
    delete process.env.BOA_AUDIT_LOG_CHANNEL_ID;
  });

  afterEach(() => {
    if (originalChannelId === undefined) {
      delete process.env.BOA_AUDIT_LOG_CHANNEL_ID;
    } else {
      process.env.BOA_AUDIT_LOG_CHANNEL_ID = originalChannelId;
    }
  });

  it('stops after one pass when a full page delivers zero rows (safety valve)', async () => {
    // BOA_AUDIT_LOG_CHANNEL_ID stays unset, so post() drops every row without
    // touching the Discord client at all - guaranteed zero deliveries per row.
    getUndeliveredAuditEvents.mockResolvedValue(makeFullPage());
    const client = {} as Client<true>;

    await expect(flushUndelivered(client)).resolves.toBeUndefined();

    expect(getUndeliveredAuditEvents).toHaveBeenCalledTimes(1);
  });

  it('drains a full page then exits on a short page', async () => {
    process.env.BOA_AUDIT_LOG_CHANNEL_ID = 'channel-1';
    const send = vi.fn().mockResolvedValue(undefined);
    const channel = { isSendable: () => true, send };
    const fetch = vi.fn().mockResolvedValue(channel);
    const client = { channels: { fetch } } as unknown as Client<true>;

    getUndeliveredAuditEvents
      .mockResolvedValueOnce(makeFullPage())
      .mockResolvedValueOnce([makeRow(9001)]);

    await expect(flushUndelivered(client)).resolves.toBeUndefined();

    expect(getUndeliveredAuditEvents).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledTimes(FLUSH_LIMIT + 1);
  });

  it('returns immediately on an empty first page with no further queries', async () => {
    getUndeliveredAuditEvents.mockResolvedValue([]);
    const client = {} as Client<true>;

    await expect(flushUndelivered(client)).resolves.toBeUndefined();

    expect(getUndeliveredAuditEvents).toHaveBeenCalledTimes(1);
  });

  it('resolves rather than rejecting when the query itself throws', async () => {
    getUndeliveredAuditEvents.mockRejectedValue(new Error('connection refused'));
    const client = {} as Client<true>;

    await expect(flushUndelivered(client)).resolves.toBeUndefined();

    expect(getUndeliveredAuditEvents).toHaveBeenCalledTimes(1);
  });
});
