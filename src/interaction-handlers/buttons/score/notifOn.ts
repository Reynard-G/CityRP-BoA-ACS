import { InteractionHandler, InteractionHandlerTypes } from '@sapphire/framework';
import { MessageFlags } from 'discord-api-types/v10';
import type { ButtonInteraction } from 'discord.js';

import { getCitizen, updateNotificationPreference } from '@/db/queries/citizens.js';
import { errorEmbed } from '@/ui/embeds.js';
import { renderScoreCheck } from '@/ui/views/scoreCheck.js';

export const customId = 'score_notif_on_';

export class ScoreNotifOnButton extends InteractionHandler {
  public constructor(context: InteractionHandler.LoaderContext) {
    super(context, { interactionHandlerType: InteractionHandlerTypes.Button });
  }

  public override parse(interaction: ButtonInteraction) {
    return interaction.customId.startsWith(customId) ? this.some() : this.none();
  }

  public async run(interaction: ButtonInteraction): Promise<void> {
    const targetId = interaction.customId.slice(customId.length);

    if (interaction.user.id !== targetId) {
      await interaction.reply({
        flags: MessageFlags.Ephemeral,
        embeds: [
          errorEmbed('Permission Denied', 'You can only change your own notification preferences.'),
        ],
      });
      return;
    }

    await interaction.deferUpdate();

    const citizen = await getCitizen(targetId);
    if (!citizen) {
      await interaction.followUp({
        flags: MessageFlags.Ephemeral,
        embeds: [errorEmbed('User Not Found', 'No credit record exists for this user.')],
      });
      return;
    }

    await updateNotificationPreference(targetId, true);
    await renderScoreCheck(interaction, citizen, true);
  }
}
