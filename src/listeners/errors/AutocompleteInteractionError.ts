import { Events, Listener } from '@sapphire/framework';
import type { AutocompleteInteraction } from 'discord.js';

import logger from '@/logger.js';

export class AutocompleteInteractionErrorListener extends Listener {
  public constructor(context: Listener.LoaderContext) {
    super(context, { event: Events.CommandAutocompleteInteractionError });
  }

  public run(err: unknown, { interaction }: { interaction: AutocompleteInteraction }): void {
    const commonContext = {
      userId: interaction.user.id,
      guildId: interaction.guildId,
      commandName: interaction.commandName,
      options: interaction.options.getFocused(true),
    };

    logger.error({ err, ...commonContext }, 'Autocomplete interaction error');
  }
}
