import type { Client, Interaction, MessageCreateOptions, MessagePayload, User } from 'discord.js';

import logger from '@/logger.js';
import { UNKNOWN_HEAD_UUID } from '@/api/minecraft.js';

/**
 * Sends a direct message to a user, but only in production. Cloned prod data in
 * staging/local carries real Discord IDs, so non-production environments must never
 * DM real users; the intended send is logged and dropped instead.
 */
export async function sendDirectMessage(
  user: User,
  payload: string | MessagePayload | MessageCreateOptions,
): Promise<void> {
  if (process.env.NODE_ENV !== 'production') {
    logger.info({ targetId: user.id }, 'Non-production: suppressed outbound DM');
    return;
  }
  await user.send(payload);
}

/**
 * Fetches the guild display name for a user. Falls back to `fallback` if the
 * member cannot be fetched (user left guild, DM context, etc.).
 */
export async function fetchDisplayName(
  interaction: Interaction,
  targetId: string,
  fallback: string,
): Promise<string> {
  try {
    const member = await interaction.guild!.members.fetch(targetId);
    return member.displayName;
  } catch {
    logger.debug({ targetId }, 'Could not fetch guild member, falling back to username');
    return fallback;
  }
}

/**
 * Builds a CraftHead helmet URL for a Mojang UUID.
 * Passes through null/undefined as the MHF_Question placeholder head.
 */
export function buildHeadUrl(uuid: string | null | undefined): string {
  return `https://crafthead.net/helm/${uuid ?? UNKNOWN_HEAD_UUID}`;
}

export function buildBodyUrl(uuid: string): string {
  return `https://crafthead.net/body/${uuid}`;
}

/**
 * Attempts to send a message to the target guild's system channel.
 * Silently swallows all errors, use for non-critical notifications only.
 */
export async function notifyGuildInSystemChannel(
  client: Client,
  guildId: string,
  options: string | MessagePayload | MessageCreateOptions,
): Promise<void> {
  try {
    const guild = await client.guilds.fetch(guildId);
    if (guild.systemChannel) {
      await guild.systemChannel.send(options);
    }
  } catch (err) {
    logger.warn({ err, guildId }, 'Could not notify guild in system channel');
  }
}
