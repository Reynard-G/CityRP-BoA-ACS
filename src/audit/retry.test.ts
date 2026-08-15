import { describe, expect, it } from 'vitest';

import { MAX_INFO_ATTEMPTS, shouldRetry } from '@/audit/retry.js';
import { AuditSeverity } from '@/types/index.js';

describe('shouldRetry', () => {
  it('retries ALERT and NOTICE events regardless of attempts', () => {
    expect(shouldRetry(AuditSeverity.ALERT, 99)).toBe(true);
    expect(shouldRetry(AuditSeverity.NOTICE, 99)).toBe(true);
  });

  it('retries INFO events below the attempt ceiling', () => {
    expect(shouldRetry(AuditSeverity.INFO, MAX_INFO_ATTEMPTS - 1)).toBe(true);
  });

  it('gives up on INFO events at the ceiling', () => {
    expect(shouldRetry(AuditSeverity.INFO, MAX_INFO_ATTEMPTS)).toBe(false);
    expect(shouldRetry(AuditSeverity.INFO, MAX_INFO_ATTEMPTS + 1)).toBe(false);
  });
});
