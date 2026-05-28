import { once } from 'node:events';

import pino, { type Level, type StreamEntry } from 'pino';

const isDev = process.env.NODE_ENV !== 'production';
const logLevel = (process.env.LOG_LEVEL ?? 'info') as Level;

const stdoutStream: StreamEntry['stream'] = isDev
  ? pino.transport({ target: 'pino-pretty', options: { colorize: true, translateTime: 'SYS:standard', ignore: 'pid,hostname' } })
  : process.stdout;

const streams: StreamEntry[] = [{ level: logLevel, stream: stdoutStream }];

const otlpEndpoint = process.env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT ?? process.env.OTEL_EXPORTER_OTLP_ENDPOINT;

let otlpTransport: ReturnType<typeof pino.transport> | undefined;

if (otlpEndpoint) {
  const serviceName = process.env.OTEL_SERVICE_NAME;
  if (!serviceName) {
    throw new Error('OTEL_SERVICE_NAME must be set when an OTLP logs endpoint is configured');
  }
  otlpTransport = pino.transport({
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

// Ends the OTLP transport stream so its worker shuts down the OpenTelemetry
// LoggerProvider, which force-flushes the BatchLogRecordProcessor. Without this
// the last batch (up to ~5s of records) is dropped when a short-lived process
// exits. The timeout guards against a hung export keeping the process alive.
export async function shutdownLogger(timeoutMs = 5000): Promise<void> {
  if (!otlpTransport) return;
  const transport = otlpTransport;
  otlpTransport = undefined;
  transport.end();
  await Promise.race([
    once(transport, 'close'),
    new Promise<void>((resolve) => {
      setTimeout(resolve, timeoutMs).unref();
    }),
  ]);
}

export default logger;
