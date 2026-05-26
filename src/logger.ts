import pino, { type DestinationStream } from 'pino';

const isDev = process.env.NODE_ENV !== 'production';
const logLevel = process.env.LOG_LEVEL ?? 'info';

const targets: pino.TransportTargetOptions[] = [
  {
    target: isDev ? 'pino-pretty' : 'pino/file',
    level: logLevel,
    options: isDev
      ? { colorize: true, translateTime: 'SYS:standard', ignore: 'pid,hostname' }
      : { destination: 1 },
  },
];

if (process.env.LOKI_URL) {
  targets.push({
    target: 'pino-loki',
    level: logLevel,
    options: {
      host: process.env.LOKI_URL,
      labels: {
        service: 'acs-bot',
        environment: process.env.NODE_ENV ?? 'production',
      },
      propsToLabels: ['component', 'level'],
      batching: true,
      interval: 5,
    },
  });
}

const transport = pino.transport({ targets }) as DestinationStream;

const logger = pino(
  {
    level: logLevel,
    formatters: { level: (label) => ({ level: label }) },
  },
  transport,
);

export default logger;
