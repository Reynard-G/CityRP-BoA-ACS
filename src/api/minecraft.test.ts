import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// minecraft.ts throws at load without PLAYERDB_USER_AGENT, so it must be set
// before the import is evaluated.
vi.hoisted(() => {
  process.env.PLAYERDB_USER_AGENT = 'test-suite';
});

vi.mock('@/db/queries/citizens.js', () => ({
  getCitizenByMinecraftUuid: vi.fn(),
  updateCitizenIgnCache: vi.fn(),
}));

import { lookupByIGN } from '@/api/minecraft.js';

const NOTCH_UUID = '069a79f4-44e9-4726-a5be-fca90e38aaf5';

function mockFetchResponse(status: number, body: unknown): void {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
    ),
  );
}

describe('lookupByIGN', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns uuid and canonical username for an existing player', async () => {
    mockFetchResponse(200, {
      code: 'player.found',
      message: 'Successfully found player by given ID.',
      success: true,
      data: {
        player: {
          username: 'Notch',
          id: NOTCH_UUID,
          raw_id: NOTCH_UUID.replaceAll('-', ''),
          avatar: 'https://crafthead.net/avatar/notch',
        },
      },
    });

    await expect(lookupByIGN('notch')).resolves.toEqual({
      uuid: NOTCH_UUID,
      username: 'Notch',
    });
  });

  it('returns null for a 400 not-found response', async () => {
    mockFetchResponse(400, {
      message: 'No Minecraft user could be found.',
      code: 'minecraft.invalid_username',
      data: {},
      success: false,
      error: false,
    });

    await expect(lookupByIGN('milklegende')).resolves.toBeNull();
  });

  it('throws on a 500 upstream failure', async () => {
    mockFetchResponse(500, {
      message: 'Mojang API lookup failed.',
      code: 'minecraft.api_failure',
      data: {},
      success: false,
      error: true,
    });

    await expect(lookupByIGN('somename')).rejects.toThrow('PlayerDB');
  });
});
