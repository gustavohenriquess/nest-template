---
id: docs.flow.create-user-use-case
title: Create User Use Case Flow
kind: documentation
category: flow
status: active
audience:
  - developers
  - ai-agents
tags:
  - flow
  - mermaid
  - use-case
  - users
  - create
related: []
---

<!-- ai:doc id="docs.flow.create-user-use-case" category="flow" kind="documentation" status="active" -->
<!-- ai:tags flow mermaid use-case users create -->
<!-- ai:audience developers ai-agents -->

# Fluxo: Create User Use Case

Este arquivo documenta o fluxo executado durante a criação de um usuário (User).

```mermaid
flowchart TD
    Start([Início: CreateUserUseCase.execute]) --> CheckEmail{"UserRepository.existsByEmail com o e-mail em minúsculas (inclui soft-deleted)"}
    
    CheckEmail -- "E-mail já está em uso" --> Err1[Throw ConflictError]
    CheckEmail -- "E-mail não está em uso" --> HashPassword[Faz hash da senha via PasswordHasher]
    
    HashPassword --> CreateEntity["Instancia entidade User (status: PENDING)"]
    CreateEntity --> SaveDB[Salva no BD via UserRepository.create]
    SaveDB --> End(["Fim: Retorna entidade User"])
```

<!-- ai:doc-end id="docs.flow.create-user-use-case" -->
