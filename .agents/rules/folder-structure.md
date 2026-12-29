# Estrutura de Pastas dos Módulos

Ao criar um novo módulo neste projeto, a estrutura de diretórios deve obrigatoriamente seguir a separação rigorosa de camadas baseada no **Domain-Driven Design (DDD)**:

Abaixo está o esqueleto padrão que deve ser replicado para cada novo módulo:

```text
src/nome-do-modulo/
├── domain/
│   ├── entities/
│   │   └── nome.entity.ts      # Regras de negócio puras e estado da entidade
│   ├── repositories/
│   │   └── nome.repository.ts  # Interface do repositório (Contrato)
│   ├── events/                 # Eventos de domínio (só se o módulo publicar algum)
│   │   └── nome-criado.event.ts
│   └── nome.ts                 # Outros tipos/portas do domínio (ex.: password-hasher.ts)
│
├── application/
│   ├── use-cases/
│   │   ├── create-nome.use-case.ts       # Orquestração do caso de uso
│   │   └── create-nome.use-case.spec.ts  # Teste unitário co-localizado
│   │
├── interface/
│   ├── controllers/
│   │   └── nome.controller.ts  # Endpoints REST e anotações do Swagger
│   ├── dto/
│   │   └── nome.dto.ts         # Schemas do Zod e definições de DTO
│   │
├── infrastructure/
│   ├── persistence/
│   │   └── prisma/
│   │       └── prisma-nome.repository.ts # Implementação concreta com Prisma
│   │
└── nome.module.ts              # Arquivo de injeção de dependências do módulo
```

### Regras Restritas por Camada:

1. **`domain/`**: Nenhuma dependência externa, de banco de dados (Prisma) ou de protocolo HTTP deve existir aqui. Apenas regras de negócio limpas e o contrato de persistência. Entidades vão em `domain/entities/`, contratos de repositório em `domain/repositories/` e eventos em `domain/events/`, mesmo quando o módulo tem um arquivo só de cada tipo; outros tipos e portas do domínio ficam soltos em `domain/`.
2. **`application/`**: Implementa o fluxo da aplicação. Cada ação de negócio é um arquivo UseCase isolado. Injeta o repositório através do contrato (interface), e não da classe concreta.
3. **`interface/`**: Não deve conter regras de negócio, apenas recebimento da requisição HTTP, validação de Zod (DTO), passagem de dados para o UseCase e formatação da resposta.
4. **`infrastructure/`**: Centraliza o código acoplado à tecnologia (Prisma, APIs externas). É a única camada que "conhece" a estrutura do banco de dados e mapeia dados do Prisma para o `domain`.
5. **Testes**: Testes unitários ficam lado a lado com os arquivos (ex: `application/use-cases/*.spec.ts`). Testes ponta a ponta (E2E) vão para a pasta global `test/` na raiz do projeto.

### Dependências entre Módulos

- A dependência entre módulos vai num sentido só: `Auth -> Users -> core` e `Roles -> Permissions` (ADR 0001, AD-006). O sentido contrário usa evento de domínio (ex.: `users.user.deleted`, que o Auth escuta para revogar sessões).
- O módulo consumidor pode importar do módulo dono apenas o contrato de domínio (`domain/entities`, `domain/repositories`, `domain/events` e portas como `password-hasher.ts`) e o `*.module.ts` que exporta os providers. Não importe `application/` nem `infrastructure/` de outro módulo.
- O `eslint.config.mjs` bloqueia os imports no sentido proibido (`core` importando módulos de feature, `users` importando `auth`, `permissions` importando `roles`). O mesmo arquivo proíbe imports relativos que sobem de pasta (`../`) em `src/` e `test/`, então imports entre pastas usam sempre o alias `@/...` e a regra de direção não tem como ser contornada; `./` (mesma pasta ou abaixo) continua permitido.
