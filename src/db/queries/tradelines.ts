import { and, desc, eq, isNull, sql } from 'drizzle-orm';

import { db } from '@/db/client.js';
import { citizens, tradelines } from '@/db/schema.js';
import type { Tradeline, TradelineWithCitizen } from '@/types/index.js';

export async function openTradeline(
  guildId: string,
  citizenId: string,
  originalBal: number,
  openedBy: string,
): Promise<Tradeline> {
  const [row] = await db
    .insert(tradelines)
    .values({ guildId, citizenId, originalBal, openedBy })
    .returning();
  return row;
}

/** Returns true if the tradeline was open and is now closed; false if it was already closed. */
export async function closeTradeline(id: number, closedBy: string): Promise<boolean> {
  const rows = await db
    .update(tradelines)
    .set({ closedAt: sql`now()`, closedBy })
    .where(and(eq(tradelines.id, id), isNull(tradelines.closedAt)))
    .returning({ id: tradelines.id });
  return rows.length === 1;
}

export async function getOpenTradelines(
  guildId: string,
  limit?: number,
): Promise<TradelineWithCitizen[]> {
  let q = db
    .select({
      id: tradelines.id,
      guildId: tradelines.guildId,
      citizenId: tradelines.citizenId,
      originalBal: tradelines.originalBal,
      openedAt: tradelines.openedAt,
      openedBy: tradelines.openedBy,
      closedAt: tradelines.closedAt,
      closedBy: tradelines.closedBy,
      citizenUsername: citizens.username,
      citizenIgn: citizens.minecraftIgn,
    })
    .from(tradelines)
    .innerJoin(citizens, eq(citizens.id, tradelines.citizenId))
    .where(and(eq(tradelines.guildId, guildId), isNull(tradelines.closedAt)))
    .orderBy(desc(tradelines.openedAt))
    .$dynamic();
  if (limit !== undefined) q = q.limit(limit);
  return q;
}

export async function getTradeline(id: number): Promise<Tradeline | null> {
  const [row] = await db.select().from(tradelines).where(eq(tradelines.id, id));
  return row ?? null;
}
