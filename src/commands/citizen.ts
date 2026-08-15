import { SlashCommandSubcommandBuilder } from '@discordjs/builders';
import { Subcommand } from '@sapphire/plugin-subcommands';
import { MessageFlags } from 'discord-api-types/v10';
import { AttachmentBuilder } from 'discord.js';

import { buildBodyUrl } from '@/api/discord.js';
import { lookupByIGN } from '@/api/minecraft.js';
import { emitAuditEvent } from '@/audit/emit.js';
import {
  getCitizen,
  getCitizenByMinecraftUuid,
  getOrCreateCitizen,
  unlinkCitizenMinecraft,
} from '@/db/queries/citizens.js';
import { buildCitizenConfirmRow } from '@/interaction-handlers/buttons/citizen/_shared.js';
import logger from '@/logger.js';
import { AuditEventType } from '@/types/index.js';
import { buildCitizenConfirmCard, buildCitizenUnlinkCard } from '@/ui/cards/citizen.js';
import { warningEmbed } from '@/ui/embeds.js';
import { requireGovernor } from '@/utils/permissions.js';

export class CitizenCommand extends Subcommand {
  public constructor(context: Subcommand.LoaderContext, options: Subcommand.Options) {
    super(context, {
      ...options,
      name: 'citizen',
      description: 'Minecraft identity management commands',
      subcommands: [
        { name: 'register', chatInputRun: 'chatInputRegister' },
        { name: 'update', chatInputRun: 'chatInputUpdate' },
        { name: 'unlink', chatInputRun: 'chatInputUnlink' },
      ],
    });
  }

  public override registerApplicationCommands(registry: Subcommand.Registry): void {
    registry.registerChatInputCommand(builder =>
      builder
        .setName('citizen')
        .setDescription('Minecraft identity management commands')
        .setDMPermission(false)
        .addSubcommand((sub: SlashCommandSubcommandBuilder) =>
          sub
            .setName('register')
            .setDescription('Link your Minecraft account to your Discord account')
            .addStringOption(option =>
              option.setName('ign').setDescription('Your Minecraft in-game name').setRequired(true),
            ),
        )
        .addSubcommand((sub: SlashCommandSubcommandBuilder) =>
          sub
            .setName('update')
            .setDescription('Update your linked Minecraft account')
            .addStringOption(option =>
              option
                .setName('ign')
                .setDescription('Your new Minecraft in-game name')
                .setRequired(true),
            ),
        )
        .addSubcommand((sub: SlashCommandSubcommandBuilder) =>
          sub
            .setName('unlink')
            .setDescription('Unlink a Minecraft account from a Discord account (Governor only)')
            .addUserOption(option =>
              option
                .setName('user')
                .setDescription('The user whose Minecraft account to unlink (defaults to yourself)')
                .setRequired(false),
            ),
        ),
    );
  }

  public async chatInputRegister(
    interaction: Subcommand.ChatInputCommandInteraction,
  ): Promise<void> {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const ign = interaction.options.getString('ign', true);

    const citizen = await getOrCreateCitizen(interaction.user.id, interaction.user.username);

    if (citizen.minecraftUuid !== null) {
      await interaction.editReply({
        embeds: [
          warningEmbed(
            'Already Linked',
            'You already have a Minecraft account linked. Use /citizen update to change it.',
          ),
        ],
      });
      return;
    }

    const result = await lookupByIGN(ign);

    if (result === null) {
      await interaction.editReply({
        embeds: [
          warningEmbed('IGN Not Found', 'Could not find a Minecraft account with that username.'),
        ],
      });
      return;
    }

    const { uuid, username } = result;

    const existing = await getCitizenByMinecraftUuid(uuid);

    if (existing !== null && existing.id !== interaction.user.id) {
      await interaction.editReply({
        embeds: [
          warningEmbed(
            'UUID Already Linked',
            'That Minecraft account is already linked to another Discord user.',
          ),
        ],
      });
      return;
    }

    const bodyUrl = buildBodyUrl(uuid);

    const buffer = await buildCitizenConfirmCard({
      title: 'CONFIRM IDENTITY',
      ign: username,
      username: interaction.user.username,
      uuid,
      bodyUrl,
    });
    const attachment = new AttachmentBuilder(buffer, { name: 'citizen-confirm.webp' });
    const row = buildCitizenConfirmRow(`citizen_register_confirm:${uuid}:${username}`);

    await interaction.editReply({ files: [attachment], components: [row] });
  }

  public async chatInputUpdate(interaction: Subcommand.ChatInputCommandInteraction): Promise<void> {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const ign = interaction.options.getString('ign', true);

    const citizen = await getCitizen(interaction.user.id);

    if (citizen === null || citizen.minecraftUuid === null) {
      await interaction.editReply({
        embeds: [
          warningEmbed(
            'Not Linked',
            'You do not have a Minecraft account linked. Use /citizen register first.',
          ),
        ],
      });
      return;
    }

    const result = await lookupByIGN(ign);

    if (result === null) {
      await interaction.editReply({
        embeds: [
          warningEmbed('IGN Not Found', 'Could not find a Minecraft account with that username.'),
        ],
      });
      return;
    }

    const { uuid: newUuid, username: newUsername } = result;

    const existing = await getCitizenByMinecraftUuid(newUuid);

    if (existing !== null && existing.id !== interaction.user.id) {
      await interaction.editReply({
        embeds: [
          warningEmbed(
            'UUID Already Linked',
            'That Minecraft account is already linked to another Discord user.',
          ),
        ],
      });
      return;
    }

    const uuidChanged = newUuid !== citizen.minecraftUuid;

    const bodyUrl = buildBodyUrl(newUuid);

    const buffer = await buildCitizenConfirmCard({
      title: 'CONFIRM UPDATE',
      ign: newUsername,
      username: interaction.user.username,
      uuid: newUuid,
      bodyUrl,
      uuidChanged,
    });
    const attachment = new AttachmentBuilder(buffer, { name: 'citizen-confirm.webp' });
    const row = buildCitizenConfirmRow(`citizen_update_confirm:${newUuid}:${newUsername}`);

    await interaction.editReply({ files: [attachment], components: [row] });
  }

  public async chatInputUnlink(interaction: Subcommand.ChatInputCommandInteraction): Promise<void> {
    requireGovernor(interaction);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const targetUser = interaction.options.getUser('user') ?? interaction.user;
    const targetId = targetUser.id;

    const citizen = await getCitizen(targetId);

    if (citizen === null || citizen.minecraftUuid === null) {
      await interaction.editReply({
        embeds: [
          warningEmbed('Not Linked', `<@${targetId}> does not have a Minecraft account linked.`),
        ],
      });
      return;
    }

    await unlinkCitizenMinecraft(targetId);

    await emitAuditEvent({
      type: AuditEventType.CITIZEN_UNLINKED,
      actorId: interaction.user.id,
      citizenId: targetId,
      previousIgn: citizen.minecraftIgn,
    });

    const buffer = await buildCitizenUnlinkCard({
      username: targetUser.username,
      targetId,
      unlinkedBy: interaction.user.username,
    });
    const attachment = new AttachmentBuilder(buffer, { name: 'citizen-unlink.webp' });

    await interaction.editReply({ files: [attachment] });

    logger.info(
      { citizenId: targetId, unlinkedBy: interaction.user.id },
      'Minecraft account unlinked',
    );
  }
}
