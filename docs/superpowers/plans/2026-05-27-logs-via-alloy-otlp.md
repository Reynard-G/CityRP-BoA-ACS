# Logs via Alloy + OTLP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Route all logs in the ACS Railway project through Grafana Alloy via OTLP — bot/cron push from Pino via an OTel transport, and Loki/Mimir/Grafana have their stdout captured by vector running as PID 1 — so applications no longer talk directly to Loki and the observability stack's own logs become queryable.

**Architecture:** Bot and cron get a second Pino stream backed by `pino-opentelemetry-transport`, exporting via OTLP HTTP to `grafana-alloy.railway.internal:4318`. Alloy gets an `otelcol.receiver.otlp` pipeline that batches → exports to Loki → writes via `loki.write`. For Loki, Mimir, and Grafana, the entrypoint becomes `vector`, whose `exec` source runs the original binary and fans output out to a console sink (so Railway's native log viewer is unchanged) plus an OTLP sink that pushes to Alloy. Alloy itself is intentionally not wrapped, to prevent feedback amplification during a Loki outage.

**Tech Stack:** Pino 9, `pino-opentelemetry-transport`, `@opentelemetry/{exporter-logs-otlp-http,sdk-logs,api-logs}`, Grafana Alloy v1.16.1 (`otelcol.*` and `loki.write` components), Vector 0.42 (distroless-static), Railway private networking.

**Spec:** [docs/superpowers/specs/2026-05-27-logs-via-alloy-otlp-design.md](../specs/2026-05-27-logs-via-alloy-otlp-design.md)

---

## File Map

### New files

- `infra/loki/vector.toml` — Vector config: `exec` runs loki, fans out to console + OTLP sinks
- `infra/mimir/vector.toml` — same pattern for mimir
- `infra/grafana/vector.toml` — same pattern for grafana

### Modified files

- `package.json` — add OTel deps, remove `pino-loki`
- `src/logger.ts` — replace `pino-loki` stream with `pino-opentelemetry-transport` stream
- `infra/alloy/config.alloy` — add OTLP receiver, batch processor, Loki exporter, `loki.write`
- `infra/alloy/Dockerfile` — expose ports 4317 and 4318
- `infra/loki/Dockerfile` — install vector, switch ENTRYPOINT to vector
- `infra/mimir/Dockerfile` — install vector, switch ENTRYPOINT to vector
- `infra/grafana/Dockerfile` — install vector, switch ENTRYPOINT to vector

### Untouched (intentional)

- `src/metrics.ts` and the existing `prometheus.scrape` block in Alloy — metrics path is unchanged.
- `infra/loki/config.yaml`, `infra/mimir/config.yaml`, `infra/grafana/provisioning/**` — internal service config doesn't change.
- All bot/cron source files that use `logger.child({ component: ... })` — child labels carry through as OTLP attributes automatically.

---

## Task 1: Add OTel dependencies, remove pino-loki

**Files:**
- Modify: `package.json` (dependencies block)

The pin set: `pino-opentelemetry-transport@^1` (current major), and three matching `@opentelemetry/*` packages required by the transport. Versions are picked at install time — `^1` and `^0.x` ranges follow the OTel JS group versioning.

- [ ] **Step 1: Install OTel deps**

```bash
cd /home/reyna/Desktop/projects/BoA\ Credit\ Bot
pnpm add pino-opentelemetry-transport @opentelemetry/api-logs @opentelemetry/sdk-logs @opentelemetry/exporter-logs-otlp-http
```

Expected: all four packages appear under `dependencies` in `package.json`.

- [ ] **Step 2: Remove pino-loki**

```bash
pnpm remove pino-loki
```

Expected: `pino-loki` is no longer listed in `package.json`.

- [ ] **Step 3: Verify lockfile changes**

```bash
git diff --stat package.json pnpm-lock.yaml
```

Expected: both files modified; no other files in the diff.

- [ ] **Step 4: Commit**

```bash
git add package.json pnpm-lock.yaml
git commit -m "feat(deps): swap pino-loki for pino-opentelemetry-transport"
```

---

## Task 2: Rewrite `src/logger.ts` to use OTLP transport

**Files:**
- Modify: `src/logger.ts`

The current file conditionally adds a `pino-loki` stream when `LOKI_URL` is set. Replace that with a `pino-opentelemetry-transport` stream gated on `OTLP_LOGS_ENDPOINT`. Keep the multistream pattern, the dev/prod stdout split, and the transport-error isolation from commit `218f4d9`.

The pino-opentelemetry-transport package picks up the OTel-standard env var `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT` and `OTEL_SERVICE_NAME` automatically. We additionally use `OTLP_LOGS_ENDPOINT` as our project-level gate (presence enables the transport stream); the actual exporter URL comes from `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT`. In Railway, we'll set both to the same value (see Task 8) so the gate and the SDK see the same configuration. This separation keeps the gate explicit in `src/logger.ts` instead of having the SDK silently no-op.

- [ ] **Step 1: Rewrite `src/logger.ts`**

Replace the entire file contents with:

```typescript
import pino, { type Level, type StreamEntry } from 'pino';

const isDev = process.env.NODE_ENV !== 'production';
const logLevel = (process.env.LOG_LEVEL ?? 'info') as Level;

const stdoutStream: StreamEntry['stream'] = isDev
  ? pino.transport({ target: 'pino-pretty', options: { colorize: true, translateTime: 'SYS:standard', ignore: 'pid,hostname' } })
  : process.stdout;

const streams: StreamEntry[] = [{ level: logLevel, stream: stdoutStream }];

if (process.env.OTLP_LOGS_ENDPOINT) {
  const otlpTransport = pino.transport({
    target: 'pino-opentelemetry-transport',
    options: {
      resourceAttributes: {
        'service.name': process.env.OTEL_SERVICE_NAME ?? 'acs-bot',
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
```

- [ ] **Step 2: Verify TypeScript compiles**

```bash
pnpm typecheck
```

Expected: no errors.

- [ ] **Step 3: Verify the existing test suite still passes**

```bash
pnpm test
```

Expected: all tests pass. The logger module has no direct tests; this confirms nothing else broke.

- [ ] **Step 4: Local smoke test — stdout path unchanged**

Without setting `OTLP_LOGS_ENDPOINT`, run a tiny script that uses the logger:

```bash
cd /home/reyna/Desktop/projects/BoA\ Credit\ Bot
NODE_ENV=development node --import ./alias-register.mjs -e "import('./dist/logger.js').then(m => m.default.info({ component: 'smoke' }, 'hello'))"
```

If `dist/` is stale, run `pnpm build` first.

Expected: pretty-printed `hello` line on stdout. No OTel-related output, no crashes.

- [ ] **Step 5: Local smoke test — gated OTLP stream**

With `OTLP_LOGS_ENDPOINT` set to a bogus URL, run the same line. The OTLP transport must initialise without taking down the process even though it can't connect:

```bash
OTLP_LOGS_ENDPOINT=http://127.0.0.1:1 \
OTEL_EXPORTER_OTLP_LOGS_ENDPOINT=http://127.0.0.1:1/v1/logs \
NODE_ENV=production \
node --import ./alias-register.mjs -e "import('./dist/logger.js').then(m => { m.default.info({ component: 'smoke' }, 'hello'); setTimeout(() => process.exit(0), 1500); })"
```

Expected: JSON `hello` line on stdout; stderr may show `[pino-otlp transport error]` complaining about the connection — that's the isolation working as designed. Process exits cleanly after 1.5s.

- [ ] **Step 6: Commit**

```bash
git add src/logger.ts
git commit -m "refactor(logger): replace pino-loki with pino-opentelemetry-transport"
```

---

## Task 3: Update Alloy config to receive OTLP logs and write to Loki

**Files:**
- Modify: `infra/alloy/config.alloy`

The existing file has just the metrics-side `prometheus.scrape "acs_bot"` and `prometheus.remote_write "mimir"` blocks. Append the logs pipeline.

The `otelcol.exporter.loki` component is Alloy's native bridge that converts OTel log records into Loki's push-API format. It forwards to a `loki.write` component which actually performs the HTTP POST.

- [ ] **Step 1: Append OTLP→Loki pipeline to `infra/alloy/config.alloy`**

Add to the end of the file (leave the existing two blocks at the top untouched):

```alloy
otelcol.receiver.otlp "apps" {
  http {
    endpoint = "0.0.0.0:4318"
  }
  grpc {
    endpoint = "0.0.0.0:4317"
  }
  output {
    logs = [otelcol.processor.batch.default.input]
  }
}

otelcol.processor.batch "default" {
  output {
    logs = [otelcol.exporter.loki.default.input]
  }
}

otelcol.exporter.loki "default" {
  forward_to = [loki.write.default.receiver]
}

loki.write "default" {
  endpoint {
    url = env("LOKI_PUSH_URL")
  }
}
```

- [ ] **Step 2: Validate the Alloy config syntax locally**

If the Alloy CLI is not installed locally, skip and rely on the deployment validation in Task 8. Otherwise:

```bash
docker run --rm -v "$(pwd)/infra/alloy/config.alloy:/etc/alloy/config.alloy" \
  grafana/alloy:v1.16.1 fmt --test /etc/alloy/config.alloy
```

Expected: exit 0 with no diff (config is well-formed).

- [ ] **Step 3: Commit**

```bash
git add infra/alloy/config.alloy
git commit -m "feat(observability): add OTLP logs receiver and Loki writer to Alloy"
```

---

## Task 4: Expose OTLP ports on the Alloy Dockerfile

**Files:**
- Modify: `infra/alloy/Dockerfile`

`EXPOSE` is documentation, not access control — Railway's private network makes any listening port reachable on `.railway.internal` automatically. Updating `EXPOSE` is purely for clarity, but it's worth doing so future readers know the listener exists.

- [ ] **Step 1: Update the EXPOSE line**

Change line 3 of `infra/alloy/Dockerfile` from:

```dockerfile
EXPOSE 12345
```

to:

```dockerfile
EXPOSE 12345 4317 4318
```

- [ ] **Step 2: Commit**

```bash
git add infra/alloy/Dockerfile
git commit -m "build(alloy): expose OTLP gRPC (4317) and HTTP (4318) ports"
```

---

## Task 5: Wrap Loki with vector as PID 1

**Files:**
- Create: `infra/loki/vector.toml`
- Modify: `infra/loki/Dockerfile`

Pattern: vector becomes the container's entrypoint. Its `exec` source runs the original Loki binary. Two sinks consume that stream — a `console` sink (text codec) so Railway's native log viewer continues to show Loki's logs, and an `opentelemetry` sink pushing OTLP/HTTP to Alloy.

If the subprocess exits, vector exits too (by default `respawn_on_exit = false` since we want Railway to restart the container, not vector to mask a crash loop).

A small subtlety: vector itself writes a startup banner on stderr. Those vector-process lines also reach the console sink (because vector's stderr is its own — they don't pass through the `exec` source) so they won't be duplicated, but they will appear in Railway's view labelled as the wrapper.

- [ ] **Step 1: Create `infra/loki/vector.toml`**

```toml
data_dir = "/var/lib/vector"

[sources.app]
type = "exec"
mode = "streaming"
command = ["/usr/bin/loki", "-config.file=/etc/loki/config.yaml", "-config.expand-env=true"]
streaming.respawn_on_exit = false

[sinks.console]
type = "console"
inputs = ["app"]
target = "stdout"
encoding.codec = "text"

[sinks.alloy]
type = "opentelemetry"
inputs = ["app"]

[sinks.alloy.protocol]
type = "http"
uri = "${ALLOY_OTLP_URL}/v1/logs"
encoding.codec = "json"
framing.method = "newline_delimited"

[sinks.alloy.healthcheck]
enabled = false
```

The `[sinks.alloy.protocol]` table is required because vector's `opentelemetry` sink supports both gRPC and HTTP protocols; we explicitly pick HTTP since Alloy's OTLP receiver listens on `4318` for HTTP. The `${ALLOY_OTLP_URL}` placeholder is substituted from the environment by vector's config templating (enabled by default).

- [ ] **Step 2: Verify Loki binary path inside the upstream image**

The vector `exec` command above assumes `/usr/bin/loki`. Confirm before continuing:

```bash
docker run --rm --entrypoint sh grafana/loki:3.7.2 -c 'which loki || ls -l /usr/bin/loki /loki 2>&1 | head'
```

Expected: a single line printing the path. If it's not `/usr/bin/loki`, update the `command` array in `vector.toml`.

- [ ] **Step 3: Rewrite `infra/loki/Dockerfile`**

Replace the entire file with:

```dockerfile
FROM timberio/vector:0.42.0-distroless-static AS vector

FROM grafana/loki:3.7.2
USER root
COPY --from=vector /usr/bin/vector /usr/bin/vector
COPY config.yaml /etc/loki/config.yaml
COPY vector.toml /etc/vector/vector.toml
RUN mkdir -p /var/lib/vector
EXPOSE 3100
ENTRYPOINT ["/usr/bin/vector"]
CMD ["--config", "/etc/vector/vector.toml"]
```

Note: the previous `CMD` (Loki flags) is now inside `vector.toml`'s `exec` source. The container's `ENTRYPOINT`/`CMD` only invoke vector.

- [ ] **Step 4: Build the image locally to catch obvious errors**

```bash
cd /home/reyna/Desktop/projects/BoA\ Credit\ Bot/infra/loki
docker build -t acs-loki-wrapped:test .
```

Expected: build succeeds. Any "file not found" copy step is a real error to investigate.

- [ ] **Step 5: Smoke-test the wrapped container (no Alloy, just check it runs)**

```bash
docker run --rm \
  -e ALLOY_OTLP_URL=http://localhost:65535 \
  -e S3_ENDPOINT=http://localhost:1 \
  -e S3_BUCKET=test -e S3_ACCESS_KEY_ID=x -e S3_SECRET_ACCESS_KEY=y -e S3_REGION=us-east-1 \
  acs-loki-wrapped:test 2>&1 | head -40
```

Expected: vector boots, immediately starts the loki subprocess; Loki begins logging (you'll see its startup lines mixed with vector's). Loki will eventually error on S3 because the credentials are fake — that's fine, we just want to confirm vector is acting as a transparent supervisor.

Kill the container with Ctrl+C once you've seen ≥10 loki lines pass through.

- [ ] **Step 6: Commit**

```bash
git add infra/loki/vector.toml infra/loki/Dockerfile
git commit -m "feat(observability): wrap Loki with vector to ship container logs via OTLP"
```

---

## Task 6: Wrap Mimir with vector as PID 1

**Files:**
- Create: `infra/mimir/vector.toml`
- Modify: `infra/mimir/Dockerfile`

Same pattern as Task 5, with Mimir's command line.

- [ ] **Step 1: Create `infra/mimir/vector.toml`**

```toml
data_dir = "/var/lib/vector"

[sources.app]
type = "exec"
mode = "streaming"
command = ["/usr/bin/mimir", "-config.file=/etc/mimir/config.yaml", "-config.expand-env=true"]
streaming.respawn_on_exit = false

[sinks.console]
type = "console"
inputs = ["app"]
target = "stdout"
encoding.codec = "text"

[sinks.alloy]
type = "opentelemetry"
inputs = ["app"]

[sinks.alloy.protocol]
type = "http"
uri = "${ALLOY_OTLP_URL}/v1/logs"
encoding.codec = "json"
framing.method = "newline_delimited"

[sinks.alloy.healthcheck]
enabled = false
```

- [ ] **Step 2: Verify Mimir binary path**

```bash
docker run --rm --entrypoint sh grafana/mimir:3.0.6 -c 'which mimir || ls -l /usr/bin/mimir /mimir 2>&1 | head'
```

Expected: a path. If not `/usr/bin/mimir`, update `command` in `vector.toml`.

- [ ] **Step 3: Rewrite `infra/mimir/Dockerfile`**

Replace the entire file with:

```dockerfile
FROM timberio/vector:0.42.0-distroless-static AS vector

FROM grafana/mimir:3.0.6
USER root
COPY --from=vector /usr/bin/vector /usr/bin/vector
COPY config.yaml /etc/mimir/config.yaml
COPY vector.toml /etc/vector/vector.toml
RUN mkdir -p /var/lib/vector
EXPOSE 9009 9095
ENTRYPOINT ["/usr/bin/vector"]
CMD ["--config", "/etc/vector/vector.toml"]
```

- [ ] **Step 4: Local build smoke test**

```bash
cd /home/reyna/Desktop/projects/BoA\ Credit\ Bot/infra/mimir
docker build -t acs-mimir-wrapped:test .
```

Expected: build succeeds.

- [ ] **Step 5: Commit**

```bash
git add infra/mimir/vector.toml infra/mimir/Dockerfile
git commit -m "feat(observability): wrap Mimir with vector to ship container logs via OTLP"
```

---

## Task 7: Wrap Grafana with vector as PID 1

**Files:**
- Create: `infra/grafana/vector.toml`
- Modify: `infra/grafana/Dockerfile`

Grafana's binary is at a different path (`/usr/share/grafana/bin/grafana` or `/run.sh`), and it picks up `GF_*` env vars on its own — vector doesn't have to know about them.

- [ ] **Step 1: Verify Grafana's actual entrypoint command**

```bash
docker inspect grafana/grafana:13.0.1-security-01 --format '{{.Config.Entrypoint}} {{.Config.Cmd}}'
```

Expected: a JSON-array entrypoint plus CMD. Note the exact path and arguments — they go into `vector.toml`'s `command` list.

- [ ] **Step 2: Create `infra/grafana/vector.toml`**

Plug the entrypoint/command from Step 1 into the `command` list. The example below assumes the standard `/run.sh` wrapper; if Step 1 reveals a different entrypoint, substitute accordingly:

```toml
data_dir = "/var/lib/vector"

[sources.app]
type = "exec"
mode = "streaming"
command = ["/run.sh"]
streaming.respawn_on_exit = false

[sinks.console]
type = "console"
inputs = ["app"]
target = "stdout"
encoding.codec = "text"

[sinks.alloy]
type = "opentelemetry"
inputs = ["app"]

[sinks.alloy.protocol]
type = "http"
uri = "${ALLOY_OTLP_URL}/v1/logs"
encoding.codec = "json"
framing.method = "newline_delimited"

[sinks.alloy.healthcheck]
enabled = false
```

- [ ] **Step 3: Rewrite `infra/grafana/Dockerfile`**

```dockerfile
FROM timberio/vector:0.42.0-distroless-static AS vector

FROM grafana/grafana:13.0.1-security-01
USER root
COPY --from=vector /usr/bin/vector /usr/bin/vector
COPY provisioning/datasources/datasources.yaml /etc/grafana/provisioning/datasources/datasources.yaml
COPY vector.toml /etc/vector/vector.toml
RUN mkdir -p /var/lib/vector && chown -R grafana:root /var/lib/vector
EXPOSE 3000
ENTRYPOINT ["/usr/bin/vector"]
CMD ["--config", "/etc/vector/vector.toml"]
```

The `chown` line keeps `/var/lib/vector` writable when Grafana drops to its own user — Grafana's official image runs as user `grafana` (uid 472) by default, but our existing Dockerfile has `USER root` which keeps it as root, so the chown is a belt-and-braces guard if that ever changes.

- [ ] **Step 4: Local build smoke test**

```bash
cd /home/reyna/Desktop/projects/BoA\ Credit\ Bot/infra/grafana
docker build -t acs-grafana-wrapped:test .
```

Expected: build succeeds.

- [ ] **Step 5: Commit**

```bash
git add infra/grafana/vector.toml infra/grafana/Dockerfile
git commit -m "feat(observability): wrap Grafana with vector to ship container logs via OTLP"
```

---

## Task 8: Deploy on Railway and verify end-to-end

This task only runs after Tasks 1–7 are merged to the deployable branch. Use the Railway MCP tools (`mcp__railway__set_variables`, `mcp__railway__deploy`) when available; the CLI commands below are fallbacks.

**Reference IDs (from the existing observability plan):**
- Project: `18f0c6f8-1c68-401f-8cd6-afaede572160`
- Production environment: `4d80263e-db66-4a1d-a7c9-94d181027cad`

Service names (case-sensitive, used in `.railway.internal` DNS):
- `CItyRP-BoA-ACS` (bot)
- `cron` (cron service per recent Dockerfile commit `3be58d4`; verify exact name in Railway dashboard)
- `loki`, `mimir`, `grafana`, `grafana-alloy`

### 8a — Configure Alloy

- [ ] **Step 1: Set `LOKI_PUSH_URL` on the Alloy service**

```bash
~/.railway/bin/railway variable set \
  'LOKI_PUSH_URL=http://loki.railway.internal:3100/loki/api/v1/push' \
  --service grafana-alloy --environment 4d80263e-db66-4a1d-a7c9-94d181027cad
```

- [ ] **Step 2: Deploy Alloy**

Trigger a redeploy from the Railway dashboard (or `railway service redeploy --service grafana-alloy`). Watch logs.

Expected in Alloy's logs: lines mentioning `component=otelcol.receiver.otlp` and `component=loki.write` starting up. No errors about the OTLP receiver failing to bind 4317/4318.

### 8b — Configure and deploy the stack containers

- [ ] **Step 3: Set `ALLOY_OTLP_URL` on Loki, Mimir, Grafana**

```bash
for svc in loki mimir grafana; do
  ~/.railway/bin/railway variable set \
    'ALLOY_OTLP_URL=http://grafana-alloy.railway.internal:4318' \
    --service "$svc" --environment 4d80263e-db66-4a1d-a7c9-94d181027cad
done
```

(Vector appends `/v1/logs` itself via `vector.toml`. Setting only the base URL here keeps the variable reusable if we add metrics or traces sinks later.)

- [ ] **Step 4: Deploy Loki, then Mimir, then Grafana**

Redeploy each from the dashboard, one at a time, checking logs between deploys.

Expected for each:
- Vector startup banner in Railway logs (`Vector has started`, version line)
- Original service's stdout interleaved below (Loki: `Loki started`; Mimir: `Mimir started`; Grafana: `HTTP Server Listen ...`)
- No `connection refused` errors persisting after the first 30s — those would mean vector can't reach Alloy.

If a deploy fails to start, check that the vector binary copy succeeded by execing into the container: `railway run sh -c 'ls -l /usr/bin/vector'`.

### 8c — Configure and deploy bot + cron

- [ ] **Step 5: Set OTLP vars on the bot service**

```bash
~/.railway/bin/railway variable set \
  'OTLP_LOGS_ENDPOINT=http://grafana-alloy.railway.internal:4318' \
  'OTEL_EXPORTER_OTLP_LOGS_ENDPOINT=http://grafana-alloy.railway.internal:4318/v1/logs' \
  'OTEL_SERVICE_NAME=acs-bot' \
  --service CItyRP-BoA-ACS --environment 4d80263e-db66-4a1d-a7c9-94d181027cad
```

Both variables are needed: `OTLP_LOGS_ENDPOINT` is the gate that `src/logger.ts` checks (presence → enable the OTLP stream), and `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT` is what the underlying OTel SDK reads to know where to POST.

- [ ] **Step 6: Set OTLP vars on the cron service**

```bash
~/.railway/bin/railway variable set \
  'OTLP_LOGS_ENDPOINT=http://grafana-alloy.railway.internal:4318' \
  'OTEL_EXPORTER_OTLP_LOGS_ENDPOINT=http://grafana-alloy.railway.internal:4318/v1/logs' \
  'OTEL_SERVICE_NAME=acs-cron' \
  --service cron --environment 4d80263e-db66-4a1d-a7c9-94d181027cad
```

If the actual cron service name in Railway differs from `cron`, substitute it.

- [ ] **Step 7: Redeploy bot and cron**

Trigger redeploys from the dashboard. Watch each service's logs.

Expected:
- Bot stdout (Railway native) shows the usual startup lines including `Fonts loaded` and the metrics-server line.
- No `[pino-otlp transport error]` lines on bot stderr after the first few seconds (transient errors during transport startup are OK; persistent ones mean Alloy isn't reachable).

### 8d — End-to-end verification in Grafana

- [ ] **Step 8: Confirm bot logs in Loki**

Open Grafana → Explore → Loki data source → run:

```logql
{service_name="acs-bot"}
```

Expected: bot log entries within ~10s of redeploy, with `component` visible as a log attribute (or label, depending on Alloy's `otelcol.exporter.loki` label-promotion defaults).

- [ ] **Step 9: Confirm cron logs in Loki**

Trigger a manual cron run (or wait for the scheduled one) and run:

```logql
{service_name="acs-cron"}
```

Expected: report-processing or inquiry-expiry log entries.

- [ ] **Step 10: Confirm stack container logs in Loki**

```logql
{service_name=~"loki|mimir|grafana"}
```

Expected: lines from each. Loki's own log entries appearing in Loki is a sanity check that the loop is closed; on a healthy stack it should not cause issues since each log is one push event, no recursive amplification.

- [ ] **Step 11: Confirm Alloy is NOT in Loki**

```logql
{service_name="grafana-alloy"}
```

Expected: zero results. If you see Alloy logs in Loki, something accidentally wrapped Alloy's Dockerfile with a vector entrypoint — confirm `infra/alloy/Dockerfile` still uses `["run", "--server.http.listen-addr=0.0.0.0:12345", "/etc/alloy/config.alloy"]` as its `CMD` (no vector in the path). Alloy diagnostics must remain in Railway's native log viewer only.

### 8e — Failure-mode smoke test

- [ ] **Step 12: Stop Loki briefly**

From the Railway dashboard, scale the Loki service to 0 replicas (or stop the deployment). Leave it down for ~2 minutes while the bot is producing logs (trigger something — issue a `/score check` in Discord).

Expected during outage:
- Bot continues running normally; Discord interactions work.
- Bot stdout in Railway native log viewer shows recent activity.
- Vector and Alloy log warnings about Loki being unreachable (visible in Railway's Alloy view and in the affected stack containers' Railway views).

- [ ] **Step 13: Restart Loki and verify backlog flush**

Scale Loki back to 1 replica. Wait ~30s.

Expected:
- Loki Railway logs show it booting and accepting writes.
- Grafana → Explore → Loki query `{service_name="acs-bot"}` for the last 5 minutes shows the logs produced during the outage — they were buffered in Alloy and flushed when Loki came back.

- [ ] **Step 14: Remove `LOKI_URL` from bot and cron (cleanup)**

```bash
~/.railway/bin/railway variable delete LOKI_URL --service CItyRP-BoA-ACS --environment 4d80263e-db66-4a1d-a7c9-94d181027cad
~/.railway/bin/railway variable delete LOKI_URL --service cron --environment 4d80263e-db66-4a1d-a7c9-94d181027cad
```

If `LOKI_URL` was never set on a service, the CLI prints an error and exits non-zero — that's fine, proceed.

- [ ] **Step 15: Final redeploy to confirm the OTLP-only configuration**

Trigger one more redeploy of bot and cron. Confirm Step 8 still works.

---

## Known edge cases

**Vector's OTLP sink schema:** The `[sinks.opentelemetry]` table requires the nested `[sinks.alloy.protocol]` block — flat `protocol = "http"` does not work as of vector 0.42. If a future vector version flattens this, update the configs uniformly.

**OTel label promotion in Loki exporter:** `otelcol.exporter.loki` promotes specific OTel attributes to Loki labels based on its defaults. If `component` shows up as a log attribute rather than a label and you want it as a label for selector use, add the `attributes.label_hints` option in the Alloy config. The default behaviour for v1.16.x is to promote `service.name`, `service.namespace`, and a few well-known attrs.

**Cron service name:** The recent Dockerfile split (commit `3be58d4`) introduced a separate cron service, but the exact Railway service name is not in the repo. Task 8 assumes `cron`; verify in the dashboard before running Step 6.

**Vector data dir on read-only roots:** Some Grafana images run with `readOnlyRootFilesystem: true` patterns from upstream. If vector fails to write to `/var/lib/vector`, mount a tmpfs in the Railway service settings or change `data_dir` in `vector.toml` to a path that's writable.

**Subprocess crash visibility:** With `streaming.respawn_on_exit = false`, if Loki/Mimir/Grafana crash, vector emits an error event and then exits, and Railway restarts the container. The crash log line itself is the last thing vector flushes to the console sink, so it's visible in Railway logs even if the OTLP path is broken at that moment.
