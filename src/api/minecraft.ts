import { DateTime } from 'luxon';

import { getCitizenByMinecraftUuid, updateCitizenIgnCache } from '@/db/queries/citizens.js';
import logger from '@/logger.js';

interface PlayerDBResponse {
  success: boolean;
  code: string;
  message: string;
  // Absent on success; false means "lookup worked, no such player",
  // true means a genuine upstream failure (e.g. Mojang API down)
  error?: boolean;
  data: {
    player: {
      username: string;
      id: string;
      raw_id: string;
      avatar: string;
    };
  } | null;
}

const _ua = process.env.PLAYERDB_USER_AGENT;
if (!_ua) {
  throw new Error('PLAYERDB_USER_AGENT environment variable is required');
}
// Capture as an explicitly-typed string so closures below see `string`, not `string | undefined`
const userAgent: string = _ua;

const PLAYERDB_BASE = 'https://playerdb.co/api/player/minecraft';
const IGN_CACHE_TTL_HOURS = 24;

// UUID for MHF_Question, used as a fallback player head when no IGN is linked
export const UNKNOWN_HEAD_UUID = '606e2ff0-ed77-4842-9d6c-e1d3321c7838';

/**
 * Resolves a Mojang UUID to an IGN, using a 24-hour DB cache.
 * Never throws, returns '[Unknown IGN]' if both API and cache fail.
 */
export async function resolveIGN(uuid: string): Promise<string> {
  const citizen = await getCitizenByMinecraftUuid(uuid);

  // Serve from cache if fresh
  if (
    citizen?.minecraftIgn &&
    citizen.ignUpdatedAt &&
    DateTime.now().diff(citizen.ignUpdatedAt, 'hours').hours < IGN_CACHE_TTL_HOURS
  ) {
    return citizen.minecraftIgn;
  }

  // Cache miss, call PlayerDB
  try {
    const response = await fetch(`${PLAYERDB_BASE}/${encodeURIComponent(uuid)}`, {
      headers: { 'User-Agent': userAgent },
    });
    logger.debug({ uuid, responseStatus: response.status }, 'PlayerDB IGN lookup');

    if (!response.ok) throw new Error(`PlayerDB returned ${String(response.status)}`);

    const data = (await response.json()) as PlayerDBResponse;
    if (!data.success || !data.data) throw new Error(`PlayerDB: ${data.message}`);

    const { username } = data.data.player;
    if (citizen) {
      await updateCitizenIgnCache(citizen.id, username);
    }
    return username;
  } catch (err) {
    logger.warn({ uuid, err }, 'PlayerDB IGN lookup failed, using cached fallback');
    return citizen?.minecraftIgn ?? '[Unknown IGN]';
  }
}

/**
 * Looks up a player by IGN and returns their UUID + canonical username.
 * Returns null if the player does not exist. Throws on network/server errors.
 */
export async function lookupByIGN(ign: string): Promise<{ uuid: string; username: string } | null> {
  const response = await fetch(`${PLAYERDB_BASE}/${encodeURIComponent(ign)}`, {
    headers: { 'User-Agent': userAgent },
  });
  logger.debug({ ign, responseStatus: response.status }, 'PlayerDB IGN->UUID lookup');

  if (response.status === 404) return null;
  if (!response.ok) {
    // PlayerDB reports nonexistent players as 400 with success:false and
    // error:false, not 404. Body may be non-JSON for gateway-level errors.
    const body = (await response.json().catch(() => null)) as PlayerDBResponse | null;
    if (body && !body.success && body.error === false) return null;
    throw new Error(`PlayerDB returned ${String(response.status)} for IGN: ${ign}`);
  }

  const data = (await response.json()) as PlayerDBResponse;
  if (!data.success || !data.data) return null;

  return { uuid: data.data.player.id, username: data.data.player.username };
}
