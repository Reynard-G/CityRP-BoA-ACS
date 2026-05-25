import { SlashCommandSubcommandBuilder } from '@discordjs/builders';
import { Subcommand } from '@sapphire/plugin-subcommands';
import { MessageFlags } from 'discord-api-types/v10';
import { AttachmentBuilder } from 'discord.js';

import {
  getCitizen,
  getCitizenByMinecraftUuid,
  getOrCreateCitizen,
  setCitizenMinecraft,
  unlinkCitizenMinecraft,
  updateCitizenIgnCache,
} from '@/db/queries/citizens.js';
import logger from '@/logger.js';
import {
  buildCitizenAccountCard,
  buildCitizenUnlinkCard,
} from '@/ui/cards/citizen.js';
import { buildHeadUrl, fetchDisplayName } from '@/api/discord.js';
import { warningEmbed } from '@/ui/embeds.js';
import { lookupByIGN } from '@/api/minecraft.js';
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

    await setCitizenMinecraft(interaction.user.id, uuid, username);

    const headUrl = buildHeadUrl(uuid);
    const displayName = await fetchDisplayName(
      interaction,
      interaction.user.id,
      interaction.user.username,
    );

    const buffer = await buildCitizenAccountCard({
      title: 'MINECRAFT ACCOUNT LINKED',
      displayName,
      username: interaction.user.username,
      ign: username,
      uuid,
      headUrl,
    });
    const attachment = new AttachmentBuilder(buffer, { name: 'citizen-account.webp' });

    await interaction.editReply({ files: [attachment] });

    logger.info(
      { citizenId: interaction.user.id, minecraftUuid: uuid, ign: username },
      'IGN linked',
    );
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

    const isRename = newUuid === citizen.minecraftUuid;

    if (isRename) {
      await updateCitizenIgnCache(interaction.user.id, newUsername);
    } else {
      await setCitizenMinecraft(interaction.user.id, newUuid, newUsername);
    }

    const headUrl = buildHeadUrl(newUuid);
    const displayName = await fetchDisplayName(
      interaction,
      interaction.user.id,
      interaction.user.username,
    );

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

    await interaction.editReply({ files: [attachment] });

    if (isRename) {
      logger.info(
        { citizenId: interaction.user.id, minecraftUuid: newUuid, ign: newUsername },
        'IGN updated',
      );
    } else {
      logger.warn(
        { citizenId: interaction.user.id, minecraftUuid: newUuid, ign: newUsername },
        'Minecraft account UUID changed',
      );
    }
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
