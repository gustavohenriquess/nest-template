# Estratégia de Testes

A qualidade é inegociável em uma aplicação Enterprise. Este template está configurado para rejeitar qualquer PR ou commit que faça a cobertura dos testes unitários cair abaixo de 100% (statements, branches, functions e lines).

## 1. Testes Unitários (`*.spec.ts`)
Os testes unitários coabitam com seus arquivos de implementação. Usamos o [Vitest](https://vitest.dev) para mocks e asserções (`vi.fn()`, `vi.spyOn`, `vi.mock`). `describe`, `it`, `expect` e `vi` são globais; importe os tipos (`Mock`, `Mocked`, `MockInstance`) de `vitest`.
- Foco em testar a lógica de negócios isolada nas camadas de `domain` e `application`.
- Evite testar especificidades do framework (como controllers) em testes unitários; deixe isso para os E2E.

**Rodar Testes Unitários:**
```bash
npm run test
```

## 2. Testes End-to-End (E2E) (`test/*.e2e-spec.ts`)
Testes E2E simulam requisições HTTP reais contra a aplicação NestJS totalmente compilada.

### Isolamento de Banco de Dados
Testes E2E NUNCA devem rodar contra o banco de dados de desenvolvimento.
1. O `test/.env.e2e` aponta a suíte para o serviço descartável `postgres-test` (`postgres:18-alpine`, porta 5433, banco `nest_test`) e, para a suíte de cache, o serviço descartável `redis-test` (porta 6390); o CI sobe os mesmos serviços, e o banco de dev (`postgres` no `docker-compose.yml`) está no mesmo major do PostgreSQL, o 18.
2. Limpamos as tabelas antes de cada suíte para evitar vazamento de estado entre os testes.

### Mockando Provedores Externos (GCP)
Não queremos que os testes falhem porque o Google Cloud caiu ou porque credenciais expiraram.
Verifique o `test/utils/e2e-helper.ts`. O `E2EHelper` intercepta a árvore de injeção de dependência e troca as instâncias reais de `PubSubService`, `BigQueryService` e `StorageService` por mocks (`vi.fn()`).

**Rodar Testes E2E:**
```bash
npm run test:e2e:db   # sobe o postgres-test e o redis-test e aplica as migrations
npm run test:e2e
```

O `test/global-setup.ts` clona o banco migrado uma vez por worker do Vitest e devolve o teardown que apaga os clones. O `test/setup-env.ts` aponta cada worker para o seu clone via `VITEST_POOL_ID`. Antes de qualquer SQL, o `assertSafeTemplateDatabase` recusa um banco cujo nome não termine em `_test`, e a porta 5432 fora do CI.

### Rodando os Testes no Docker
```bash
make test-docker                                   # lint, typecheck, build, unitários com cobertura e depois e2e
make test-docker SUITE=unit                        # lint | typecheck | build | unit | cov | e2e | all (padrão)
make test-docker SUITE=e2e FILTER=test/health NAME=correlation
```
Ele builda o `Dockerfile.test` e o roda com o `docker-compose.test.yml`: um projeto compose novo por execução (`nest-template-test-<pid>`, ou `TEST_PROJECT=<nome>`) com Postgres próprio (ouvindo na 5433 dentro da rede) e Redis, sem portas publicadas e sem `container_name`, então roda ao lado da stack de dev, do `postgres-test` e de outras execuções do `make test-docker`, deste ou de outro worktree. A saída vai para o terminal colorida, o `all` para no primeiro passo que falha e o `make` sai com código diferente de zero quando uma verificação falha (o lint só verifica, sem `--fix`, dentro da imagem), e um trap roda `docker compose down -v --rmi local` desse projeto no final, também em falha, Ctrl-C ou SIGTERM (o cache do BuildKit fica, então o próximo build é rápido). O `FILTER` restringe aos arquivos que casam com ele e o `NAME` aos testes que casam com o padrão (`vitest -t`); com `FILTER` a cobertura costuma ficar abaixo da barreira de 100%, então use `SUITE=unit` ou `SUITE=e2e` nesse caso.

## 3. Barreira de Cobertura (Coverage Gate)
Para visualizar o relatório de cobertura localmente:
```bash
npm run test:cov
```
Isso gera um relatório HTML na pasta `coverage/`. O pipeline do GitHub Actions roda este comando automaticamente e falha a build se a meta de 100% não for atingida.

As duas suítes (`vitest.config.mts` e `vitest.e2e.config.mts`) compilam com SWC via `unplugin-swc`, que emite a metadata de decorator de que o Nest precisa para injetar classes. O transform padrão do Vitest (oxc) também a emite, mas a metadata dele traz ternários que aparecem como branches não cobertos em toda classe decorada, o que quebraria a meta de 100%. A cobertura usa o provider `v8`, e os arquivos rodam no pool `forks`, um processo por worker.

O Vitest não faz typecheck. O `npm run typecheck` cobre os specs, a pasta `test/` e as configs do Vitest, e roda no CI.

### Ramos que não dá para testar
Com a meta em 100%, um ramo que nenhum teste alcança precisa ser tratado de forma explícita:
1. Primeiro, remova o código morto. Uma checagem defensiva que nunca roda não vale a pena manter.
2. Não usamos comentários de ignore de cobertura (`/* v8 ignore */`, `/* istanbul ignore */`). Se o ramo não puder sair, mova-o para onde um teste o alcance.

### Arquivos excluídos da cobertura só têm wiring
O `coverage.exclude` do `vitest.config.mts` exclui `main.ts`, `tracing.ts`, `load-env.ts` e os arquivos `*.module.ts`. Eles rodam no import ou no boot e são exercitados pela suíte E2E e por um start real, então a suíte unitária não os carrega. Essa exclusão só vale enquanto eles tiverem apenas wiring: imports, providers fixos, `useClass`, `useExisting` e chamadas a outro código.

Qualquer lógica real (um `if`, um ternário, `??`, um loop, um `try/catch`, uma função factory) vai para um arquivo próprio e testado, e o arquivo excluído só a chama. Exemplos: `src/core/bootstrap/` tem os helpers de boot que `main.ts` e `load-env.ts` chamam, `src/core/infrastructure/telemetry/otel-sdk.ts` tem o que o `tracing.ts` monta, e os factory providers ficam junto do código do módulo (`auth.providers.ts`, `gcp-service.provider.ts`, `prisma-service.provider.ts`, `throttler.config.ts`).
