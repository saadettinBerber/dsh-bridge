---
type: Pitfall
title: Claude Code Alt Ajanında 'Yalnız Kullanıcı Çağırır' Bayrağı Yok
description: Skill'lerdeki disable-model-invocation'ın alt ajan karşılığı yoktur;
  otomatik delegasyonu description belirler. Çare açıklamayı daraltmak; permissions.deny
  ise kullanıcının @ çağrısını da kapatır.
tags:
- claude-code
generated:
  by: human:berber
  at: '2026-09-10T12:58:51+00:00'
stale_after: '2027-03-10'
sources:
- resource: https://code.claude.com/docs/en/sub-agents.md (2026-09-10)
- resource: agent/dsh-coder.md@550b073
---

Skill'lerde `disable-model-invocation: true` "yalnız kullanıcı `/ad` ile çağırır" demektir.
Alt ajan tanımlarında (`.claude/agents/*.md`) **bunun karşılığı yok**: desteklenen
frontmatter alanları `name, description, tools, disallowedTools, model, permissionMode,
maxTurns, skills, mcpServers, hooks, memory, background, effort, isolation, color`; otomatik
delegasyonu belirleyen tek şey `description`. Claude açıklamaya bakıp uygun gördüğünde ajanı
kendiliğinden çağırabilir.

İki çare var ve ikisi de tam değildir:

- **Açıklamayı daraltmak.** `description` başına "USER-INVOKED ONLY … do NOT auto-delegate"
  yazmak. Bağlayıcı bir kural değil, modele talimattır; pratikte işe yarar.
- **`permissions.deny: ["Agent(dsh-coder)"]`.** Kesin engeldir ama kullanıcının kendi
  `@agent-dsh-coder` çağrısını da kapatır; "askıya alma" için uygundur, "yalnız ben
  çağırayım" için değil.

Kaynak: Claude Code `sub-agents` dokümanı, 2026-09-10'da okundu; alan listesi sürümle
değişebilir. Operatör ajanın tasarımı [dsh-coder](/mechanisms/dsh-coder-operator-agent.md "<produces");
kapatma yollarının tamamı [kapatma yolları](/references/claude-code-switch-off-paths.md "sibling-of").
