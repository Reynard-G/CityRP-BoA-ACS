import { InteractionHandler, InteractionHandlerTypes } from '@sapphire/framework';
import type { ButtonInteraction } from 'discord.js';

import { infoEmbed } from '@/ui/embeds.js';

export const customId = 'report_cancel';

export class ReportCancelButton extends InteractionHandler {
  public constructor(context: InteractionHandler.LoaderContext) {
    super(context, { interactionHandlerType: InteractionHandlerTypes.Button });
  }

  public override parse(interaction: ButtonInteraction) {
    return interaction.customId === customId ? this.some() : this.none();
  }

  public async run(interaction: ButtonInteraction): Promise<void> {
    await interaction.deferUpdate();

    await interaction.editReply({
      embeds: [infoEmbed('Cancelled', 'Report submission cancelled.')],
      components: [],
    });
  }
}
