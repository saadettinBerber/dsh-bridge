---
type: Mechanism
title: rpcId ile Tur Eşleştirme ve turn/end Bekleme
description: Gönderilen prompt, user/message.source.rpcId ile günlükte bulunur, sonraki
  turn/end beklenir; whenIdle yerine bu iki fazlı, günlükten yeniden sorgulanabilir
  bekleme kullanılır.
tags:
- bridge
generated:
  by: agent:claude
  at: '2026-09-13T20:42:26+00:00'
stale_after: '2027-09-10'
sources:
- resource: plugin/src/turn-waiter.js@3110a00
- resource: plugin/src/transcript.js@3110a00
- resource: '@deepseek-ai/dsh-headless@0.1.1-rc.2 run()'
- resource: '@deepseek-ai/dsh-api-session-controller@0.1.5-rc.2 lib/index.js prompt (source.rpcId = requestId)'
---

"Görev gönder, cevabı bekle" için doğru sinyal `agent.whenIdle()` değildir: o **bütün
ajanın** sessizleşmesini bekler, "benim mesajım bitti" demez; kuyruğa giren başka iş varsa
yanlış turu bekletir. DSH'nin kendi headless ve ACP kodu da bu yüzden mesajı günlükten
eşleştirir.

Köprünün eşleştirmesi iki fazlıdır ve her faz **canlı oturum günlüğünden yeniden
sorgulanır** (bu yüzden zaman aşımına düşen bir bekleme aynı `rpcId` ile kaldığı yerden
sürebilir):

1. `sessionController.prompt({requestId, …})` kabul edilir → `{accepted:true}`; mesaj id'si dönmez.
   DSH `requestId`'yi kullanıcı mesajının `source.rpcId` alanına yazar; köprü onu `rpcId` adıyla döndürür.
2. Faz 1 — `user/message` olayı, `data.source.rpcId === rpcId`. Bu olay mesaj bir tura
   **alındığında** yazılır; koşan bir turun arkasında kuyruktaysa bekler (`status: queued`).
3. Faz 2 — o seq'ten sonraki ilk `turn/end`. Ardından `ctx.sessions.flush()` ve pencere
   özeti: son boş olmayan `assistant/message` metni, `turn/end.reason.kind`
   (`completed | error | aborted | max-tokens | blocked | interrupted`), araç çağrısı sayıları.

Bekleme `ctx.on('session/event', …, { global: true })` ile olay güdümlüdür (olaylar Agent
scope'undan yayılır, controller'ın kendi `follow`'u da global dinler). Probe her olayda
`session.snapshotEvents()` üzerinde çalışır (0.1.5'te `session.events` yok), süre dolunca
`undefined` döner ve dinleyici kaldırılır. Olay adları ve veri şekilleri
[oturum günlüğü olaylarında](/references/session-log-events.md "depends-on"); `rpcId`'nin
kaynağı [süreç içi sessionController çağrıları](/mechanisms/in-process-session-controller-calls.md "depends-on").
Uzun turlar için üstteki katman [parçalı long-poll](/mechanisms/chunked-long-poll.md "<depends-on").
