# Performance e Otimização

Este template inclui diversas otimizações pré-configuradas para garantir que sua aplicação suporte tráfego em escala corporativa logo de cara.

## Compressão de Resposta (Gzip & Brotli)

Para reduzir drasticamente a largura de banda consumida pela sua API e acelerar o tempo de resposta para o cliente, nós implementamos o middleware `compression` nativamente na inicialização da aplicação (`configureApp` em `src/core/bootstrap/configure-app.ts`, usado pelo `src/main.ts` e pelo helper de e2e).

### Como Funciona

Quando um cliente (como um navegador web ou aplicativo mobile) envia uma requisição HTTP, ele normalmente inclui um cabeçalho `Accept-Encoding` (ex: `Accept-Encoding: gzip, deflate, br`).

Se a carga de resposta (payload) for maior que `1KB`, nosso middleware do NestJS a intercepta e compacta os dados JSON antes de enviá-los pela rede. Isso tem um impacto enorme para:
- Listas paginadas muito grandes (ex: buscando 100 usuários).
- Dados analíticos pesados ou relatórios.

Você não precisa invocar a compactação manualmente nos seus controllers; ela é gerenciada totalmente nos bastidores (behind the scenes) pelo pipeline global.

---

## Rate Limiting (Limitador de Requisições)

Para proteger a aplicação contra ataques de força bruta, tentativas de DDoS e uso abusivo da API, implementamos uma estratégia de limitação de requisições com limite duplo utilizando um guarda global `CustomThrottlerGuard` estendendo a biblioteca `@nestjs/throttler` (registrado em `src/app.module.ts`).

### ⚙️ Configurações de Throttling (Variáveis de Ambiente)

Adicione as seguintes definições no seu arquivo `.env` para customizar as taxas de limite de requisição:

