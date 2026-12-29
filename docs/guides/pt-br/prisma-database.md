# Prisma e Banco de Dados

Este template utiliza o [Prisma ORM](https://www.prisma.io/) como camada principal para interagir com o banco de dados PostgreSQL.

## Arquitetura e Configuração

O serviço central do Prisma está localizado em `src/core/infrastructure/persistence/prisma/prisma.service.ts`.
Este serviço implementa os hooks de ciclo de vida do NestJS para conectar-se automaticamente ao banco de dados na inicialização e desconectar-se de forma graciosa ao desligar a aplicação.

### 1. Conectando (`OnModuleInit`)
Durante o startup, o `$connect()` é executado. Se falhar, a aplicação irá "crashar" explicitamente, evitando um estado de API "zumbi" (onde o servidor web está online, mas o banco está inalcançável).

### 2. Desconectando (`OnModuleDestroy`)
Ao desligar a aplicação graciosamente (ex: via sinal SIGTERM), o `$disconnect()` garante que todos os pools de conexão sejam devidamente encerrados.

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

Para deploy em produção, o pipeline CI/CD ou o entrypoint do Docker deve executar:
```bash
npx prisma migrate deploy
```

### Histórico de migrations zerado (um `init`)
O histórico de migrations virou uma única migration `<timestamp>_init` (debt 96). Ela também renomeou `User`, `Role` e `Permission` para `users`, `roles` e `permissions` (snake_case no plural, como as outras tabelas de `auth`) e transformou `login_audits.status` no enum `auth."LoginAuditStatus"` (que substitui o antigo `CHECK`). Tudo fica no schema `auth`, com chaves estrangeiras entre módulos (users, roles, permissions, sessions, tokens), por isso é uma migration só e não uma por módulo.

**Quebra bancos existentes:** um banco criado com as migrations antigas não aplica o `init`. Recrie o banco (isso apaga os dados), depois migre e rode o seed:
```bash
# banco de desenvolvimento: só se puder perder os dados
npx prisma migrate reset   # apaga, recria e aplica o init
npx prisma db seed
```
`npx prisma migrate resolve --applied <timestamp>_init` sozinho **não** basta: ele só marca a migration como aplicada, então os nomes antigos das tabelas e a coluna `status` em texto continuariam e a aplicação falharia. Para manter os dados, exporte antes de recriar e importe nas tabelas novas (`User` -> `users`, `Role` -> `roles`, `Permission` -> `permissions`; os valores de `status` já são `SUCCESS`/`FAILED`).

## Testes E2E com Prisma
Nós usamos um ambiente de banco de dados isolado para testes E2E, a fim de evitar corromper os dados de desenvolvimento.
1. As variáveis `.env` apontam os testes para um schema ou banco distinto.
2. Nós limpamos as tabelas do banco antes de executar cada suite de testes para garantir a idempotência.
3. A lógica de "seeding" (inserção inicial de dados) pode ser adicionada em `test/utils/e2e-helper.ts` para pré-popular dados necessários para os testes.
