# Observability: Elasticsearch + ElastAlert 2 Validation

**Verdict**: PASS
**Diff range**: `0eb346d..HEAD` (branch `feat/observability-elasticsearch`)
**Date**: 2027-01-01
**Mode**: standalone fresh-eyes pass (sem sub-agente; a tarefa não pediu helpers)

## Per-AC evidence

| Requirement | Evidence |
| --- | --- |
| ERR-01 | `global-exception.filter.spec.ts`: `errorCode: APP-004` no error do 503 e `errorCode` no warn do 404; `npm run test:cov` 100% (898 testes) |
| ES-01 | `make test-observability`: `es-setup` sai 0 após o healthcheck do ES |
| ES-02 | e2e: `logs-`, `traces-` e `metrics-generic.otel-default` criados a partir de OTLP; smoke com o app real (`node dist/main`) mostrou `trace_id`, `span_id`, `service.name` e os atributos do pino |
| ES-03 | `docker compose config --services` sem profile: os 7 serviços de antes; `otelcol validate` base + `none.yml` OK |
| ES-04 | e2e: com o ES parado o Collector responde 200 ao OTLP |
| ES-05 | A redação é a do pino, inalterada e coberta por `logger.config.spec.ts`; o ES recebe o mesmo OTLP que o Loki. Smoke: URL do banco chega mascarada (`databaseUrl`). O smoke não enviou cabeçalho de auth, então não há evidência direta de `[REDACTED]` no ES |
| SEC-01..03 | e2e: 401 sem credencial, 403 na busca do `otel_writer`, 403 na escrita do `elastalert` |
| SEC-04 | `.env.example`: só placeholders (`change-me-*`, `<placeholder>`) |
| SEC-05 | `docker-compose.yml` e `docker-compose.observability-test.yml`: ES, Kibana, ElastAlert e o webhook em `tag@sha256` |
| SEC-06 | portas `127.0.0.1:${ES_PORT:-9201}` e `127.0.0.1:${KIBANA_PORT:-5602}`; o e2e não publica portas |
| ILM-01..02 | e2e: cada data stream com `ilm_policy` `nest-<sinal>` |
| ILM-03, KIB-04 | e2e: `kibana-setup` roda duas vezes sem erro; smoke: `setup.sh es` duas vezes sem erro |
| KIB-01..03 | e2e: 3 data views, 5 buscas salvas e o dashboard; smoke: dashboard renderizado no Chrome headless sem erro de painel; buscas em campo flattened (`>= "500"`, `"401"`) retornam os documentos |
| ALERT-03, ALERT-04 | e2e: as duas notificações no webhook local, a de força bruta com o IP |
| ALERT-01..08 | e2e: as 8 regras rodam (cardinalidade de `rule_name` em `elastalert_status`) sem traceback; smoke: `any`, `frequency` com `query_key` e `metric_aggregation` p95 casaram com dados reais |
| ALERT-09 | `elastalert/entrypoint.sh`: webhook sempre; Slack e e-mail só com as envs (e2e roda só com o webhook) |
| DOC-01 | `docs/guides/{en,pt-br}/elasticsearch.md`; os 4 exemplos de ES\|QL rodaram contra um ES descartável |

## Discrimination sensor

| Mutation (scratch, revertida) | Result |
| --- | --- |
| Filtro sem `errorCode` no error | 1 teste falhou (morto) |
| Filtro sem `errorCode` no warn | 2 testes falharam (morto) |
| Regra de força bruta com a URL errada | e2e falhou em "no 'Login brute force by IP' alert" (morto) |
| Filtro gravando `errorCode` objeto (revisão do #244) | teste unitário falhou (morto) |
| `logs-otel@custom` sem o pin `keyword` de `attributes.errorCode` | e2e falhou em "APP-004 log not searchable after an object errorCode" (morto; reproduz o bug da revisão) |

## Review of #244 (round 1)

- `errorCode` só vai ao log quando é string; `attributes.errorCode` fixado como `keyword` no `logs-otel@custom`; o e2e manda um objeto e depois `APP-004` e exige o `APP-004` pesquisável.
- Senhas escapadas no JSON do setup (`json_string`; caracteres de controle recusados no `require`); o e2e usa uma senha do ElastAlert com aspas e barra invertida.
- `extra_hosts: host.docker.internal:host-gateway` no `elastalert`.
- `monitor` trocado por `cluster:monitor/main` nos dois roles: sem ele o ElastAlert cai com 403 na partida (verificado), e `_cluster/health` passa a ser negado.

## Gaps / not covered

- ALERT-01, 02, 05, 06, 07 e 08 não têm disparo verificado no e2e (só carga e execução); ALERT-07 observa o log do #240, que já está na develop.
- Slack e e-mail não foram exercitados (exigem credenciais reais).
- TLS não foi testado (desligado em dev por decisão D7; está no guia).

## Findings outside the feature

- A config base do Collector era recusada pela imagem 0.167 pinada (`resource_to_telemetry_conversion` atrás de um feature gate). Corrigido com `--feature-gates=-exporter.prometheus.DisableResourceToTelemetryConversion` no serviço.
