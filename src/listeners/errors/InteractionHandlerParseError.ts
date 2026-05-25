import { Events, type InteractionHandlerParseError, Listener } from '@sapphire/framework';

import logger from '@/logger.js';

export class InteractionHandlerParseErrorListener extends Listener {
  public constructor(context: Listener.LoaderContext) {
    super(context, { event: Events.InteractionHandlerParseError });
  }

  public run(err: unknown, { interaction, handler }: InteractionHandlerParseError): void {
    const commonContext = {
      userId: interaction.user.id,
      guildId: interaction.guildId,
      interactionType: interaction.type,
      customId:
        interaction.isMessageComponent() || interaction.isModalSubmit()
          ? interaction.customId
          : undefined,
      handlerName: handler.name,
    };

    logger.error({ err, ...commonContext }, 'Interaction handler parse error');
  }
}
