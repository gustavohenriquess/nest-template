# Observabilidade e Telemetria

Este template adota uma abordagem Enterprise para Observabilidade, combinando Logs, Traces (Rastreamento) e Métricas em um ecossistema único e coeso. Utilizamos o padrão **OpenTelemetry (OTEL)** para evitar dependência de fornecedor (vendor lock-in) e garantir insights profundos sobre o comportamento da aplicação.

## Os 3 Pilares da Observabilidade

### 1. Logs Estruturados (Pino)
Substituímos o logger padrão do NestJS pelo **Pino**.
- **Por quê?** O Pino é extremamente rápido e gera logs no formato estruturado JSON em vez de texto plano.
- **Benefícios**: Logs em JSON são muito mais fáceis de analisar em ferramentas como Loki, Datadog ou Kibana.
- **Segurança**: Ele possui um redator automático de PII (Informações Pessoalmente Identificáveis). Se um desenvolvedor acidentalmente "logar" um objeto contendo um `password` ou `token`, o Pino irá mascará-lo (`"password": "[REDACTED]"`).
- **Exportação OTLP**: com `OTEL_ENABLED`, os logs também vão para o Collector, em `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT` quando definida (usada como está) ou em `$OTEL_EXPORTER_OTLP_ENDPOINT/v1/logs`. `OTEL_LOG_EXPORT_TIMEOUT_MS` (padrão `2000`) limita cada exportação: um lote que o Collector não aceita a tempo é descartado, e o stdout continua com ele. O pino segura a saída até a última exportação terminar, então sem Collector o SIGTERM leva cerca de 5 s (o limite do shutdown do SDK) mais esse timeout; mantenha a soma abaixo dos 10 s do `docker stop`.

