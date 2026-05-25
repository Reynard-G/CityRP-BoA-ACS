import { InteractionHandler, InteractionHandlerTypes } from '@sapphire/framework';
import { MessageFlags } from 'discord-api-types/v10';
import type { ButtonInteraction } from 'discord.js';

import { processBankRegistration } from '@/interaction-handlers/buttons/bank/_shared.js';
import { GuildStatus } from '@/types/index.js';
import { errorEmbed } from '@/ui/embeds.js';
import { isBoAGuild, isGovernor } from '@/utils/permissions.js';

export const customId = 'bank_approve_';

export class BankApproveButton extends InteractionHandler {
  public constructor(context: InteractionHandler.LoaderContext) {
    super(context, { interactionHandlerType: InteractionHandlerTypes.Button });
  }

  public override parse(interaction: ButtonInteraction) {
    return interaction.customId.startsWith(customId) ? this.some() : this.none();
  }

  public async run(interaction: ButtonInteraction): Promise<void> {
    const targetGuildId = interaction.customId.slice(customId.length);

    // Permission check before deferring so failures use reply(), not editReply()
    if (!isBoAGuild(interaction) || !isGovernor(interaction)) {
      await interaction.reply({
        flags: MessageFlags.Ephemeral,
        embeds: [
          errorEmbed(
            'Permission Denied',
            'Only BoA Governors in the Bank of Azalea can approve registrations.',
          ),
        ],
      });
      return;
    }

    await interaction.deferUpdate();
    await processBankRegistration(interaction, targetGuildId, GuildStatus.APPROVED, false);
  }
}
