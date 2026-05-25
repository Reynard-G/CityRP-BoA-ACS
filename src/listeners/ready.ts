import { ApplicationCommandRegistries, Listener, RegisterBehavior } from '@sapphire/framework';
import { type Client, Events } from 'discord.js';

import logger from '@/logger.js';
import { startNotificationListener } from '@/utils/notificationListener.js';

export class ReadyListener extends Listener<typeof Events.ClientReady> {
  public constructor(context: Listener.LoaderContext) {
    super(context, { event: Events.ClientReady, once: true });
  }

  public run(client: Client<true>): void {
    // Initial registration has already completed by the time this runs.
    // In dev, prevent HMR command reloads from triggering intermediate BulkOverwrites
    // that temporarily remove commands from Discord while pieces reload concurrently.
    if (process.env.NODE_ENV === 'development') {
      ApplicationCommandRegistries.setDefaultBehaviorWhenNotIdentical(
        RegisterBehavior.LogToConsole,
      );
    }

    logger.info(
      { username: client.user.username, guildCount: client.guilds.cache.size },
      'Bot ready',
    );

    startNotificationListener(client);
  }
}
