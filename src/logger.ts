import pino, { type Level, type StreamEntry } from 'pino';

const isDev = process.env.NODE_ENV !== 'production';
const logLevel = (process.env.LOG_LEVEL ?? 'info') as Level;

const stdoutStream: StreamEntry['stream'] = isDev
  ? pino.transport({ target: 'pino-pretty', options: { colorize: true, translateTime: 'SYS:standard', ignore: 'pid,hostname' } })
  : process.stdout;

const streams: StreamEntry[] = [{ level: logLevel, stream: stdoutStream }];

if (process.env.LOKI_URL) {
  const lokiTransport = pino.transport({
    target: 'pino-loki',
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
  lokiTransport.on('error', (err: unknown) => {
    process.stderr.write(`[pino-loki transport error] ${err instanceof Error ? err.stack : String(err)}\n`);
  });
  streams.push({ level: logLevel, stream: lokiTransport });
}

const logger = pino(
  {
    level: logLevel,
    formatters: { level: (label) => ({ level: label }) },
  },
  pino.multistream(streams),
);

export default logger;
