import { describe, expect, it, vi } from 'vitest';

// Importing discord.ts pulls in minecraft.ts, which throws at load without
// PLAYERDB_USER_AGENT. Mock it so only the UNKNOWN_HEAD_UUID export is provided.
vi.mock('@/api/minecraft.js', () => ({
  UNKNOWN_HEAD_UUID: '606e2ff0-ed77-4842-9d6c-e1d3321c7838',
}));

import type { User } from 'discord.js';

import { buildBodyUrl, sendDirectMessage } from '@/api/discord.js';

describe('buildBodyUrl', () => {
  it('builds a crafthead body url for a uuid', () => {
    expect(buildBodyUrl('853c80ef-3c37-49fd-aa49-938b674adae6')).toBe(
      'https://crafthead.net/body/853c80ef-3c37-49fd-aa49-938b674adae6',
    );
  });
});

describe('sendDirectMessage', () => {
  it('suppresses the DM when NODE_ENV is not production', async () => {
    vi.stubEnv('NODE_ENV', 'staging');
    const send = vi.fn().mockResolvedValue(undefined);
    const user = { id: '123', send } as unknown as User;

    await sendDirectMessage(user, 'hello');

    expect(send).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });

  it('sends the DM when NODE_ENV is production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const send = vi.fn().mockResolvedValue(undefined);
    const user = { id: '123', send } as unknown as User;

    await sendDirectMessage(user, 'hello');

    expect(send).toHaveBeenCalledWith('hello');
    vi.unstubAllEnvs();
  });
});
