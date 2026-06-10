import { Listener } from '@sapphire/framework';
import { SubcommandPluginEvents } from '@sapphire/plugin-subcommands';
import type { Interaction } from 'discord.js';

import { handleError } from '@/listeners/errors/_shared.js';

export class ChatInputSubcommandErrorListener extends Listener {
  public constructor(context: Listener.LoaderContext) {
    super(context, { event: SubcommandPluginEvents.ChatInputSubcommandError });
  }

  public async run(error: unknown, { interaction }: { interaction: Interaction }): Promise<void> {
    await handleError(error, interaction);
  }
}
