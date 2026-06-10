import pino, { type Level, type StreamEntry } from 'pino';

const isDev = process.env.NODE_ENV !== 'production';
const logLevel: Level = 'info';

const stdoutStream: StreamEntry['stream'] = isDev
  ? pino.transport({
      target: 'pino-pretty',
      options: { colorize: true, translateTime: 'SYS:standard', ignore: 'pid,hostname' },
    })
  : process.stdout;

const streams: StreamEntry[] = [{ level: logLevel, stream: stdoutStream }];

const otlpEndpoint =
  process.env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT ?? process.env.OTEL_EXPORTER_OTLP_ENDPOINT;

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
        exporterOptions: {
          protocol: 'http/protobuf',
          // Disable HTTP keep-alive so the exporter's socket closes after each
          // batch. A kept-alive socket lives in the transport's worker thread and
          // prevents it from exiting on shutdown, forcing thread-stream's end() to
          // wait its full 10s flush timeout before force-closing.
          protobufExporterOptions: { httpAgentOptions: { keepAlive: false } },
        },
      },
    },
  });
  otlpTransport.on('error', (err: unknown) => {
    process.stderr.write(
      `[pino-otlp transport error] ${err instanceof Error ? err.stack : String(err)}\n`,
    );
  });
  streams.push({ level: logLevel, stream: otlpTransport });
}

const logger = pino(
  {
    level: logLevel,
  },
  pino.multistream(streams),
);

// Ends the OTLP transport stream so its worker shuts down the OpenTelemetry
// LoggerProvider, which force-flushes the BatchLogRecordProcessor. Without this
// the last batch (up to ~5s of records) is dropped when a short-lived process
// exits.
//
// The fallback timer must NOT be unref'd. When the OTLP endpoint is reachable
// the worker keeps a keep-alive socket open and does not emit 'close' before the
// main event loop drains. A ref'd timer holds the loop open until the worker
// finishes exporting (then 'close' fires and we resolve early); an unref'd timer
// instead lets the loop empty with this await still pending, so the process exits
// with code 13 (unsettled top-level await) and Railway marks the cron crashed.
export async function shutdownLogger(timeoutMs = 5000): Promise<void> {
  if (!otlpTransport) return;
  const transport = otlpTransport;
  otlpTransport = undefined;
  await new Promise<void>(resolve => {
    const timer = setTimeout(resolve, timeoutMs);
    transport.once('close', () => {
      clearTimeout(timer);
      resolve();
    });
    transport.end();
  });
}

export default logger;
