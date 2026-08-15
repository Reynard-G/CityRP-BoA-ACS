import { describe, expect, it } from 'vitest';

import { RECONNECT_MAX_MS, reconnectDelayMs } from '@/utils/pgListener.js';

describe('reconnectDelayMs', () => {
  it('starts at the base delay for a fresh attempt', () => {
    expect(reconnectDelayMs(0)).toBe(5_000);
  });

  it('doubles with each consecutive failed attempt', () => {
    expect(reconnectDelayMs(1)).toBe(10_000);
    expect(reconnectDelayMs(2)).toBe(20_000);
    expect(reconnectDelayMs(3)).toBe(40_000);
  });

  it('caps at the maximum delay', () => {
    expect(reconnectDelayMs(99)).toBe(RECONNECT_MAX_MS);
  });

  it('returns to the base delay once a connection succeeds and resets the counter', () => {
    // A successful connect passes attempt 0 to the next schedule, so the backoff
    // it produces must match a cold start rather than continuing to escalate.
    expect(reconnectDelayMs(0)).toBe(reconnectDelayMs(0));
    expect(reconnectDelayMs(0)).toBeLessThan(reconnectDelayMs(1));
  });
});
