# Estratégia de Testes

A qualidade é inegociável em uma aplicação Enterprise. Este template está configurado para rejeitar qualquer PR ou commit que faça a cobertura dos testes unitários cair abaixo de 100% (statements, branches, functions e lines).

## 1. Testes Unitários (`*.spec.ts`)
Os testes unitários coabitam com seus arquivos de implementação. Usamos `jest` para mocks e asserções.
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
1. O `test/.env.e2e` aponta a suíte para o serviço descartável `postgres-test` (porta 5433, banco `nest_test`); o CI sobe o mesmo serviço.
2. Limpamos as tabelas antes de cada suíte para evitar vazamento de estado entre os testes.

### Mockando Provedores Externos (GCP)
Não queremos que os testes falhem porque o Google Cloud caiu ou porque credenciais expiraram.
Verifique o `test/utils/e2e-helper.ts`. O `E2EHelper` intercepta a árvore de injeção de dependência e troca as instâncias reais de `PubSubService`, `BigQueryService` e `StorageService` por mocks (`jest.fn()`).

**Rodar Testes E2E:**
```bash
npm run test:e2e:db   # sobe o postgres-test e aplica as migrations
npm run test:e2e
```

## 3. Barreira de Cobertura (Coverage Gate)
Para visualizar o relatório de cobertura localmente:
```bash
npm run test:cov
```
Isso gera um relatório HTML na pasta `coverage/`. O pipeline do GitHub Actions roda este comando automaticamente e falha a build se a meta de 100% não for atingida.

A suíte unitária compila com `isolatedModules: false` (no bloco `jest` do `package.json`). No modo isolado o TypeScript não sabe se o tipo de um parâmetro do construtor é uma classe, então a metadata de decorator vira `typeof X !== "undefined" && X ? ... : Object`, e esses ternários gerados aparecem como branches não cobertos em toda classe decorada.

O custo: com `isolatedModules: false` a suíte unitária fica cerca de 3 vezes mais lenta (de 2-4 s para 6-14 s local), em troca de uma cobertura honesta.

### Ramos que não dá para testar
Com a meta em 100%, um ramo que nenhum teste alcança precisa ser tratado de forma explícita:
1. Primeiro, remova o código morto. Uma checagem defensiva que nunca roda não vale a pena manter.
2. Se não der para remover, marque com `/* istanbul ignore next */` e um comentário dizendo por que ele é inalcançável, e cite no PR.
