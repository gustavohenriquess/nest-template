# Observability: Elasticsearch + ElastAlert 2 Design

**Spec**: `.specs/features/observability-elasticsearch/spec.md`
**Status**: Draft — aguardando as decisões abaixo

---

## Decisões em aberto (o dono decide; cada uma traz uma proposta)

| # | Decisão | Opções | Proposta | Por quê |
| --- | --- | --- | --- | --- |
| D1 | Ingestão | (a) Collector atual + exporter `elasticsearch` do contrib; (b) EDOT Collector; (c) APM Server | **(a)** | Só config: o app já manda OTLP ao `otel-collector` 0.167 (contrib, que tem o exporter). EDOT troca a imagem do Collector; APM Server é mais um serviço e um protocolo a manter |
| D2 | Sinais no ES | só logs; logs + traces; tudo | **Só logs** | Jaeger e Prometheus já cobrem traces e métricas; as regras só leem logs; disco menor. Ligar traces depois é uma linha no pipeline |
| D3 | Destinos | Slack, e-mail (SMTP do Resend), webhook (`post2`), Teams, Discord | **Webhook sempre + Slack opcional + e-mail opcional** (cada um ligado por env não vazia) | Webhook viabiliza o e2e; Teams/Discord são alerters nativos do ElastAlert 2 e entram depois sem código |
| D4 | Regras iniciais | ver ALERT-01..06 no spec | **As 6**, com limiares do spec | Todas batem em logs que o código já emite (ver "Fontes dos sinais") |
| D5 | Retenção/ILM | dias e tamanho | **Dev: rollover 1 GB/1 d, delete 7 d.** Guia de produção sugere 30 d | Laptop de dev; produção decide por custo |
| D6 | Ambientes e portas | só dev; dev + guia | **Profile `observability` + guia `docs/guides/{en,pt-BR}/elasticsearch.md`**. Portas padrão: ES `127.0.0.1:9201`, Kibana `127.0.0.1:5602` (9200 e 5601 livres hoje, mas evitamos conflito com ES/Kibana locais) | Pedido explícito; guia evita o dev virar receita de produção |
| D7 | Segurança | xpack on/off em dev; TLS em dev; usuários | **Security on em dev (senha), TLS HTTP off em dev, TLS exigido no guia; usuários `otel_writer` e `elastalert`; `elastic` só no setup** | Nó único não exige TLS de transporte; TLS em dev pede geração de CA e complica o e2e. O ElastAlert grava `elastalert_status*`, então ganha escrita só nesses índices |
| D8 | Versões | — | **ES e Kibana 9.x estável mais recente (mesma versão), ElastAlert 2 estável mais recente, todos `tag@sha256`** | Confirmo as versões e digests na Fase 2; Renovate já atualiza digest. Risco R1 abaixo |
| D9 | Código TS | zero TS; 1 campo no filtro | **Adicionar `errorCode` ao log do `GlobalExceptionFilter`** (`global-exception.filter.ts:103-109`) | Hoje o log de erro só tem a mensagem `GET /x 503 - ...`; o código APP-004 não vai ao log. Sem isso, ALERT-02 usa `res.statusCode: 503`, o que também pega 503 de outras origens. Teste unitário mantém 100% |
| D10 | Como ligar o exporter ES só com o profile | (a) overlay de config do Collector por env; (b) segundo Collector no profile | **(a)**: `otel-collector` passa a rodar `--config=base.yml --config=${OTEL_COLLECTOR_OVERLAY:-/etc/otelcol/none.yml}`; `make observability-up` define o overlay `elasticsearch.yml` e o profile | Sem o overlay o Collector é idêntico ao de hoje (ES-03). (b) exigiria o app mandar OTLP a dois destinos ou o Collector principal exportar para um host que não existe fora do profile |
| A1 | E2E no CI | script local; job no CI | **Script local `make test-observability`**; opcional depois um workflow manual (`workflow_dispatch`) | ES ~1 GB de imagem e ~1 min de boot; não pesa no CI do PR |

---

## Architecture Overview

