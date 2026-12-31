# CI/CD e Automação de Releases

Este projeto evita tarefas DevOps manuais. Tudo, desde a aplicação da qualidade de código até o versionamento e releases, é totalmente automatizado via GitHub Actions e [release-please](https://github.com/googleapis/release-please).

## 1. Pipelines Modulares
Em vez de um arquivo YAML gigantesco, nossos fluxos de trabalho são modulares e reutilizáveis (`.github/workflows/`):

- `integration.yml` (pushes na `develop` e todo PR) e `production.yml` (pushes e PRs para a `main`): os orquestradores. Os dois chamam os workflows reutilizáveis abaixo, então um PR para a `develop` roda uma pipeline só. Cada job restaura o cache de `node_modules` preenchido pelo `_setup.yml` e roda `npm ci && npx prisma generate` por conta própria quando o cache não vem.
- `_setup.yml`: Instala o Node.js e faz cache dos módulos `npm`.
- `_quality.yml`: Roda `npm audit`, ESLint (`npm run lint`), typecheck e build.
- `_tests.yml`: Roda a suíte unitária com cobertura (`npm run test:cov`; limites no `package.json`, 100% nas quatro métricas).
- `_e2e-tests.yml`: Levanta o Postgres e roda a suíte E2E.
- `release-please.yml`: Roda a cada push na `main` e mantém o PR de release atualizado; o merge dele cria a tag e a Release no GitHub.

Todo workflow declara `permissions:` (`contents: read` no CI, que roda código de pull requests), e as actions são pinadas por SHA do commit com a versão num comentário (`uses: actions/checkout@<sha> # v7.0.1`); o Renovate (`helpers:pinGitHubActionDigests`) atualiza o SHA e o comentário juntos.

## 2. Gerando uma Release

Nós usamos [release-please](https://github.com/googleapis/release-please) e Conventional Commits (`feat:`, `fix:`, `feat!:` / `BREAKING CHANGE:`) para calcular incrementos de versão SemVer. As releases saem da `main`; ninguém incrementa versão ou cria tag à mão.

1. Faça o merge na `main` como de costume (`develop` -> `main`).
2. O `release-please.yml` abre (ou atualiza) um PR de release chamado `chore(main): release X.Y.Z`. Ele incrementa o `version` do `package.json` e do `package-lock.json` e atualiza o `CHANGELOG.md` da raiz e o `.release-please-manifest.json`.
3. Revise e faça o merge desse PR. O release-please então cria a tag `vX.Y.Z` e a Release no GitHub com as mesmas notas.

Enquanto a versão estiver abaixo de `1.0.0` (`bump-minor-pre-major` no `release-please-config.json`), uma breaking change incrementa a versão minor em vez de pular para `1.0.0`.

O `CHANGELOG.md` da raiz ainda não existe: o release-please o cria no primeiro PR de release.

**Configuração do repositório e limites (o workflow usa o `GITHUB_TOKEN` padrão):**
- Habilite *Settings > Actions > General > Allow GitHub Actions to create and approve pull requests*. Sem isso o release-please não consegue abrir o PR de release.
- Um PR aberto com o `GITHUB_TOKEN` não dispara workflows de `pull_request`, então o `integration.yml`/`production.yml` (CI) não rodam no PR de release (o GitHub bloqueia para evitar execuções recursivas). O mesmo vale para a tag que ele cria.
- Alternativa: passe pelo input `token:` da action um token de instalação de GitHub App ou um PAT fine-grained (com escrita em `contents` e `pull-requests`). PRs e tags criados com ele disparam o CI normalmente.

### Deploy: migrations antes
Os workflows não fazem deploy. No seu pipeline de deploy, aplique as migrations antes de subir a nova imagem, com o target `migrate` do `Dockerfile` (`docker build --target migrate`, depois rode com `DATABASE_URL`). A imagem de produção não consegue migrar. Detalhes em [prisma-database.md](./prisma-database.md#migrations). O reutilizável `_docker.yml` (chamado por `integration.yml` e `production.yml`) builda os dois targets sem push e roda a imagem `migrate` duas vezes contra o Postgres do job, então uma imagem que não builda ou não migra falha no PR e não no deploy.

## 3. Gestão de Dependências
Este template integra com o [Renovate Bot](https://docs.renovatebot.com/) para varrer e criar Pull Requests automaticamente para dependências npm desatualizadas, garantindo que o projeto nunca apodreça ao longo do tempo.

## 4. Dicas de Escalonamento (Scaling Tips)

À medida que o projeto crescer em volume de testes, considere estas estratégias:

### Separação de Coverage
Se o tempo de CI ultrapassar 5 minutos, separe os testes unitários do cálculo de cobertura para economizar minutos de execução (Fail-Fast):
```yaml
coverage:
  needs: unit-tests # Só roda se os unitários passarem
  uses: ./.github/workflows/_tests.yml
```

### Otimização com `--changed`
Em Pull Requests gigantes, você pode fazer o Vitest rodar só os testes afetados pelo que mudou:
```bash
npx vitest run --changed origin/develop
```
O hook de pre-commit já faz isso com os arquivos em stage, via `vitest related --run`.

### Matriz de Node.js
Para garantir estabilidade futura em várias versões do Node:
```yaml
strategy:
  matrix:
    node-version: [24, 26]
```
