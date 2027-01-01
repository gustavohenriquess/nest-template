# Observability: Elasticsearch + ElastAlert 2 Specification

**Status**: Draft — aguardando as decisões D1–D9 (ver `design.md`, seção "Decisões em aberto")

## Problem Statement

O app já exporta logs, traces e métricas por OTLP (pino + OpenTelemetry SDK) para o OTel Collector, que hoje envia logs ao Loki, traces ao Jaeger e métricas ao Prometheus. Não há busca estruturada de logs com alertas ativos: nenhum evento crítico (503 do banco, reuso de refresh token, força bruta no login, crash) chega a alguém. O Kibana no plano Basic gratuito não envia alertas para Slack, e-mail ou webhook (esses conectores são pagos), então o alerta fica a cargo do ElastAlert 2 (Apache 2.0) lendo do Elasticsearch.

## Goals

- [ ] Logs do app indexados no Elasticsearch self-hosted (Basic, Elastic License 2.0) sem mudar o código de exportação do app, só configuração.
- [ ] Alertas do ElastAlert 2 para as regras iniciais, entregues nos destinos escolhidos, com e2e automatizado contra um webhook local.
- [ ] Stack opcional: `docker compose up` sem profile continua igual ao de hoje (mesmos serviços, mesma memória).

## Out of Scope

| Feature | Reason |
| --- | --- |
| Elastic Cloud, licença Platinum/Enterprise, trial | Restrição de licença: só Basic self-hosted |
| Conectores de alerta do Kibana (Slack, e-mail, webhook) | Pagos no Basic; o ElastAlert 2 cobre |
| Remover Loki, Jaeger ou Prometheus | O ES entra ao lado; migração é outra decisão |
| Cluster multi-nó, snapshots, backup | Dev usa nó único; produção fica no guia (D6) |
| Dashboards e saved searches do Kibana versionados | Fora do MVP; P3 se pedido |
| Mudar a redação de dados sensíveis | Já feita em `logger.config.ts` antes do OTLP; o ES recebe o que o Loki recebe |

---

## Assumptions & Open Questions

Padrões propostos. **Nenhum está confirmado**: cada um depende da decisão do dono (D1–D9 no design).

| # | Assumption / decision | Chosen default (proposta) | Rationale | Confirmed? |
| --- | --- | --- | --- | --- |
| D1 | Ingestão | OTel Collector existente + exporter `elasticsearch` (contrib), `mapping.mode: otel` | Zero mudança no app; o Collector já está no compose; EDOT e APM Server somam um serviço | n |
| D2 | Sinais no ES | Só logs | Traces seguem no Jaeger, métricas no Prometheus; regras só leem logs; menos disco | n |
| D3 | Destinos | Webhook genérico (`post2`) sempre + Slack opcional por env; e-mail via SMTP do Resend opcional | Webhook viabiliza o e2e local; Slack é o canal mais comum; Resend já é usado | n |
| D4 | Regras iniciais | 6 regras (ALERT-01..06 abaixo) | Cobrem os eventos que o código já loga | n |
| D5 | Retenção | ILM: rollover 1 GB ou 1 dia, delete aos 7 dias (dev); 30 dias sugerido no guia de produção | Dev em laptop; produção decide por custo | n |
| D6 | Ambientes | Profile `observability` no compose de dev + guia curto de produção em `docs/` | Pedido explícito; o guia evita que o dev vire receita de produção | n |
| D7 | Segurança | xpack security ligado em dev (senha), TLS HTTP desligado em dev e exigido no guia; usuários dedicados: `otel_writer` (escrita em `logs-*`), `elastalert` (leitura em `logs-*`, escrita só em `elastalert*`) | Um nó único não exige TLS de transporte; o ElastAlert precisa gravar seu próprio status, então "só leitura" estrito não funciona | n |
| D8 | Versões | Elasticsearch e Kibana da mesma versão 9.x estável, ElastAlert 2 estável; todos `tag@sha256:digest`; Renovate atualiza digest | Sem `:latest`; o repo já usa Renovate | n |
| D9 | Mudança mínima em TS | Adicionar `errorCode` ao log do `GlobalExceptionFilter` (1 campo) | Sem ele, APP-004 só é detectável por status 503 + texto; com ele a regra é exata. Alternativa: zero TS e regra por status | n |
| A1 | E2E dos alertas no CI | Script local `make test-observability` (containers descartáveis, portas livres, webhook local); **não** roda no CI do PR | A imagem do ES tem ~1 GB e o boot leva ~1 min; o CI do PR segue o mesmo | n |

