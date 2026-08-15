import { describe, expect, it } from 'vitest';

import { MAX_INFO_ATTEMPTS, MAX_NONINFO_ATTEMPTS, shouldRetry } from '@/audit/retry.js';
import { AuditSeverity } from '@/types/index.js';

describe('shouldRetry', () => {
  it('retries ALERT and NOTICE events below the non-INFO attempt ceiling', () => {
    expect(shouldRetry(AuditSeverity.ALERT, 99)).toBe(true);
    expect(shouldRetry(AuditSeverity.NOTICE, 99)).toBe(true);
    expect(shouldRetry(AuditSeverity.ALERT, MAX_NONINFO_ATTEMPTS - 1)).toBe(true);
    expect(shouldRetry(AuditSeverity.NOTICE, MAX_NONINFO_ATTEMPTS - 1)).toBe(true);
  });

  it('gives up on ALERT and NOTICE events at or above the non-INFO ceiling', () => {
    expect(shouldRetry(AuditSeverity.ALERT, MAX_NONINFO_ATTEMPTS)).toBe(false);
    expect(shouldRetry(AuditSeverity.ALERT, MAX_NONINFO_ATTEMPTS + 1)).toBe(false);
    expect(shouldRetry(AuditSeverity.NOTICE, MAX_NONINFO_ATTEMPTS)).toBe(false);
    expect(shouldRetry(AuditSeverity.NOTICE, MAX_NONINFO_ATTEMPTS + 1)).toBe(false);
  });

  it('retries INFO events below the attempt ceiling', () => {
    expect(shouldRetry(AuditSeverity.INFO, MAX_INFO_ATTEMPTS - 1)).toBe(true);
  });

  it('gives up on INFO events at the ceiling', () => {
    expect(shouldRetry(AuditSeverity.INFO, MAX_INFO_ATTEMPTS)).toBe(false);
    expect(shouldRetry(AuditSeverity.INFO, MAX_INFO_ATTEMPTS + 1)).toBe(false);
  });
});
