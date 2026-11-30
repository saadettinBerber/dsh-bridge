---
type: Mechanism
title: Geçmişi follow Açılış Karesinden Okuma
description: 0.1.5 page() çağıranın elinde tam bir log imleci ister; follow() ilk karesi en yeni
  pencereyi, hasMore'u ve başlığı tek çağrıda verir. Köprü ilk kareyi alıp akışı kapatır, ajan
  etkinleşmez.
tags:
- bridge
generated:
  by: agent:claude
  at: '2026-09-13T20:37:39+00:00'
stale_after: '2027-03-13'
sources:
- resource: plugin/src/dsh-api.js openingSnapshot
- resource: '@deepseek-ai/dsh-api-session-controller@0.1.5-rc.2 lib/index.js page, follow, validatePageRequest'
---

0.1.1'de `sessions.history({sessionId, maxMessages})` son mesajları doğrudan dönerdi. 0.1.5'teki
karşılığı `page({address, throughSeq, beforeSeq?, maxMessages?})`, ama `throughSeq` zorunludur ve
logun son seq'ini aşarsa `gateway/bad-request` ("past cursor") döner. Tarayıcı bu imleci `follow`
açılış karesinden alır; köprü aynı kareyi doğrudan okur:

```js
for await (const frame of controller.follow({ address: { kind: 'session', sessionId }, maxMessages }, abort.signal)) {
  if (frame.type === 'snapshot') return { records: frame.records, hasMore: frame.hasMore, title: frame.projections.values.title ?? null }
}
```

Açılış karesi kaynak çözülür çözülmez üretilir: `{cursor, header, records:[{type:'event', event}],
hasMore, projections}`, `maxMessages` varsayılanı 50. Döngüden `return` üreticinin `finally`'sini
çalıştırıp dinleyicileri söker, ardından köprü sinyali iptal eder. Paket README'sine göre follow ve
page ajanı etkinleştirmez. Kayıtlar `{event}` taşıdığı için döküm kodu (`toTranscript`) değişmedi.

Daha eski geçmiş gerekirse karedeki `cursor` `throughSeq`, en eski kaydın seq'i `beforeSeq`
olarak `page`'e verilir. Metotlar [sözleşme referansında](/references/session-controller-contract.md "depends-on").