**Open questions:** D1–D9 e A1 aguardam o dono. Nada será implementado antes da aprovação.

---

## User Stories

### P1: Logs no Elasticsearch ⭐ MVP

**User Story**: Como dev/ops, quero os logs do app no Elasticsearch, consultáveis no Kibana, para investigar incidentes por `trace_id`, `correlationId`, status e rota.

**Acceptance Criteria** (EARS):

1. **ES-01** WHEN o stack sobe com `--profile observability` THEN o sistema SHALL iniciar Elasticsearch, Kibana, um job de setup e o ElastAlert 2, e o ES SHALL responder `green` ou `yellow` em `/_cluster/health` em até 120 s.
2. **ES-02** WHEN o app emite um log OTLP com `OTEL_ENABLED=true` THEN o Collector SHALL indexá-lo em um data stream `logs-*` em até 30 s, preservando `service.name`, `severity_text`, `trace_id`, `span_id` e os atributos do pino (`correlationId`, `req.method`, `req.url`, `res.statusCode`, `err.*`).
3. **ES-03** WHEN o stack sobe **sem** o profile THEN o sistema SHALL iniciar exatamente os serviços de hoje e o Collector SHALL continuar exportando para o Loki sem erros de exporter relativos ao ES.
4. **ES-04** WHEN o Elasticsearch está fora do ar com o profile ligado THEN o Collector SHALL continuar entregando ao Loki (o exporter do ES falha isolado, com retry e fila limitada) e o app SHALL não ser afetado.
5. **ES-05** WHEN um campo já redigido pelo pino (`authorization`, `cookie`, `password`, `email`, tokens) chega ao ES THEN ele SHALL conter `[REDACTED]`, nunca o valor.

**Independent Test**: subir o profile, fazer `GET /health`, `POST /auth/login` inválido e buscar os documentos em `logs-*` pelo `correlationId` retornado.

---

### P1: Segurança e versões ⭐ MVP

1. **SEC-01** WHEN qualquer cliente chama o ES sem credencial THEN o ES SHALL responder 401.
2. **SEC-02** WHEN o Collector indexa THEN SHALL usar o usuário `otel_writer`, cujo papel SHALL permitir só `create_doc`/`auto_configure` em `logs-*`.
3. **SEC-03** WHEN o ElastAlert consulta THEN SHALL usar o usuário `elastalert`, com `read` em `logs-*` e escrita só em `elastalert*`; uma tentativa de escrita em `logs-*` SHALL falhar com 403.
4. **SEC-04** WHEN o `.env.example` é lido THEN SHALL conter só placeholders para senhas, webhook e SMTP; nenhum segredo real SHALL entrar no repo.
5. **SEC-05** WHEN o compose é lido THEN toda imagem nova SHALL ser `tag@sha256:<digest>`; nenhuma SHALL usar `:latest`.
6. **SEC-06** WHEN as portas do host são publicadas THEN SHALL ser em `127.0.0.1` e configuráveis por env (padrões em D6).

---

### P1: Alertas do ElastAlert 2 ⭐ MVP

Cada regra: janela, limiar e `realert` configuráveis; toda notificação SHALL incluir nome da regra, contagem, janela, `service.name`, ambiente e até 5 `correlationId`/`trace_id` de exemplo.

