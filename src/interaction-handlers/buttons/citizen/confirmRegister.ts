import { InteractionHandler, InteractionHandlerTypes } from '@sapphire/framework';
import { AttachmentBuilder, type ButtonInteraction } from 'discord.js';

import { buildHeadUrl, fetchDisplayName } from '@/api/discord.js';
import { emitAuditEvent } from '@/audit/emit.js';
import {
  getCitizenByMinecraftUuid,
  getOrCreateCitizen,
  setCitizenMinecraft,
} from '@/db/queries/citizens.js';
import logger from '@/logger.js';
import { AuditEventType } from '@/types/index.js';
import { buildCitizenAccountCard } from '@/ui/cards/citizen.js';
import { warningEmbed } from '@/ui/embeds.js';

export const customId = 'citizen_register_confirm';

export class CitizenRegisterConfirmButton extends InteractionHandler {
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
            'Registration data is invalid. Please run /citizen register again.',
          ),
        ],
        components: [],
        files: [],
      });
      return;
    }

    const [, uuid, username] = parts;

    // Re-validate (TOCTOU): state may have changed between preview and confirm.
    const citizen = await getOrCreateCitizen(userId, interaction.user.username);
    if (citizen.minecraftUuid !== null) {
      await interaction.editReply({
        embeds: [
          warningEmbed(
            'Already Linked',
            'You already have a Minecraft account linked. Use /citizen update to change it.',
          ),
        ],
        components: [],
        files: [],
      });
      return;
    }

    const existing = await getCitizenByMinecraftUuid(uuid);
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

    await setCitizenMinecraft(userId, uuid, username);

    await emitAuditEvent({
      type: AuditEventType.CITIZEN_REGISTERED,
      actorId: userId,
      citizenId: userId,
      ign: username,
      uuid,
    });

    const headUrl = buildHeadUrl(uuid);
    const displayName = await fetchDisplayName(interaction, userId, interaction.user.username);

    const buffer = await buildCitizenAccountCard({
      title: 'MINECRAFT ACCOUNT LINKED',
      displayName,
      username: interaction.user.username,
      ign: username,
      uuid,
      headUrl,
    });
    const attachment = new AttachmentBuilder(buffer, { name: 'citizen-account.webp' });

    await interaction.editReply({ files: [attachment], components: [], embeds: [] });

    logger.info({ citizenId: userId, minecraftUuid: uuid, ign: username }, 'IGN linked');
  }
}