```mermaid
graph LR
  App[NestJS app<br/>pino + OTel SDK] -- OTLP/HTTP 4318 --> Col[otel-collector<br/>contrib 0.167]
  Col -- logs --> Loki
  Col -- traces --> Jaeger
  Col -- metrics --> Prom[Prometheus]
  Col -. "logs (overlay, profile observability)" .-> ES[(Elasticsearch 9.x<br/>Basic, security on)]
  Setup[es-setup job<br/>curl: ILM, roles, users] --> ES
  Kibana --> ES
  EA[ElastAlert 2] -- "search logs-*<br/>write elastalert*" --> ES
  EA --> Hook[Webhook post2]
  EA -.-> Slack
  EA -.-> Mail[SMTP Resend]
```

Serviços novos (todos `profiles: [observability]`, limites de CPU/memória como os existentes):

| Serviço | Imagem | Papel |
| --- | --- | --- |
| `elasticsearch` | `docker.elastic.co/elasticsearch/elasticsearch:9.x@sha256:…` | nó único, `discovery.type=single-node`, `xpack.security.enabled=true`, `xpack.security.http.ssl.enabled=false`, heap 512 MB, volume `es_data` |
| `es-setup` | mesma imagem do ES (tem `curl`) | job one-shot: espera o ES, define a senha do `kibana_system`, cria ILM `logs-app`, component template que aplica o ILM a `logs-*.otel-*`, roles e users; idempotente |
| `kibana` | `docker.elastic.co/kibana/kibana:9.x@sha256:…` | UI, usuário `kibana_system` |
| `elastalert` | `jertel/elastalert2:<ver>@sha256:…` | regras em `elastalert/rules/*.yaml`, config em `elastalert/config.yaml` |

---

## Code Reuse Analysis

| Componente | Local | Uso |
| --- | --- | --- |
| Collector e pipeline de logs | `otel-collector/otel-collector-config.yml` | Base intacta; o overlay só redefine `service.pipelines.logs.exporters: [otlphttp/loki, elasticsearch]` (o merge do Collector troca listas, por isso a lista inteira) |
| Redação de dados sensíveis | `src/core/config/logger.config.ts` | Nada a mudar; a redação ocorre antes do OTLP |
| Padrão de compose com profile | `docker-compose.yml` (`app`, `postgres-test`) | Mesmo padrão de `profiles`, `healthcheck`, `deploy.resources` |
| Projeto compose descartável | `docker-compose.test.yml` + `make test-docker` | Mesmo modelo (`-p` único, sem `container_name`, remove tudo no fim) para `make test-observability` |
| Renovate | `renovate.json` | Atualiza digests das imagens novas |

## Fontes dos sinais (o que cada regra lê)

| Regra | Log de origem | Campo/filtro no ES (mapping `otel`) |
| --- | --- | --- |
| ALERT-01 | access log do pino-http | `attributes.res.statusCode >= 500` |
| ALERT-02 | `global-exception.filter.ts:103` | `attributes.errorCode: APP-004` (D9) ou `attributes.res.statusCode: 503` |
| ALERT-03 | access log de `POST /auth/login` 401 | `attributes.req.url: /auth/login` + `statusCode: 401`, `query_key` no IP (`attributes.req.remoteAddress`) |
| ALERT-04 | `refresh-token.use-case.ts:127` | `body.text: "Refresh token reuse detected"` |
| ALERT-05 | `exit-after-flush.ts:70,75` | `body.text: "Unhandled rejection" OR "Uncaught exception"` |
| ALERT-06 | qualquer log | `flatline` por `resource.attributes.service.name` |

Os nomes exatos dos campos dependem de como o `pino-opentelemetry-transport` achata objetos aninhados (`req`, `res`, `err`) e do mapping `otel`. **Não verificado** — confirmo com um documento real no início da Fase 2 e ajusto as regras (R2).

Nota: o pedido cita "LOCKED" de login; o código não tem bloqueio de conta nem esse status (busca em `src/`). ALERT-03 usa só 401. Se houver bloqueio planejado, a regra ganha um filtro depois.

---

## Components (arquivos)

