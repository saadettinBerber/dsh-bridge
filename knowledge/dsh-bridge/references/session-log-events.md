---
type: Reference
title: Oturum Günlüğü Olayları
description: Köprünün okuduğu user/message, turn/end, assistant/message, tool/call,
  tool/result olaylarının veri şekilleri; tool-result metninin iç içe olduğu ve plugin
  kaynaklı user mesajları.
tags:
- version
generated:
  by: agent:claude
  at: '2026-09-13T20:42:26+00:00'
stale_after: '2027-09-10'
sources:
- resource: '@deepseek-ai/dsh-session@0.1.1-rc.2 lib/types/types.d.ts'
- resource: ~/.dsh/sessions/*/session.jsonl.zstd (2026-09-10 örneği)
- resource: '@deepseek-ai/dsh-session@0.1.5-rc.2 lib/types/types.d.ts, lib/index.js snapshotEvents/seq'
---

Oturum günlüğü `~/.dsh/sessions/<proje-anahtarı>/session-<uuid>/session.jsonl.zstd`
dosyasında, ilk satır başlık, sonrası `{type, seq, time, data}` olaylarıdır. Canlı oturumda
aynı olaylar `ctx.sessions.get(id).snapshotEvents(fromSeq?)` ile okunur (0.1.5'te `events`
alanı yok; log dizini seq'e eşittir, `seq` getter'ı log uzunluğudur) ve
`ctx.on('session/event', (session, event) => ..., { global: true })` ile anlık gelir.
0.1.5-rc.1 tiplerinde tablodaki türler ve alanlar aynen duruyor; `source.rpcId` artık prompt'un
`requestId`'sidir. Köprünün dayandığı türler:

| Olay | `data` | Kullanım |
|---|---|---|
| `user/message` | `{id, role, content[], source:{kind, rpcId?, plugin?}}` | `source.kind==='user'` gerçek kullanıcı; `'plugin'` (ör. `dsh-system-prompt`) bağlam enjeksiyonu — dökümde `context` olarak ayrılır |
| `turn/start` / `turn/end` | `{turn}` / `{turn, reason:{kind}}` | bitiş sinyali; `kind ∈ completed, aborted, blocked, error, max-tokens, interrupted` |
| `assistant/message` | `{turn, step, message:{content[]}}` | son boş olmayan metin = cevap |
| `tool/call` | `{turn, step, callId, name, arguments}` | araç sayımı |
| `tool/result` | `{message:{content:[{type:'tool-result', content:[{type:'text',text}]}]}}` | metin **iç içe**; düz `text` filtresi boş döner |
| `agent/inbox/spliced` | `{inserted:[UserMessage]}` | kuyruğa giriş; `user/message` daha sonra, tura alınınca yazılır |

`turn/*`, `tool/*` gibi türler Cordis olayı değil, **günlük olay türleridir**; `ctx.on`
ile doğrudan dinlenmez, `session/event` altında `event.type` ile ayrılır.
Bu olaylar [rpcId ile tur eşleştirmenin](/mechanisms/rpcid-turn-correlation.md "<depends-on")
girdisidir.
