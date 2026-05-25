import { DateTime } from 'luxon';

import pool from '@/db/client.js';
import type { Citizen } from '@/types/index.js';

type CitizenRow = {
  id: string;
  username: string;
  current_score: number;
  notify_on_score_change: boolean;
  minecraft_uuid: string | null;
  minecraft_ign: string | null;
  ign_updated_at: Date | null;
  created_at: Date;
};

function rowToCitizen(row: CitizenRow): Citizen {
  return {
    id: row.id,
    username: row.username,
    currentScore: row.current_score,
    notifyOnScoreChange: row.notify_on_score_change,
    minecraftUuid: row.minecraft_uuid,
    minecraftIgn: row.minecraft_ign,
    ignUpdatedAt: row.ign_updated_at ? DateTime.fromJSDate(row.ign_updated_at) : null,
    createdAt: DateTime.fromJSDate(row.created_at),
  };
}

export async function getCitizen(id: string): Promise<Citizen | null> {
  const result = await pool.query<CitizenRow>('SELECT * FROM citizens WHERE id = $1', [id]);
  
  return result.rows[0] ? rowToCitizen(result.rows[0]) : null;
}

export async function getOrCreateCitizen(id: string, username: string): Promise<Citizen> {
  const result = await pool.query<CitizenRow>(
    `INSERT INTO citizens (id, username)
     VALUES ($1, $2)
     ON CONFLICT (id) DO UPDATE
       SET username = EXCLUDED.username
     RETURNING *`,
    [id, username],
  );
  
  return rowToCitizen(result.rows[0]);
}

export async function setCitizenMinecraft(id: string, uuid: string, ign: string): Promise<void> {
  await pool.query(
    `UPDATE citizens
     SET minecraft_uuid = $1, minecraft_ign = $2, ign_updated_at = NOW()
     WHERE id = $3`,
    [uuid, ign, id],
  );
}

export async function updateCitizenIgnCache(id: string, ign: string): Promise<void> {
  await pool.query('UPDATE citizens SET minecraft_ign = $1, ign_updated_at = NOW() WHERE id = $2', [
    ign,
    id,
  ]);
}

export async function updateNotificationPreference(id: string, notify: boolean): Promise<void> {
  await pool.query('UPDATE citizens SET notify_on_score_change = $1 WHERE id = $2', [notify, id]);
}

export async function getCitizensByIds(ids: string[]): Promise<Citizen[]> {
  if (ids.length === 0) return [];
  const result = await pool.query<CitizenRow>('SELECT * FROM citizens WHERE id = ANY($1)', [ids]);
  
  return result.rows.map(rowToCitizen);
}

export async function getCitizenByMinecraftUuid(uuid: string): Promise<Citizen | null> {
  const result = await pool.query<CitizenRow>('SELECT * FROM citizens WHERE minecraft_uuid = $1', [
    uuid,
  ]);

  return result.rows[0] ? rowToCitizen(result.rows[0]) : null;
}

export async function unlinkCitizenMinecraft(id: string): Promise<void> {
  await pool.query(
    'UPDATE citizens SET minecraft_uuid = NULL, minecraft_ign = NULL, ign_updated_at = NULL WHERE id = $1',
    [id],
  );
}
