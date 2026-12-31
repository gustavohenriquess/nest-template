# Prisma e Banco de Dados

Este template utiliza o [Prisma ORM](https://www.prisma.io/) como camada principal para interagir com o banco de dados PostgreSQL.

## Arquitetura e Configuração

O serviço central do Prisma está localizado em `src/core/infrastructure/persistence/prisma/prisma.service.ts`.
Este serviço implementa os hooks de ciclo de vida do NestJS para conectar-se automaticamente ao banco de dados na inicialização e desconectar-se de forma graciosa ao desligar a aplicação.

### 1. Conectando (`OnModuleInit`)
Durante o startup, o `$connect()` é executado. Se falhar, a aplicação irá "crashar" explicitamente, evitando um estado de API "zumbi" (onde o servidor web está online, mas o banco está inalcançável).

### 2. Desconectando (`OnModuleDestroy`)
Ao desligar a aplicação graciosamente (ex: via sinal SIGTERM), o `$disconnect()` garante que todos os pools de conexão sejam devidamente encerrados.

### 3. Limites e timeouts do pool
O Prisma fala com o Postgres por um pool do `pg` (`@prisma/adapter-pg`). Os limites vêm do schema de env, então um banco lento ou fora do ar, ou um pool esgotado, faz a requisição falhar em vez de pendurar sem prazo:

| Variável | Padrão | Efeito |
| --- | --- | --- |
| `DATABASE_POOL_MAX` | `10` | Conexões por instância. Instâncias × esse valor precisa ficar abaixo do `max_connections` do servidor. |
| `DATABASE_CONNECTION_TIMEOUT_MS` | `5000` | Espera por uma conexão livre (ou para abrir uma); depois a query falha. |
| `DATABASE_IDLE_TIMEOUT_MS` | `10000` | Conexão ociosa é fechada depois disso. |
| `DATABASE_STATEMENT_TIMEOUT_MS` | `15000` | `statement_timeout` do Postgres; o cliente desiste 1 s depois (`query_timeout`) se o servidor parar de responder. |

Todos precisam ser inteiros positivos. O health check de integrações (`PrismaHealthIndicator`) também responde down depois de 3 s. Quando um desses limites estoura, ou o banco não responde, a API devolve `503` com código `APP-004` e `Retry-After: 5` em vez de `500`; o `isDatabaseUnavailable` (`src/core/infrastructure/persistence/prisma/database-unavailable.ts`) reconhece a espera do pool, o statement timeout (Postgres `57014`), o `query_timeout` do cliente, conexões derrubadas e erros de socket como `ECONNREFUSED`. O `test/database-pool-timeouts.e2e-spec.ts` roda com pool de 1 e verifica os dois timeouts e o `503`.

## Trabalhando com Prisma

### O Schema
Seus modelos de dados devem ser definidos no arquivo `prisma/schema/*.prisma` (schema em vários arquivos, ex.: `prisma/schema/auth.prisma`). 
Após atualizar modelos, você deve gerar o client:
```bash
npx prisma generate
```

### Migrations
Para enviar alterações de forma segura em ambiente de desenvolvimento:
```bash
npx prisma migrate dev --name <nome-da-migracao>
```

Para deploy em produção, rode `prisma migrate deploy` antes de subir a nova imagem da app. A imagem de produção não consegue: ela não tem o `prisma.config.ts`, de onde o Prisma 7 lê o caminho do schema e a URL do datasource, então o `prisma migrate deploy` nela falha com `Could not find Prisma Schema` (e, com `--schema`, `The datasource.url property is required`). O CLI do prisma e o `dotenv` só estão lá como dependências transitivas (do `@prisma/client` e do `@nestjs/config`), então não conte com eles. Por isso o `Dockerfile` tem um target `migrate`, construído do mesmo commit, só com o CLI do prisma e o `dotenv` (as versões do `package-lock.json`, com os mesmos overrides) além de `prisma/` e `prisma.config.ts`. Ele aplica as migrations pendentes e sai (com 0 também quando não há nada a aplicar):
```bash
docker build --target migrate -t my-api-migrate .
docker run --rm -e DATABASE_URL='postgresql://user:pass@host:5432/db?schema=public' my-api-migrate
```
No Kubernetes, rode como Job ou init container, com o mesmo `DATABASE_URL` da app. Localmente, `npx prisma migrate deploy` faz o mesmo.

### Histórico de migrations zerado (um `init`)
O histórico de migrations virou uma única migration `<timestamp>_init` (debt 96). Ela também renomeou `User`, `Role` e `Permission` para `users`, `roles` e `permissions` (snake_case no plural, como as outras tabelas de `auth`) e transformou `login_audits.status` no enum `auth."LoginAuditStatus"` (que substitui o antigo `CHECK`). Tudo fica no schema `auth`, com chaves estrangeiras entre módulos (users, roles, permissions, sessions, tokens), por isso é uma migration só e não uma por módulo.

**Quebra bancos existentes:** um banco criado com as migrations antigas não aplica o `init`. Recrie o banco (isso apaga os dados), depois migre e rode o seed:
```bash
# banco de desenvolvimento: só se puder perder os dados
npx prisma migrate reset   # apaga, recria e aplica o init
npx prisma db seed
```
`npx prisma migrate resolve --applied <timestamp>_init` sozinho **não** basta: ele só marca a migration como aplicada, então os nomes antigos das tabelas e a coluna `status` em texto continuariam e a aplicação falharia. Ele precisa rodar junto com o SQL abaixo.

#### Upgrade in-place (mantém os dados)
Para um banco que precisa manter os dados e está com o histórico antigo completo (até `20261229120100_validate_login_audits_status_check`):

1. **Faça backup antes** (`pg_dump`) e pare a aplicação enquanto roda.
2. Rode este SQL (uma transação: se um passo falhar, nada muda). Ele renomeia as tabelas, as primary keys e os índices únicos e comuns (as foreign keys mantêm o nome, que vem das tabelas que referenciam), troca o `CHECK` pelo enum e limpa o histórico de migrations:
```sql
BEGIN;

-- Tables (foreign keys follow the rename; their names do not change)
ALTER TABLE "auth"."User" RENAME TO "users";
ALTER TABLE "auth"."Role" RENAME TO "roles";
ALTER TABLE "auth"."Permission" RENAME TO "permissions";

-- Primary keys (renaming the constraint renames its index)
ALTER TABLE "auth"."users" RENAME CONSTRAINT "User_pkey" TO "users_pkey";
ALTER TABLE "auth"."roles" RENAME CONSTRAINT "Role_pkey" TO "roles_pkey";
ALTER TABLE "auth"."permissions" RENAME CONSTRAINT "Permission_pkey" TO "permissions_pkey";

-- Unique and plain indexes
ALTER INDEX "auth"."User_email_key" RENAME TO "users_email_key";
ALTER INDEX "auth"."Role_name_key" RENAME TO "roles_name_key";
ALTER INDEX "auth"."Permission_name_key" RENAME TO "permissions_name_key";
ALTER INDEX "auth"."User_deletedAt_createdAt_idx" RENAME TO "users_deletedAt_createdAt_idx";

-- login_audits.status: text + CHECK -> enum (fails if a row holds another value)
CREATE TYPE "auth"."LoginAuditStatus" AS ENUM ('SUCCESS', 'FAILED');
ALTER TABLE "auth"."login_audits" DROP CONSTRAINT "login_audits_status_check";
ALTER TABLE "auth"."login_audits"
  ALTER COLUMN "status" TYPE "auth"."LoginAuditStatus"
  USING "status"::"auth"."LoginAuditStatus";

-- Migration history: forget the old migrations; the init is marked as applied next
DELETE FROM "public"."_prisma_migrations";

COMMIT;
```
3. Marque o init como aplicado e confira que o banco bate com o schema (o diff precisa sair vazio):
```bash
npx prisma migrate resolve --applied 20261229032402_init
npx prisma migrate diff --from-config-datasource --to-schema prisma/schema --exit-code   # "No difference detected."
npx prisma migrate status   # "Database schema is up to date!"
```
Testado num banco descartável criado com as migrations antigas e algumas linhas (usuários, um usuário soft-deleted, role, permission, as três tabelas de ligação, sessão, refresh token, auditorias `SUCCESS`/`FAILED`): o diff saiu vazio e todas as linhas e vínculos foram mantidos.

### E-mail case-insensitive (`users_email_lower_key`)
Os e-mails são guardados sem espaços nas pontas e em minúsculas (`normalizeEmail` no value object `Email`; os DTOs de usuário e de login fazem o mesmo), e a `20261230120000_users_email_case_insensitive` cria um índice único em `lower(email)` que o Prisma não modela (o `migrate diff` continua vazio). Antes de alterar qualquer coisa, a migration procura linhas que diferem só em maiúsculas e minúsculas ou em espaços nas pontas, incluindo as soft-deleted, e falha listando-as:

```text
auth.users has e-mails that differ only in case or surrounding spaces: ana@example.com (Ana@example.com, ana@example.com)
```

O Prisma registra a migration que falhou e, até ela ser marcada como revertida, todo `migrate deploy` para com `P3009`. A checagem de colisões roda antes de qualquer alteração, então os dados ficam intactos. Para recuperar:

1. Junte ou renomeie as contas listadas.
2. Marque a tentativa que falhou como revertida:
   ```bash
   npx prisma migrate resolve --rolled-back 20261230120000_users_email_case_insensitive
   ```
3. Rode `npx prisma migrate deploy` de novo.

Sem colisões, ela passa os e-mails guardados para minúsculas, então uma conta salva como `Ana@Example.com` continua logando com qualquer caixa.

## Testes E2E com Prisma
Nós usamos um ambiente de banco de dados isolado para testes E2E, a fim de evitar corromper os dados de desenvolvimento.
1. As variáveis `.env` apontam os testes para um schema ou banco distinto.
2. Nós limpamos as tabelas do banco antes de executar cada suite de testes para garantir a idempotência.
3. A lógica de "seeding" (inserção inicial de dados) pode ser adicionada em `test/utils/e2e-helper.ts` para pré-popular dados necessários para os testes.
