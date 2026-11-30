---
type: Mechanism
title: Loopback Köprü Rotası (/bridge)
description: Eklenti dsh web sürecinde /api dışına kendi prefix rotasını kaydeder ve bearer
  token ile kimliklenir. Oturum handler'ları sürüm ve servisler doğrulanınca rotaya takılır,
  o zamana kadar yalnız health cevap verir.
tags:
- bridge
generated:
  by: agent:claude
  at: '2026-09-13T20:42:26+00:00'
stale_after: '2027-09-10'
sources:
- resource: plugin/index.js
- resource: plugin/src/route.js
- resource: plugin/src/token.js
---

Köprü, `dsh web` süreci içinde mount olan sıradan bir Cordis eklentisidir ve tek zorunlu
bağımlılığı `webServer`'dır (`inject: ['webServer']`). Açılışta `ctx.webServer.register()` ile
`kind: 'prefix', path: '/bridge'` rotası kaydeder; kayıt `ctx.effect()` içinde olduğu için eklenti
kaldırılınca rota da kalkar.

Rota iki aşamada dolar. Başta yalnız `health` vardır. Kurulu dsh [sürüm pinine](/references/dsh-version-pin.md "described-in")
uyuyorsa eklenti oturum servislerini bekler:

```js
ctx.inject(SESSION_SERVICES, (services) => {
  services.effect(() => bridge.attach(createHandlers(services, config)), 'dsh-bridge: session routes')
})
```

Servislerin hepsi gelince handler tablosu rotaya takılır; biri giderse effect sökülür ve tablo
boşalır. Tablo boşken oturum rotaları `503 not-ready`, `health` ise `ready:false` döner. Böylece
sözleşmesi değişmiş bir dsh'de `dshctl health` nedeni yine gösterir ve eklenti import aşamasında
düşmez ([kaldırılan paket importu](/pitfalls/removed-package-import-fails-plugin-tree.md "remedies")).

Rota `/api`'nin **dışındadır**, dolayısıyla tarayıcı çerez çiti uygulanmaz
([/api çerez ister](/pitfalls/api-route-requires-browser-cookie.md "remedies")). Kimlik
doğrulama eklentinin kendi bearer token'ıdır: ilk açılışta `~/.dsh/bridge.token` (0600,
32 bayt hex) üretilir, her istek `authorization: Bearer <token>` taşır, karşılaştırma
`timingSafeEqual` ile yapılır. Sunucu 127.0.0.1'e bağlı olduğu için token yerel kullanıcılar
arası bir çittir, ağ çiti değildir.

Handler'lar [süreç içi sessionController çağrılarına](/mechanisms/in-process-session-controller-calls.md "depends-on")
devreder; rota yalnız JSON gövdeyi okur, hataları `BridgeError` → HTTP koduna çevirir.
Aynı process'te olmanın bedeli [stream callback throw'unun host'u çökertmesidir](/pitfalls/stream-callback-throw-crashes-host.md "produces");
bu yüzden `serve()` içinde URL ayrıştırması ve handler seçimi dahil her şey tek `try/catch` altındadır.
