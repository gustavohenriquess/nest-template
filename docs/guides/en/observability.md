# Observability & Telemetry

This template takes an Enterprise approach to Observability by combining Logs, Traces, and Metrics into a single, cohesive ecosystem. We use the **OpenTelemetry (OTEL)** standard to avoid vendor lock-in and ensure deep insights into application behavior.

## The 3 Pillars of Observability

### 1. Structured Logging (Pino)
We replaced the default NestJS logger with **Pino**. 
- **Why?** Pino is extremely fast and outputs logs in structured JSON format instead of plain text.
- **Benefits**: JSON logs are much easier to parse in tools like Loki, Datadog, or Kibana.
- **Security**: It features an automatic PII redactor. If a developer accidentally logs an object containing a `password` or `token`, Pino will mask it (`"password": "[REDACTED]"`).
- **OTLP export**: with `OTEL_ENABLED`, logs also go to the Collector, at `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT` when set (used as-is) or `$OTEL_EXPORTER_OTLP_ENDPOINT/v1/logs`. `OTEL_LOG_EXPORT_TIMEOUT_MS` (default `2000`) bounds each export: a batch the Collector does not accept in time is dropped, and stdout still has it. pino holds the exit until the last export ends, so without a Collector SIGTERM takes about 5 s (the SDK shutdown limit) plus this timeout; keep the sum under the 10 s of `docker stop`.

### 2. Distributed Tracing (OpenTelemetry + Jaeger)
Tracing allows us to see the entire lifecycle of a request as it travels through controllers, services, and databases.
- The `src/tracing.ts` file initializes the **NodeSDK**.
- It automatically tracks HTTP requests (Express) and Database queries (Prisma).
- NestJS 12 ships `@nestjs/core` and `@nestjs/platform-express` as ESM, which the Express and Nest instrumentations only patch through the `import-in-the-middle` loader hooks. `src/tracing.ts` registers them (synchronous `module.registerHooks`, which also covers `require()` of ESM) before Nest loads, so it must stay the first import after `./load-env` in `main.ts`. `test/otel-instrumentation.e2e-spec.ts` fails if the Express or Nest spans lose `http.route`.
- **Propagation**: only the W3C `traceparent` crosses process boundaries (`OTEL_PROPAGATORS` defaults to `tracecontext`). With the SDK default (`tracecontext,baggage`), a `baggage` header sent by any client went on to every outgoing call, Google APIs included; set `OTEL_PROPAGATORS=tracecontext,baggage` only if a service you trust relies on it. The access log redacts `req.headers.baggage`.
- Express middleware layers (cors, compression, the body parsers) make no spans (`ignoreLayersType: ['middleware']`); the `request handler` spans keep `http.route`.
- `GET /api/v1/health` (the liveness and readiness probe) makes no spans, no access log and no `http.server.request.duration` point: `isHealthProbe` feeds the `ignoreIncomingRequestHook` of the HTTP instrumentation (which also records the metric) and the pino-http `autoLogging.ignore`. `/health/integrations` is still traced, measured and logged. The match is case-sensitive, so `/api/V1/HEALTH` is still traced (fail-open).
- **Sampling**: no sampler is set in code, so the SDK reads `OTEL_TRACES_SAMPLER` and `OTEL_TRACES_SAMPLER_ARG`. Unset means `parentbased_always_on`: every trace is exported, about 5 to 39 spans per request. In production use `OTEL_TRACES_SAMPLER=parentbased_traceidratio` with `OTEL_TRACES_SAMPLER_ARG=0.1` (10% of new traces; a client `traceparent` keeps its own decision). The `BatchSpanProcessor` holds up to `OTEL_BSP_MAX_QUEUE_SIZE` spans (default `2048`) and drops the rest silently, so raise it or sample more aggressively under load. To keep every error trace, sample in the Collector instead (tail sampling). The SDK silently samples everything on an unknown `OTEL_TRACES_SAMPLER` (a typo such as `parentbased_traceid_ratio`), so the app logs a warn with the invalid value at boot and keeps running.
- **Redis** (`ioredis`: cache, single-flight, distributed lock and throttler): one span per command, only under a request or job span (`requireParentSpan`), with `db.query.text` holding the command name alone, since cache keys can embed query strings with PII. On Redis below 8, the connection handshake ends with a `client` span in `ERROR` (`ERR unknown subcommand 'MAINT_NOTIFICATIONS'`): ioredis 6 probes for Smart Client Handoff notifications (`maintNotifications: "auto"`) and carries on when the server lacks them. That span is expected and harmless; ignore it in alerts on span status. Setting `maintNotifications: "disabled"` in `CacheService` would silence it, but it would also turn the handoff off on servers that support it.
- **Scheduled jobs**: each run of `auth-token-cleanup` is one trace under the span `job auth-token-cleanup` (attributes `job.deleted_count` and `correlation.id`, status `ERROR` with the exception when it fails), with the lock and the repositories' queries as children. Its logs carry the trace id as correlation id.
- **Pub/Sub** (gRPC, which has no instrumentation): the client's own tracing is on (`enableOpenTelemetryTracing`). A publish adds a `<topic> create` span to the caller's trace and a `<topic> send` span for the batch RPC, linked to it, and the message carries the context in the `googclient_traceparent` attribute. `listenForMessages` runs the handler under the client's receive span, so its work joins the publisher's trace. Admin calls (`getMetadata`, `getTopics`, `createTopic`) stay untraced. The batch RPCs (`<topic> send` on publish, and `<subscription> modack` and `<subscription> ack` on receive) are root spans of their own traces, connected to the message spans only by links. That is how the client library's instrumentation works, since one RPC carries messages from many traces. Follow the link (Jaeger lists it under References) instead of looking for them inside the request's trace.
- **Errors are measured on the SERVER span** (the trace root): it is `ERROR`, with `error.type`, only for a 5xx, and for those the global exception filter also records the exception and `app.error.code` (`APP-001`, `APP-004`) on it. A 4xx stays `UNSET`. The Nest spans (`nestjs-core`) record every exception as `ERROR`, an expected 401, 404 or 409 included, so alerts and dashboards must use the SERVER span or the `http.server.request.duration` metric with `error.type`, never the status of inner spans. `test/otel-instrumentation.e2e-spec.ts` covers this.
- **Correlation IDs**: Every incoming request gets a unique trace ID. This ID is automatically injected into the JSON Logs. If an error occurs, you can take the ID from the log and search for it in **Jaeger** to see the exact execution path that failed.