| Variável | Tipo | Padrão | Descrição |
| :--- | :--- | :--- | :--- |
| `THROTTLE_TTL` | `number` | `60000` | A janela em milissegundos (ex: 60 segundos). Com o storage no Redis (`CACHE_ENABLED=true`) é uma janela fixa por rastreador: começa na primeira requisição e toda requisição dentro dela conta até ela acabar. Com o storage em memória (sem Redis, ou com o Redis fora) é uma janela deslizante: cada requisição conta por `THROTTLE_TTL` a partir de quando foi feita (`@nestjs/throttler` 6.8). Nos dois, a requisição acima do limite bloqueia o rastreador por mais um `THROTTLE_TTL` (o `blockDuration` padrão é o TTL), e o `Retry-After` é o tempo que falta desse bloqueio. |
| `THROTTLE_LIMIT` | `number` | `10` | Quantidade máxima de requisições permitidas para clientes anônimos (não autenticados) dentro da janela de tempo. |
| `THROTTLE_LIMIT_AUTHENTICATED` | `number` | `500` | Quantidade máxima de requisições permitidas para clientes autenticados dentro da janela de tempo. |
| `TRUST_PROXY` | `string` | `false` | `trust proxy` do Express. Desligado, o `X-Forwarded-For` é ignorado e o cliente é o peer TCP. Veja [Atrás de um proxy](#atrás-de-um-proxy-trust_proxy). |

### Contadores compartilhados (Redis)

Com `CACHE_ENABLED=true` os contadores ficam no Redis (`RedisThrottlerStorage` em `src/core/cache/redis-throttler.storage.ts`, sobre o cliente do `CacheService`), então todas as réplicas dividem um único limite e um restart não o zera. Sem Redis o limite é **por instância**: com N réplicas um cliente chega a N × `THROTTLE_LIMIT`. Se o Redis falhar ou cair, os contadores voltam para a memória da instância naquela requisição (com um warning no log): as requisições continuam limitadas e nunca falham por causa do Redis. O `test/throttler-redis.e2e-spec.ts` cobre os dois casos.

### Atrás de um proxy (`TRUST_PROXY`)

Atrás de um load balancer (Cloud Run, GCLB, nginx) o peer TCP é o proxy. Sem `TRUST_PROXY`, todo cliente anônimo divide o mesmo balde de `THROTTLE_LIMIT` (algumas tentativas de login erradas bloqueiam o login de todo mundo), e `sessions.ipAddress` e `login_audits.ipAddress` gravam o endereço do proxy. `TRUST_PROXY` define o `trust proxy` do Express (`applyTrustProxy` em `src/core/bootstrap/http-options.ts`, chamado pelo `configureApp`, usado pelo `main.ts` e pelo helper de e2e), e o `req.ip` passa a ser o cliente lido do `X-Forwarded-For`:

| Valor | Significado |
| :--- | :--- |
| ausente, vazio ou `false` (padrão) | `X-Forwarded-For` é ignorado. Use quando nada fica na frente da aplicação. |
| um número, ex.: `1` | Confia nesse número de proxies, contados a partir da aplicação. Use o número exato de proxies que você tem. |
| uma lista, ex.: `loopback, 10.0.0.0/8` | Confia só nesses endereços ou sub-redes (nomes do Express: `loopback`, `linklocal`, `uniquelocal`). |
| `true` | Confia em todos os saltos: vale a entrada mais à esquerda do `X-Forwarded-For`, que qualquer cliente forja. Em produção a aplicação não sobe com ele. |

Um valor maior que o número real de proxies, ou `true`, deixa o cliente escolher o próprio IP (e o próprio balde de rate limit) enviando `X-Forwarded-For`. O `test/trust-proxy.e2e-spec.ts` cobre os dois modos.

> **Segurança:** o Express resolve o endereço com o `proxy-addr`, que antes da 2.0.8 é vulnerável a spoofing de IP com sub-rede confiável e endereços IPv6 mapeados de IPv4 (GHSA-jqcg-44mw-7w3h). O número de saltos não passa por essa comparação de sub-rede; atualize o `proxy-addr` (débito 111) antes de usar a forma com lista.

### 🚀 Estratégia de Limite Duplo

O `CustomThrottlerGuard` detecta dinamicamente o status de autenticação da requisição recebida:

1. **Limite para Clientes Anônimos / Públicos (`global`)**
   - Aplica-se quando a requisição não inclui um token JWT válido.
   - **Limite**: Definido por `THROTTLE_LIMIT` (padrão: 10 requisições / min).
   - **Rastreabilidade**: Controlado através do endereço de IP do cliente (`req.ip`; atrás de um proxy depende de `TRUST_PROXY`).

2. **Limite para Clientes Autenticados (`authenticated`)**
   - Aplica-se quando a requisição inclui um JWT válido e não revogado (cabeçalho `Bearer` ou cookie `accessToken`).
   - **Limite**: Definido por `THROTTLE_LIMIT_AUTHENTICATED` (padrão: 500 requisições / min).
   - **Rastreabilidade**: Controlado pelo identificador único do usuário (campo `sub` do payload do JWT). O guard substitui o rastreador por `user:${sub}` para garantir que os limites sejam aplicados por usuário e não por IP (protegendo usuários que compartilham o mesmo IP/NAT).
   - **Identificação do chamador**: O throttler roda antes dos guards de auth, então consulta a porta `AccessTokenVerifier` do core (`ACCESS_TOKEN_VERIFIER`). O Auth a implementa com a mesma extração de token (cookie ou cabeçalho) e a mesma checagem de blacklist do `JwtStrategy`, então o core não importa o Auth. O resultado fica guardado no próprio request (numa chave `Symbol`, nunca entre requests) e o `JwtAuthGuard` o reaproveita, então a blacklist é consultada uma vez por request.

### 🛑 Resposta de Limite Excedido (Headers HTTP)

Quando um cliente excede o limite permitido de requisições, a API retorna o status HTTP `429 Too Many Requests` e adiciona cabeçalhos informativos padrão na resposta para orientar o cliente:

* `X-RateLimit-Remaining: 0` — Sinaliza que não restam requisições permitidas na janela de tempo atual.
* `X-RateLimit-Reset: <segundos>` — O tempo restante em segundos até que o bloqueio expire e a janela de limite seja reiniciada.
* `Retry-After: <segundos>` — Cabeçalho HTTP padrão especificando o tempo de espera necessário em segundos antes de tentar uma nova chamada.
