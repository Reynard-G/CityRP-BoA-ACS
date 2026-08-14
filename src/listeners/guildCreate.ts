import { Listener } from '@sapphire/framework';
import { Events, type Guild } from 'discord.js';

import { getGuild } from '@/db/queries/guilds.js';
import logger from '@/logger.js';
import { infoEmbed } from '@/ui/embeds.js';

export class GuildCreateListener extends Listener {
  public constructor(context: Listener.LoaderContext) {
    super(context, { event: Events.GuildCreate });
  }

  public async run(guild: Guild): Promise<void> {
    logger.info({ guildId: guild.id, guildName: guild.name }, 'Bot joined new guild');

    const existing = await getGuild(guild.id);
    if (existing) return;

    const approvalChannelId = process.env.BOA_AUDIT_LOG_CHANNEL_ID;
    if (!approvalChannelId) {
      logger.warn({}, 'BOA_AUDIT_LOG_CHANNEL_ID not set, cannot notify BoA of new guild');
      return;
    }

    try {
      const approvalChannel = await guild.client.channels.fetch(approvalChannelId);
      if (!approvalChannel || !approvalChannel.isSendable()) {
        logger.warn(
          { approvalChannelId, guildId: guild.id },
          'Approval channel not found or not sendable for guildCreate notification',
        );
        return;
      }

      const embed = infoEmbed('Bot Joined New Guild').addFields(
        { name: 'Guild Name', value: guild.name, inline: true },
        { name: 'Guild ID', value: guild.id, inline: true },
        { name: 'Member Count', value: String(guild.memberCount), inline: true },
      );

      await approvalChannel.send({ embeds: [embed] });
    } catch (err) {
      logger.warn(
        { guildId: guild.id, err },
        'Failed to send guildCreate notification to BoA channel',
      );
    }
  }
}
