import { type Server, createServer } from 'node:http';

import { Counter, Registry, collectDefaultMetrics } from 'prom-client';

import logger from '@/logger.js';

const log = logger.child({ component: 'metrics' });

const registry = new Registry();
collectDefaultMetrics({ register: registry });

export const reportProcessingRuns = new Counter({
  name: 'acs_report_processing_runs_total',
  help: 'Report processing worker runs',
  labelNames: ['status'],
  registers: [registry],
});

export const scoreEventsTotal = new Counter({
  name: 'acs_score_events_total',
  help: 'Score events created during report processing',
  labelNames: ['payment_status', 'tier'],
  registers: [registry],
});

export const tradelineUpdatesFlaggedTotal = new Counter({
  name: 'acs_tradeline_updates_flagged_total',
  help: 'Tradeline updates skipped by the worker due to an un-tierable balance',
  registers: [registry],
});

export const hardInquiriesTotal = new Counter({
  name: 'acs_hard_inquiries_total',
  help: 'Hard inquiries recorded via /score inquiry',
  registers: [registry],
});

export const errorsTotal = new Counter({
  name: 'acs_errors_total',
  help: 'Unhandled errors by component',
  labelNames: ['component'],
  registers: [registry],
});

export function startMetricsServer(port: number): Server {
  const server = createServer((req, res) => {
    if (req.method !== 'GET' || req.url !== '/metrics') {
      res.writeHead(404).end();
      return;
    }
    registry
      .metrics()
      .then(metrics => {
        res.setHeader('Content-Type', registry.contentType);
        res.end(metrics);
      })
      .catch(() => {
        res.writeHead(500).end();
      });
  });
  server.on('error', err => {
    log.error({ err, port }, 'Metrics server error');
  });
  server.listen(port, '0.0.0.0');
  return server;
}