| Arquivo | Conteúdo |
| --- | --- |
| `docker-compose.yml` | 4 serviços no profile; `otel-collector.command` com o overlay (D10); volume `es_data` |
| `otel-collector/elasticsearch.yml` | exporter `elasticsearch` (`endpoint`, `user`/`password` de env, `mapping.mode: otel`, `sending_queue`, `retry_on_failure`) + pipeline de logs |
| `otel-collector/none.yml` | overlay vazio (`{}`) |
| `elasticsearch/setup.sh` | job de setup idempotente (curl) |
| `elastalert/config.yaml` | conexão, `run_every: 1m`, `buffer_time`, `writeback_index` |
| `elastalert/rules/*.yaml` | 6 regras; alerters por env |
| `.env.example` | `ELASTIC_PASSWORD`, `KIBANA_SYSTEM_PASSWORD`, `OTEL_ES_PASSWORD`, `ELASTALERT_ES_PASSWORD`, `ES_PORT`, `KIBANA_PORT`, `ELASTALERT_WEBHOOK_URL`, `ELASTALERT_SLACK_WEBHOOK_URL`, `ELASTALERT_SMTP_*`, todos placeholders |
| `Makefile` | `observability-up`, `observability-down`, `test-observability` |
| `scripts/test-observability.sh` | e2e: projeto `-p` único, portas livres, webhook local (container `python:3-alpine` com `http.server` que grava o corpo), injeta logs OTLP com `curl` no Collector, espera os alertas |
| `src/core/filters/global-exception.filter.ts` (+ spec) | só se D9 = sim: `errorCode` no objeto do log |
| `docs/guides/{en,pt-BR}/elasticsearch.md` | uso em dev + guia de produção (DOC-01) |

---

## Error Handling Strategy

| Cenário | Tratamento | Impacto |
| --- | --- | --- |
| ES fora do ar | `retry_on_failure` + `sending_queue` limitada no exporter ES; pipeline do Loki é outro exporter | Logs atrasam ou são descartados só no ES |
| Setup falha | `es-setup` sai ≠ 0; Kibana e ElastAlert não sobem (`service_completed_successfully`) | Falha visível no `compose up` |
| Destino de alerta falha | ElastAlert registra em `elastalert_error` e segue | Outros destinos recebem |
| Regra inválida | `elastalert-test-rule` no e2e | Quebra o e2e, não a produção |

---

## Risks & Concerns

| Concern | Location | Impact | Mitigation |
| --- | --- | --- | --- |
| R1: ElastAlert 2 usa o client Python `elasticsearch` 8; compatibilidade com ES 9 não verificada | imagem `jertel/elastalert2` | Regras não rodam | Verificar no início da Fase 2; se falhar, pinar ES/Kibana na última 8.x (ainda suportada) e registrar |
| R2: nome dos campos no ES desconhecido até indexar um log real | `pino-opentelemetry-transport` + mapping `otel` | Regras não casam | Primeiro passo da Fase 2: indexar e inspecionar; e2e cobre |
| R3: APP-004 não aparece no log hoje | `src/core/filters/global-exception.filter.ts:103` | ALERT-02 impreciso | D9 |
| R4: erros antes do logger existir (ex.: validação de env em `NestFactory.create`) não passam pelo pino OTLP | `src/main.ts:15-23` | ALERT-05 não vê falha de boot precoce | ALERT-06 (flatline) cobre o app que não sobe; documentar |
| R5: merge de config do Collector troca listas | overlay | Esquecer o Loki no overlay o desligaria | Overlay repete `[otlphttp/loki, elasticsearch]`; o e2e roda `otelcol validate` e confere a lista de exporters do pipeline |
| R6: o `.env` local não tem as variáveis novas | `env_file: .env` | Serviços do profile falham ao subir | Padrões `${VAR:?}` com mensagem clara; `.env.example` atualizado |
| R7: `package-lock.json` modificado na worktree antes desta feature | worktree | Commit acidental | Não entra em nenhum commit desta feature |

---

## Tech Decisions

Após a aprovação, D1, D7 e D10 entram em `.specs/STATE.md` como `AD-007..009` (convenções de observabilidade para features futuras).
