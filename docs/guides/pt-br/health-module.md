# O Módulo de Health

Este template integra a biblioteca `@nestjs/terminus` para fornecer checagens de saúde (health checks) avançadas de nível corporativo.

Os endpoints de saúde são expostos automaticamente através de `src/health/interface/controllers/health.controller.ts`.

## 1. Liveness Check (`/api/v1/health`)
Este é um endpoint leve projetado para "liveness probes" do Kubernetes ou Docker. Ele retorna quase instantaneamente sem verificar integrações externas.

**O que ele verifica:**
- Limites básicos de memória heap (limiar de 150MB).
- Uso básico de memória RSS (limiar de 150MB).

## 2. Readiness Check (`/api/v1/health/integrations`)
Este é um endpoint mais pesado projetado para "readiness probes" em Load Balancers. Ele ativamente "pinga" as integrações externas para garantir que a aplicação esteja verdadeiramente pronta para receber tráfego.

**Acesso:** exige o header `x-api-key` com o valor de `HEALTH_API_KEY`. Sem a variável configurada, o endpoint responde `401`.

**O que ele verifica:**
- **Prisma Database**: Executa um `SELECT 1` contra o banco PostgreSQL.
- **BigQuery**: Verifica a existência de datasets e a conectividade.
- **Cloud Storage**: Verifica a acessibilidade do bucket.
- **Pub/Sub**: Verifica a conectividade sem publicar mensagem. Com `PUBSUB_HEALTH_TOPIC` definido, lê os metadados desse tópico (`pubsub.topics.get`) e responde down se ele não existir; sem ele, lista um tópico (`pubsub.topics.list`). Responde down após 3 s sem resposta.

## Criando Indicadores de Saúde Customizados

Se você adicionar uma nova integração externa (ex: Redis), você deve criar um indicador customizado.

1. Crie `redis.health-indicator.ts` em `src/health/infrastructure/indicators/`.
2. Injete o `HealthIndicatorService` (o Terminus 12 removeu `HealthIndicator` e `HealthCheckError`) e retorne `up()` ou `down()`; um resultado `down` faz a checagem responder 503.
3. Adicione-o no construtor do `health-integrations.service.ts`.

```typescript
import { Injectable } from '@nestjs/common';
import { HealthIndicatorService, type HealthIndicatorResult } from '@nestjs/terminus';

@Injectable()
export class RedisHealthIndicator {
  constructor(private readonly healthIndicatorService: HealthIndicatorService) {}

  async isHealthy(key: string): Promise<HealthIndicatorResult> {
    const indicator = this.healthIndicatorService.check(key);
    const isUp = await pingRedis();

    return isUp ? indicator.up() : indicator.down({ message: 'Redis failed' });
  }
}
```
