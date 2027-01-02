# Elasticsearch, Kibana and ElastAlert 2

An optional stack, next to Loki, Jaeger and Prometheus (which keep working as they are): the app's logs, traces and metrics also go to **Elasticsearch**, **Kibana** reads them and **ElastAlert 2** sends the alerts. Everything is self-hosted on the free **Basic** license (Elastic License 2.0): no Elastic Cloud, trial or paid feature. Kibana's Slack, e-mail and webhook connectors are paid on Basic, which is why the alerts come from ElastAlert 2 (Apache 2.0).

## How it works

- The app changes nothing: it keeps sending OTLP to the `otel-collector`. An **overlay** (`otel-collector/overlays/elasticsearch.yml`) adds the contrib `elasticsearch` exporter, in the OTel-native schema (`mapping.allowed_modes: [otel]`), to the logs and metrics pipelines, and sends the traces to the **EDOT Collector** (`edot-collector`, Elastic's distribution, Elastic License 2.0, free on Basic; `otel-collector/edot-gateway.yml`). EDOT runs the `elasticapm` processor and connector the Kibana APM UI needs (the contrib image has neither, and EDOT lacks the `prometheus` exporter and `datadog` connector of the base config, so neither image replaces the other) and reads the container metrics (`docker_stats`, no host metrics) through `docker-socket-proxy`, which allows only GET on the Docker API's containers and events and publishes no port, so EDOT never mounts the socket and needs no docker group on Linux. Dev only: with `CONTAINERS=1`, any container on the compose network can read the inspect of every container on the Docker daemon, `Env` included. Without the overlay the Collector runs `otel-collector-config.yml` alone, exactly as before.
- Data streams: `logs-generic.otel-default`, `traces-generic.otel-default` and `metrics-generic.otel-default` (Elasticsearch's built-in `*-otel@template`), plus `metrics-service_*.otel-default` and `metrics-transaction.1m.otel-default` (the APM aggregates from EDOT) and `metrics-dockerstatsreceiver.otel-default`.
- `es-setup` (one-shot, `elasticsearch/setup.sh es`) creates the ILM policies, the users and the `kibana_system` password; `kibana-setup` (`setup.sh kibana`) creates the data views and imports `kibana/saved-objects.ndjson`. Both can run again: every call is a PUT or an overwrite.
- Versions, pinned by tag and digest in `docker-compose.yml`: Elasticsearch and Kibana **9.6.0**, ElastAlert 2 **2.32.0**, Collector contrib **0.167.0**, EDOT Collector **9.6.0**. They were tested together (see [compatibility](#compatibility)).

## Running it (dev)

1. Copy the new variables from `.env.example` to `.env` and change the four passwords (`ELASTIC_PASSWORD`, `KIBANA_SYSTEM_PASSWORD`, `OTEL_ES_PASSWORD`, `ELASTALERT_ES_PASSWORD`, at least 6 characters). The setup refuses to run with any of them empty.
2. `make observability-up`: the usual stack, plus the `observability` profile, with the Collector overlay on.
3. Kibana: <http://127.0.0.1:5602> (user `elastic`). Elasticsearch: <http://127.0.0.1:9201>. Both listen on `127.0.0.1` only; `ES_PORT` and `KIBANA_PORT` move them.
4. `make observability-down` stops and removes the profile's containers (keeping the `es_data` volume) and recreates the Collector without the overlay.

`docker compose up` without the profile starts the same services as before. Elasticsearch takes up to 2 GB of memory (see [Load](#load-dev)) and Kibana about 1 GB.

`make test-observability` runs the e2e in a throwaway compose project (`docker-compose.observability-test.yml`, no published ports, no `container_name`): setup, users, ILM, the three signals, the Kibana objects, all rules running, the brute-force and refresh-token-reuse alerts on a local webhook, and the Collector still taking data with Elasticsearch down. It removes its own containers and volumes at the end. It is not part of the PR CI (the images weigh about 2 GB).

## Security

| User | Can | Used by |
| --- | --- | --- |
| `elastic` | everything (superuser) | the setup jobs and you, in Kibana |
| `kibana_system` | Kibana's internal user | Kibana |
| `otel_writer` | `auto_configure` and `create_doc` on `logs-*`, `traces-*`, `metrics-*`; `cluster:monitor/main` (only `GET /`, where the exporter reads the version) | the Collector. A search fails with 403 |
| `elastalert` | `read` and `view_index_metadata` on the three; `all` only on `elastalert*` (its own status indices); `cluster:monitor/main` (`GET /`: without it ElastAlert cannot read the version and stops at start with a 403) | ElastAlert. A write to `logs-*` fails with 403 |

In dev, xpack security is on (passwords) but HTTP TLS is off, on `127.0.0.1`. What is in the logs was already redacted by pino (`logger.config.ts`): authorization, cookies, passwords, e-mails and tokens arrive as `[REDACTED]`.

## Retention (ILM)

The built-in policies of the OTel data streams (`logs`, `metrics`, `traces@lifecycle`) roll over but never delete. The setup creates `nest-logs`, `nest-traces` and `nest-metrics` (rollover at 1 GB per primary shard or 1 day, delete after `ES_RETENTION_DAYS`, 7 by default) and points the `logs-otel@custom`, `traces-otel@custom` and `metrics-otel@custom` component templates at them, the hook Elastic documents for this. A new value takes effect on the next backing index.

## Alerts (ElastAlert 2)

Rules in `elastalert/rules/`, thresholds in the environment (defaults in `docker-compose.yml`):

| Rule | Fires when | Env (default) |
| --- | --- | --- |
| `5xx-spike` | ≥ N access logs with status 500–599 in 5 min | `ELASTALERT_5XX_THRESHOLD` (10) |
| `db-unavailable` | ≥ N logs with `errorCode: APP-004` in 2 min | `ELASTALERT_DB_UNAVAILABLE_THRESHOLD` (3) |
| `login-brute-force` | ≥ N `401` on `/api/v1/auth/login` from one IP in 5 min, per IP | `ELASTALERT_LOGIN_401_THRESHOLD` (20) |
| `refresh-token-reuse` | each `Refresh token reuse detected` | — |
| `fatal-error` | each `Unhandled rejection` or `Uncaught exception` | — |
| `app-silent` | no log from `OTEL_SERVICE_NAME` in 10 min (down, or not exporting) | — |
| `accounts-locked` | ≥ N `Account locked after repeated login failures` in 5 min | `ELASTALERT_LOCKED_THRESHOLD` (5) |
| `p95-latency` | p95 of the SERVER spans of a route over the threshold in 5 min, per route | `ELASTALERT_P95_THRESHOLD_NS` (1 s, in ns) |

- `accounts-locked` watches the `warn` the login lockout (PR #240, `login.use-case.ts`) logs when it locks an account. The `LOCKED` audit status itself lives in Postgres (`auth.login_audits`), out of ElastAlert's reach.
- After an alert a rule stays silent for 15 min (`realert`), except the two "each" rules.
- Errors before the logger exists (e.g. an env validation failure in `NestFactory.create`) never reach OTLP, so `fatal-error` cannot see them; `app-silent` covers an app that does not come up.
- `elastalert/entrypoint.sh` checks ElastAlert every minute and exits, so Docker restarts it, when `rules/` is empty or no rule has run for 5 × `run_every` (at least 10 min). When git replaces `elastalert/rules/` (checkout, rebase), the container keeps the old, deleted folder: ElastAlert drops every rule with only an INFO line and stays idle. That is what stopped the alerts in a load test.

Destinations (`elastalert/entrypoint.sh` writes them at start):

- **Webhook**, always: `ELASTALERT_WEBHOOK_URL` gets a JSON POST with the matched document plus `rule`.
- **Slack**, when `ELASTALERT_SLACK_WEBHOOK_URL` is set.
- **E-mail through Resend SMTP**, when `ELASTALERT_SMTP_PASSWORD` (the Resend API key) and `ELASTALERT_EMAIL_TO` are set; `smtp.resend.com:465` with implicit TLS and user `resend` by default, `ELASTALERT_EMAIL_FROM` must be a sender of a domain verified in Resend.

To add a rule, copy one from `elastalert/rules/`: keep `timestamp_type: unix_ms` (see below) and the `import` of the destinations.

## Kibana

Provisioned by `kibana-setup`:

- Data views `nest-template logs` (`logs-*`, the default), `nest-template traces` (`traces-*`, span `duration` shown as a duration) and `nest-template metrics` (`metrics-*`).
- Saved searches: errors, 5xx responses, failed logins (401), auth events (reuse, locks, evictions, logouts) and slow requests (> 1 s).
- Dashboard **nest-template overview**: logs by level, 4xx and 5xx by status, requests per second, p95 latency over time and per route, failed logins and the auth events and errors tables.
- Dashboard **nest-template Node runtime**: process CPU and memory, V8 heap, event loop utilization and GC p95 (an ES|QL panel inside the dashboard, because Lens does not read the `v8js.gc.duration` exponential histogram), linked to every service in **APM > service > Dashboards** (filtered by the service).

Where to see each thing:

- **Observability > Applications > Service inventory / Traces / Dependencies**: the APM UI, from the EDOT gateway (Postgres and Redis show up as dependencies). In a transaction, the trace sample has **Timeline**, **Metadata** and **Logs**: the Logs tab lists every log of that trace (the logs carry `trace_id` and `span_id`, which the OTel mapping also exposes as `trace.id` and `span.id`). **Open full trace in Discover** opens the same waterfall.
- **APM > service > Metrics**: Kibana's built-in view for OTel Node (event loop utilization and delay); CPU, memory, heap and GC are in the **Dashboards** tab.
- **Dashboards > [Metrics Docker] Overview / Container Stats**: CPU, memory, disk I/O and network per container. Kibana installs the `docker_otel` package on its own when the data appears. It covers every container of the local Docker daemon, not only this stack. **Infrastructure > Inventory > Docker Containers** lists them with CPU and memory: Kibana 9.5 reads only ECS fields there, so `edot-gateway.yml` adds `event.module: docker`, `docker.cpu.total.pct` and `docker.memory.usage.pct`. The receiver's `container.cpu.utilization` is the average since the container started (one-shot stats), so it is turned off and rebuilt, like `docker.cpu.total.pct`, from the rate of `container.cpu.usage.total`; the container detail charts that need other Metricbeat fields stay empty. **Hosts** stays empty: it reads host metrics, which are not collected on purpose.
- Logs of one route: `attributes.http.route` (the template, e.g. `/api/v1/users/:id`) and `attributes.http.request.method` on every log of a request, `attributes.http.response.status_code` on the access log.

Kibana also installs, on its own, the Elastic content packages **PostgreSQL OTel** (7 dashboards) and **Redis OTel** (2 dashboards) as soon as `metrics-postgresqlreceiver.otel-*` and `metrics-redisreceiver.otel-*` appear (the Collector's `postgresql` and `redis` receivers). They query metrics the receivers leave off by default (`postgresql.blks_hit`, `postgresql.blks_read`, `postgresql.database.locks`, `postgresql.tup_*`, `postgresql.deadlocks`, `postgresql.temp*`, `redis.maxmemory`) and the `db.server.query_sample` events (Active Queries); the Elasticsearch overlay turns them on, and the query samples go through the logs pipeline with literals already replaced by `?`. The overlay also turns on `db.server.top_query` (the top-query panels of **Query Performance**), which reads `pg_stat_statements` in the `postgres` database: the `postgres` service preloads the library and `scripts/init-db.sh` creates the extension as the `postgres` superuser (`POSTGRES_ADMIN_PASSWORD`, which defaults to `POSTGRES_PASSWORD`), but only on a new volume. On an existing volume the Collector logs `failed to get top query` once a minute until you recreate Postgres and create the extension (the data stays):

```bash
docker compose up -d --force-recreate postgres
# Only a superuser creates the extension, and on an existing volume the
# postgres user has no password unless POSTGRES_USER is postgres: allow it on
# the local socket for this one command (pg_hba.conf is rebuilt at every start)
docker exec nest-template-db sh -c 'H=/opt/bitnami/postgresql/conf/pg_hba.conf D=/bitnami/postgresql/data; sed -i "1i local all postgres trust" $H && pg_ctl reload -D $D && psql -U postgres -d postgres -c "CREATE EXTENSION IF NOT EXISTS pg_stat_statements;"; sed -i 1d $H && pg_ctl reload -D $D'
```

What works on Basic with this OTel data, and what does not:

| Feature | Status |
| --- | --- |
| Discover, data views, saved searches, dashboards, Lens, ES\|QL | Free, used here |
| APM UI (services, transactions, traces, dependencies, trace logs) | Free, through the EDOT gateway (`elasticapm` processor and connector) |
| Service map | Paid (Platinum) |
| SLOs | Paid (the API answers 403 "Platinum license or higher") |
| Anomaly detection (ML), Watcher | Paid |
| Alerting connectors (Slack, e-mail, webhook) | Paid; ElastAlert 2 replaces them |

### ES|QL examples

Discover → ES|QL, or `POST /_query`:

```esql
// p95 latency and request count per route (duration is in ns)
FROM traces-*
| WHERE kind == "Server" AND attributes.http.route IS NOT NULL
| STATS p95_ms = PERCENTILE(duration, 95) / 1000000, requests = COUNT(*) BY attributes.http.route
| SORT p95_ms DESC

// 5xx per route and error code, from the SERVER spans
FROM traces-*
| WHERE kind == "Server" AND attributes.http.response.status_code >= 500
| STATS errors = COUNT(*) BY attributes.http.route, attributes.app.error.code

// Logs per level, per 5 minutes
FROM logs-*
| STATS logs = COUNT(*) BY severity_text, bucket = BUCKET(@timestamp, 5 minutes)

// Warnings and errors of one route; every log of a request carries
// attributes.http.route (the template) and attributes.http.request.method,
// and the access log also attributes.http.response.status_code
FROM logs-*
| WHERE attributes.http.route == "/api/v1/auth/login" AND severity_text IN ("warn", "error")
| KEEP @timestamp, attributes.http.request.method, attributes.http.response.status_code, body.text

// Everything one request logged, by correlation id
FROM logs-*
| WHERE attributes.correlationId == "<correlation id>"
| KEEP @timestamp, severity_text, body.text
| SORT @timestamp
```

ES|QL does not read `attributes.req`, `attributes.res` and `attributes.err` (see below): use the span attributes for HTTP status and routes, or KQL in Discover (`attributes.res.statusCode >= "500"`).

## Load (dev)

The `observability` profile is sized for a laptop: Elasticsearch has 2 CPUs and 2 GiB (heap 1g), the Collector has 0.5 CPU (`OTEL_COLLECTOR_CPUS`) and 1 GiB (`OTEL_COLLECTOR_MEMORY`), and the EDOT gateway 0.5 CPU (`EDOT_CPUS`) and 512 MiB (`EDOT_MEMORY`), each with a `memory_limiter` that refuses data at 75% of its limit. In a synthetic run on 2027-01-01 at 3,000 req/s, 256 MiB each was too little: the Collector refused about 19,000 spans and EDOT reached its limit. Docker outside Swarm has no CPU reservation, so EDOT gets twice the default weight under contention (`EDOT_CPU_SHARES=2048`). Measured on 2027-01-02 with the app (8 instances), target 3,000 req/s; the app delivered about 940 (about 12 spans per request, 11,000 to 12,000 spans/s), with Elasticsearch at `ES_MEMORY_LIMIT=4G`, above the default:

- **15 s**: every trace and log indexed; EDOT's queue in the Collector peaked at 85,000 spans.
- **60 s**: every log, but 59% of the traces. EDOT's queue (100,000) fills at about 15 s and the Collector drops what does not fit. EDOT to Elasticsearch held about 4,650 spans/s with the 10-CPU host saturated (Elasticsearch at 72% to 169% of its 200%, EDOT's own 20,000 queue to it full); when the load stopped it rose to about 23,000 spans/s, at Elasticsearch's 2-CPU limit, so on a host without CPU contention Elasticsearch takes much more.

To take more, sample the traces (`OTEL_TRACES_SAMPLER=parentbased_traceidratio`, `OTEL_TRACES_SAMPLER_ARG=0.1` keeps 10%) or put the queue on disk (`sending_queue.storage` with the `file_storage` extension, which also needs a volume on the Collector). Give the host or Elasticsearch (`ES_CPUS`) more CPU only when Elasticsearch is at its limit.

What the overlay (`otel-collector/overlays/elasticsearch.yml`) sets:

- **Batch** of up to 2,000 items. The base batch sends at most 100, which at 30,000 spans/s is 300 requests/s to each exporter; with it, 68% of the same 3,000 req/s was refused.
- **One queue per exporter**, counted in items. Logs and traces do not share a queue; the traces go to both Jaeger and EDOT, and a full queue drops only that exporter's copy. EDOT's holds 100,000 spans in memory (`OTEL_EDOT_QUEUE_SIZE`), the others 10,000 to 20,000.
- **`memory_limiter`**: near 75% of its memory limit the Collector answers 503 and the SDK retries or drops. Without it, after the load the Collector sat at its memory limit and at full CPU for minutes, did not answer, and lost data with no log line.

Elasticsearch sizing, by env (defaults in `docker-compose.yml`): `ES_HEAP_SIZE` (1g), `ES_MEMORY_LIMIT` (2G), `ES_CPUS` (2.0). Keep the heap at about half the memory limit. The heap used to be 512m: with a few million documents it stayed at 85% at idle, the parent circuit breaker refused requests and the bulks took 8 to 42 s. With 1g it stayed between 27% and 52% at 3,000 req/s, with no rejected write. On a smaller machine, `ES_HEAP_SIZE=512m ES_MEMORY_LIMIT=1G` still takes light traffic; lower the retention (`ES_RETENTION_DAYS`) with it.

## Compatibility

Checked on 2027-01-01 with the real app (`node dist/main`) against a throwaway stack, then by the e2e:

- ElastAlert 2 supports Elasticsearch 9 since 2.26.0 and works with 9.6.0, **as long as every rule sets `timestamp_type: unix_ms`**: in the OTel-native mapping `@timestamp` comes back in `_source` as epoch milliseconds (`"1798817883785.891"`), and the default ISO parser crashes (`OverflowError`). ElastAlert also logs a harmless `DELETE /_search/scroll [status:404]` warning on each query.
- Contrib 0.167 replaced the exporter's `mapping.mode` with `mapping.allowed_modes`; the first allowed mode is the default.
- The pino objects `req`, `res` and `err` become **`flattened`** fields: their values are keywords (a status is the string `"401"`). DSL, KQL and ElastAlert read them (a string range works for the 3-digit status); ES|QL and numeric Lens aggregations do not. Spans carry typed HTTP attributes (`attributes.http.response.status_code` long, `attributes.http.route` keyword, `duration` long in ns), so the HTTP panels and the p95 rule use the traces.
- The Collector 0.167 pinned in `docker-compose.yml` refused the base config (the prometheus exporter's `resource_to_telemetry_conversion` is now behind the `exporter.prometheus.DisableResourceToTelemetryConversion` gate, on by default). The `otel-collector` service turns that gate off so the Prometheus labels stay the same.
- The ES exporter reads the Elasticsearch version once, when it starts. Started before Elasticsearch answered, it kept the version unknown and dropped every cumulative histogram (`http.server.request.duration`, `v8js.gc.duration`) with "requires Elasticsearch >= 9.5.0" until restarted, so with the `observability` profile the Collector waits for `es-setup`.
- The ES exporter's default `sending_queue` holds 10 requests, and the batch processor sends at most 100 items each. In a load test (42,000 requests in 2 minutes) the OTLP receiver stopped answering, the app's exports timed out after 10 s, its `BatchSpanProcessor` dropped spans (about 25,000 of several hundred thousand arrived, all in full batches of 512) and the OTel shutdown passed 5 s. The overlay sizes the queue in items (`queue_size: 20000`), which took 6,000 spans/s for 20 s at about 80 MiB with nothing dropped. The app now also reads `OTEL_BSP_*`: NodeSDK ignores them when given its own span processors.

## Production

The dev setup is not a production recipe. For production:

- **License**: stay on Basic (Elastic License 2.0). It allows self-hosting for your own use; it forbids offering Elasticsearch or Kibana to third parties as a managed service. None of the paid features above are used.
- **TLS**: turn on `xpack.security.http.ssl` (and `xpack.security.transport.ssl` with more than one node), with certificates from your CA or `elasticsearch-certutil`; point the Collector (`OTEL_ES_ENDPOINT=https://...`, `tls.ca_file`), Kibana (`ELASTICSEARCH_HOSTS`, `ELASTICSEARCH_SSL_CERTIFICATEAUTHORITIES`) and ElastAlert (`ES_USE_SSL`, `verify_certs`, `ca_certs`) at it, and serve Kibana over HTTPS.
- **Secrets**: passwords, the Slack webhook and the Resend key go in a secret manager (Docker/Kubernetes secrets, Vault), never in `.env` or the image. Use `elastic` only to bootstrap; give people their own users and roles.
- **Retention**: 30 days (`ES_RETENTION_DAYS=30`) is a reasonable start; size the disk from the daily volume (`GET _cat/indices/*otel*?v`) times the days, plus replicas. Elasticsearch stops writing at the flood-stage disk watermark (95% by default): alert on disk before that.
- **Heap and nodes**: heap at most half the memory of the node and under 31 GB; three nodes for availability, with `number_of_replicas: 1` (set it in the `*-otel@custom` templates next to the ILM policy). With a single node the replicas stay unassigned (yellow).
- **Sampling**: in production sample traces (`OTEL_TRACES_SAMPLER=parentbased_traceidratio`, see the [observability guide](observability.md)); every span is a document.
- **Backups**: snapshots (SLM is free on Basic) to a repository such as S3 or GCS.

## What could be retired (nothing is removed)

| Component | Replacement in Elasticsearch | What would be lost |
| --- | --- | --- |
| Jaeger | The APM UI (waterfall, trace samples) and `traces-*` in Discover | Jaeger's trace comparison |
| Prometheus | `metrics-*` (TSDB) with ES\|QL and Lens | PromQL, the `:8889` scrape and the Grafana dashboards built on Prometheus; metric alerts would move to ElastAlert |
| Loki | `logs-*` | LogQL and the Grafana log panels; Elasticsearch needs more disk and memory |
| Grafana | Kibana dashboards | The current panels in `grafana/provisioning` |
