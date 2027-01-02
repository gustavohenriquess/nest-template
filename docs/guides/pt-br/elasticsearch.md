# Elasticsearch, Kibana e ElastAlert 2

Um stack opcional, ao lado do Loki, do Jaeger e do Prometheus (que continuam como estão): os logs, traces e métricas do app também vão para o **Elasticsearch**, o **Kibana** os lê e o **ElastAlert 2** envia os alertas. Tudo self-hosted na licença gratuita **Basic** (Elastic License 2.0): sem Elastic Cloud, trial ou recurso pago. Os conectores de Slack, e-mail e webhook do Kibana são pagos no Basic, por isso os alertas vêm do ElastAlert 2 (Apache 2.0).

## Como funciona

- O app não muda: continua mandando OTLP para o `otel-collector`. Um **overlay** (`otel-collector/overlays/elasticsearch.yml`) soma o exporter `elasticsearch` do contrib, no schema nativo do OTel (`mapping.allowed_modes: [otel]`), aos pipelines de logs e métricas, e manda os traces para o **EDOT Collector** (`edot-collector`, a distribuição da Elastic, Elastic License 2.0, grátis no Basic; `otel-collector/edot-gateway.yml`). O EDOT roda o processor e o connector `elasticapm` de que a APM UI do Kibana precisa (a imagem contrib não tem nenhum dos dois, e o EDOT não tem o exporter `prometheus` nem o connector `datadog` da config base, então uma imagem não substitui a outra) e lê as métricas dos containers (`docker_stats`, sem métricas da máquina) pelo `docker-socket-proxy`, que libera só GET em containers e events da API do Docker e não publica porta, então o EDOT nunca monta o socket nem precisa do grupo docker no Linux. Só para dev: com `CONTAINERS=1`, qualquer container da rede do compose lê o inspect de todos os containers do daemon Docker, incluindo o `Env`. Sem o overlay o Collector roda só o `otel-collector-config.yml`, como antes.
- Data streams: `logs-generic.otel-default`, `traces-generic.otel-default` e `metrics-generic.otel-default` (templates `*-otel@template` do próprio Elasticsearch), mais `metrics-service_*.otel-default` e `metrics-transaction.1m.otel-default` (os agregados de APM do EDOT) e `metrics-dockerstatsreceiver.otel-default`.
- `es-setup` (job único, `elasticsearch/setup.sh es`) cria as policies de ILM, os usuários e a senha do `kibana_system`; `kibana-setup` (`setup.sh kibana`) cria as data views e importa `kibana/saved-objects.ndjson`. Os dois podem rodar de novo: toda chamada é um PUT ou um overwrite.
- Versões, pinadas por tag e digest no `docker-compose.yml`: Elasticsearch e Kibana **9.6.0**, ElastAlert 2 **2.32.0**, Collector contrib **0.167.0**, EDOT Collector **9.6.0**. Foram testadas juntas (ver [compatibilidade](#compatibilidade)).

## Como rodar (dev)

1. Copie as variáveis novas do `.env.example` para o `.env` e troque as quatro senhas (`ELASTIC_PASSWORD`, `KIBANA_SYSTEM_PASSWORD`, `OTEL_ES_PASSWORD`, `ELASTALERT_ES_PASSWORD`, com pelo menos 6 caracteres). O setup se recusa a rodar com alguma vazia.
2. `make observability-up`: o stack de sempre, mais o profile `observability`, com o overlay do Collector ligado.
3. Kibana: <http://127.0.0.1:5602> (usuário `elastic`). Elasticsearch: <http://127.0.0.1:9201>. Os dois escutam só em `127.0.0.1`; `ES_PORT` e `KIBANA_PORT` mudam as portas.
4. `make observability-down` para e remove os containers do profile (mantendo o volume `es_data`) e recria o Collector sem o overlay.

`docker compose up` sem o profile sobe os mesmos serviços de antes. O Elasticsearch usa até 2 GB de memória (ver [Carga](#carga-dev)) e o Kibana cerca de 1 GB.

`make test-observability` roda o e2e num projeto compose descartável (`docker-compose.observability-test.yml`, sem portas publicadas e sem `container_name`): setup, usuários, ILM, os três sinais, os objetos do Kibana, todas as regras rodando, os alertas de força bruta e de reuso de refresh token num webhook local, e o Collector ainda aceitando dados com o Elasticsearch fora do ar. No fim ele remove os próprios containers e volumes. Não faz parte do CI do PR (as imagens pesam cerca de 2 GB).

## Segurança

| Usuário | Pode | Usado por |
| --- | --- | --- |
| `elastic` | tudo (superuser) | os jobs de setup e você, no Kibana |
| `kibana_system` | usuário interno do Kibana | Kibana |
| `otel_writer` | `auto_configure` e `create_doc` em `logs-*`, `traces-*`, `metrics-*`; `cluster:monitor/main` (só o `GET /`, onde o exporter lê a versão) | o Collector. Uma busca falha com 403 |
| `elastalert` | `read` e `view_index_metadata` nos três; `all` só em `elastalert*` (os índices de status dele); `cluster:monitor/main` (`GET /`: sem ele o ElastAlert não lê a versão e para na partida com 403) | o ElastAlert. Uma escrita em `logs-*` falha com 403 |

Em dev o xpack security está ligado (senhas), mas o TLS HTTP está desligado, em `127.0.0.1`. O que está nos logs já foi redigido pelo pino (`logger.config.ts`): authorization, cookies, senhas, e-mails e tokens chegam como `[REDACTED]`.

## Retenção (ILM)

As policies embutidas dos data streams OTel (`logs`, `metrics`, `traces@lifecycle`) fazem rollover, mas nunca apagam. O setup cria `nest-logs`, `nest-traces` e `nest-metrics` (rollover a 1 GB por shard primário ou 1 dia, delete depois de `ES_RETENTION_DAYS`, 7 por padrão) e aponta os component templates `logs-otel@custom`, `traces-otel@custom` e `metrics-otel@custom` para elas, o gancho que a Elastic documenta para isso. Um valor novo vale a partir do próximo backing index.

## Alertas (ElastAlert 2)

Regras em `elastalert/rules/`, limiares no ambiente (padrões no `docker-compose.yml`):

| Regra | Dispara quando | Env (padrão) |
| --- | --- | --- |
| `5xx-spike` | ≥ N logs de acesso com status 500–599 em 5 min | `ELASTALERT_5XX_THRESHOLD` (10) |
| `db-unavailable` | ≥ N logs com `errorCode: APP-004` em 2 min | `ELASTALERT_DB_UNAVAILABLE_THRESHOLD` (3) |
| `login-brute-force` | ≥ N `401` em `/api/v1/auth/login` do mesmo IP em 5 min, por IP | `ELASTALERT_LOGIN_401_THRESHOLD` (20) |
| `refresh-token-reuse` | cada `Refresh token reuse detected` | — |
| `fatal-error` | cada `Unhandled rejection` ou `Uncaught exception` | — |
| `app-silent` | nenhum log do `OTEL_SERVICE_NAME` em 10 min (fora do ar ou sem exportar) | — |
| `accounts-locked` | ≥ N `Account locked after repeated login failures` em 5 min | `ELASTALERT_LOCKED_THRESHOLD` (5) |
| `p95-latency` | p95 dos spans SERVER de uma rota acima do limiar em 5 min, por rota | `ELASTALERT_P95_THRESHOLD_NS` (1 s, em ns) |

- `accounts-locked` observa o `warn` que o bloqueio de login (PR #240, `login.use-case.ts`) loga ao bloquear uma conta. O status de auditoria `LOCKED` fica no Postgres (`auth.login_audits`), fora do alcance do ElastAlert.
- Depois de um alerta a regra fica em silêncio por 15 min (`realert`), exceto as duas regras de "cada".
- Erros antes de o logger existir (ex.: falha na validação do env em `NestFactory.create`) não chegam ao OTLP, então `fatal-error` não os vê; `app-silent` cobre o app que não sobe.
- O `elastalert/entrypoint.sh` confere o ElastAlert a cada minuto e sai, para o Docker reiniciá-lo, quando `rules/` está vazia ou nenhuma regra rodou em 5 × `run_every` (no mínimo 10 min). Quando o git troca `elastalert/rules/` (checkout, rebase), o container fica com a pasta antiga, já apagada: o ElastAlert descarta todas as regras só com uma linha INFO e fica ocioso. Foi isso que parou os alertas num teste de carga.

Destinos (o `elastalert/entrypoint.sh` os escreve na partida):

- **Webhook**, sempre: `ELASTALERT_WEBHOOK_URL` recebe um POST JSON com o documento que casou mais `rule`.
- **Slack**, quando `ELASTALERT_SLACK_WEBHOOK_URL` está definida.
- **E-mail pelo SMTP do Resend**, quando `ELASTALERT_SMTP_PASSWORD` (a API key do Resend) e `ELASTALERT_EMAIL_TO` estão definidas; `smtp.resend.com:465` com TLS implícito e usuário `resend` por padrão, e o `ELASTALERT_EMAIL_FROM` precisa ser de um domínio verificado no Resend.

Para criar uma regra, copie uma de `elastalert/rules/`: mantenha o `timestamp_type: unix_ms` (ver abaixo) e o `import` dos destinos.

## Kibana

Provisionado pelo `kibana-setup`:

- Data views `nest-template logs` (`logs-*`, a padrão), `nest-template traces` (`traces-*`, com o `duration` do span exibido como duração) e `nest-template metrics` (`metrics-*`).
- Buscas salvas: erros, respostas 5xx, logins com falha (401), eventos de auth (reuso, bloqueios, sessões expulsas, logouts) e requisições lentas (> 1 s).
- Dashboard **nest-template overview**: logs por nível, 4xx e 5xx por status, requisições por segundo, p95 de latência no tempo e por rota, logins com falha e as tabelas de eventos de auth e de erros.
- Dashboard **nest-template Node runtime**: CPU e memória do processo, heap do V8, utilização do event loop e p95 do GC (um painel ES|QL dentro do dashboard, porque o Lens não lê o histograma exponencial `v8js.gc.duration`), ligado a todo serviço em **APM > serviço > Dashboards** (filtrado pelo serviço).

Onde ver cada coisa:

- **Observability > Applications > Service inventory / Traces / Dependencies**: a APM UI, pelo gateway EDOT (Postgres e Redis aparecem como dependências). Numa transação, o trace sample tem **Timeline**, **Metadata** e **Logs**: a aba Logs lista todo log daquele trace (os logs levam `trace_id` e `span_id`, que o mapping OTel também expõe como `trace.id` e `span.id`). **Open full trace in Discover** abre a mesma cascata.
- **APM > serviço > Metrics**: a visão própria do Kibana para Node OTel (utilização e atraso do event loop); CPU, memória, heap e GC ficam na aba **Dashboards**.
- **Dashboards > [Metrics Docker] Overview / Container Stats**: CPU, memória, I/O de disco e rede por container. O Kibana instala sozinho o pacote `docker_otel` quando os dados aparecem. Cobre todo container do Docker local, não só este stack. **Infrastructure > Inventory > Docker Containers** lista os containers com CPU e memória: o Kibana 9.5 só lê campos ECS ali, então o `edot-gateway.yml` acrescenta `event.module: docker`, `docker.cpu.total.pct` e `docker.memory.usage.pct`. O `container.cpu.utilization` do receiver é a média desde que o container subiu (stats one-shot), então ele é desligado e refeito, como o `docker.cpu.total.pct`, a partir da taxa de `container.cpu.usage.total`; os gráficos do detalhe do container que pedem outros campos do Metricbeat ficam vazios. **Hosts** fica vazio: lê métricas da máquina, que de propósito não são coletadas.
- Logs de uma rota: `attributes.http.route` (o template, ex. `/api/v1/users/:id`) e `attributes.http.request.method` em todo log de uma requisição, `attributes.http.response.status_code` no access log.

O Kibana também instala sozinho os pacotes de conteúdo da Elastic **PostgreSQL OTel** (7 dashboards) e **Redis OTel** (2 dashboards) assim que aparecem `metrics-postgresqlreceiver.otel-*` e `metrics-redisreceiver.otel-*` (os receivers `postgresql` e `redis` do Collector). Eles consultam métricas que os receivers deixam desligadas por padrão (`postgresql.blks_hit`, `postgresql.blks_read`, `postgresql.database.locks`, `postgresql.tup_*`, `postgresql.deadlocks`, `postgresql.temp*`, `redis.maxmemory`) e os eventos `db.server.query_sample` (Active Queries); o overlay do Elasticsearch liga tudo isso, e as query samples passam pelo pipeline de logs com os literais já trocados por `?`. O overlay também liga o `db.server.top_query` (os painéis de top queries do **Query Performance**), que lê o `pg_stat_statements` no banco `postgres`: o serviço `postgres` pré-carrega a biblioteca e o `scripts/init-db.sh` cria a extensão como o superuser `postgres` (`POSTGRES_ADMIN_PASSWORD`, que por padrão é o `POSTGRES_PASSWORD`), mas só num volume novo. Num volume que já existe, o Collector loga `failed to get top query` uma vez por minuto até você recriar o Postgres e criar a extensão (os dados ficam):

```bash
docker compose up -d --force-recreate postgres
# Só um superuser cria a extensão, e num volume que já existe o usuário
# postgres não tem senha, a menos que POSTGRES_USER seja postgres: libere-o no
# socket local só para este comando (o pg_hba.conf é refeito a cada start)
docker exec nest-template-db sh -c 'H=/opt/bitnami/postgresql/conf/pg_hba.conf D=/bitnami/postgresql/data; sed -i "1i local all postgres trust" $H && pg_ctl reload -D $D && psql -U postgres -d postgres -c "CREATE EXTENSION IF NOT EXISTS pg_stat_statements;"; sed -i 1d $H && pg_ctl reload -D $D'
```

O que funciona no Basic com estes dados OTel, e o que não:

| Recurso | Situação |
| --- | --- |
| Discover, data views, buscas salvas, dashboards, Lens, ES\|QL | Grátis, usados aqui |
| APM UI (serviços, transações, traces, dependências, logs do trace) | Grátis, pelo gateway EDOT (processor e connector `elasticapm`) |
| Service map | Pago (Platinum) |
| SLOs | Pago (a API responde 403 "Platinum license or higher") |
| Anomaly detection (ML), Watcher | Pagos |
| Conectores de alerta (Slack, e-mail, webhook) | Pagos; o ElastAlert 2 os substitui |

### Exemplos de ES|QL

Discover → ES|QL, ou `POST /_query`:

```esql
// p95 de latência e número de requisições por rota (duration em ns)
FROM traces-*
| WHERE kind == "Server" AND attributes.http.route IS NOT NULL
| STATS p95_ms = PERCENTILE(duration, 95) / 1000000, requests = COUNT(*) BY attributes.http.route
| SORT p95_ms DESC

// 5xx por rota e código de erro, pelos spans SERVER
FROM traces-*
| WHERE kind == "Server" AND attributes.http.response.status_code >= 500
| STATS errors = COUNT(*) BY attributes.http.route, attributes.app.error.code

// Logs por nível, a cada 5 minutos
FROM logs-*
| STATS logs = COUNT(*) BY severity_text, bucket = BUCKET(@timestamp, 5 minutes)

// Warnings e erros de uma rota; todo log de uma requisição leva
// attributes.http.route (o template) e attributes.http.request.method,
// e o access log também attributes.http.response.status_code
FROM logs-*
| WHERE attributes.http.route == "/api/v1/auth/login" AND severity_text IN ("warn", "error")
| KEEP @timestamp, attributes.http.request.method, attributes.http.response.status_code, body.text

// Tudo o que uma requisição logou, pelo correlation id
FROM logs-*
| WHERE attributes.correlationId == "<correlation id>"
| KEEP @timestamp, severity_text, body.text
| SORT @timestamp
```

O ES|QL não lê `attributes.req`, `attributes.res` e `attributes.err` (ver abaixo): use os atributos do span para status e rotas HTTP, ou KQL no Discover (`attributes.res.statusCode >= "500"`).

## Carga (dev)

O profile `observability` é dimensionado para um notebook: o Elasticsearch tem 2 CPUs e 2 GiB (heap de 1g), o Collector tem 0,5 CPU (`OTEL_COLLECTOR_CPUS`) e 1 GiB (`OTEL_COLLECTOR_MEMORY`), e o gateway EDOT 0,5 CPU (`EDOT_CPUS`) e 512 MiB (`EDOT_MEMORY`), cada um com um `memory_limiter` que recusa dados a 75% do seu limite. Numa rodada sintética em 2027-01-01 a 3.000 req/s, 256 MiB cada foi pouco: o Collector recusou cerca de 19 mil spans e o EDOT chegou ao limite. O Docker fora do Swarm não tem reserva de CPU, então o EDOT recebe o dobro do peso padrão na disputa (`EDOT_CPU_SHARES=2048`). Medido em 2027-01-02 com o app (8 instâncias), alvo de 3.000 req/s; o app entregou cerca de 940 (cerca de 12 spans por requisição, 11 a 12 mil spans/s), com o Elasticsearch em `ES_MEMORY_LIMIT=4G`, acima do default:

- **15 s**: todos os traces e logs indexados; a fila do EDOT no Collector chegou a 85 mil spans.
- **60 s**: todos os logs, mas 59% dos traces. A fila do EDOT (100 mil) enche por volta dos 15 s e o Collector descarta o que não cabe. O caminho EDOT→Elasticsearch ficou em cerca de 4.650 spans/s com o host de 10 CPUs saturado (Elasticsearch entre 72% e 169% dos seus 200%, a fila do próprio EDOT para ele, de 20 mil, cheia); quando a carga parou, subiu até cerca de 23 mil spans/s, no teto das 2 CPUs do Elasticsearch, então num host sem disputa de CPU o Elasticsearch aguenta bem mais.

Para aguentar mais, amostre os traces (`OTEL_TRACES_SAMPLER=parentbased_traceidratio`, `OTEL_TRACES_SAMPLER_ARG=0.1` guarda 10%) ou ponha a fila em disco (`sending_queue.storage` com a extensão `file_storage`, que também exige um volume no Collector). Dê mais CPU ao host ou ao Elasticsearch (`ES_CPUS`) só quando ele estiver no teto.

O que o overlay (`otel-collector/overlays/elasticsearch.yml`) define:

- **Batch** de até 2.000 itens. O batch da base manda no máximo 100, o que a 30.000 spans/s dá 300 requisições/s para cada exporter; com ele, 68% das mesmas 3.000 req/s foram recusadas.
- **Uma fila por exporter**, contada em itens. Logs e traces não dividem fila; os traces vão para o Jaeger e para o EDOT, e uma fila cheia descarta só a cópia daquele exporter. A do EDOT guarda 100.000 spans em memória (`OTEL_EDOT_QUEUE_SIZE`), as outras de 10.000 a 20.000.
- **`memory_limiter`**: perto de 75% do seu limite de memória o Collector responde 503 e o SDK tenta de novo ou descarta. Sem ele, depois da carga o Collector ficou minutos no limite de memória e com a CPU cheia, sem responder, e perdeu dados sem nenhuma linha de log.

Dimensionamento do Elasticsearch, por env (padrões no `docker-compose.yml`): `ES_HEAP_SIZE` (1g), `ES_MEMORY_LIMIT` (2G), `ES_CPUS` (2.0). Mantenha o heap em cerca de metade do limite de memória. O heap era de 512m: com alguns milhões de documentos ele ficava em 85% parado, o circuit breaker parent recusava requisições e os bulks levavam de 8 a 42 s. Com 1g ele ficou entre 27% e 52% a 3.000 req/s, sem nenhuma escrita rejeitada. Numa máquina menor, `ES_HEAP_SIZE=512m ES_MEMORY_LIMIT=1G` ainda aguenta tráfego leve; reduza a retenção (`ES_RETENTION_DAYS`) junto.

## Compatibilidade

Conferida em 2027-01-01 com o app real (`node dist/main`) contra um stack descartável, e depois pelo e2e:

- O ElastAlert 2 suporta o Elasticsearch 9 desde a 2.26.0 e funciona com a 9.6.0, **desde que toda regra defina `timestamp_type: unix_ms`**: no mapping nativo do OTel o `@timestamp` volta no `_source` como epoch em milissegundos (`"1798817883785.891"`), e o parser ISO padrão quebra (`OverflowError`). O ElastAlert também loga um aviso inofensivo `DELETE /_search/scroll [status:404]` a cada consulta.
- O contrib 0.167 trocou o `mapping.mode` do exporter por `mapping.allowed_modes`; o primeiro modo permitido é o padrão.
- Os objetos `req`, `res` e `err` do pino viram campos **`flattened`**: os valores são keywords (um status é a string `"401"`). DSL, KQL e o ElastAlert os leem (um range de string funciona para o status de 3 dígitos); ES|QL e agregações numéricas do Lens não. Os spans têm atributos HTTP tipados (`attributes.http.response.status_code` long, `attributes.http.route` keyword, `duration` long em ns), por isso os painéis HTTP e a regra de p95 usam os traces.
- O Collector 0.167 pinado no `docker-compose.yml` recusava a config base (o `resource_to_telemetry_conversion` do exporter prometheus agora fica atrás do gate `exporter.prometheus.DisableResourceToTelemetryConversion`, ligado por padrão). O serviço `otel-collector` desliga esse gate para os labels do Prometheus continuarem os mesmos.
- O exporter do ES lê a versão do Elasticsearch uma vez só, ao iniciar. Iniciado antes de o Elasticsearch responder, ele ficava sem a versão e descartava todo histograma cumulativo (`http.server.request.duration`, `v8js.gc.duration`) com "requires Elasticsearch >= 9.5.0" até ser reiniciado, então com o profile `observability` o Collector espera o `es-setup`.
- A `sending_queue` padrão do exporter do ES guarda 10 requisições, e o batch processor manda no máximo 100 itens em cada. Num teste de carga (42 mil requisições em 2 minutos) o receiver OTLP parou de responder, os exports do app estouraram o timeout de 10 s, o `BatchSpanProcessor` descartou spans (chegaram cerca de 25 mil de algumas centenas de milhares, todos em lotes cheios de 512) e o shutdown do OTel passou de 5 s. O overlay mede a fila em itens (`queue_size: 20000`), que aguentou 6 mil spans/s por 20 s com cerca de 80 MiB, sem descarte. O app agora também lê as `OTEL_BSP_*`: o NodeSDK as ignora quando recebe os próprios span processors.

## Produção

O setup de dev não é receita de produção. Em produção:

- **Licença**: fique no Basic (Elastic License 2.0). Ela permite self-hosting para uso próprio e proíbe oferecer o Elasticsearch ou o Kibana a terceiros como serviço gerenciado. Nenhum dos recursos pagos acima é usado.
- **TLS**: ligue `xpack.security.http.ssl` (e `xpack.security.transport.ssl` com mais de um nó), com certificados da sua CA ou do `elasticsearch-certutil`; aponte o Collector (`OTEL_ES_ENDPOINT=https://...`, `tls.ca_file`), o Kibana (`ELASTICSEARCH_HOSTS`, `ELASTICSEARCH_SSL_CERTIFICATEAUTHORITIES`) e o ElastAlert (`ES_USE_SSL`, `verify_certs`, `ca_certs`) para ele, e sirva o Kibana por HTTPS.
- **Segredos**: senhas, o webhook do Slack e a chave do Resend ficam num gerenciador de segredos (secrets do Docker/Kubernetes, Vault), nunca no `.env` nem na imagem. Use o `elastic` só para o bootstrap; dê a cada pessoa o próprio usuário e papel.
- **Retenção**: 30 dias (`ES_RETENTION_DAYS=30`) é um bom começo; dimensione o disco pelo volume diário (`GET _cat/indices/*otel*?v`) vezes os dias, mais as réplicas. O Elasticsearch para de escrever no watermark de flood stage do disco (95% por padrão): alerte sobre o disco antes disso.
- **Heap e nós**: heap de no máximo metade da memória do nó e abaixo de 31 GB; três nós para disponibilidade, com `number_of_replicas: 1` (defina nos templates `*-otel@custom`, ao lado da policy de ILM). Com um nó só as réplicas ficam sem alocar (yellow).
- **Amostragem**: em produção amostre os traces (`OTEL_TRACES_SAMPLER=parentbased_traceidratio`, ver o [guia de observabilidade](observability.md)); cada span é um documento.
- **Backups**: snapshots (o SLM é grátis no Basic) num repositório como S3 ou GCS.

## O que daria para aposentar (nada foi removido)

| Componente | Substituto no Elasticsearch | O que se perderia |
| --- | --- | --- |
| Jaeger | A APM UI (cascata, trace samples) e `traces-*` no Discover | A comparação de traces do Jaeger |
| Prometheus | `metrics-*` (TSDB) com ES\|QL e Lens | PromQL, o scrape de `:8889` e os dashboards Grafana sobre o Prometheus; alertas de métrica iriam para o ElastAlert |
| Loki | `logs-*` | LogQL e os painéis de logs do Grafana; o Elasticsearch pede mais disco e memória |
| Grafana | Dashboards do Kibana | Os painéis atuais em `grafana/provisioning` |
