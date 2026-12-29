---
id: adr.auth-refresh-token-and-blacklist
title: Architecture Decision Record - Auth Refresh Token and Blacklist
kind: adr
category: architecture
status: draft
audience:
  - developers
  - ai-agents
tags:
  - architecture
  - adr
  - auth
  - security
  - jwt
  - blacklist
  - refresh-token
  - postgres
  - solid
related: 
  - path: ./0001-auth-module-architecture.md
    label: ADR 0001 - Auth Module
    relation: extends
---

<!-- ai:doc id="adr.auth-refresh-token-and-blacklist" category="architecture" kind="adr" status="draft" -->
<!-- ai:tags architecture adr auth security jwt blacklist refresh-token postgres solid -->
<!-- ai:audience developers ai-agents -->

# ADR: Auth Refresh Token and Blacklist

## Contexto
Conforme mapeado na [ADR 0001](./0001-auth-module-architecture.md), o módulo de autenticação implementou JWT de forma estritamente *stateless*. Contudo, apontou-se a fraqueza de não poder revogar tokens (em casos de vazamento, roubo de conta ou alteração de senha) e a necessidade de implementar *Refresh Tokens* para sessões prolongadas com segurança. 
Originalmente, cogitou-se usar o Redis para essa finalidade. Contudo, pautado em arquiteturas de altíssima escala e observando a capacidade de bancos relacionais, discutimos a viabilidade de simplificar a infraestrutura consolidando o armazenamento no Postgres.

## Decisões Arquiteturais

1. **Uso do Postgres como Storage Secundário Temporário**: 
   - A tabela de *Refresh Tokens* e a *Blacklist* de JWTs revogados serão persistidas no Postgres (via Prisma) ao invés do Redis.
   - Isso garante a consistência ACID, permitindo revogar os acessos em cascata na mesma transação onde, por exemplo, a senha de um usuário é redefinida.
   - Serão salvos apenas os `jti` (UUID dos tokens) e a data de expiração, com índices focados e eficientes, garantindo máxima performance de leitura.

2. **Inversão de Dependência e SOLID**:
   - Para não prender a arquitetura do projeto ao Postgres, a regra de negócio da Blacklist e Refresh Tokens (no Application Layer ou Use Cases) **NÃO** deve conhecer o Prisma nem o banco de dados.
   - **Interface de Contrato**: O Domínio/Application deve expor contratos estritos, como `IBlacklistRepository` e `IRefreshTokenRepository` (com métodos limitados, como `add`, `check`, `revoke`).
   - **Injeção de Dependência**: A camada de *Infrastructure* injetará a implementação concreta `PostgresBlacklistRepository`. 
   - **Facilidade de Troca**: Se no futuro as leituras da blacklist começarem a estrangular o banco, basta escrever uma classe `RedisBlacklistRepository` (que implemente a mesma interface) e substituir a injeção no `AuthModule`, sem alterar uma única vírgula nas regras de negócio.

3. **Gerenciamento de Expiração (TTL Emulado)**:
   - Como o Postgres não deleta dados ativamente, será estruturada uma rotina agendada (ex: `@Cron()` job) configurada via NestJS no `AppModule` ou módulo focado em limpeza.
   - Essa rotina fará deletes periódicos em tokens que possuam `expires_at < NOW()`, mantendo as tabelas do banco sempre enxutas para as varreduras de leitura.

4. **Auditoria de Login (Login Audit)**:
   - Será implementado um registro histórico de todas as tentativas de login (sucesso, falha, bloqueio).
   - **Dados Rastreáveis**: Serão salvos o `user_id`, `ip_address`, `user_agent`, `status` da tentativa e o `jti` (ID da sessão/refresh token).
   - **SOLID e Desacoplamento**: O caso de uso de Login **não** vai instanciar a gravação de auditoria para não travar a resposta HTTP. O Use Case apenas disparará um evento de domínio (ex: `LoginAttemptedEvent`), e um *listener* assíncrono (usando o `@nestjs/event-emitter`) capturará esse evento para persistir os dados através de uma interface abstrata `ILoginAuditRepository`.
   - **Sinergia com a Blacklist**: Ter esse log estruturado permite construir features como "Ver Dispositivos Ativos", onde o usuário final pode consultar as sessões e clicar em "Desconectar" (o que imediatamente pega o `jti` rastreado na auditoria e joga na *Blacklist*).

## Consequências

### Positivas
- **Custo e Infraestrutura**: Reduz o acoplamento sistêmico a uma segunda tecnologia na fase inicial do projeto (evita o gasto e gerenciamento de um cluster Redis).
- **Consistência**: Garante que o *state* de segurança flutua na mesma base transacional dos usuários oficiais.
- **Baixo Acoplamento**: Por usar injeção de dependência e segregar a lógica em repositórios abstraídos, a adoção e migração futura para o Redis, Memcached ou DynamoDB será trivial.

### Negativas
- **Complexidade de Limpeza**: Exige implementação de cronjobs dentro da aplicação para fazer a faxina (o TTL natural do Redis era "grátis").
- **Atenção ao Connection Pool**: Devido à altíssima taxa de verificação `SELECT` em praticamente todas as rotas da API, a camada do banco exigirá um controle mais fino e rígido de *timeout* e tamanho de *pool* para não exaurir conexões (Connection Exhaustion).

<!-- ai:doc-end id="adr.auth-refresh-token-and-blacklist" -->
