import { describe, expect, it, vi } from 'vitest';

// Importing discord.ts pulls in minecraft.ts, which throws at load without
// PLAYERDB_USER_AGENT. Mock it so only the UNKNOWN_HEAD_UUID export is provided.
vi.mock('@/api/minecraft.js', () => ({
  UNKNOWN_HEAD_UUID: '606e2ff0-ed77-4842-9d6c-e1d3321c7838',
}));

import type { User } from 'discord.js';

import { buildBodyUrl, buildHeadUrl, sendDirectMessage } from '@/api/discord.js';

const MHF_QUESTION_UUID = '606e2ff0-ed77-4842-9d6c-e1d3321c7838';
const NOTCH_UUID = '069a79f4-44e9-4726-a5be-fca90e38aaf5';

describe('buildHeadUrl', () => {
  it('builds a crafthead helm url for a uuid', () => {
    expect(buildHeadUrl(NOTCH_UUID)).toBe(`https://crafthead.net/helm/${NOTCH_UUID}`);
  });

  it('falls back to the placeholder head for null', () => {
    expect(buildHeadUrl(null)).toBe(`https://crafthead.net/helm/${MHF_QUESTION_UUID}`);
  });

  it('falls back to the placeholder head for undefined', () => {
    expect(buildHeadUrl(undefined)).toBe(`https://crafthead.net/helm/${MHF_QUESTION_UUID}`);
  });
});

describe('buildBodyUrl', () => {
  it('builds a crafthead body url for a uuid', () => {
    expect(buildBodyUrl(NOTCH_UUID)).toBe(`https://crafthead.net/body/${NOTCH_UUID}`);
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
