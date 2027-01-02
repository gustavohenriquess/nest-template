# Observability: Elasticsearch + ElastAlert 2 Design

**Spec**: `.specs/features/observability-elasticsearch/spec.md`
**Status**: Delivered (PR #244)

---

## Architecture Overview

```mermaid
graph LR
  App[NestJS app<br/>pino + OTel SDK] -- OTLP/HTTP 4318 --> Col[otel-collector<br/>contrib 0.167]
  Col -- logs --> Loki
  Col -- traces --> Jaeger
  Col -- metrics --> Prom[Prometheus]
  Col -. "logs, traces, metrics<br/>(overlay elasticsearch.yml)" .-> ES[(Elasticsearch 9.5.9<br/>Basic, security on)]
  EsSetup[es-setup<br/>ILM, templates, roles, users] --> ES
  Kibana[Kibana 9.5.9] --> ES
  KibSetup[kibana-setup<br/>data views, searches, dashboard] --> Kibana
  EA[ElastAlert 2 2.32.0] -- "read logs/traces/metrics<br/>write elastalert*" --> ES
  EA --> Hook[Webhook post2]
  EA -.-> Slack
  EA -.-> Mail[SMTP Resend]
```

### Ativação (D10)

`otel-collector` passa a rodar com dois `--config`: o arquivo de hoje e `${OTEL_COLLECTOR_OVERLAY:-/etc/otelcol/overlays/none.yml}`. `none.yml` é vazio, então sem a env o Collector é o de hoje (ES-03). `make observability-up` exporta `OTEL_COLLECTOR_OVERLAY=/etc/otelcol/overlays/elasticsearch.yml` e sobe com `--profile observability`. O merge de config do Collector troca listas inteiras, por isso o overlay repete os exporters de cada pipeline (`[otlp, elasticsearch]`, `[prometheus, elasticsearch]`, `[otlphttp/loki, elasticsearch]`).

### Serviços novos (todos `profiles: [observability]`)

| Serviço | Imagem | Papel |
| --- | --- | --- |
| `elasticsearch` | `elasticsearch:9.5.9@sha256:6c764e…` | Nó único, security on, TLS HTTP off, heap 512 MB, volume `es_data`, `127.0.0.1:${ES_PORT:-9201}` |
| `es-setup` | mesma do ES | `elasticsearch/setup.sh es`: senha do `kibana_system`, ILM, `@custom` templates, roles e users |
| `kibana` | `kibana:9.5.9@sha256:2755bc…` | `127.0.0.1:${KIBANA_PORT:-5602}`, healthcheck em `/api/status` |
| `kibana-setup` | mesma do ES (tem `curl`) | `elasticsearch/setup.sh kibana`: data views e `_import` de `kibana/saved-objects.ndjson` |
| `elastalert` | `jertel/elastalert2:2.32.0@sha256:863e1e…` | `elastalert/entrypoint.sh` gera os destinos por env e chama o `run.sh` da imagem |

### ILM (D5)

O mapping otel cria data streams pelos templates embutidos `logs-otel@template`, `traces-otel@template` e `metrics-otel@template`, com as policies gerenciadas `logs`, `traces@lifecycle` e `metrics` (sem delete). A documentação manda customizar por `*-otel@custom`: o setup cria `nest-logs`, `nest-traces` e `nest-metrics` e aponta cada `*-otel@custom` para a sua (`index.lifecycle.name`). Nada das policies gerenciadas é editado.

### Segurança (D7)

| Usuário | Cluster | Índices |
| --- | --- | --- |
| `otel_writer` | `cluster:monitor/main` (só o `GET /`, onde o exporter lê a versão) | `logs-*`, `traces-*`, `metrics-*`: `auto_configure`, `create_doc` |
| `elastalert` | `cluster:monitor/main` (o `GET /`; sem ele o ElastAlert não lê a versão e cai com 403 na partida) | os três: `read`, `view_index_metadata`; `elastalert*`: `all` |
| `kibana_system` | embutido | senha definida pelo setup |
| `elastic` | superuser | só o setup e o login humano no Kibana em dev |

### Regras (D4)

Todas com `timestamp_type: unix_ms` (ver compatibilidade no spec). Limiares vêm de env com padrão no compose (o ElastAlert aplica `os.path.expandvars` ao YAML). Cada regra faz `import: /tmp/elastalert/destinations.yaml`, gerado pelo entrypoint.

| Regra | Tipo | Índice | Filtro |
| --- | --- | --- | --- |
| ALERT-01 | frequency | `logs-*` | `range attributes.res.statusCode "500".."599"` (flattened: comparação de string, válida para 3 dígitos) |
| ALERT-02 | frequency | `logs-*` | `term attributes.errorCode: APP-004` |
| ALERT-03 | frequency, `query_key: attributes.req.remoteAddress` | `logs-*` | `term attributes.req.url: /api/v1/auth/login` + `term attributes.res.statusCode: "401"` |
| ALERT-04 | any | `logs-*` | `match_phrase body.text` |
| ALERT-05 | any | `logs-*` | `match_phrase` de cada mensagem (`should`) |
| ALERT-06 | flatline | `logs-*` | `term resource.attributes.service.name` |
| ALERT-07 | frequency | `logs-*` | `match_phrase body.text: "Account locked after repeated login failures"` |
| ALERT-08 | metric_aggregation (`percentiles`, 95), `query_key: attributes.http.route` | `traces-*` | `term kind: Server`; limiar em ns |

### Kibana (KIB)

- Data views por `POST /api/data_views/data_view` com `override: true` e ids fixos (`nest-logs`, `nest-traces`, `nest-metrics`); `logs-*` como padrão.
- Buscas salvas e o dashboard num NDJSON versionado (`kibana/saved-objects.ndjson`), importado com `overwrite=true`. Painéis Lens sobre `traces-*` para HTTP (status, RPS, p95 por rota), porque ES|QL e agregações numéricas não leem os campos `flattened` dos logs; painéis sobre `logs-*` para níveis e eventos de auth.

---

## Code Reuse Analysis

| Componente | Local | Uso |
| --- | --- | --- |
| Pipelines do Collector | `otel-collector/otel-collector-config.yml` | Intacto; o overlay só soma o exporter |
| Redação | `src/core/config/logger.config.ts` | Nada muda |
| `errorCode` da resposta | `src/core/filters/global-exception.filter.ts` (`code`) | Mesmo valor vai ao log (D9) |
| Padrão de compose com profile | `docker-compose.yml` (`app`, `postgres-test`) | `profiles`, `healthcheck`, `deploy.resources` |
| Projeto descartável | `docker-compose.test.yml` + `make test-docker` | Mesmo modelo para `make test-observability` |
| Renovate | `renovate.json` | Atualiza tag e digest |

## Components (arquivos)

| Arquivo | Conteúdo |
| --- | --- |
| `src/core/filters/global-exception.filter.ts` (+ spec) | `errorCode` nos dois logs |
| `docker-compose.yml` | 5 serviços no profile; overlay no `otel-collector`; volume `es_data` |
| `otel-collector/overlays/{none,elasticsearch}.yml` | Overlay |
| `elasticsearch/setup.sh` | Setup ES e Kibana, idempotente |
| `kibana/saved-objects.ndjson` | Buscas salvas e dashboard |
| `elastalert/config.yaml`, `elastalert/entrypoint.sh`, `elastalert/rules/*.yaml` | ElastAlert |
| `docker-compose.observability-test.yml`, `scripts/test-observability.sh`, `Makefile` | E2E e alvos |
| `.env.example` | Placeholders |
| `docs/guides/{en,pt-br}/elasticsearch.md` | Guia |

## Error Handling Strategy

| Cenário | Tratamento | Impacto |
| --- | --- | --- |
| ES fora do ar | Fila e retry do exporter ES; os outros exporters são independentes | Atraso ou descarte só no ES |
| Setup falha | Job sai ≠ 0; dependentes não sobem | Visível no `compose up` |
| Destino falha | ElastAlert registra em `elastalert_error` e segue | Outros destinos recebem |
| Regra inválida | O e2e roda o ElastAlert com todas as regras | Quebra o e2e |

## Risks & Concerns

| Concern | Location | Impact | Mitigation |
| --- | --- | --- | --- |
| R1: APM UI do Kibana não mostra serviços com dados do contrib | Kibana + exporter contrib | Sem a UI de APM | Resolvido: gateway EDOT (`edot-collector`, `otel-collector/edot-gateway.yml`) só para traces, com o processor e o connector `elasticapm`; também lê `docker_stats` |
| R2: `req`/`res`/`err` viram `flattened` | mapping otel | ES\|QL e Lens numérico não leem | Painéis HTTP sobre `traces-*`; regras em DSL funcionam |
| R3: `@timestamp` em epoch ms no `_source` | mapping otel | ElastAlert quebra no parser ISO | `timestamp_type: unix_ms` em todas as regras |
| R4: erros antes do logger existir não vão ao OTLP | `src/main.ts` | ALERT-05 não vê falha precoce de boot | ALERT-06 (silêncio) cobre |
| R5: merge do Collector troca listas | overlay | Esquecer um exporter o desligaria | Overlay repete as listas; e2e valida a config final |
| R6: `container_name` fixos no compose de dev | `docker-compose.yml` | E2E colidiria com o dev | E2E usa arquivo próprio sem `container_name` |
| R7: ALERT-07 depende do #240 | `login.use-case.ts` no #240 | Não dispara antes do merge | Resolvido: o #240 está na develop e o branch foi rebaseado |
| R8: `package-lock.json` alterado na worktree antes da feature | worktree | Commit acidental | Fora de todos os commits |

## Tech Decisions

| Decision | Choice | Rationale |
| --- | --- | --- |
| Destinos por env | Entrypoint gera `destinations.yaml` importado pelas regras | O ElastAlert não tem alerter condicional; `import` e `expandvars` são nativos |
| Versão do ES | 9.5.9 (patch mais recente da 9.5, 2026-12-22) e não 9.6.0 | Testada no smoke; 9.6 ainda no `.0` |
| ILM por `*-otel@custom` | Policies próprias | Caminho documentado pela Elastic; não edita policies gerenciadas |

Registradas em `.specs/STATE.md`: AD-011 (telemetria no ES pelo Collector contrib, mapping otel, overlay) e AD-012 (alertas pelo ElastAlert 2; nada de recurso pago do Kibana).