### 2. Rastreamento Distribuído (OpenTelemetry + Jaeger)
O Tracing nos permite ver todo o ciclo de vida de uma requisição enquanto ela viaja por controllers, services e banco de dados.
- O arquivo `src/tracing.ts` inicializa o **NodeSDK**.
- Ele rastreia automaticamente requisições HTTP (Express) e consultas ao banco (Prisma).
- O NestJS 12 publica `@nestjs/core` e `@nestjs/platform-express` como ESM, que as instrumentações de Express e Nest só alcançam pelos hooks de loader do `import-in-the-middle`. O `src/tracing.ts` os registra (`module.registerHooks` síncrono, que cobre também o `require()` de ESM) antes de o Nest carregar, então ele precisa continuar sendo o primeiro import depois de `./load-env` no `main.ts`. O `test/otel-instrumentation.e2e-spec.ts` falha se os spans de Express ou Nest perderem o `http.route`.
- **Propagação**: só o `traceparent` do W3C atravessa processos (`OTEL_PROPAGATORS` tem `tracecontext` como padrão). Com o padrão do SDK (`tracecontext,baggage`), um cabeçalho `baggage` enviado por qualquer cliente seguia para todas as chamadas de saída, inclusive as APIs do Google; use `OTEL_PROPAGATORS=tracecontext,baggage` só se um serviço confiável depender dele. O log de acesso censura `req.headers.baggage`.
- As camadas de middleware do Express (cors, compression, os body parsers) não geram spans (`ignoreLayersType: ['middleware']`); os spans `request handler` mantêm o `http.route`.
- O `GET /api/v1/health` (o probe de liveness e readiness) não gera spans, log de acesso nem ponto na `http.server.request.duration`: o `isHealthProbe` alimenta o `ignoreIncomingRequestHook` da instrumentação HTTP (que também grava a métrica) e o `autoLogging.ignore` do pino-http. O `/health/integrations` continua com trace, métrica e log. A comparação diferencia maiúsculas, então `/api/V1/HEALTH` continua rastreado (fail-open).
- **Amostragem**: o código não define sampler, então o SDK lê `OTEL_TRACES_SAMPLER` e `OTEL_TRACES_SAMPLER_ARG`. Sem elas vale `parentbased_always_on`: todo trace é exportado, cerca de 5 a 39 spans por requisição. Em produção use `OTEL_TRACES_SAMPLER=parentbased_traceidratio` com `OTEL_TRACES_SAMPLER_ARG=0.1` (10% dos traces novos; um `traceparent` do cliente mantém a decisão dele). O `BatchSpanProcessor` guarda até `OTEL_BSP_MAX_QUEUE_SIZE` spans (padrão `2048`) e descarta o resto em silêncio, então aumente a fila ou amostre mais sob carga. Para manter todos os traces de erro, amostre no Collector (tail sampling). Com um `OTEL_TRACES_SAMPLER` desconhecido (um typo como `parentbased_traceid_ratio`) o SDK amostra tudo em silêncio, então o app loga um warn com o valor inválido no boot e segue no ar.
- **Redis** (`ioredis`: cache, single-flight, lock distribuído e throttler): um span por comando, só debaixo de um span de requisição ou de job (`requireParentSpan`), com `db.query.text` só com o nome do comando, porque as chaves de cache podem embutir query strings com PII.
- **Jobs agendados**: cada execução do `auth-token-cleanup` é um trace debaixo do span `job auth-token-cleanup` (atributos `job.deleted_count` e `correlation.id`, status `ERROR` com a exceção quando falha), com o lock e as queries dos repositórios como filhos. Os logs dele levam o trace id como correlation id.
- **Pub/Sub** (gRPC, que não tem instrumentação): o tracing do próprio client está ligado (`enableOpenTelemetryTracing`). Um publish acrescenta um span `<tópico> create` ao trace de quem chamou e um span `<tópico> send` para o RPC do lote, ligado a ele por link, e a mensagem leva o contexto no atributo `googclient_traceparent`. O `listenForMessages` roda o handler debaixo do span de recebimento do client, então o trabalho dele entra no trace de quem publicou. As chamadas administrativas (`getMetadata`, `getTopics`, `createTopic`) continuam sem span.
- **Correlation IDs (IDs de Correlação)**: Toda requisição recebe um ID único. Esse ID é injetado automaticamente nos Logs JSON. Se ocorrer um erro, você pode pegar esse ID no log e pesquisar no **Jaeger** para ver exatamente qual função falhou.

### 3. Métricas de Aplicação e Host (Prometheus + Grafana)
Em vez de depender do modelo Pull do Prometheus, nossa aplicação **Empurra (Push)** os dados para um OpenTelemetry Collector.
- O módulo `HostMetrics` coleta CPU e memória do processo (`process.*`). As séries `system.*` dele (por CPU, estado e dispositivo de rede) são descartadas por uma `View` (`metricViews` em `otel-sdk.ts`): cardinalidade alta, e o Cloud Run ou o k8s já medem o host.
- A `RuntimeNodeInstrumentation` exporta o runtime do Node: atraso (`nodejs.eventloop.delay.*`) e utilização do event loop, duração do GC e heap do V8 (`v8js.*`).
- O `HttpInstrumentation` conta as requisições e mede a latência (ex: `http_server_duration_milliseconds_count`).
- **Como Visualizar**: Abra o **Grafana** (porta padrão: `3090`), selecione a fonte de dados Prometheus e pesquise por `process_cpu_time_seconds_total{service_name="nest-template"}`.

## Infraestrutura Local
Quando você roda o `docker compose up`, a seguinte stack é iniciada para suportar a telemetria:
1. **OTEL Collector**: O receptor universal (Porta `4318` para HTTP). Processa traces/métricas e os redireciona.
2. **Jaeger**: A interface (UI) para visualizar Traces.
3. **Loki**: O banco de dados para agregar Logs JSON.
4. **Prometheus**: O banco de dados para agregar Métricas.
5. **Grafana**: O painel (Dashboard UI) que se conecta ao Loki e ao Prometheus.
