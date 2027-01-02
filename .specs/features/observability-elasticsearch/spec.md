# Observability: Elasticsearch + ElastAlert 2 Specification

**Status**: Delivered (PR #244, 2027-01-02; decisões D1–D10 e A1 fechadas pelo dono em 2027-01-01)

## Problem Statement

O app já exporta logs, traces e métricas por OTLP (pino + OpenTelemetry SDK) para o OTel Collector, que envia logs ao Loki, traces ao Jaeger e métricas ao Prometheus. Não há alerta ativo: nenhum evento crítico (503 do banco, reuso de refresh token, força bruta, crash, latência alta) chega a alguém. O Kibana no plano Basic gratuito não envia alertas para Slack, e-mail ou webhook (conectores pagos), então o alerta fica com o ElastAlert 2 (Apache 2.0) lendo do Elasticsearch.

## Goals

- [ ] Logs, traces e métricas do app no Elasticsearch self-hosted (Basic, Elastic License 2.0), sem mudar a exportação do app, só a config do Collector.
- [ ] Alertas do ElastAlert 2 para as 8 regras iniciais, com e2e local contra um webhook.
- [ ] Kibana provisionado sozinho (data views, buscas salvas, dashboard) usando só recursos do Basic.
- [ ] `docker compose up` sem o profile igual ao de hoje.

## Out of Scope

| Feature | Reason |
| --- | --- |
| Elastic Cloud, licença Platinum/Enterprise, trial | Só Basic self-hosted |
| Conectores de alerta do Kibana, SLOs, service map, anomaly detection (ML), Watcher | Pagos no Basic (ver "Kibana no Basic") |
| Remover Jaeger, Prometheus ou Loki | Continuam como estão; ver "O que daria para aposentar" |
| Teams e Discord | D3 |
| Cluster multi-nó, snapshots | Dev usa nó único; produção fica no guia |

---

## Decisões (fechadas)

| # | Decisão | Escolha |
| --- | --- | --- |
| D1 | Ingestão | Collector atual (contrib 0.167) + exporter `elasticsearch`, mapping `otel` (`mapping.allowed_modes: [otel]`) |
| D2 | Sinais | Logs, traces e métricas no ES. Jaeger, Prometheus e Loki seguem como estão |
| D3 | Destinos | Webhook (`post2`) sempre; Slack e e-mail (SMTP do Resend) ligados por env, desligados sem config |
| D4 | Regras | ALERT-01..08 abaixo |
| D5 | Retenção | ILM próprio por sinal: rollover 1 GB ou 1 dia, delete aos 7 dias em dev (`ES_RETENTION_DAYS`); 30 dias no guia de produção |
| D6 | Ambientes | Profile `observability` + guia em `docs/guides/{en,pt-br}/elasticsearch.md`; ES em `127.0.0.1:9201`, Kibana em `127.0.0.1:5602` |
| D7 | Segurança | xpack security ligado em dev (senha, sem TLS HTTP); TLS no guia; usuários `otel_writer` e `elastalert` de menor privilégio |
| D8 | Versões | ES e Kibana 9.5.9, ElastAlert 2 2.32.0, pinados por `tag@sha256` |
| D9 | TS | `errorCode` no log do `GlobalExceptionFilter`, com teste |
| D10 | Ativação | Overlay de config do Collector (`OTEL_COLLECTOR_OVERLAY`), definido por `make observability-up` |
| A1 | E2E | `make test-observability`, local, fora do CI do PR |

### Decisões finais (entrega, 2027-01-02)

- Limites: Collector 1G e 0.5 CPU; EDOT 512M e 0.5 CPU; Elasticsearch 2 CPUs.
- Fila do EDOT no Collector: 100000 itens (`OTEL_EDOT_QUEUE_SIZE`).
- Alertas por e-mail adiados pelo dono: o destino fica no código, opcional por env, sem validação.
- Containers no Inventory do Kibana só com CPU e memória.

## Compatibilidade verificada (smoke local, 2027-01-01)

Projeto compose descartável (`essmoke-*`, portas 19201/15602/14318), com o app real (`node dist/main`) contra um Postgres e um Redis descartáveis:

| Item | Resultado |
| --- | --- |
| ES 9.5.9 + Kibana 9.5.9 | Kibana `available`; licença `basic` ativa |
| Collector contrib 0.167 → ES 9.5.9 | Logs, traces e métricas indexados em `logs-generic.otel-default`, `traces-generic.otel-default` e `metrics-generic.otel-default` (templates `*-otel@template`). A chave `mapping.mode` não existe mais na 0.167: é `mapping.allowed_modes` |
| ElastAlert 2 2.32.0 + ES 9.5.9 | Funciona (suporte a ES 9 desde a 2.26.0). **Exige `timestamp_type: unix_ms`** em toda regra: no mapping otel o `@timestamp` do `_source` é epoch em ms (`"1798817883785.891"`), e o parser ISO padrão quebra (`OverflowError`) |
| Regras `any`, `frequency` com `query_key` em campo `flattened`, `metric_aggregation` percentil 95 em `traces-*` | Casaram com dados reais (`elastalert-test-rule`) |
| `otel_writer` | Escreve em `logs-*`/`traces-*`/`metrics-*`; busca negada (403) |
| `elastalert` | Lê os três; escrita em `logs-*` negada (403) |
| Kibana APM UI (serviços) | Lista vazia com dados do exporter contrib: faltam os enriquecimentos do processor `elasticapm`, que só existe no EDOT. Resolvido depois com o gateway EDOT só para traces (AD-011) |
| SLOs | API responde 403 "Platinum license or higher" |
| `_xpack` no Basic | `esql`, `ilm`, `transform`, `security` disponíveis; `ml`, `watcher`, `graph`, `ccr` indisponíveis |

Campos reais (mapping otel): `attributes.req`, `attributes.res` e `attributes.err` dos logs do pino são **`flattened`** (valores keyword; ES|QL não os lê; DSL/ElastAlert lê). Nos traces os atributos HTTP são tipados (`attributes.http.response.status_code` long, `attributes.http.route` keyword, `duration` long em ns). O span de servidor já traz `attributes.app.error.code`.

## Kibana no Basic

| Recurso | No Basic com dados OTel do contrib? | Uso aqui |
| --- | --- | --- |
| Discover, data views, buscas salvas | Sim | Provisionados |
| Dashboards + Lens | Sim | Dashboard de visão geral provisionado |
| ES\|QL (Discover e API) | Sim | Exemplos no guia |
| Logs Explorer / Discover de logs | Sim | Data view `logs-*` |
| APM UI (serviços, transações, traces, dependências, logs do trace) | Sim, pelo gateway EDOT | Service inventory, Traces, Dependencies |
| Service map | Pago (Platinum) | Não usado |
| SLOs | Pago (Platinum, 403 no smoke) | Não usado |
| Anomaly detection (ML) | Pago | Não usado |
| Alertas do Kibana com conectores Slack/e-mail/webhook | Pago | Substituído pelo ElastAlert 2 |
| Watcher | Pago | Não usado |

## O que daria para aposentar (não removido)

| Componente | Substituto no ES | O que se perderia |
| --- | --- | --- |
| Jaeger | A APM UI (cascata, trace samples) e `traces-*` no Discover | A comparação de traces do Jaeger |
| Prometheus | `metrics-*` (TSDB) + ES\|QL/Lens | PromQL, o scrape de `:8889` e os dashboards Grafana que usam Prometheus; alertas por métrica ficariam no ElastAlert |
| Loki | `logs-*` | LogQL e os painéis Grafana de logs; o ES custa mais disco e memória |
| Grafana | Dashboards do Kibana | Painéis atuais em `grafana/provisioning` |

---

## User Stories

### P1: Telemetria no Elasticsearch ⭐ MVP

1. **ES-01** WHEN o stack sobe com `--profile observability` THEN o sistema SHALL iniciar Elasticsearch, Kibana, os jobs `es-setup` e `kibana-setup` e o ElastAlert 2, e o ES SHALL responder `green` ou `yellow` em `/_cluster/health` em até 120 s.
2. **ES-02** WHEN o app emite log, span ou métrica OTLP e o overlay está ligado THEN o Collector SHALL indexá-los em `logs-*.otel-*`, `traces-*.otel-*` e `metrics-*.otel-*` em até 30 s, preservando `resource.attributes.service.name`, `trace_id`, `span_id` e os atributos do pino.
3. **ES-03** WHEN o stack sobe sem o overlay THEN o Collector SHALL ter exatamente os pipelines e exporters de hoje.
4. **ES-04** WHEN o ES está fora do ar com o overlay ligado THEN o receiver OTLP do Collector SHALL continuar aceitando dados (HTTP 200) e os demais exporters SHALL seguir funcionando.
5. **ES-05** WHEN um campo redigido pelo pino chega ao ES THEN SHALL conter `[REDACTED]`.

### P1: Segurança e versões ⭐ MVP

1. **SEC-01** WHEN um cliente chama o ES sem credencial THEN o ES SHALL responder 401.
2. **SEC-02** WHEN o Collector indexa THEN SHALL usar `otel_writer`, com só `auto_configure` e `create_doc` em `logs-*`, `traces-*` e `metrics-*` (mais `cluster:monitor/main` no cluster, só o `GET /` em que o exporter lê a versão); uma busca com ele SHALL falhar com 403.
3. **SEC-03** WHEN o ElastAlert consulta THEN SHALL usar `elastalert`, com `read` e `view_index_metadata` nos três padrões, `all` só em `elastalert*` e, no cluster, só `cluster:monitor/main` (o `GET /`: sem ele o ElastAlert não lê a versão do ES e cai com 403 na partida, verificado); uma escrita em `logs-*` SHALL falhar com 403.
4. **SEC-04** WHEN o `.env.example` é lido THEN SHALL ter só placeholders para senhas, webhook, Slack e SMTP.
5. **SEC-05** WHEN o compose é lido THEN toda imagem nova SHALL ser `tag@sha256:<digest>`.
6. **SEC-06** WHEN as portas são publicadas THEN SHALL ser em `127.0.0.1`, configuráveis por `ES_PORT` e `KIBANA_PORT`.

### P1: Alertas do ElastAlert 2 ⭐ MVP

Cada regra: limiar e janela com padrão e env para ajustar; `realert` de 15 min (exceto onde dito); a notificação SHALL trazer o nome da regra, a contagem e os campos de contexto listados na regra (`correlationId`, `trace_id`, rota, IP), nunca token, e-mail ou senha.

1. **ALERT-01 (pico de 5xx)** WHEN ≥ `ELASTALERT_5XX_THRESHOLD` (10) logs de acesso com `attributes.res.statusCode` entre 500 e 599 ocorrem em 5 min THEN SHALL notificar.
2. **ALERT-02 (APP-004)** WHEN ≥ `ELASTALERT_DB_UNAVAILABLE_THRESHOLD` (3) logs com `attributes.errorCode: APP-004` ocorrem em 2 min THEN SHALL notificar.
3. **ALERT-03 (força bruta por IP)** WHEN ≥ `ELASTALERT_LOGIN_401_THRESHOLD` (20) respostas 401 em `/api/v1/auth/login` vêm do mesmo `attributes.req.remoteAddress` em 5 min THEN SHALL notificar, agrupado por IP.
4. **ALERT-04 (reuso de refresh token)** WHEN aparece o log `Refresh token reuse detected` THEN SHALL notificar a cada ocorrência (`realert` 0), com `userId` e `revokedSessionCount`.
5. **ALERT-05 (falha fatal)** WHEN aparece `Unhandled rejection` ou `Uncaught exception` THEN SHALL notificar a cada ocorrência.
6. **ALERT-06 (silêncio)** WHEN `service.name` do app não gera log em 10 min THEN SHALL notificar.
7. **ALERT-07 (contas bloqueadas, do PR #240)** WHEN ≥ `ELASTALERT_LOCKED_THRESHOLD` (5) logs `Account locked after repeated login failures` ocorrem em 5 min THEN SHALL notificar. O status de auditoria `LOCKED` do #240 fica em `auth.login_audits` (Postgres), que o ElastAlert não lê; o sinal no ES é o log `warn` que o #240 emite ao bloquear uma conta.
8. **ALERT-08 (p95 de latência por rota)** WHEN o p95 de `duration` dos spans `kind: Server` de uma rota (`attributes.http.route`) passa de `ELASTALERT_P95_THRESHOLD_NS` (1 s = 1000000000 ns; `duration` dos spans é em ns) numa janela de 5 min THEN SHALL notificar, agrupado por rota.
9. **ALERT-09 (destinos)** WHEN só o webhook está configurado THEN as regras SHALL usar só ele; WHEN `ELASTALERT_SLACK_WEBHOOK_URL` está definida THEN SHALL somar o Slack; WHEN `ELASTALERT_SMTP_PASSWORD` e `ELASTALERT_EMAIL_TO` estão definidas THEN SHALL somar o e-mail por `smtp.resend.com:465` (SSL).

**Independent Test**: `make test-observability` recebe ALERT-03 e ALERT-04 no webhook local.

### P1: Kibana provisionado ⭐ MVP

1. **KIB-01** WHEN o `kibana-setup` roda THEN SHALL criar as data views `logs-*`, `traces-*` e `metrics-*` com ids fixos, sendo `logs-*` a padrão.
2. **KIB-02** WHEN o `kibana-setup` roda THEN SHALL importar as buscas salvas: erros (`severity_text: error`), 5xx, logins 401, eventos de auth (reuso, bloqueio, sessões) e spans lentos.
3. **KIB-03** WHEN o `kibana-setup` roda THEN SHALL importar o dashboard "nest-template overview" com: erros por nível, 5xx e 4xx ao longo do tempo, RPS, p95 de latência por rota, logins 401 e eventos de auth.
4. **KIB-04** WHEN o setup roda de novo THEN SHALL sobrescrever os objetos sem duplicar (`overwrite=true`, ids fixos).

### P2: Retenção (ILM)

1. **ILM-01** WHEN o `es-setup` roda THEN SHALL criar as policies `nest-logs`, `nest-traces` e `nest-metrics` (rollover `max_primary_shard_size` 1 GB ou `max_age` 1 d; delete aos `ES_RETENTION_DAYS`, padrão 7) e apontá-las pelos component templates `logs-otel@custom`, `traces-otel@custom` e `metrics-otel@custom`.
2. **ILM-02** WHEN um data stream novo é criado THEN o backing index SHALL ter `index.lifecycle.name` da policy do seu sinal.
3. **ILM-03** WHEN o setup roda de novo THEN SHALL ser idempotente.

### P2: E2E dos alertas

1. **E2E-01** WHEN `make test-observability` roda THEN SHALL subir um projeto compose descartável (nome único, sem `container_name`, portas livres), validar o Collector com o overlay, injetar logs OTLP, esperar ALERT-03 e ALERT-04 no webhook local em até 3 min, conferir SEC-01..03, ILM-02 e KIB-01..03, e derrubar só os próprios containers e volumes.

### P3: Guia de produção

1. **DOC-01** WHEN o guia é lido THEN SHALL cobrir uso em dev, TLS, senhas fora do `.env`, heap, retenção de 30 dias, réplicas, o aviso de licença, o que é pago no Kibana, exemplos de ES|QL e o que daria para aposentar.

---

## Edge Cases

- WHEN o ES reinicia THEN o exporter SHALL reenviar o que está na fila até o limite, sem travar os outros exporters.
- WHEN o ElastAlert sobe antes do setup terminar THEN SHALL esperar (`service_completed_successfully`).
- WHEN uma env de limiar não está definida THEN o compose SHALL passar o padrão.

## Implicit-requirement sweep

| Dimension | Coverage |
| --- | --- |
| Input validation & bounds | Limiares por env com padrão no compose |
| Failure / partial-failure | ES-04, edge cases |
| Idempotency / retry | ILM-03, KIB-04, `realert` |
| Auth boundaries & rate limits | SEC-01..03; ALERT-03, ALERT-07 |
| Concurrency / ordering | N/A: o ElastAlert conta por janela de tempo |
| Data lifecycle / expiry | ILM-01..02 |
| Observability | É a própria feature |
| External-dependency failure | ES-04; destinos opcionais (ALERT-09) |
| State-transition integrity | N/A: sem estado de domínio novo |

## Requirement Traceability

| Requirement ID | Story | Task | Status |
| --- | --- | --- | --- |
| ERR-01 (D9) | P1 Alertas (ALERT-02) | T2 | Verified |
| ES-01..05, SEC-01..06, ILM-01..03 | P1/P2 | T3 | Verified |
| KIB-01..04 | P1 Kibana | T4 | Verified |
| ALERT-01..09 | P1 Alertas | T5 | Verified |
| E2E-01 | P2 E2E | T6 | Verified |
| DOC-01 | P3 Guia | T7 | Verified |

**ERR-01** WHEN o `GlobalExceptionFilter` loga um erro ou aviso THEN o objeto do log SHALL ter `errorCode` igual ao `code` da resposta (ex.: `APP-004` no 503 do banco). WHEN o `code` não é string (o 503 do health do Terminus traz o relatório como objeto em `error`) THEN o log SHALL omitir `errorCode`, e o `logs-otel@custom` SHALL fixar `attributes.errorCode` como `keyword`: um objeto antes faria o campo virar `flattened` e descartaria os APP-004 seguintes (ALERT-02).

**Coverage:** 32 requisitos, todos mapeados a tarefas.

## Success Criteria

- [ ] `make test-observability` verde localmente.
- [ ] CI do PR verde, 100% de cobertura.
- [ ] `docker compose config --services` sem profile igual ao de hoje.
