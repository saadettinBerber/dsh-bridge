---
type: Pitfall
title: Stream Callback İçindeki throw dsh web'i Çökertir
description: Host sürecinde çalışan eklentide olay dinleyicisi içinden fırlayan hata
  promise'e değil sürece gider; bozuk bir JSON isteği tüm dsh web'i düşürdü. Gövde
  okuma ve session/event dinleyicisi try/catch altına alındı.
tags:
- crash
generated:
  by: human:berber
  at: '2026-09-10T12:08:29+00:00'
sources:
- resource: plugin/src/route.js@3110a00
- resource: plugin/src/turn-waiter.js@3110a00
- resource: '@deepseek-ai/cordis@4.0.1 emit()'
---

Köprünün ilk sürümünde istek gövdesi şöyle okunuyordu:

```js
request.on('end', () => resolve(parseJson(...)))   // parseJson throw ediyor
```

`parseJson` bozuk JSON'da `BridgeError` fırlatır. Fırlatma bir **olay dinleyicisinin
içinde** olduğu için ne `resolve`'a ne de dıştaki `try/catch`'e ulaşır: Node onu uncaught
exception sayar ve süreci kapatır. Süreç `dsh web`'in kendisidir — tek bir `curl -d '{bad'`
kullanıcının bütün oturumlarını taşıyan uygulamayı düşürdü.

Kural: host sürecinde yaşayan bir eklentide **hiçbir throw stream/event callback'inden
çıkmamalı**. Gövde okuma `for await (const chunk of request)` ile async fonksiyona
alındı; artık parse hatası fonksiyonun promise'ini reject eder ve rota `400` döner.

İkinci örnek aynı incelemede çıktı: `ctx.on('session/event', ...)` dinleyicisi. Cordis
`emit` dinleyicileri `try/catch`'siz çağırır; dinleyicide fırlayan hata DSH'nin kendi
oturum kodunun derinliğinden yukarı taşar. Dinleyici gövdesi `try/catch` ile sarıldı,
hata log'lanıp bekleme "zaman aşımı" olarak kapatılıyor. URL ayrıştırması da aynı
sebeple `serve()` içindeki `try` bloğuna alındı.

Bu tuzağın kökü [loopback köprü rotasının](/mechanisms/loopback-bridge-route.md "caused-by")
web süreciyle aynı process'te çalışması; ayrı süreçte çalışan bir CLI köprüsü olsaydı
hata yalnız isteği öldürürdü.
