import { AuditSeverity } from '@/types/index.js';

export const MAX_INFO_ATTEMPTS = 3;

/**
 * INFO events are droppable so a permanently unrenderable row cannot wedge the
 * queue. NOTICE and ALERT are retried until delivered. Giving up never deletes the
 * row; it only stops selecting it for delivery.
 */
export function shouldRetry(severity: AuditSeverity, attempts: number): boolean {
  if (severity === AuditSeverity.INFO) return attempts < MAX_INFO_ATTEMPTS;
  return true;
}
