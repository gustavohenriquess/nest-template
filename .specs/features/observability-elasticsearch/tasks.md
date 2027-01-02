# Observability: Elasticsearch + ElastAlert 2 Tasks

**Design**: `.specs/features/observability-elasticsearch/design.md`
**Status**: Delivered (PR #244)

7 tarefas, um lote: execução inline (sem sub-agentes). A skill `ponytail` pedida não existe neste repo; o princípio dela (a menor mudança possível) é aplicado via `coding-principles.md` do tlc.

## Test Coverage Matrix

| Code Layer | Required Test Type | Coverage Expectation | Location Pattern | Run Command |
| --- | --- | --- | --- | --- |
| Filtro global (TS) | unit | ERR-01 nos dois ramos (error e warn); 100% global | `src/**/*.spec.ts` | `npm run test:cov` |
| Compose, Collector, setup, regras, Kibana | e2e de infraestrutura | ES-01..04, SEC-01..03, ILM-02, KIB-01..03, ALERT-03/04 | `scripts/test-observability.sh` | `make test-observability` |
| Guia | none | — | — | revisão |

## Gate Check Commands

| Gate Level | When to Use | Command |
| --- | --- | --- |
| Quick | T2 | `npm run test:cov` |
| Infra | T3–T6 | `make test-observability` e `docker compose config -q` |
| Build | fim | `npm run lint && npm run typecheck && npm run build` |

## Execution Plan

| Task | What | Files | Requirements | Verify |
| --- | --- | --- | --- | --- |
| T1 | Spec, design e tasks aprovados | `.specs/features/observability-elasticsearch/*` | — | revisão |
| T2 | `errorCode` no log do filtro | `src/core/filters/global-exception.filter.ts` (+ spec) | ERR-01 | `npm run test:cov` |
| T3 | ES, setup, ILM, segurança, overlay do Collector | `docker-compose.yml`, `otel-collector/overlays/*`, `elasticsearch/setup.sh`, `.env.example` | ES-01..05, SEC-01..06, ILM-01..03 | e2e |
| T4 | Kibana provisionado | `kibana/saved-objects.ndjson`, `elasticsearch/setup.sh` | KIB-01..04 | e2e |
| T5 | ElastAlert 2 e regras | `elastalert/**` | ALERT-01..09 | e2e + `elastalert-test-rule` |
| T6 | E2E e alvos do Makefile | `docker-compose.observability-test.yml`, `scripts/test-observability.sh`, `Makefile` | E2E-01 | `make test-observability` |
| T7 | Guia en/pt-BR, STATE, validação | `docs/guides/{en,pt-br}/elasticsearch.md`, `.specs/STATE.md`, `validation.md` | DOC-01 | revisão |
