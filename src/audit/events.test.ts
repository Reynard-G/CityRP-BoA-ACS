import { describe, expect, it } from 'vitest';

import { AUDIT_SEVERITY } from '@/audit/events.js';
import { AuditEventType, AuditSeverity } from '@/types/index.js';

describe('AUDIT_SEVERITY', () => {
  it('assigns a severity to every event type', () => {
    for (const type of Object.values(AuditEventType)) {
      expect(AUDIT_SEVERITY[type]).toBeDefined();
    }
  });

  it('treats governor discretion and worker failures as ALERT', () => {
    expect(AUDIT_SEVERITY[AuditEventType.SCORE_ADJUSTED]).toBe(AuditSeverity.ALERT);
    expect(AUDIT_SEVERITY[AuditEventType.CITIZEN_UNLINKED]).toBe(AuditSeverity.ALERT);
    expect(AUDIT_SEVERITY[AuditEventType.BANK_REJECTED]).toBe(AuditSeverity.ALERT);
    expect(AUDIT_SEVERITY[AuditEventType.WORKER_RUN_FAILED]).toBe(AuditSeverity.ALERT);
  });

  it('treats routine self-service actions as INFO', () => {
    expect(AUDIT_SEVERITY[AuditEventType.CITIZEN_REGISTERED]).toBe(AuditSeverity.INFO);
    expect(AUDIT_SEVERITY[AuditEventType.CITIZEN_IGN_UPDATED]).toBe(AuditSeverity.INFO);
    expect(AUDIT_SEVERITY[AuditEventType.WORKER_RUN_SUCCEEDED]).toBe(AuditSeverity.INFO);
  });

  it('treats credit-affecting bank actions as NOTICE', () => {
    expect(AUDIT_SEVERITY[AuditEventType.TRADELINE_OPENED]).toBe(AuditSeverity.NOTICE);
    expect(AUDIT_SEVERITY[AuditEventType.TRADELINE_UPDATE_SUBMITTED]).toBe(AuditSeverity.NOTICE);
    expect(AUDIT_SEVERITY[AuditEventType.HARD_INQUIRY_APPLIED]).toBe(AuditSeverity.NOTICE);
  });
});