### 3. Application & Host Metrics (Prometheus + Grafana)
Instead of relying on the Prometheus Pull-model, our application **Pushes** data to an OpenTelemetry Collector.
- The `HostMetrics` module collects process CPU and memory (`process.*`). Its `system.*` series (per CPU, state and network device) are dropped by a `View` (`metricViews` in `otel-sdk.ts`): high cardinality, and Cloud Run or k8s already measure the host. This removes `system.cpu.time`, `system.cpu.utilization`, `system.memory.usage`, `system.memory.utilization`, `system.network.dropped`, `system.network.errors` and `system.network.io`; the process memory stays in `process.memory.usage`. To bring them back, remove that entry from `metricViews`, or narrow its `instrumentName` (for example to `system.cpu.*`) to keep the memory and network series and drop only the per-CPU ones.
- The `RuntimeNodeInstrumentation` exports the Node runtime: event loop delay (`nodejs.eventloop.delay.*`) and utilization, GC duration and V8 heap (`v8js.*`).
- The `HttpInstrumentation` counts requests and tracks latency (e.g., `http_server_duration_milliseconds_count`).
- **How to View**: Open **Grafana** (default port: `3090`), select the Prometheus data source, and query `process_cpu_time_seconds_total{service_name="nest-template"}`.

## Local Infrastructure
When you run `docker compose up`, the following stack is booted up to support telemetry:
1. **OTEL Collector**: The universal receiver (Port `4318` for HTTP). It processes traces/metrics and redirects them.
2. **Jaeger**: The UI for visualizing Traces.
3. **Loki**: The database for aggregating JSON Logs.
4. **Prometheus**: The database for aggregating Metrics.
5. **Grafana**: The universal dashboard UI that connects to Loki and Prometheus.
