---
id: docs.flow.update-user-use-case
title: Update User Use Case Flow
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
  - update
related: []
---

<!-- ai:doc id="docs.flow.update-user-use-case" category="flow" kind="documentation" status="active" -->
<!-- ai:tags flow mermaid use-case users update -->
<!-- ai:audience developers ai-agents -->

# Fluxo: Update User Use Case

Este arquivo documenta o fluxo executado durante a atualização de um usuário (User).

```mermaid
flowchart TD
    Start([Início: UpdateUserUseCase.execute]) --> LogInfo[Gera log de info]
    LogInfo --> CheckID{Busca usuário no BD por ID}
    
    CheckID -- "Usuário não encontrado (null)" --> Err1[Throw NotFoundError]
    CheckID -- "Usuário encontrado" --> CheckEmailChange{"O e-mail do DTO, em minúsculas, difere do atual?"}
    
    CheckEmailChange -- "Sim" --> CheckEmailDB{"Novo e-mail já existe no BD? (inclui soft-deleted)"}
    CheckEmailDB -- "Sim" --> Err2[Throw ConflictError]
    CheckEmailDB -- "Não" --> CheckPassword
    
    CheckEmailChange -- "Não" --> CheckPassword{A senha foi enviada no DTO?}
    
    CheckPassword -- "Sim" --> HashPassword[Faz hash via PasswordHasher] --> UpdateDB
    CheckPassword -- "Não" --> UpdateDB[Atualiza entidade via UserRepository.update]
    
    UpdateDB --> CheckRevoke{"Senha trocada ou status diferente de ACTIVE?"}
    CheckRevoke -- "Sim" --> RevokeAll["EventPublisher.publish users.user.credentials-changed: o UserCredentialsChangedListener do Auth chama LogoutAllUseCase (blacklist dos currentJtis e sids, revoga RefreshTokens e Sessions); erro aqui falha a requisição"]
    RevokeAll --> End
    CheckRevoke -- "Não" --> End(["Fim: Retorna entidade User"])
```

<!-- ai:doc-end id="docs.flow.update-user-use-case" -->
