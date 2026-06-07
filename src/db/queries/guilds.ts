import { eq, sql } from 'drizzle-orm';

import { db } from '@/db/client.js';
import { guilds } from '@/db/schema.js';
import { GuildStatus } from '@/types/index.js';
import type { Guild } from '@/types/index.js';

export async function getGuild(id: string): Promise<Guild | null> {
  const [row] = await db.select().from(guilds).where(eq(guilds.id, id));
  return row ?? null;
}

export async function createGuild(
  id: string,
  bankName: string,
  staffRoleId: string,
): Promise<Guild> {
  const [row] = await db.insert(guilds).values({ id, bankName, staffRoleId }).returning();
  return row;
}

export async function approveGuild(id: string, governorId: string): Promise<void> {
  await db
    .update(guilds)
    .set({ status: GuildStatus.APPROVED, actionedBy: governorId, actionedAt: sql`now()` })
    .where(eq(guilds.id, id));
}

export async function rejectGuild(id: string, governorId: string): Promise<void> {
  await db
    .update(guilds)
    .set({ status: GuildStatus.REJECTED, actionedBy: governorId, actionedAt: sql`now()` })
    .where(eq(guilds.id, id));
}

export async function resubmitGuild(
  id: string,
  bankName: string,
  staffRoleId: string,
): Promise<Guild> {
  const [row] = await db
    .update(guilds)
    .set({ bankName, staffRoleId, status: GuildStatus.PENDING, actionedBy: null, actionedAt: null })
    .where(eq(guilds.id, id))
    .returning();
  return row;
}
