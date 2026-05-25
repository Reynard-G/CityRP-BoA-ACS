import { InteractionHandler, InteractionHandlerTypes } from '@sapphire/framework';
import type { ButtonInteraction } from 'discord.js';

import { getOpenTradelines } from '@/db/queries/tradelines.js';
import { buildReportModal } from '@/interaction-handlers/modals/reportSubmit.js';
import { PaymentStatus } from '@/types/index.js';

export const customId = 'report_edit';

export class ReportEditButton extends InteractionHandler {
  public constructor(context: InteractionHandler.LoaderContext) {
    super(context, { interactionHandlerType: InteractionHandlerTypes.Button });
  }

  public override parse(interaction: ButtonInteraction) {
    return interaction.customId.startsWith(customId) ? this.some() : this.none();
  }

  public async run(interaction: ButtonInteraction): Promise<void> {
    const guildId = interaction.guildId!;
    const openTradelines = await getOpenTradelines(guildId, 25);
    const parts = interaction.customId.split(':');

    if (parts.length < 6) {
      await interaction.showModal(buildReportModal(openTradelines));
      return;
    }

    const [, tradelineIdStr, paymentStatus, outstandingBalStr, sbbStr] = parts;
    await interaction.showModal(
      buildReportModal(openTradelines, {
        tradelineId: parseInt(tradelineIdStr, 10),
        paymentStatus: paymentStatus as PaymentStatus,
        outstandingBal: parseFloat(outstandingBalStr),
        qualifiesSbb: sbbStr === '1',
      }),
    );
  }
}
