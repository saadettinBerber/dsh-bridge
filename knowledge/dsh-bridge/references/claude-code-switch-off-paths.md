---
type: Reference
title: Claude Code'da Skill ve Ajanı Durdurma / Kapatma Yolları
description: 'Alt ajan tek seferliktir, skill bağlamda kalır (/compact yeniden enjekte
  eder, yalnız /clear temizler); yeniden başlatmadan kapatma: disable-model-invocation,
  permissions.deny, symlink kaldırma.'
tags:
- claude-code
generated:
  by: human:berber
  at: '2026-09-10T12:58:51+00:00'
stale_after: '2027-03-10'
sources:
- resource: https://code.claude.com/docs/en/skills.md (2026-09-10)
- resource: https://code.claude.com/docs/en/sub-agents.md (2026-09-10)
- resource: README.md@550b073
---

Kullanıcının sorusu: "ajanı elle çağırdım, bu sohbette artık istemiyorum, nasıl geri
alırım?" Cevap katmanlara ayrılır (Claude Code dokümanı, 2026-09-10):

| Yapı | Ömrü | Durdurma / geri alma |
|---|---|---|
| Alt ajan (`@agent-dsh-coder`) | tek seferlik; görev bitince ana sohbete döner | koşarken Esc; arka plandaysa `/tasks`. Kalıcı durum yalnız `memory` alanı tanımlıysa (bizde yok) |
| `claude --agent dsh-coder` ile açılan oturum | oturum boyu sabit | oturum ortasında varsayılana dönüş yok; yeni oturum |
| Skill (`dsh-bridge`) | yüklendikten sonra bağlamda kalır | `/compact` yeniden enjekte eder, `/rewind` sökmez; tam temizlik `/clear`. Pratik yol: "bu skill'i burada kullanma" demek |

Yeniden başlatmadan, bir sonraki turda etkili kapatma yolları:

- `SKILL.md` frontmatter'ına `disable-model-invocation: true` — otomatik yükleme durur,
  `/dsh-bridge` çalışmaya devam eder.
- `~/.claude/settings.json` → `permissions.deny`: `Skill(dsh-bridge)`, `Agent(dsh-coder)`.
  Her turda yeniden okunur. Ajan kuralı `@` çağrısını da kapatır.
- Symlink'leri kaldırmak (`~/.claude/skills/dsh-bridge`, `~/.claude/agents/dsh-coder.md`);
  depo kopyaları durur, `ln -s` geri getirir.

Skill'e bu bilgi "Stopping" bölümü olarak, README'ye "Stopping or switching it off" olarak
işlendi. Ajanın kendisi: [dsh-coder](/mechanisms/dsh-coder-operator-agent.md "<described-in").
