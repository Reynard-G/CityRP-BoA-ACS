import { ActionRowBuilder, ButtonBuilder } from '@discordjs/builders';
import { ButtonStyle } from 'discord-api-types/v10';

export const CITIZEN_CANCEL_ID = 'citizen_cancel';

/**
 * Builds the Confirm/Cancel action row shared by the register and update previews.
 * The confirm button carries flow-specific encoded state in its customId; cancel is shared.
 */
export function buildCitizenConfirmRow(confirmCustomId: string): ActionRowBuilder<ButtonBuilder> {
  const confirm = new ButtonBuilder()
    .setCustomId(confirmCustomId)
    .setLabel('Confirm')
    .setStyle(ButtonStyle.Success);

  const cancel = new ButtonBuilder()
    .setCustomId(CITIZEN_CANCEL_ID)
    .setLabel('Cancel')
    .setStyle(ButtonStyle.Secondary);

  return new ActionRowBuilder<ButtonBuilder>().addComponents(confirm, cancel);
}
