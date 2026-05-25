import { MessageFlags } from 'discord-api-types/v10';
import type { Interaction } from 'discord.js';

import logger from '@/logger.js';
import { errorEmbed, warningEmbed } from '@/ui/embeds.js';
import { NotFoundError, PermissionError, ValidationError } from '@/utils/errors.js';

export async function handleError(err: unknown, interaction: Interaction): Promise<void> {
  if (!interaction.isRepliable()) return;

  const commandName = ((): string | undefined => {
    if (interaction.isChatInputCommand() || interaction.isAutocomplete()) {
      const group = interaction.options.getSubcommandGroup(false);
      const sub = interaction.options.getSubcommand(false);
      return [interaction.commandName, group, sub].filter(Boolean).join(' ');
    }
    return interaction.isContextMenuCommand() ? interaction.commandName : undefined;
  })();

  const commonContext = {
    userId: interaction.user.id,
    guildId: interaction.guildId,
    interactionType: interaction.type,
    customId:
      interaction.isMessageComponent() || interaction.isModalSubmit()
        ? interaction.customId
        : undefined,
    commandName,
  };

  let embed;

  if (err instanceof PermissionError) {
    logger.warn({ ...commonContext, reason: err.message }, 'Permission denied');
    embed = errorEmbed('Permission Denied', err.message);
  } else if (err instanceof ValidationError) {
    logger.warn({ ...commonContext, reason: err.message }, 'Validation error');
    embed = warningEmbed('Validation Error', err.message);
  } else if (err instanceof NotFoundError) {
    logger.warn({ ...commonContext, reason: err.message }, 'Not found');
    embed = warningEmbed('Not Found', err.message);
  } else {
    logger.error({ err, ...commonContext }, 'Unhandled interaction error');
    embed = errorEmbed(
      'Something Went Wrong',
      'An unexpected error occurred. Please try again later.',
    );
  }

  try {
    if (interaction.replied) {
      await interaction.followUp({ embeds: [embed], flags: MessageFlags.Ephemeral });
    } else if (interaction.deferred) {
      if (interaction.isButton()) {
        await interaction.followUp({ embeds: [embed], flags: MessageFlags.Ephemeral });
      } else {
        await interaction.editReply({ embeds: [embed] });
      }
    } else {
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }
  } catch (error) {
    logger.error(
      { err: error, originalErr: err, ...commonContext },
      'Failed to send error response to user',
    );
  }
}
