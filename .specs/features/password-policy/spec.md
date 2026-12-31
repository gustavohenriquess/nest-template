# Política de senha (Onda L4) — Especificação

## Problema

Hoje a única regra é `z.string().min(8)` no DTO de criação e de atualização de usuário. Não há máximo (argon2 recebe qualquer tamanho), a senha pode ser igual ao e-mail ou ao nome e senhas sabidamente vazadas são aceitas. A Onda L2 (reset de senha) vai criar mais um lugar que define senha e precisa da mesma regra.

## Objetivos

- [ ] Uma única validação de senha (`PasswordPolicy`), usada na criação de usuário, na troca de senha (`PATCH /users/:id` com `password`) e reaproveitável pelo reset da L2.
- [ ] Tamanho conforme NIST SP 800-63B, sem regra de composição.
- [ ] Recusa de senha vazada via HIBP Pwned Passwords (range API, k-anonymity), ligável por env, com comportamento configurável quando o HIBP falha.

## Fora de escopo

| Item | Motivo |
| --- | --- |
| Forçar troca de senhas antigas que não seguem a política | A regra vale só quando uma senha é definida; login não muda |
| Normalização Unicode (NFKC) antes do hash | Mudaria o hash de senhas existentes; fica como dívida |
| Cache das respostas do HIBP | Volume baixo (só em definição de senha) |
| Endpoint/fluxo de reset | É da L2; aqui só a validação exportada |
| Lista local de senhas comuns/dicionário | O HIBP cobre; sem HIBP fica como dívida |

## Requisitos (EARS)

### PWD-01 Tamanho
- PWD-01.1 QUANDO uma senha for definida com menos de `PASSWORD_MIN_LENGTH` caracteres, O sistema DEVE recusá-la com `400` (`APP-300`) e a mensagem `Password must be at least N characters`.
- PWD-01.2 QUANDO uma senha for definida com mais de `PASSWORD_MAX_LENGTH` caracteres, O sistema DEVE recusá-la com `400` (`APP-300`) e `Password must be at most N characters`.
- PWD-01.3 O sistema DEVE contar caracteres como code points Unicode (um emoji = 1) e aceitar espaços e qualquer caractere imprimível.
- PWD-01.4 O sistema NÃO DEVE exigir composição (maiúscula, dígito, símbolo).

### PWD-02 Contexto do usuário
- PWD-02.1 QUANDO a senha, comparada sem diferenciar maiúsculas e sem espaços nas pontas, for igual ao e-mail, à parte local do e-mail ou ao nome do usuário, O sistema DEVE recusá-la com `400` (`APP-300`) e `Password must not match your email or name`.
- PWD-02.2 QUANDO a troca de senha vier junto com novo nome/e-mail, O sistema DEVE comparar com os valores novos; senão, com os armazenados.

### PWD-03 Senha vazada (HIBP)
- PWD-03.1 ENQUANTO `PASSWORD_BREACH_CHECK_ENABLED` for verdadeiro, QUANDO uma senha for definida, O sistema DEVE calcular o SHA-1, enviar só os 5 primeiros caracteres hex para `https://api.pwnedpasswords.com/range/{prefixo}` (com `Add-Padding: true`) e comparar o sufixo localmente.
- PWD-03.2 QUANDO o sufixo aparecer com contagem > 0, O sistema DEVE recusar com `400` (`APP-300`) e `This password has appeared in a data breach; choose a different one`, sem revelar a contagem.
- PWD-03.3 QUANDO o HIBP não responder em `PASSWORD_BREACH_CHECK_TIMEOUT_MS`, falhar na rede ou responder não-2xx, ENQUANTO `PASSWORD_BREACH_CHECK_FAIL_OPEN` for verdadeiro, O sistema DEVE aceitar a senha e registrar um `warn` (sem senha, hash ou prefixo); ENQUANTO for falso, DEVE responder `503` (`APP-004`, `Password breach check unavailable; try again later`).
- PWD-03.4 ENQUANTO `PASSWORD_BREACH_CHECK_ENABLED` for falso, O sistema NÃO DEVE fazer nenhuma chamada de rede.
- PWD-03.5 O sistema DEVE rodar as regras locais (PWD-01, PWD-02) antes do HIBP, para não chamar o HIBP com senha já inválida.
- PWD-03.6 Os testes (unitários, e2e, test-docker) NÃO DEVEM chamar o HIBP real.

