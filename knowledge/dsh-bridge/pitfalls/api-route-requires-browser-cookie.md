---
type: Pitfall
title: /api Yolu Yalnız Tarayıcı Çerezini Tanır, Bearer Yolu Yok
description: dsh web'in /api uçları HttpOnly oturum çerezi ister; header tabanlı kimlik
  yoktur ve prompt yanıtı beklemez. CLI için /api dışında kendi rotanı kaydet.
tags:
- auth
generated:
  by: human:berber
  at: '2026-09-10T12:08:30+00:00'
stale_after: '2027-09-10'
sources:
- resource: deepseek-harness@0.1.2-alpha.2 packages/client/connection/src/browser-auth.ts
- resource: '@deepseek-ai/dsh-client-connection@0.1.1-rc.2'
---

Tarayıcının kullandığı `/api/...` uçlarını harici bir CLI'dan çağırmak mekanik olarak
mümkün ama iki çitten geçmek gerekir. İlki Host/Origin güven çiti (loopback için sorun
değil). İkincisi **tarayıcı oturum çerezi**: `dsh web` süreç başına rastgele bir launch
token üretir, bunu açtığı URL'ye `?token=` olarak ekler, `GET /?token=...` çerezi basar ve
her `/api` isteği yalnız o `HttpOnly` çerezle kimliklenir. Header tabanlı (bearer) bir yol
**yoktur**; `--no-open` ile başlatılan sunucunun log'unda token satırı da görünmez.

Yani CLI'ın `/api`'yi kullanması için tarayıcı gibi davranıp çerez kavanozu tutması
gerekir. Bu kırılgandır ve `session/prompt` zaten yalnız `{accepted:true}` döner; bekleme
için ayrıca WebSocket `session/follow` akışını dinlemek gerekirdi.

Çare `/api`'nin dışına çıkmak: eklenti `ctx.webServer.register()` ile kendi prefix rotasını
kaydeder, çit uygulanmaz, kimlik doğrulama eklentinin kendi bearer token'ıdır —
[loopback köprü rotası](/mechanisms/loopback-bridge-route.md "<remedies").
Not: bu bulgu 0.1.2-alpha kaynağından okundu (`packages/client/connection/src/browser-auth.ts`);
0.1.1-rc.2'de mekanizma aynı davranıyor ama dosya düzeni farklı olabilir.
