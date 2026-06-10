import { InteractionHandler, InteractionHandlerTypes } from '@sapphire/framework';
import type { ButtonInteraction } from 'discord.js';

import { infoEmbed } from '@/ui/embeds.js';

import { CITIZEN_CANCEL_ID } from '@/interaction-handlers/buttons/citizen/_shared.js';

export const customId = CITIZEN_CANCEL_ID;

export class CitizenCancelButton extends InteractionHandler {
  public constructor(context: InteractionHandler.LoaderContext) {
    super(context, { interactionHandlerType: InteractionHandlerTypes.Button });
  }

  public override parse(interaction: ButtonInteraction) {
    return interaction.customId === customId ? this.some() : this.none();
  }

  public async run(interaction: ButtonInteraction): Promise<void> {
    await interaction.deferUpdate();

    await interaction.editReply({
      embeds: [infoEmbed('Cancelled', 'Account linking cancelled.')],
      components: [],
      // Clear the confirm preview's image attachment.
      files: [],
    });
  }
}
