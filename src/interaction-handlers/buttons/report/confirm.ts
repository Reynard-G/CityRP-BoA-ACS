import { InteractionHandler, InteractionHandlerTypes } from '@sapphire/framework';
import { MessageFlags } from 'discord-api-types/v10';
import { AttachmentBuilder, type ButtonInteraction } from 'discord.js';

import { emitAuditEvent } from '@/audit/emit.js';
import { getOrCreateReportBatch, recordTradelineUpdate } from '@/db/queries/reports.js';
import { getTradeline } from '@/db/queries/tradelines.js';
import logger from '@/logger.js';
import { AuditEventType, PaymentStatus } from '@/types/index.js';
import { buildReportSubmissionCard } from '@/ui/cards/report.js';
import { warningEmbed } from '@/ui/embeds.js';

export const customId = 'report_confirm';

export class ReportConfirmButton extends InteractionHandler {
  public constructor(context: InteractionHandler.LoaderContext) {
    super(context, { interactionHandlerType: InteractionHandlerTypes.Button });
  }

  public override parse(interaction: ButtonInteraction) {
    return interaction.customId.startsWith(customId) ? this.some() : this.none();
  }

  public async run(interaction: ButtonInteraction): Promise<void> {
    await interaction.deferUpdate();

    const userId = interaction.user.id;
    const parts = interaction.customId.split(':');

    if (parts.length < 6) {
      await interaction.followUp({
        flags: MessageFlags.Ephemeral,
        embeds: [
          warningEmbed(
            'Invalid Session',
            'Report data format is invalid. Please submit the form again.',
          ),
        ],
      });
      return;
    }

    const [, tradelineIdStr, paymentStatus, outstandingBalStr, sbbStr, month] = parts;
    const tradelineId = parseInt(tradelineIdStr, 10);
    const outstandingBal = parseFloat(outstandingBalStr);
    const qualifiesSbb = sbbStr === '1';
    const guildId = interaction.guildId!;

    if (isNaN(tradelineId) || !paymentStatus || isNaN(outstandingBal)) {
      await interaction.followUp({
        flags: MessageFlags.Ephemeral,
        embeds: [
          warningEmbed(
            'Invalid Data',
            'Report data could not be parsed. Please submit the form again.',
          ),
        ],
      });
      return;
    }

    const tradeline = await getTradeline(tradelineId);

    if (!tradeline || tradeline.guildId !== guildId) {
      await interaction.followUp({
        flags: MessageFlags.Ephemeral,
        embeds: [
          warningEmbed(
            'Tradeline Not Found',
            'The selected tradeline no longer exists or belongs to a different bank.',
          ),
        ],
      });
      return;
    }

    if (tradeline.closedAt !== null) {
      await interaction.followUp({
        flags: MessageFlags.Ephemeral,
        embeds: [
          warningEmbed(
            'Tradeline Closed',
            'This tradeline was closed after the report was previewed. Please submit again.',
          ),
        ],
      });
      return;
    }

    const reportBatch = await getOrCreateReportBatch(guildId, month);
    await recordTradelineUpdate(
      reportBatch.id,
      tradelineId,
      userId,
      paymentStatus as PaymentStatus,
      outstandingBal,
      qualifiesSbb,
    );

    await emitAuditEvent({
      type: AuditEventType.TRADELINE_UPDATE_SUBMITTED,
      actorId: userId,
      guildId,
      citizenId: tradeline.citizenId,
      tradelineId,
      batchId: reportBatch.id,
      month,
      paymentStatus: paymentStatus as PaymentStatus,
      outstandingBal,
      qualifiesForSbb: qualifiesSbb,
    });

    logger.info(
      { batchId: reportBatch.id, guildId, submittedBy: userId, month, tradelineId },
      'Tradeline update submitted',
    );

    const borrower = await interaction.client.users.fetch(tradeline.citizenId);
    const borrowerName = borrower ? `@${borrower.username}` : tradeline.citizenId;

    const buffer = await buildReportSubmissionCard({
      borrowerName,
      paymentStatus,
      outstandingBal,
      qualifiesSbb,
      month,
      submittedBy: interaction.user.username,
    });
    const attachment = new AttachmentBuilder(buffer, { name: 'report-submitted.webp' });

    await interaction.editReply({
      files: [attachment],
      components: [],
      embeds: [],
    });
  }
}
