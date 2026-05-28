import type { ChatInputCommandInteraction } from 'discord.js';

import logger from '@/logger.js';

export function logCommandSuccess(interaction: ChatInputCommandInteraction): void {
  const group = interaction.options.getSubcommandGroup(false);
  const sub = interaction.options.getSubcommand(false);
  const command = [interaction.commandName, group, sub].filter(Boolean).join(' ');

  logger.info(
    { command, userId: interaction.user.id, guildId: interaction.guildId },
    'Command executed',
  );
}
