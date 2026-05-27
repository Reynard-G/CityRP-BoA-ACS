import pino, { type Level, type StreamEntry } from 'pino';

const isDev = process.env.NODE_ENV !== 'production';
const logLevel = (process.env.LOG_LEVEL ?? 'info') as Level;

const stdoutStream: StreamEntry['stream'] = isDev
  ? pino.transport({ target: 'pino-pretty', options: { colorize: true, translateTime: 'SYS:standard', ignore: 'pid,hostname' } })
  : process.stdout;

const streams: StreamEntry[] = [{ level: logLevel, stream: stdoutStream }];

if (process.env.OTLP_LOGS_ENDPOINT) {
  const serviceName = process.env.OTEL_SERVICE_NAME;
  if (!serviceName) {
    throw new Error('OTEL_SERVICE_NAME must be set when OTLP_LOGS_ENDPOINT is set');
  }
  const otlpTransport = pino.transport({
    target: 'pino-opentelemetry-transport',
    options: {
      resourceAttributes: {
        'service.name': serviceName,
        'service.namespace': 'acs',
        'deployment.environment': process.env.NODE_ENV ?? 'production',
      },
      logRecordProcessorOptions: {
        recordProcessorType: 'batch',
        exporterOptions: { protocol: 'http/protobuf' },
      },
    },
  });
  otlpTransport.on('error', (err: unknown) => {
    process.stderr.write(`[pino-otlp transport error] ${err instanceof Error ? err.stack : String(err)}\n`);
  });
  streams.push({ level: logLevel, stream: otlpTransport });
}

const logger = pino(
  {
    level: logLevel,
    formatters: { level: (label) => ({ level: label }) },
  },
  pino.multistream(streams),
);

export default logger;
