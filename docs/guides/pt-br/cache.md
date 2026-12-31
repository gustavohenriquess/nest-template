# Módulo de Cache com Redis

Este template apresenta um módulo de cache global customizado e de alta performance, construído sobre a biblioteca `ioredis` e Interceptors do NestJS. Ele fornece cache declarativo orientado a decoradores (decorators) para endpoints HTTP e uma estratégia não-bloqueante de versionamento de namespaces para invalidação de cache.

O módulo de cache é registrado globalmente no arquivo `src/app.module.ts` e seus serviços/decoradores estão expostos em `src/core/cache/`.

---

## ⚙️ Configuração (Variáveis de Ambiente)

Para habilitar e configurar o cache, adicione as seguintes variáveis no seu arquivo `.env` (veja exemplos em `.env.example`):

| Variável | Tipo | Padrão | Descrição |
| :--- | :--- | :--- | :--- |
| `CACHE_ENABLED` | `boolean` | `false` | Chave geral para ativar ou desativar o módulo de cache Redis. |
| `REDIS_HOST` | `string` | `localhost` | Hostname/IP do servidor Redis. |
| `REDIS_PORT` | `number` | `6379` | Porta de conexão do Redis. |
| `REDIS_PASSWORD` | `string` | `undefined` | Senha opcional para autenticação no Redis. |
| `CACHE_DEFAULT_TTL` | `number` | `60` | Tempo de vida (TTL) padrão do cache em segundos. |

Se `CACHE_ENABLED` estiver configurado como `false`, o cliente Redis não inicializará e o interceptor global ignorará completamente o cache, enviando o tráfego direto para as controllers sem nenhum overhead de performance.

---

## 🚀 Decoradores de Cache

O cacheamento de respostas é configurado declarativamente por meio de decoradores nos métodos das controllers:

> **Cache é opt-in e global.** Só rotas `GET` marcadas com `@Cache()` entram no cache, e a chave nunca inclui quem chamou. Use apenas para respostas iguais para todo chamador que passa pelos guards; nunca faça cache de rota cuja resposta dependa do usuário.

### 1. `@Cache()`
Armazena a resposta de um endpoint no Redis. Pode ser utilizado sem argumentos ou com parametrização:

* `@Cache()` — Usa o nome do controller como namespace padrão e o TTL padrão configurado.
* `@Cache('custom-key')` — Define um namespace/prefixo de chave customizado.
* `@Cache(120)` — Sobrescreve o TTL para 120 segundos.
* `@Cache('custom-key', 120)` — Define o namespace customizado e sobrescreve o TTL.

#### Exemplo:
```typescript
import { Controller, Get } from '@nestjs/common';
import { Cache } from '@/core/cache/decorators/cache.decorator';

@Controller('users')
export class UsersController {
  @Get()
  @Cache(30) // Cacheia a resposta por 30 segundos utilizando o namespace "UsersController"
  async getUsers() {
    return this.usersService.findAll();
  }

  @Get('featured')
  @Cache('featured-users', 300) // Namespace customizado e TTL de 5 minutos
  async getFeatured() {
    return this.usersService.findFeatured();
  }
}
```

### 2. `@InvalidateCache()`
Invalida o cache associado a um determinado namespace.

* `@InvalidateCache()` — Invalida o cache do namespace padrão do controller atual (nome da classe do controller).
* `@InvalidateCache('custom-key')` — Invalida um namespace customizado específico (ex: `'featured-users'`).
* `@InvalidateCache('permissions', 'roles')` — Invalida vários namespaces. Use quando a escrita muda dados embutidos na resposta cacheada de outro recurso (ex.: `RoleResponseDto` traz as permissões).

#### Exemplo:
```typescript
import { Controller, Post, Body } from '@nestjs/common';
import { InvalidateCache } from '@/core/cache/decorators/invalidate-cache.decorator';

@Controller('users')
export class UsersController {
  @Post()
  @InvalidateCache() // Invalida o namespace "UsersController" após criação com sucesso
  async createUser(@Body() dto: CreateUserDto) {
    return this.usersService.create(dto);
  }

  @Post('featured')
  @InvalidateCache('featured-users') // Invalida o namespace customizado específico "featured-users"
  async createFeaturedUser(@Body() dto: CreateUserDto) {
    return this.usersService.createFeatured(dto);
  }
}
```

---

## 🧠 Estratégia de Invalidação Não-Bloqueante

Diferente de métodos tradicionais de invalidação baseados em varredura do banco (como `KEYS` ou `SCAN` no Redis, comandos custosos que podem causar travamentos na thread única do Redis em produção), este módulo adota a estratégia de **Versionamento de Namespaces**:

1. **Estrutura da Chave de Cache**:
   A chave de cache é montada dinamicamente no `CacheInterceptor`:
   ```
   {namespace}:v{version}:GET {path}:{sha256(sortedQuery)}
   ```
   * `namespace`: Nome do controller ou chave customizada (ex: `UsersController`).
   * `version`: Um contador guardado no Redis (`version:{namespace}`) que inicia em `0`.
   * `path`: Caminho da requisição, com os parâmetros de rota (ex: `/api/v1/users/123`).
   * `sortedQuery`: Query params ordenados pelo nome, então `?a=1&b=2` e `?b=2&a=1` usam a mesma entrada. Só o SHA-256 dela entra na chave, como nas chaves do throttler: uma busca por e-mail apareceria no `MONITOR`, no `SLOWLOG`, no `SCAN` e nos spans do Redis.

