import { DateTime } from 'luxon';

import pool from '@/db/client.js';
import type { Tradeline, TradelineWithCitizen } from '@/types/index.js';

type TradelineRow = {
  id: number;
  guild_id: string;
  citizen_id: string;
  original_bal: string;
  opened_at: Date;
  opened_by: string;
  closed_at: Date | null;
  closed_by: string | null;
};

type TradelineWithCitizenRow = TradelineRow & {
  citizen_username: string;
  minecraft_ign: string | null;
};

function rowToTradeline(row: TradelineRow): Tradeline {
  return {
    id: row.id,
    guildId: row.guild_id,
    citizenId: row.citizen_id,
    originalBal: parseFloat(row.original_bal),
    openedAt: DateTime.fromJSDate(row.opened_at),
    openedBy: row.opened_by,
    closedAt: row.closed_at ? DateTime.fromJSDate(row.closed_at) : null,
    closedBy: row.closed_by,
  };
}

function rowToTradelineWithCitizen(row: TradelineWithCitizenRow): TradelineWithCitizen {
  return {
    ...rowToTradeline(row),
    citizenUsername: row.citizen_username,
    citizenIgn: row.minecraft_ign,
  };
}

export async function openTradeline(
  guildId: string,
  citizenId: string,
  originalBal: number,
  openedBy: string,
): Promise<Tradeline> {
  const result = await pool.query<TradelineRow>(
    `INSERT INTO tradelines (guild_id, citizen_id, original_bal, opened_by)
     VALUES ($1, $2, $3, $4)
     RETURNING *`,
    [guildId, citizenId, originalBal, openedBy],
  );
  return rowToTradeline(result.rows[0]);
}

/** Returns true if the tradeline was open and is now closed; false if it was already closed. */
export async function closeTradeline(id: number, closedBy: string): Promise<boolean> {
  const result = await pool.query(
    `UPDATE tradelines SET closed_at = NOW(), closed_by = $1
     WHERE id = $2 AND closed_at IS NULL`,
    [closedBy, id],
  );
  return (result.rowCount ?? 0) === 1;
}

export async function getOpenTradelines(
  guildId: string,
  limit?: number,
): Promise<TradelineWithCitizen[]> {
  const params: (string | number)[] = [guildId];
  let query = `SELECT t.*, c.username as citizen_username, c.minecraft_ign
     FROM tradelines t
     JOIN citizens c ON c.id = t.citizen_id
     WHERE t.guild_id = $1 AND t.closed_at IS NULL
     ORDER BY t.opened_at DESC`;

  if (limit !== undefined) {
    params.push(limit);
    query += ` LIMIT $${params.length}`;
  }

  const result = await pool.query<TradelineWithCitizenRow>(query, params);
  return result.rows.map(rowToTradelineWithCitizen);
}

export async function getTradeline(id: number): Promise<Tradeline | null> {
  const result = await pool.query<TradelineRow>(
    'SELECT * FROM tradelines WHERE id = $1',
    [id],
  );
  return result.rows[0] ? rowToTradeline(result.rows[0]) : null;
}
