---
id: c4.containers
title: C4 Container Diagram
kind: documentation
category: architecture
status: active
audience:
  - developers
  - architects
tags:
  - c4
  - containers
  - architecture
related:
  - path: ./c4-context.md
    label: C4 Context Diagram
    relation: parent
---

<!-- ai:doc id="c4.containers" category="architecture" kind="documentation" status="active" -->
<!-- ai:tags c4 containers architecture -->
<!-- ai:audience developers architects -->

# Container Diagram

Este diagrama (Nível 2) expande as fronteiras internas da API NestJS, detalhando os módulos principais de negócio e infraestrutura.

```mermaid
C4Container
  title Container Diagram - NestJS API

  Person(client, "Client Application", "Consome os endpoints REST")

  System_Boundary(backend, "NestJS API System") {
    Container(authModule, "Auth Module", "NestJS Module", "Gerencia a autenticação, geração de JWT (Access/Refresh) e Blacklist")
    Container(usersModule, "Users Module", "NestJS Module", "Gerencia o ciclo de vida e o perfil dos usuários")
    Container(rbacModule, "RBAC Modules", "NestJS Modules", "Gerencia Perfis (Roles) e Permissões")
    Container(healthModule, "Health Module", "NestJS Module", "Expõe liveness e a checagem das integrações (Terminus)")
    Container(coreModule, "Core Module", "NestJS Module", "Provedor global de Interceptors, Filters, Log (Pino) e OpenTelemetry")
    Container(prisma, "Prisma ORM", "TypeScript", "Camada de acesso a dados abstraída")
  }

  ContainerDb(postgres, "PostgreSQL Database", "PostgreSQL", "Armazena Users, Roles, Permissions, Sessions, Refresh Tokens e JWT Blacklist")
  ContainerDb(redis, "Redis Cache", "Redis", "Mantém cache de alta velocidade")
  System_Ext(gcp, "Google Cloud Platform", "BigQuery, Pub/Sub e Cloud Storage (opcionais)")
  Person_Ext(monitoring, "Monitoramento Externo", "Consulta a saúde das integrações com x-api-key")
  Container_Ext(otel, "OTel Collector", "OpenTelemetry", "Backend de observabilidade e métricas")

  Rel(client, authModule, "Autentica via", "JSON/HTTPS")
  Rel(client, usersModule, "Gerencia usuários via", "JSON/HTTPS")
  Rel(client, rbacModule, "Gerencia acessos via", "JSON/HTTPS")

  Rel(authModule, prisma, "Usa para acesso relacional e JWT Blacklist")
  Rel(coreModule, redis, "Lê/Grava cache de respostas", "TCP")
  Rel(usersModule, prisma, "Usa para acesso relacional")
  Rel(rbacModule, prisma, "Usa para acesso relacional")

  Rel(monitoring, healthModule, "Verifica saúde via", "JSON/HTTPS")
  Rel(healthModule, prisma, "Verifica conexão")
  Rel(healthModule, redis, "Envia PING", "TCP")
  Rel(healthModule, gcp, "Verifica conectividade", "HTTPS/gRPC")

  Rel(prisma, postgres, "Lê/Grava no banco", "TCP")
  Rel(coreModule, otel, "Exporta traces/metrics", "OTLP/HTTP")
```

<!-- ai:doc-end id="c4.containers" -->
