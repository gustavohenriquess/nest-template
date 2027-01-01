# Custo do argon2 e proteção contra saturação do login

Teste de carga em 2 vCPU (develop 0eb346d): 10 logins simultâneos (~13 RPS) saturaram a CPU com argon2id m=64 MiB, t=3, p=4; o event loop parou, o pg-pool deu timeout ao conectar, o Prisma não abriu transação e houve 500.

## Requisitos (EARS)

- **ARG-1** O sistema deve gerar hashes argon2id com m=19456 KiB, t=2, p=1 (mínimo OWASP) por padrão, configuráveis por `ARGON2_MEMORY_KIB`, `ARGON2_TIME_COST` e `ARGON2_PARALLELISM`; se configurado abaixo de m=19456 ou t=2, o sistema deve recusar o boot.
- **ARG-2** Quando um login tiver sucesso e o hash guardado usar outros parâmetros, o sistema deve regravar o hash com os parâmetros atuais, só se a senha não mudou entretanto; em background, sem atrasar a resposta; uma falha no rehash não deve falhar o login.
- **ARG-2b** Quando um login simultâneo do mesmo usuário já tiver regravado o hash verificado, o sistema deve reler o hash e, se ele tiver os parâmetros atuais e aceitar a senha, tentar a sessão mais uma vez com ele.
- **ARG-3** O sistema deve continuar aceitando senhas com hashes de parâmetros antigos.
- **ARG-4** Quando o e-mail não existir, o sistema deve verificar contra um hash descartável com os parâmetros atuais (mesmo custo e a mesma fila de uma conta real).
- **ARG-5** O sistema deve executar no máximo `ARGON2_MAX_CONCURRENCY` operações argon2 ao mesmo tempo por instância (padrão: CPUs disponíveis, limitado a `UV_THREADPOOL_SIZE` − 1), enfileirando até `ARGON2_MAX_QUEUE` (padrão: 16 × concorrência, uma espera de cerca de 16 hashes).
- **ARG-6** Se a fila estiver cheia, o sistema deve responder 503 (`APP-004`) com `Retry-After: 1` sem calcular hash, para conta existente ou não.
- **ARG-7** O seed e os testes devem gerar hashes com os parâmetros novos.

## Fora de escopo

- Fila distribuída entre instâncias; o limite é por processo.
- Forçar rehash de contas que não fazem login.
