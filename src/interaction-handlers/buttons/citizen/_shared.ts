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
    .setStyle(ButtonStyle.Secondary)
    .setEmoji({ name: 'check', id: '1497349032320831610' });

  const cancel = new ButtonBuilder()
    .setCustomId(CITIZEN_CANCEL_ID)
    .setLabel('Cancel')
    .setStyle(ButtonStyle.Secondary)
    .setEmoji({ name: 'x_mark', id: '1497349030210965626' });

  return new ActionRowBuilder<ButtonBuilder>().addComponents(confirm, cancel);
}
