import { eq, inArray, sql } from 'drizzle-orm';

import { db } from '@/db/client.js';
import { citizens } from '@/db/schema.js';
import type { Citizen } from '@/types/index.js';

export async function getCitizen(id: string): Promise<Citizen | null> {
  const [row] = await db.select().from(citizens).where(eq(citizens.id, id));
  return row ?? null;
}

export async function getOrCreateCitizen(id: string, username: string): Promise<Citizen> {
  const [row] = await db
    .insert(citizens)
    .values({ id, username })
    .onConflictDoUpdate({ target: citizens.id, set: { username } })
    .returning();
  return row;
}

export async function setCitizenMinecraft(id: string, uuid: string, ign: string): Promise<void> {
  await db
    .update(citizens)
    .set({ minecraftUuid: uuid, minecraftIgn: ign, ignUpdatedAt: sql`now()` })
    .where(eq(citizens.id, id));
}

export async function updateCitizenIgnCache(id: string, ign: string): Promise<void> {
  await db
    .update(citizens)
    .set({ minecraftIgn: ign, ignUpdatedAt: sql`now()` })
    .where(eq(citizens.id, id));
}

export async function updateNotificationPreference(id: string, notify: boolean): Promise<void> {
  await db.update(citizens).set({ notifyOnScoreChange: notify }).where(eq(citizens.id, id));
}

export async function getCitizensByIds(ids: string[]): Promise<Citizen[]> {
  if (ids.length === 0) return [];
  return db.select().from(citizens).where(inArray(citizens.id, ids));
}

export async function getCitizenByMinecraftUuid(uuid: string): Promise<Citizen | null> {
  const [row] = await db.select().from(citizens).where(eq(citizens.minecraftUuid, uuid));
  return row ?? null;
}

export async function unlinkCitizenMinecraft(id: string): Promise<void> {
  await db
    .update(citizens)
    .set({ minecraftUuid: null, minecraftIgn: null, ignUpdatedAt: null })
    .where(eq(citizens.id, id));
}
