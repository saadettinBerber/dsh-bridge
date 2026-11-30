---
type: Mechanism
title: Süreç İçi sessionController Çağrıları
description: 0.1.5'te tarayıcının Typert Remote ile konuştuğu ctx.sessionController aynı
  süreçteki eklentiden doğrudan çağrılır; değer çıplak döner, hata RemoteError fırlar ve
  sürüme bağlı her çağrı tek adaptör dosyasında durur.
tags:
- bridge
generated:
  by: agent:claude
  at: '2026-09-13T20:37:39+00:00'
stale_after: '2027-03-13'
sources:
- resource: plugin/src/dsh-api.js
- resource: plugin/src/errors.js
- resource: '@deepseek-ai/dsh-api-session-controller@0.1.5-rc.2 README.md'
- resource: '~/Desktop/2-ai-araclari/dsh-basic-flow plugin/src/host/session-driver.ts (aynı yol, dsh 0.1.5-rc.1)'
---

`dsh web`'de oturum iş mantığı `@deepseek-ai/dsh-api-session-controller` paketinin
`ctx.sessionController` servisindedir. Servis bir `TypertRemoteService`'tir: tarayıcı üretilmiş
client ile `session/*` namespace'ini Gateway üzerinden çağırır. Aynı süreçteki eklenti servisi
`inject` ile alır ve metodu doğrudan çağırır:

```js
const requestId = `bridge-${randomUUID()}`
await ctx.sessionController.prompt({ requestId, sessionId, mode: 'queue', content: [{ type: 'text', text }] }, signal)
```

Kazanç 0.1.1'deki `ctx.apiProxy` ile aynıdır: preset mount, model seçimi, soğuk oturumu
sürdürme ve prompt kabulü UI ile birebir aynı koddan geçer, köprü yalnız beklemeyi ekler.
Değişenler:

- Zarf yok. `result.ok` yerine `try/catch`; hata yapısal `isDSHRemoteError` işaretiyle tanınır
  ve kodu korunarak HTTP durumuna çevrilir.
- `rpcId` yerine istemcinin ürettiği `requestId`. DSH onu kullanıcı mesajının `source.rpcId`
  alanına yazdığı için [tur eşleştirme](/mechanisms/rpcid-turn-correlation.md "provides") değişmedi.
- `list`, `prompt`, `page`, `follow` bir `AbortSignal` alır; köprü 60 sn zaman aşımlı sinyal verir.
- `resume` metodu yok; `prompt` soğuk oturumu kendisi sürdürür.

Sürüme bağlı her çağrı `plugin/src/dsh-api.js` içindedir, handler'lar yalnız bu adaptörü görür;
bir sonraki DSH kırılmasında port bu dosyayla sınırlı kalır. Adaptör hiçbir DSH paketini import
etmez ([kaldırılan paket importu](/pitfalls/removed-package-import-fails-plugin-tree.md "remedies")).
`cwd` verilen oturum önce `workspaceController.create` ile workspace'e terfi ettirilir, çünkü
`create` yalnız `workspaceId` ile bağlar; yoksa kenar çubuğunda "Ungrouped" altına düşer.
Geçmiş [follow açılış karesinden](/mechanisms/follow-snapshot-history-read.md "provides") okunur.
Metot listesi [sözleşme referansında](/references/session-controller-contract.md "depends-on").
