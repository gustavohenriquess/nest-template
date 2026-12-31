---
id: harness.changes.adr-login-audit
title: Atualização do ADR 0007 - Inclusão de Auditoria de Login
kind: context
category: changes
status: active
audience:
  - developers
  - ai-agents
tags:
  - adr
  - auth
  - architecture
  - audit
  - postgres
  - solid
related: 
  - path: ../../../docs/adr/0007-auth-refresh-token-and-blacklist.md
    label: ADR 0007
    relation: modifies
---

<!-- ai:doc id="harness.changes.adr-login-audit" category="changes" kind="context" status="active" -->
<!-- ai:tags adr auth architecture audit postgres solid -->

# Atualização do ADR 0007: Auditoria de Login

## Objetivo da Mudança
A pedido do usuário, incorporar ao design de autenticação a funcionalidade de **Auditoria de Login** (Login Audit) no Postgres, mantendo os preceitos do SOLID.

## Arquivos Modificados/Criados
- Modificado: `docs/adr/0007-auth-refresh-token-and-blacklist.md`

## Racional Técnico
Uma vez que o Refresh Token e a Blacklist foram modelados no Postgres, armazenar o histórico de login no mesmo banco fecha o ciclo de segurança. Para não violar o isolamento e não impactar a performance do *endpoint* de login com inserções extras no banco, adotamos uma estratégia baseada em Eventos de Domínio e Inversão de Dependência:
1. O Use Case de login apenas dispara um evento (ex: `UserLoggedInEvent`).
2. Um *Listener* em infraestrutura assíncrona captura o evento.
3. Esse *Listener* salva a tentativa usando uma interface `ILoginAuditRepository`.
Isso habilita a construção futura de dashboards de dispositivos conectados, de forma a permitir ao usuário listar seus logins ativos e revogá-los pontualmente (o que alimentaria a tabela de Blacklist modelada anteriormente).

---
**Solicitado por:** gustavo._henrique@hotmail.com
