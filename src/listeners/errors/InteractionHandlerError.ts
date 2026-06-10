import { Events, Listener } from '@sapphire/framework';
import type { Interaction } from 'discord.js';

import { handleError } from '@/listeners/errors/_shared.js';

export class InteractionHandlerErrorListener extends Listener {
  public constructor(context: Listener.LoaderContext) {
    super(context, { event: Events.InteractionHandlerError });
  }

  public async run(error: unknown, { interaction }: { interaction: Interaction }): Promise<void> {
    await handleError(error, interaction);
  }
}