### PWD-04 Pontos de aplicação
- PWD-04.1 `CreateUserUseCase` e `UpdateUserUseCase` (quando `password` vier, inclusive vazio) DEVEM chamar `PasswordPolicy.assertAcceptable(password, { email, name })` antes do hash.
- PWD-04.2 `UsersModule` DEVE exportar `PasswordPolicy` para a L2 injetar no reset.
- PWD-04.4 QUANDO o `PATCH /users/:id` vier com `password` vazio (`""`), O sistema DEVE recusar com `400` (`APP-300`) em vez de ignorar o campo e responder `200`.
- PWD-04.5 QUANDO o seed (`prisma/seed.ts`) rodar, O sistema DEVE validar `SEED_ADMIN_PASSWORD` (ou o padrão `admin123`) com a mesma `PasswordPolicy` (variáveis `PASSWORD_*`, HIBP incluído pela mesma flag), contra o e-mail `admin@admin.com` e o nome `Administrator`, antes de gravar qualquer coisa.
- PWD-04.6 QUANDO a senha do seed for recusada, O seed DEVE falhar (exit 1) com `Refusing to seed admin@admin.com: <motivo>. Set SEED_ADMIN_PASSWORD to a password that passes the password policy`; HIBP fora com fail-open só gera aviso.
- PWD-04.3 O DTO Zod deixa de ter `min(8)`; tamanho passa a ser só da `PasswordPolicy` (uma validação só).

## Decisões de produto

Enviadas ao coordenador antes de codar; confirmadas depois pelo usuário (AD-007). Única mudança sobre a proposta: mínimo padrão 8.

| # | Decisão | Padrão proposto | Motivo |
| --- | --- | --- | --- |
| D1 | Mínimo | 8 (decidido pelo usuário; proposta era 15) | O NIST rev. 4 pede 15 quando a senha é o único fator; ajustável por env |
| D2 | Máximo | 64 | NIST pede permitir ≥ 64; limita custo do argon2 |
| D3 | Min/max configuráveis por env? | Sim: `PASSWORD_MIN_LENGTH` (8–64, padrão 8), `PASSWORD_MAX_LENGTH` (≥ min, ≤ 1024, padrão 64) | Quem não tiver MFA pode subir para 15 |
| D4 | HIBP liga/desliga | `PASSWORD_BREACH_CHECK_ENABLED`, padrão `true`; `.env.example`, testes e compose de teste com `false` | Seguro por padrão |
| D5 | HIBP fora | `PASSWORD_BREACH_CHECK_FAIL_OPEN`, padrão `true` (aceita e loga `warn`) | Cadastro e reset não param por terceiro fora; o resto da política continua valendo |
| D6 | Timeout | `PASSWORD_BREACH_CHECK_TIMEOUT_MS`, padrão `1500` | Curto, dentro da latência de um cadastro |
| D7 | Limiar de vazamento | Qualquer contagem ≥ 1 recusa | NIST: recusar valores de listas de comprometidas |
| D8 | Contexto | Igualdade (não "contém") com e-mail, parte local do e-mail e nome, case-insensitive | Evita falso positivo de "contém" com nomes curtos |
| D9 | Código/HTTP | `400` `APP-300` (BusinessRuleError) para todas as regras; `503` `APP-004` só no fail-closed | Reaproveita o catálogo; sem código novo |
| D10 | Senhas existentes | Não forçar troca | Fora de escopo |

## Conflitos esperados com a L2

- `src/users/users.module.ts`: L4 adiciona `PasswordPolicy` em `providers`/`exports`; a L2 provavelmente mexe nos mesmos arrays.
- `src/users/interface/dto/user.dto.ts`: L4 remove `min(8)` de `password`; se a L2 criar DTO de reset com `min(8)`, deve remover e chamar a `PasswordPolicy`.
- `src/core/config/env.schema.ts`, `.env.example`, `docker-compose.test.yml`: novas variáveis `PASSWORD_*`; a L2 deve adicionar as suas (SMTP/token) em linhas próprias.
- `docs/technical-debt.md` e `docs/guides/*/authentication.md`: as duas ondas acrescentam seções.
- Reset da L2: injetar `PasswordPolicy` e chamar `assertAcceptable(nova, { email, name })` do usuário antes do hash. Sem migration (L4 não altera `schema.prisma`).
