import { InteractionHandler, InteractionHandlerTypes } from '@sapphire/framework';
import type { ButtonInteraction } from 'discord.js';

export const customId = 'bank_override_cancel';

export class BankOverrideCancelButton extends InteractionHandler {
  public constructor(context: InteractionHandler.LoaderContext) {
    super(context, { interactionHandlerType: InteractionHandlerTypes.Button });
  }

  public override parse(interaction: ButtonInteraction) {
    return interaction.customId === customId ? this.some() : this.none();
  }

  public async run(interaction: ButtonInteraction): Promise<void> {
    await interaction.update({ embeds: [], components: [], content: 'Override cancelled.' });
  }
}