2. **Funcionamento da Invalidação**:
   Quando `@InvalidateCache('namespace')` é acionado:
   - Uma operação atômica de incremento `INCR` é enviada ao Redis: `INCR version:{namespace}`, e a resposta só sai depois dela, então uma leitura logo após a escrita nunca pega a entrada antiga.
   - A versão correspondente ao namespace é alterada (ex: de `0` para `1`).
   - As requisições subsequentes de leitura (`GET`) buscarão a chave usando `:v1:`, gerando um cache miss (e forçando a busca do novo dado).
   - O novo dado é cacheado no Redis sob a versão `:v1:`.
   - As chaves antigas com `:v0:` expiram naturalmente de acordo com o TTL configurado, sem a necessidade de comandos lentos de deleção.

---

## 🐘 Proteção contra Cache Stampede (Single-Flight)

Quando a entrada não existe (início a frio, TTL expirado ou logo depois de `@InvalidateCache` subir a versão), requisições concorrentes para a mesma chave não vão todas ao banco. O `CacheInterceptor` deduplica o trabalho em duas camadas:

1. **No processo**: um `Map<chave, Promise>` guarda a execução em andamento. O primeiro miss executa o handler; os demais com a mesma chave aguardam a mesma promise. A entrada sai do mapa quando a execução termina, então um erro chega a todos que esperavam, nunca é cacheado, e a próxima requisição tenta de novo.
2. **Entre instâncias**: no miss, a instância executa `SET lock:{chave} {token} NX PX 5000`.
   - Quem pega o lock executa o handler, grava a resposta e só então libera o lock com o script Lua de compare-and-delete (`RELEASE_LOCK_SCRIPT` em `cache.service.ts`; a limpeza de tokens do auth usa o mesmo lock pela porta `DistributedLock`, `DISTRIBUTED_LOCK`). A gravação continua sem atrasar a resposta.
   - Os demais fazem polling da chave a cada 50 ms por até 3 s e respondem com o valor gravado. Se o prazo estourar (dono lento ou que falhou) ou o Redis der erro, executam o handler por conta própria (fail-open).

Os valores são constantes em `cache.interceptor.ts` (`LOCK_TTL_MS`, `LOCK_WAIT_MS`, `LOCK_POLL_MS`). Medido com duas instâncias no mesmo Redis: uma rajada de 30 requisições em `GET /api/v1/roles` com o cache frio passou de 30 consultas ao banco para 1.

### Falhas do Redis degradam rápido

O cliente ioredis é criado com `commandTimeout: 200`, `maxRetriesPerRequest: 1` e `enableOfflineQueue: false`. Um Redis pausado (sem reset de TCP) custa no máximo 200 ms por comando, e um miss executa até três em sequência (versão, valor, lock): cerca de 0,6 s até a resposta vir do banco, em vez de pendurar por mais de 40 s. Um Redis parado falha cada comando na hora (cerca de 7 ms por requisição, em vez de cerca de 50 s). Leitura e gravação do cache, o lock da limpeza de tokens e o health check tratam esses erros como antes: registram no log e seguem sem o cache. Se só a leitura da versão do namespace falhar, a requisição pula o cache inteiro (sem leitura, gravação ou lock): supor `v0` poderia servir uma entrada de antes de um `@InvalidateCache`. Logo após o boot, os comandos falham até a conexão ficar pronta, então as primeiras requisições vão ao banco.

---

## 📊 Metadados de Resposta da API (Flag `cached`)

Para permitir que aplicações clientes identifiquem facilmente se uma resposta foi obtida a partir do cache, o fluxo de interceptors adiciona uma propriedade booleana `cached` dentro do objeto `meta` da resposta.

- **Cache Hit (Acerto)**: `meta.cached: true` (retornado diretamente do Redis)
- **Cache Miss (Erro) / Cache Desabilitado**: `meta.cached: false` (processado pela controller/banco)

### Exemplo de Resposta:
```json
{
  "meta": {
    "timestamp": "2026-06-27T02:00:00.000Z",
    "path": "/api/v1/users",
    "correlationId": "85ef0db0-9b48-4cb9-994f-a94f31c26b31",
    "filters": {},
    "cached": true
  },
  "data": [{ "id": "b3f1c2d4-5e6f-4a7b-8c9d-0e1f2a3b4c5d", "name": "John Doe" }]
}
```

Isso funciona em conjunto através do `CacheInterceptor` (que define `req.isCached = true` no objeto de requisição do NestJS quando ocorre um cache hit) e do `TransformInterceptor` (que lê esse valor e injeta o respectivo booleano nos metadados de sucesso formatados).

---

## 🏥 Integração com Endpoint de Health Check

O sistema de health check se adapta automaticamente. Caso a variável `CACHE_ENABLED` seja `true`, o `RedisHealthIndicator` será ativado na lista de readiness da API:

* **Endpoint**: `/api/v1/health/integrations`
* **Comportamento**: Dispara um ping para o cliente Redis (`ping()`). Se o Redis não responder com `'PONG'`, a verificação falhará e retornará status `503 Service Unavailable`.

---

## 🐳 Integração Docker Compose

Um serviço `redis` leve baseado em `redis:7-alpine` já vem configurado no `docker-compose.yml`. Ele é executado automaticamente ao iniciar o stack pelo comando:

```bash
make start
```
Por padrão, a porta `6379` é mapeada no host local.
