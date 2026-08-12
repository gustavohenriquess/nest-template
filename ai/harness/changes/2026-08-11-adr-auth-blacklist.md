---
id: harness.changes.adr-auth-blacklist
title: Criação do ADR 0007 - Refresh Token e Blacklist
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
  - postgres
  - solid
related: 
  - path: ../../../docs/adr/0007-auth-refresh-token-and-blacklist.md
    label: ADR 0007
    relation: implements
---

<!-- ai:doc id="harness.changes.adr-auth-blacklist" category="changes" kind="context" status="active" -->
<!-- ai:tags adr auth architecture postgres solid -->

# Criação do ADR 0007: Refresh Token e Blacklist no Postgres

## Objetivo da Mudança
A pedido do usuário, documentar oficialmente a decisão de implementar *Refresh Tokens* e uma *Blacklist* de JWTs usando o Postgres como storage, e estruturar isso seguindo princípios SOLID (Inversão de Dependência) para permitir fácil troca futura para Redis.

## Arquivos Modificados/Criados
- Criado: `docs/adr/0007-auth-refresh-token-and-blacklist.md`

## Racional Técnico
O usuário concordou com a análise arquitetural de não usar Redis inicialmente e manter as tabelas de segurança no Postgres para aproveitar a consistência ACID, inspirando-se na estabilidade provada do MySQL/Postgres sob alta carga discutida no artigo da Shopify.
Para mitigar o risco de *vendor-lock-in* (ficar preso ao banco relacional caso as conexões não suportem as constantes requisições de validação no futuro), documentamos que a implementação deve obrigatoriamente abstrair o banco de dados. Serão criadas interfaces (`IBlacklistRepository`, `IRefreshTokenRepository`) na camada de Domínio/Application, que serão injetadas pelo módulo (Inversão de Controle). Dessa forma, plugar o Redis futuramente exigirá apenas uma nova classe que assine a interface, poupando retrabalho na lógica de negócios da autenticação.

---
**Solicitado por:** gustavo._henrique@hotmail.com
