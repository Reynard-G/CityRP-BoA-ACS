import path from 'path';
import pino, { type DestinationStream } from 'pino';

const isDev = process.env.NODE_ENV !== 'production';
const logToFile = process.env.LOG_TO_FILE !== 'false';
const logDir = process.env.LOG_DIR ?? './logs';
const logLevel = process.env.LOG_LEVEL ?? 'info';

const targets: pino.TransportTargetOptions[] = [];

// Always log to stdout
targets.push({
  target: isDev ? 'pino-pretty' : 'pino/file',
  level: logLevel,
  options: isDev
    ? { colorize: true, translateTime: 'SYS:standard', ignore: 'pid,hostname' }
    : { destination: 1 }, // stdout as JSON in production
});

// Optionally write to rotating log files
if (logToFile) {
  targets.push({
    target: 'pino-roll',
    level: logLevel,
    options: {
      file: path.join(logDir, 'acs-bot.log'),
      frequency: 'daily', // rotate daily
      size: '20m', // also rotate if file exceeds 20MB
      mkdir: true, // create log dir if it doesn't exist
      dateFormat: 'yyyy-MM-dd',
    },
  });
}

const transport = pino.transport({ targets }) as DestinationStream;

const logger = pino({ level: logLevel }, transport);

export default logger;
