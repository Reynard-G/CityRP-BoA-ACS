import { and, asc, eq, isNull, lt, ne, or, sql } from 'drizzle-orm';

import { MAX_INFO_ATTEMPTS } from '@/audit/retry.js';
import { db } from '@/db/client.js';
import { auditEvents } from '@/db/schema.js';
import { type AuditEventRow, AuditSeverity } from '@/types/index.js';

const FLUSH_LIMIT = 100;

export async function getUndeliveredAuditEvents(): Promise<AuditEventRow[]> {
  return db
    .select()
    .from(auditEvents)
    .where(
      and(
        isNull(auditEvents.deliveredAt),
        or(
          ne(auditEvents.severity, AuditSeverity.INFO),
          lt(auditEvents.attempts, MAX_INFO_ATTEMPTS),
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
