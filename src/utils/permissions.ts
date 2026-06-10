import { GuildMember, type Interaction } from 'discord.js';

import { getGuild } from '@/db/queries/guilds.js';
import { GuildStatus } from '@/types/index.js';
import { PermissionError } from '@/utils/errors.js';

export function isBoAGuild(interaction: Interaction): boolean {
  return interaction.guildId === process.env.BOA_GUILD_ID;
}

export function isGovernor(interaction: Interaction): boolean {
  const { member } = interaction;
  if (!member) return false;

  const governorRoleId = process.env.BOA_GOVERNOR_ROLE_ID;
  if (!governorRoleId) return false;

  if (member instanceof GuildMember) {
    return member.roles.cache.has(governorRoleId);
  }

  return member.roles.includes(governorRoleId);
}

export async function isBankStaff(interaction: Interaction): Promise<boolean> {
  const { guildId, member } = interaction;
  if (!guildId || !member) return false;

  const guild = await getGuild(guildId);
  if (!guild || guild.status !== GuildStatus.APPROVED) return false;

  if (member instanceof GuildMember) {
    return member.roles.cache.has(guild.staffRoleId);
  }

  return member.roles.includes(guild.staffRoleId);
}

export function requireGovernorInBoA(interaction: Interaction): void {
  if (!isBoAGuild(interaction)) {
    throw new PermissionError('This command can only be used in the Bank of Azalea server.');
  }

  if (!isGovernor(interaction)) {
    throw new PermissionError(
      `This command requires the <@${process.env.BOA_GOVERNOR_ROLE_ID}> role.`,
    );
  }
}

export function requireGovernor(interaction: Interaction): void {
  if (!isGovernor(interaction)) {
    throw new PermissionError(
      `This command requires the <@${process.env.BOA_GOVERNOR_ROLE_ID}> role.`,
    );
  }
}

export async function requireBankStaff(interaction: Interaction): Promise<void> {
  if (!(await isBankStaff(interaction))) {
    throw new PermissionError('This command requires Bank Staff permissions in an approved guild.');
  }
}
