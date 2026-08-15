import { EmbedBuilder } from '@discordjs/builders';

import { AUDIT_SEVERITY, type AuditEvent } from '@/audit/events.js';
import { AuditEventType, AuditSeverity } from '@/types/index.js';
import { Colors } from '@/ui/colors.js';
import { formatMoney, formatPaymentStatus } from '@/utils/formatters.js';

const SEVERITY_COLORS: Record<AuditSeverity, number> = {
  [AuditSeverity.INFO]: Colors.Primary,
  [AuditSeverity.NOTICE]: Colors.Pending,
  [AuditSeverity.ALERT]: Colors.Error,
};

type Rendered = { title: string; lines: string[] };

function formatCounts(counts: Record<string, number>): string {
  const entries = Object.entries(counts);
  if (entries.length === 0) return 'no counts reported';
  return entries.map(([key, value]) => `${key}: ${value}`).join(', ');
}

function describe(event: AuditEvent): Rendered {
  switch (event.type) {
    case AuditEventType.CITIZEN_REGISTERED:
      return {
        title: 'Citizen Registered',
        lines: [
          `**Citizen:** <@${event.citizenId}>`,
          `**Minecraft IGN:** ${event.ign}`,
          `**UUID:** \`${event.uuid}\``,
        ],
      };
    case AuditEventType.CITIZEN_IGN_UPDATED:
      return {
        title: 'Minecraft Account Updated',
        lines: [
          `**Citizen:** <@${event.citizenId}>`,
          `**Previous IGN:** ${event.previousIgn ?? 'none'}`,
          `**New IGN:** ${event.ign}`,
          `**UUID:** \`${event.uuid}\``,
        ],
      };
    case AuditEventType.CITIZEN_UNLINKED:
      return {
        title: 'Minecraft Account Unlinked',
        lines: [
          `**Citizen:** <@${event.citizenId}>`,
          `**Previous IGN:** ${event.previousIgn ?? 'none'}`,
          `**Unlinked by:** <@${event.actorId}>`,
        ],
      };
    case AuditEventType.BANK_REGISTRATION_SUBMITTED:
      return {
        title: event.resubmission ? 'Bank Registration Resubmitted' : 'Bank Registration Submitted',
        lines: [
          `**Bank:** ${event.bankName}`,
          `**Guild:** \`${event.guildId}\``,
          `**Submitted by:** <@${event.actorId}>`,
        ],
      };
    case AuditEventType.BANK_APPROVED:
      return {
        title: 'Bank Approved',
        lines: [
          `**Bank:** ${event.bankName}`,
          `**Guild:** \`${event.guildId}\``,
          `**Approved by:** <@${event.actorId}>`,
        ],
      };
    case AuditEventType.BANK_REJECTED:
      return {
        title: 'Bank Rejected',
        lines: [
          `**Bank:** ${event.bankName}`,
          `**Guild:** \`${event.guildId}\``,
          `**Rejected by:** <@${event.actorId}>`,
        ],
      };
    case AuditEventType.TRADELINE_OPENED:
      return {
        title: 'Tradeline Opened',
        lines: [
          `**Tradeline ID:** \`${event.tradelineId}\``,
          `**Borrower:** <@${event.citizenId}>`,
          `**Original Principal:** ${formatMoney(event.amount)}`,
          `**Opened by:** <@${event.actorId}>`,
        ],
      };
    case AuditEventType.TRADELINE_CLOSED:
      return {
        title: 'Tradeline Closed',
        lines: [
          `**Tradeline ID:** \`${event.tradelineId}\``,
          `**Borrower:** <@${event.citizenId}>`,
          `**Original Principal:** ${formatMoney(event.originalBal)}`,
          `**Closed by:** <@${event.actorId}>`,
        ],
      };
    case AuditEventType.TRADELINE_UPDATE_SUBMITTED:
      return {
        title: 'Report Submitted',
        lines: [
          `**Tradeline ID:** \`${event.tradelineId}\``,
          `**Borrower:** <@${event.citizenId}>`,
          `**Month:** ${event.month} (batch \`${event.batchId}\`)`,
          `**Payment Status:** ${formatPaymentStatus(event.paymentStatus)}`,
          `**Outstanding:** ${formatMoney(event.outstandingBal)}`,
          `**Qualifies for SBB:** ${event.qualifiesForSbb ? 'Yes' : 'No'}`,
          `**Submitted by:** <@${event.actorId}>`,
        ],
      };
    case AuditEventType.SCORE_ADJUSTED:
      return {
        title: 'Score Adjusted',
        lines: [
          `**Citizen:** <@${event.citizenId}>`,
          `**Score:** ${event.oldScore} -> ${event.newScore} (${event.effectiveDelta >= 0 ? '+' : ''}${event.effectiveDelta})`,
          `**Reason:** ${event.reason}`,
          `**Adjusted by:** <@${event.actorId}>`,
        ],
      };
    case AuditEventType.HARD_INQUIRY_APPLIED:
      return {
        title: 'Hard Inquiry Applied',
        lines: [
          `**Citizen:** <@${event.citizenId}>`,
          `**Score:** ${event.oldScore} -> ${event.newScore} (${event.effectiveDelta})`,
          `**Guild:** \`${event.guildId}\``,
          `**Applied by:** <@${event.actorId}>`,
        ],
      };
    case AuditEventType.WORKER_RUN_SUCCEEDED:
      return {
        title: 'Worker Run Complete',
        lines: [
          `**Worker:** ${event.worker}`,
          `**Duration:** ${event.durationMs}ms`,
          `**Counts:** ${formatCounts(event.counts)}`,
        ],
      };
    case AuditEventType.WORKER_RUN_FAILED:
      return {
        title: 'Worker Run Failed',
        lines: [
          `**Worker:** ${event.worker}`,
          `**Duration:** ${event.durationMs}ms`,
          `**Counts:** ${formatCounts(event.counts)}`,
          `**Error:** ${event.error}`,
        ],
      };
    default: {
      const exhaustive: never = event;
      throw new Error(`Unhandled audit event: ${JSON.stringify(exhaustive)}`);
    }
  }
}

export function renderAuditEmbed(event: AuditEvent): EmbedBuilder {
  const { title, lines } = describe(event);
  return new EmbedBuilder()
    .setColor(SEVERITY_COLORS[AUDIT_SEVERITY[event.type]])
    .setTitle(title)
    .setDescription(lines.join('\n'))
    .setTimestamp();
}
