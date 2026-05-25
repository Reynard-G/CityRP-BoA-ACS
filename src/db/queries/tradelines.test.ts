import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import pool from '@/db/client.js';
import { openTradeline, closeTradeline, getOpenTradelines, getTradeline } from './tradelines.js';

const TEST_GUILD_ID = 'test-guild-001';
const TEST_CITIZEN_ID = 'test-citizen-001';
const OPENED_BY = 'test-staff-001';

async function seed(): Promise<void> {
  await pool.query(
    `INSERT INTO guilds (id, bank_name, staff_role_id, status)
     VALUES ($1, 'Test Bank', 'role-001', 'APPROVED')
     ON CONFLICT (id) DO NOTHING`,
    [TEST_GUILD_ID],
  );
  await pool.query(
    `INSERT INTO citizens (id, username)
     VALUES ($1, 'TestUser')
     ON CONFLICT (id) DO NOTHING`,
    [TEST_CITIZEN_ID],
  );
}

async function cleanup(): Promise<void> {
  await pool.query('DELETE FROM tradelines WHERE guild_id = $1', [TEST_GUILD_ID]);
  await pool.query('DELETE FROM citizens WHERE id = $1', [TEST_CITIZEN_ID]);
  await pool.query('DELETE FROM guilds WHERE id = $1', [TEST_GUILD_ID]);
}

describe('tradelines queries', () => {
  beforeEach(seed);
  afterEach(cleanup);

  it('opens a tradeline and returns it', async () => {
    const tradeline = await openTradeline(TEST_GUILD_ID, TEST_CITIZEN_ID, 10000, OPENED_BY);
    expect(tradeline.guildId).toBe(TEST_GUILD_ID);
    expect(tradeline.citizenId).toBe(TEST_CITIZEN_ID);
    expect(tradeline.originalBal).toBe(10000);
    expect(tradeline.openedBy).toBe(OPENED_BY);
    expect(tradeline.closedAt).toBeNull();
  });

  it('closes an open tradeline', async () => {
    const tradeline = await openTradeline(TEST_GUILD_ID, TEST_CITIZEN_ID, 10000, OPENED_BY);
    const closed = await closeTradeline(tradeline.id, 'staff-closer');
    expect(closed).toBe(true);

    const fetched = await getTradeline(tradeline.id);
    expect(fetched?.closedAt).not.toBeNull();
    expect(fetched?.closedBy).toBe('staff-closer');
  });

  it('closing an already-closed tradeline returns false', async () => {
    const tradeline = await openTradeline(TEST_GUILD_ID, TEST_CITIZEN_ID, 10000, OPENED_BY);
    await closeTradeline(tradeline.id, 'staff-closer');
    const second = await closeTradeline(tradeline.id, 'staff-closer-2');
    expect(second).toBe(false);
  });

  it('getOpenTradelines returns only open tradelines with citizen info', async () => {
    const t1 = await openTradeline(TEST_GUILD_ID, TEST_CITIZEN_ID, 5000, OPENED_BY);
    const t2 = await openTradeline(TEST_GUILD_ID, TEST_CITIZEN_ID, 15000, OPENED_BY);
    await closeTradeline(t1.id, OPENED_BY);

    const open = await getOpenTradelines(TEST_GUILD_ID);
    expect(open).toHaveLength(1);
    expect(open[0].id).toBe(t2.id);
    expect(open[0].citizenUsername).toBe('TestUser');
  });

  it('getTradeline returns null for unknown id', async () => {
    const result = await getTradeline(999999);
    expect(result).toBeNull();
  });
});
