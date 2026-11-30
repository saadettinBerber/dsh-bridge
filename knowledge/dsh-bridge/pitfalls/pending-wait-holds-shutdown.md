---
type: Pitfall
title: Bekleyen Long-Poll Zamanlayıcısı dsh web'in Kapanmasını Engeller
description: '/bridge/shutdown ile dsh kendini kapattı ama açık bir session/events beklemesinin
  setTimeout''u süreci 30 sn sonra hâlâ ayakta tutuyordu; appExit dispose sonrası process.exit
  çağırmaz. unref testleri iptal ettirdi; çare beklemeyi eklenti kapanınca biten bir ctx.effect yapmak.'
tags:
- dsh
- ops
- shutdown
generated:
  by: agent:claude
  at: '2026-11-30T08:30:00+00:00'
sources:
- resource: plugin/src/turn-waiter.js subscribeUntil, plugin/test/turn-waiter.test.js
- resource: '@deepseek-ai/dsh lib/profile-boot: createProcessShutdown (shutdown sets process.exitCode; only interrupt forces exit)'
---

Belirti: deneme ortamında 60 sn'lik bir `session/events` beklemesi açıkken `/bridge/shutdown`
çağrıldı. dsh uygulama ağacını kapattı, bağlantı koptu, ama süreç 30 sn sonra hâlâ yaşıyordu.

Sebep iki parçalı. dsh'ın `appExit` yolu (`shutdown.shutdown`) dispose bittikten sonra yalnız
`process.exitCode` atar, süreci zorla bitirmez; süreç olay döngüsü boşalınca çıkar. SIGTERM yolu
(`interrupt`) ise dispose sonrası `process.exit` çağırır, bu yüzden sorun ancak `appExit` ile
görüldü. Köprünün beklemesi `setTimeout` ile `waitMs` boyunca döngüyü açık tutuyordu.

İlk deneme `timer.unref()` idi: süreç kapandı ama birim testlerinin 22'si iptal oldu, çünkü sahte
çalışma ortamında döngüyü açık tutan tek şey o zamanlayıcıydı. Yani `unref` beklemenin anlamını
değiştiriyordu.

Çare: her bekleme bir Cordis etkisi olarak kaydedilir
(`ctx.effect(() => () => finish(undefined))`). Eklenti kapanınca etki çalışır, bekleme hemen
biter, zamanlayıcı temizlenir ve bekleyen istek kopmak yerine boş bir `200` alır. Bekleme kendi
bittiğinde etkiyi de bırakır. Sonuç: uzun bekleme açıkken bile kapanma ~200 ms.

Kural: host sürecinde süre tutan her şey eklentinin yaşam döngüsüne bağlanmalı; kapanma, bekleyen
işi bitirmeli, onu beklememeli. [Köprüden durdurma](/mechanisms/dshctl-server-port-owner.md "affects")
bu yüzden `/bridge/shutdown` kullanır.
