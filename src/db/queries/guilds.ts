import { DateTime } from 'luxon';

import pool from '@/db/client.js';
import { GuildStatus } from '@/types/index.js';
import type { Guild } from '@/types/index.js';

type GuildRow = {
  id: string;
  bank_name: string;
  staff_role_id: string;
  status: string;
  actioned_by: string | null;
  actioned_at: Date | null;
  created_at: Date;
};

function rowToGuild(row: GuildRow): Guild {
  return {
    id: row.id,
    bankName: row.bank_name,
    staffRoleId: row.staff_role_id,
    status: row.status as GuildStatus,
    actionedBy: row.actioned_by,
    actionedAt: row.actioned_at ? DateTime.fromJSDate(row.actioned_at) : null,
    createdAt: DateTime.fromJSDate(row.created_at),
  };
}

export async function getGuild(id: string): Promise<Guild | null> {
  const result = await pool.query<GuildRow>('SELECT * FROM guilds WHERE id = $1', [id]);
  
  return result.rows[0] ? rowToGuild(result.rows[0]) : null;
}

export async function createGuild(
  id: string,
  bankName: string,
  staffRoleId: string,
): Promise<Guild> {
  const result = await pool.query<GuildRow>(
    `INSERT INTO guilds (id, bank_name, staff_role_id)
     VALUES ($1, $2, $3)
     RETURNING *`,
    [id, bankName, staffRoleId],
  );

  return rowToGuild(result.rows[0]);
}

export async function approveGuild(id: string, governorId: string): Promise<void> {
  await pool.query(
    `UPDATE guilds SET status = 'APPROVED', actioned_by = $1, actioned_at = NOW() WHERE id = $2`,
    [governorId, id],
  );
}

export async function rejectGuild(id: string, governorId: string): Promise<void> {
  await pool.query(
    `UPDATE guilds SET status = 'REJECTED', actioned_by = $1, actioned_at = NOW() WHERE id = $2`,
    [governorId, id],
  );
}

export async function resubmitGuild(
  id: string,
  bankName: string,
  staffRoleId: string,
): Promise<Guild> {
  const result = await pool.query<GuildRow>(
    `UPDATE guilds
     SET bank_name = $2, staff_role_id = $3, status = 'PENDING', actioned_by = NULL, actioned_at = NULL
     WHERE id = $1
     RETURNING *`,
    [id, bankName, staffRoleId],
  );
  
  return rowToGuild(result.rows[0]);
}