1. **ALERT-01 (pico de 5xx)** WHEN ≥ 10 logs de acesso com `res.statusCode ≥ 500` ocorrem em 5 min THEN o sistema SHALL notificar uma vez e SHALL silenciar a mesma regra por 15 min.
2. **ALERT-02 (APP-004, banco indisponível)** WHEN ≥ 3 logs com `errorCode = APP-004` (ou, se D9 = sem TS, `res.statusCode = 503` fora de `/health`) ocorrem em 2 min THEN o sistema SHALL notificar.
3. **ALERT-03 (força bruta no login)** WHEN ≥ 20 respostas 401 em `POST /auth/login` vêm do mesmo IP em 5 min THEN o sistema SHALL notificar com o IP agregado (`query_key`).
4. **ALERT-04 (reuso de refresh token)** WHEN o log `Refresh token reuse detected` aparece THEN o sistema SHALL notificar a cada ocorrência (`any`), com `userId` e `revokedSessionCount`, sem token nem jti completo.
5. **ALERT-05 (falha fatal / boot)** WHEN aparece log `Unhandled rejection` ou `Uncaught exception` (contexto `Process`) THEN o sistema SHALL notificar a cada ocorrência.
6. **ALERT-06 (silêncio / flatline)** WHEN o `service.name` do app não gera nenhum log em 10 min THEN o sistema SHALL notificar (cobre o app que não subiu ou parou de exportar).
7. **ALERT-07 (destino indisponível)** WHEN um destino de alerta falha THEN o ElastAlert SHALL registrar o erro em `elastalert_error` e SHALL tentar os demais destinos.

**Independent Test**: com o webhook local, gerar 20 logins inválidos e um reuso de refresh token e ver as duas notificações chegarem.

---

### P2: Retenção (ILM)

1. **ILM-01** WHEN um índice de apoio do data stream passa de 1 GB **ou** 1 dia THEN o ES SHALL fazer rollover.
2. **ILM-02** WHEN um índice tem mais de 7 dias (valor de D5) THEN o ES SHALL apagá-lo.
3. **ILM-03** WHEN o setup roda de novo THEN SHALL ser idempotente (PUT de policy, roles e users sem erro).

### P2: E2E dos alertas

1. **E2E-01** WHEN `make test-observability` roda THEN SHALL subir um projeto compose descartável (nome único, portas livres), injetar logs OTLP no Collector, esperar as notificações de ALERT-03 e ALERT-04 no webhook local em até 3 min e derrubar só os próprios containers e volumes.

### P3: Guia de produção

1. **DOC-01** WHEN o guia é lido THEN SHALL cobrir TLS, senhas fora do `.env`, tamanho de heap, retenção, número de réplicas e o aviso de licença (Basic, ELv2).

---

## Edge Cases

- WHEN o ES reinicia THEN o Collector SHALL reenviar o que está na fila (`sending_queue`) até o limite, e logs além disso SHALL ser descartados com métrica de drop, sem travar o pipeline do Loki.
- WHEN o ElastAlert sobe antes do ES ficar pronto THEN SHALL esperar o healthcheck do setup (`depends_on: service_completed_successfully`).
- WHEN o disco do host passa do watermark do ES THEN o ES SHALL bloquear escrita; o guia SHALL documentar isso (dev não trata).
- WHEN nenhum destino além do webhook está configurado THEN as regras SHALL usar só o webhook (sem falhar no boot).

---

## Implicit-requirement sweep

| Dimension | Coverage |
| --- | --- |
| Input validation & bounds | Limiares e janelas por env com padrão; regras validadas pelo `elastalert-test-rule` no e2e |
| Failure / partial-failure | ES-04, ALERT-07, edge cases |
| Idempotency / retry | ILM-03; `realert` evita alertas duplicados |
| Auth boundaries & rate limits | SEC-01..03; ALERT-03 |
| Concurrency / ordering | N/A: o ElastAlert consulta por janela de tempo; a ordem de chegada não muda a contagem |
| Data lifecycle / expiry | ILM-01/02 |
| Observability | ES-02; logs do próprio Collector e do ElastAlert no stdout |
| External-dependency failure | ES-04, ALERT-07 |
| State-transition integrity | N/A: sem estado de domínio novo |

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| ES-01..05 | P1 Logs no ES | Design | Pending |
| SEC-01..06 | P1 Segurança | Design | Pending |
| ALERT-01..07 | P1 Alertas | Design | Pending |
| ILM-01..03 | P2 Retenção | Design | Pending |
| E2E-01 | P2 E2E | Design | Pending |
| DOC-01 | P3 Guia | Design | Pending |

**Coverage:** 23 total, 0 mapped to tasks (aguardando aprovação).

## Success Criteria

- [ ] `make test-observability` verde localmente, recebendo ALERT-03 e ALERT-04 no webhook.
- [ ] CI do PR verde, com 100% de cobertura mantida.
- [ ] `docker compose up` sem profile idêntico ao atual.
