import { Listener } from '@sapphire/framework';
import { SubcommandPluginEvents } from '@sapphire/plugin-subcommands';
import type { ChatInputCommandInteraction } from 'discord.js';

import { logCommandSuccess } from '@/listeners/success/_shared.js';

export class ChatInputSubcommandSuccessListener extends Listener {
  public constructor(context: Listener.LoaderContext) {
    super(context, { event: SubcommandPluginEvents.ChatInputSubcommandSuccess });
  }

  public run(interaction: ChatInputCommandInteraction): void {
    logCommandSuccess(interaction);
  }
}
