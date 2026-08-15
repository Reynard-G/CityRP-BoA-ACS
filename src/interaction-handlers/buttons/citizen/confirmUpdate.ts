import { InteractionHandler, InteractionHandlerTypes } from '@sapphire/framework';
import { AttachmentBuilder, type ButtonInteraction } from 'discord.js';

import { buildHeadUrl, fetchDisplayName } from '@/api/discord.js';
import { emitAuditEvent } from '@/audit/emit.js';
import {
  getCitizen,
  getCitizenByMinecraftUuid,
  setCitizenMinecraft,
  updateCitizenIgnCache,
} from '@/db/queries/citizens.js';
import logger from '@/logger.js';
import { AuditEventType } from '@/types/index.js';
import { buildCitizenAccountCard } from '@/ui/cards/citizen.js';
import { warningEmbed } from '@/ui/embeds.js';

export const customId = 'citizen_update_confirm';

export class CitizenUpdateConfirmButton extends InteractionHandler {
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

    if (parts.length < 3) {
      await interaction.editReply({
        embeds: [
          warningEmbed(
            'Invalid Session',
            'Update data is invalid. Please run /citizen update again.',
          ),
        ],
        components: [],
        files: [],
      });
      return;
    }

    const [, newUuid, newUsername] = parts;

    // Re-validate (TOCTOU): the link may have been removed or changed since preview.
    const citizen = await getCitizen(userId);
    if (citizen === null || citizen.minecraftUuid === null) {
      await interaction.editReply({
        embeds: [
          warningEmbed(
            'Not Linked',
            'You do not have a Minecraft account linked. Use /citizen register first.',
          ),
        ],
        components: [],
        files: [],
      });
      return;
    }

    const existing = await getCitizenByMinecraftUuid(newUuid);
    if (existing !== null && existing.id !== userId) {
      await interaction.editReply({
        embeds: [
          warningEmbed(
            'UUID Already Linked',
            'That Minecraft account is already linked to another Discord user.',
          ),
        ],
        components: [],
        files: [],
      });
      return;
    }

    const isRename = newUuid === citizen.minecraftUuid;

    if (isRename) {
      await updateCitizenIgnCache(userId, newUsername);
    } else {
      await setCitizenMinecraft(userId, newUuid, newUsername);
    }

    await emitAuditEvent({
      type: AuditEventType.CITIZEN_IGN_UPDATED,
      actorId: userId,
      citizenId: userId,
      previousIgn: citizen.minecraftIgn,
      ign: newUsername,
      uuid: newUuid,
    });

    const headUrl = buildHeadUrl(newUuid);
    const displayName = await fetchDisplayName(interaction, userId, interaction.user.username);

    const buffer = await buildCitizenAccountCard({
      title: 'MINECRAFT ACCOUNT UPDATED',
      displayName,
      username: interaction.user.username,
      ign: newUsername,
      uuid: newUuid,
      uuidChanged: !isRename,
      headUrl,
    });
    const attachment = new AttachmentBuilder(buffer, { name: 'citizen-account.webp' });

    await interaction.editReply({ files: [attachment], components: [], embeds: [] });

    if (isRename) {
      logger.info({ citizenId: userId, minecraftUuid: newUuid, ign: newUsername }, 'IGN updated');
    } else {
      logger.warn(
        { citizenId: userId, minecraftUuid: newUuid, ign: newUsername },
        'Minecraft account UUID changed',
      );
    }
  }
}
