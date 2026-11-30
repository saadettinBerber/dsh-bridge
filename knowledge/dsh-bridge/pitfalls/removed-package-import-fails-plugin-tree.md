---
type: Pitfall
title: Kaldırılan DSH Paketini Import Eden Eklenti dsh web'i Açılmaz Yapar
description: dsh 0.1.5-rc.1'e yükseltince köprünün statik @deepseek-ai/dsh-host-apiproxy importu
  çözülemedi; loader tüm eklenti ağacını düşürdü ve dsh web başlamadı. Çare statik API importu
  yok, yalnız webServer inject ve health-only sürüm kapısı.
tags:
- crash
- version
generated:
  by: agent:claude
  at: '2026-09-13T20:37:39+00:00'
sources:
- resource: ~/.dsh/web.log (2026-09-13, "plugin tree failed to load")
- resource: plugin/src/rpc.js@a2d22c7 (0.2.0'da silindi)
- resource: plugin/index.js
- resource: cli/src/client.js
---

Belirti, dsh 0.1.5-rc.1 ile ilk açılışta `~/.dsh/web.log`:

```
Error: dsh: plugin tree failed to load: failed to apply loader entry include (cordis:include):
failed to import loader entry dsh-bridge (dsh-bridge): Cannot find package
'@deepseek-ai/dsh-host-apiproxy' imported from ~/.dsh/profiles/web/node_modules/dsh-bridge/src/rpc.js
```

`rpc.js` `RpcId` markalayıcısını `@deepseek-ai/dsh-host-apiproxy`'den import ediyordu. Paket
0.1.2-alpha'da kaldırıldı; `~/.dsh/profiles/node_modules/@deepseek-ai/dsh-host-apiproxy` eski
kurulumdan kalan **kırık bir symlink** olarak duruyor. ES modül importu çözülemeyince
cordis-plugin-loader tek girdiyi değil `include` ağacını başarısız sayar ve dsh web o açılışta hiç
ayağa kalkmaz. Eksik bir `inject` servisi ise yalnız o eklentiyi bekletir. Fark, importun yükleme
anında, inject'in çalışma anında olmasıdır.

Sonrası yanıltıcıdır. 2026-09-13'te web profilinin bundle listesinde `dsh-bridge` artık yoktu,
dsh web açıktı, `/bridge/health` JSON olmayan HTTP 405 döndü ve eski CLI yalnız
`Unexpected end of JSON input` bastı.

Çare (eklenti 0.2.0):

- Hiçbir DSH API paketi statik import edilmez; yalnız config şeması için `@deepseek-ai/schemastery`
  kalır. Markalı kimlikler (`requestId`, `sessionId`) çalışma anında düz string'dir.
- `inject` yalnız `['webServer']`. Oturum servisleri `ctx.inject(SESSION_SERVICES, …)` ile beklenir;
  gelmezse ya da sürüm tutmazsa yalnız health cevap verir ([sürüm pini](/references/dsh-version-pin.md "described-in")).
- `dshctl` JSON olmayan cevapta eklentinin bağlı olmadığını söyler, profil `package.json`'ına ve
  `web.log`'a yönlendirir.

Aynı süreçte çalışmanın öteki çöküş yolu [stream callback throw'udur](/pitfalls/stream-callback-throw-crashes-host.md).
