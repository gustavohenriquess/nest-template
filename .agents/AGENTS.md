# Configurações do Antigravity

Este arquivo serve como um índice e documentação das regras e habilidades (skills) ensinadas ao agente para este projeto. O motor do Antigravity carrega as regras listadas aqui e injeta no contexto.

## Regras Globais (Rules)
As regras de comportamento, estilo de código e restrições estão modularizadas na pasta `.agents/rules/`:

- **[Lint e Estilo](./rules/lint.md)**: Padrões extraídos do `eslint.config.mjs` do projeto.
- **[Comandos Permitidos](./rules/allowed-commands.md)**: Lista de comandos aprovados para uso no projeto (make, npm, etc).
- **[Arquivos Proibidos](./rules/forbidden-files.md)**: Lista de arquivos contendo segredos (como `.env`) que não devem ser lidos em hipótese alguma.
- **[Padrões de Commit](./rules/commits.md)**: Diretrizes para padronização de commits (Conventional Commits).
- **[Nomenclatura de Branches](./rules/branches.md)**: Padrão de nomenclatura para criação de novas branches (Conventional Branch).
- **[Nomenclatura e Estilo](./rules/naming-conventions.md)**: Convenções de imports, pastas e caixas léxicas (camelCase, PascalCase).
- **[Tratamento de Erros](./rules/error-handling.md)**: Isolamento de erros do domínio de HTTP status codes genéricos.
- **[Padrões de Validação](./rules/validation.md)**: Regras que garantem uso do Zod e proíbem class-validator.
- **[Logs e Observabilidade](./rules/logging.md)**: Obriga uso do Pino, proíbe console.log e restringe PII.
- **[Arquitetura (DDD) e SOLID](./rules/architecture.md)**: Garante a base conceitual do sistema e princípios de separação.
- **[Padrões de Testes](./rules/testing-standards.md)**: Diferencia rigorosamente mocks unitários vs conexões E2E com infraestrutura real.
- **[Checklist de Validação Final](./rules/pre-commit-checks.md)**: Exige que a inteligência artificial audite compilação e linters de forma remota antes da entrega.
- **[Estrutura de Pastas](./rules/folder-structure.md)**: Padrão obrigatório de scaffolding de pastas (Camadas do DDD) para novos módulos.
- **[Padrões de API e Versionamento](./rules/api-standards.md)**: Validação explícita da rota (V1, V2) e retornos padronizados.

## Habilidades (Skills)

**REGRA GLOBAL DE SKILLS**: Sempre que **QUALQUER** skill for utilizada ou uma atividade for executada (seja para criar, modificar, investigar, explicar ou orquestrar tarefas, independentemente da necessidade expressa do usuário), você **DEVE OBRIGATORIAMENTE** criar um registro de histórico utilizando a skill **[history-harness](./skills/history-harness/SKILL.md)**.

As habilidades específicas e fluxos de trabalho ensinados ao agente estão na pasta `.agents/skills/`:

- **[tlc-spec-driven](./skills/tlc-spec-driven/SKILL.md)**: Fluxo adaptativo de planejamento e implementação de features com verificação e commits atômicos.
- **[domain-modeling](./skills/domain-modeling/SKILL.md)**: Disciplina para construção e manutenção do modelo de domínio do projeto.
- **[documentation-standard](./skills/documentation-standard/SKILL.md)**: Padrão obrigatório e tags de metadados a serem seguidos ao criar documentos Markdown de contexto.
- **[history-harness](./skills/history-harness/SKILL.md)**: Skill para registrar automaticamente o histórico de buscas, entendimentos e alterações na pasta `ai/harness/`.
- **[c4-architecture](./skills/c4-architecture/SKILL.md)**: Skill para gerar e manter os diagramas C4 (contexto e containers) em `docs/c4/`.
- **[mermaid-flow](./skills/mermaid-flow/SKILL.md)**: Skill para gerar ou atualizar automaticamente diagramas detalhados de fluxo (Mermaid) documentando todos os Use Cases criados ou modificados.
