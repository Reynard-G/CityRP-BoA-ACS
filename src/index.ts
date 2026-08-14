import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { GlobalFonts } from '@napi-rs/canvas';
import {
  ApplicationCommandRegistries,
  RegisterBehavior,
  SapphireClient,
} from '@sapphire/framework';
import '@sapphire/plugin-hmr/register';
import '@sapphire/plugin-subcommands/register';
import { GatewayIntentBits } from 'discord.js';

import logger, { shutdownLogger } from '@/logger.js';
import { startMetricsServer } from '@/metrics.js';

GlobalFonts.loadFontsFromDir(join(dirname(fileURLToPath(import.meta.url)), 'assets', 'fonts'));
logger.info({ families: GlobalFonts.families.map(f => f.family) }, 'Fonts loaded');

const requiredEnvVars = [
  'DISCORD_TOKEN',
  'BOA_GUILD_ID',
  'BOA_GOVERNOR_ROLE_ID',
  'BOA_AUDIT_LOG_CHANNEL_ID',
] as const;

for (const key of requiredEnvVars) {
  if (!process.env[key]) {
    throw new Error(`${key} environment variable is required`);
  }
}

startMetricsServer(Number(process.env.METRICS_PORT ?? '9091'));

ApplicationCommandRegistries.setDefaultBehaviorWhenNotIdentical(RegisterBehavior.BulkOverwrite);

const client = new SapphireClient({
  intents: [GatewayIntentBits.Guilds],
  baseUserDirectory: fileURLToPath(new URL('.', import.meta.url)),
  loadDefaultErrorListeners: false,
  loadSubcommandErrorListeners: false,
  hmr: { enabled: process.env.NODE_ENV === 'development' },
});

let shuttingDown = false;
async function shutdown(signal: NodeJS.Signals): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'Received shutdown signal, draining');
  try {
    await client.destroy();
  } catch (err) {
    logger.error({ err }, 'Error destroying Discord client during shutdown');
  }
  await shutdownLogger();
  process.exit(0);
}
process.once('SIGTERM', signal => void shutdown(signal));
process.once('SIGINT', signal => void shutdown(signal));

try {
  await client.login(process.env.DISCORD_TOKEN);
} catch (err) {
  logger.error({ err }, 'Failed to login to Discord');
  await shutdownLogger();
  process.exit(1);
}
