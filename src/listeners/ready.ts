import { ApplicationCommandRegistries, Listener, RegisterBehavior } from '@sapphire/framework';
import { ActivityType, type Client, Events } from 'discord.js';

import logger from '@/logger.js';
import { startNotificationListener } from '@/utils/notificationListener.js';

const STATUSES = [
  { type: ActivityType.Custom, name: 'custom', state: 'Watching: the flow of capital' },
  { type: ActivityType.Custom, name: 'custom', state: 'Analyzing: credit worthiness' },
  { type: ActivityType.Custom, name: 'custom', state: "Monitoring: Azalea's GDP" },
  { type: ActivityType.Custom, name: 'custom', state: 'Scanning: for new loan applications' },
  { type: ActivityType.Custom, name: 'custom', state: 'Calculating: interest rate deltas' },
  { type: ActivityType.Custom, name: 'custom', state: 'Listening: to the pulse of the market' },
];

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

    let index = 0;
    setInterval(() => {
      const status = STATUSES[index];
      client.user.setActivity(status);
      index = (index + 1) % STATUSES.length;
    }, 60_000);

    // Set initial status
    client.user.setActivity(STATUSES[0]);
  }
}
