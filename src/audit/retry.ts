import { AuditSeverity } from '@/types/index.js';

export const MAX_INFO_ATTEMPTS = 3;

// NOTICE/ALERT are meant to be retried until delivered, but a row whose payload
// can never render (a poison row) would otherwise sit at the low-id end of the
// id-ordered flush window forever, permanently crowding out everything behind
// it. This ceiling is high enough to never affect a merely-transient failure.
export const MAX_NONINFO_ATTEMPTS = 1000;

/**
 * INFO events are droppable so a permanently unrenderable row cannot wedge the
 * queue. NOTICE and ALERT are retried until delivered, up to a much higher
 * ceiling that only a genuinely poison row would ever reach. Giving up never
 * deletes the row; it only stops selecting it for delivery.
 */
export function shouldRetry(severity: AuditSeverity, attempts: number): boolean {
  if (severity === AuditSeverity.INFO) return attempts < MAX_INFO_ATTEMPTS;
  return attempts < MAX_NONINFO_ATTEMPTS;
}
