---
type: Pitfall
title: 'pnpm file: Kopyası Yeniden add ile Tazelenmez'
description: 'Aynı file: spec ile tekrar add, lockfile değişmediği için kopyayı yenilemez;
  kaynak düzeltilmiş görünürken profil eski kodu çalıştırır. Teşhis diff -rq, çare
  remove + add.'
tags:
- install
generated:
  by: human:berber
  at: '2026-09-10T12:08:29+00:00'
stale_after: '2027-09-10'
sources:
- resource: 'pnpm 11.22 file: protocol'
- resource: scripts/reinstall.sh@3110a00
---

`dsh plugin --profile web add file:/yol/eklenti` paketi profil `node_modules`'ına **kopyalar**.
Kaynak dizini düzenleyip aynı komutu tekrar çalıştırmak kopyayı tazelemez: lockfile'daki
`file:` spec değişmediği için pnpm bağımlılığı "zaten kurulu" sayar ve `Done` der. Diskte
kaynak yeni, profildeki kopya eski; `dsh web` eskiyi yükler.

Belirti, düzeltilen bir hatanın "hâlâ orada" görünmesidir. Doğrulaması tek satır:

```
diff -rq plugin/src ~/.dsh/profiles/web/node_modules/dsh-bridge/src
```

Çıktı boşsa kopya günceldir; bir satır bile fark varsa çalışan kod kaynağın kodu değildir.

Çare, her düzenlemede önce kaldırıp sonra eklemek —
[PID doğrulamalı reinstall](/mechanisms/reinstall-with-pid-check.md "<remedies") tam bunu yapar.
Aynı gün bu belirtiyle karışan ikinci bir sebep daha vardı:
[port yarışını kaybeden süreç](/pitfalls/lost-port-race-keeps-stale-process.md "sibling-of")
kopya güncel olsa bile eski süreci ayakta bırakıyordu. İkisi de "kaynak ≠ çalışan kod"
belirtisi verir; `diff` ilkini, PID karşılaştırması ikincisini ayırır.
