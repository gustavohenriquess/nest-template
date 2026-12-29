---
id: docs.flow.get-role-use-case
title: Get Role Use Case Flow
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
  - roles
  - get
related: []
---

<!-- ai:doc id="docs.flow.get-role-use-case" category="flow" kind="documentation" status="active" -->
<!-- ai:tags flow mermaid use-case roles get -->
<!-- ai:audience developers ai-agents -->

# Fluxo: Get Role Use Case

Este arquivo documenta o fluxo executado durante a busca de um único perfil (Role) pelo ID.

```mermaid
flowchart TD
    Start([Início: GetRoleUseCase.execute]) --> CheckID{Busca perfil no BD por ID}
    
    CheckID -- "Perfil não encontrado (null)" --> Err1[Throw NotFoundError]
    CheckID -- "Perfil encontrado" --> MapResponse[Mapeia para entidade Role]
    
    MapResponse --> End(["Fim: Retorna entidade Role"])
```

<!-- ai:doc-end id="docs.flow.get-role-use-case" -->
