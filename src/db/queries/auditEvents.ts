import { and, asc, eq, isNull, lt, ne, or, sql } from 'drizzle-orm';

import { MAX_INFO_ATTEMPTS, MAX_NONINFO_ATTEMPTS } from '@/audit/retry.js';
import { db } from '@/db/client.js';
import { auditEvents } from '@/db/schema.js';
import { type AuditEventRow, AuditSeverity } from '@/types/index.js';

export const FLUSH_LIMIT = 100;

// Mirrors src/audit/retry.ts:shouldRetry. Kept in sync explicitly rather than
// calling shouldRetry per-row so the ceiling is enforced in SQL (the flush query
// must not even select rows that have given up) — the two must express the same
// policy or a row could be selected here and then skipped by shouldRetry, or vice
// versa.
export async function getUndeliveredAuditEvents(): Promise<AuditEventRow[]> {
  return db
    .select()
    .from(auditEvents)
    .where(
      and(
        isNull(auditEvents.deliveredAt),
        or(
          and(
            eq(auditEvents.severity, AuditSeverity.INFO),
            lt(auditEvents.attempts, MAX_INFO_ATTEMPTS),
          ),
          and(
            ne(auditEvents.severity, AuditSeverity.INFO),
            lt(auditEvents.attempts, MAX_NONINFO_ATTEMPTS),
          ),
        ),
      ),
    )
    .orderBy(asc(auditEvents.id))
    .limit(FLUSH_LIMIT);
}

export async function getAuditEventById(id: number): Promise<AuditEventRow | null> {
  const [row] = await db.select().from(auditEvents).where(eq(auditEvents.id, id)).limit(1);
  return row ?? null;
}

export async function markAuditEventDelivered(id: number): Promise<void> {
  await db
    .update(auditEvents)
    .set({ deliveredAt: sql`now()` })
    .where(eq(auditEvents.id, id));
}

export async function bumpAuditEventAttempts(id: number): Promise<void> {
  await db
    .update(auditEvents)
    .set({ attempts: sql`${auditEvents.attempts} + 1` })
    .where(eq(auditEvents.id, id));
}
