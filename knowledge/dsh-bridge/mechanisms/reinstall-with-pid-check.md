---
type: Mechanism
title: PID Doğrulamalı Reinstall Betiği
description: remove+add ile kopyayı tazeler, dsh web'i köprünün health pid'iyle durdurur,
  başlatılış kaydından aynı dizin ve portla başlatır ve yeni pid'in cevap verdiğini kanıtlar;
  dört ops tuzağının ortak çaresi.
tags:
- ops
generated:
  by: agent:claude
  at: '2026-11-30T08:30:00+00:00'
sources:
- resource: scripts/reinstall.sh@3110a00 (ilk sürüm)
- resource: scripts/reinstall.mjs, cli/src/server.js (2026-11-30, işletim sisteminden bağımsız)
---

`scripts/reinstall.mjs` düzenle→kur→yeniden başlat
döngüsünün tek kapısıdır ve o gün öğrenilen dört tuzağın her birine karşı bir adım taşır:

1. `dsh plugin --profile web remove dsh-bridge` sonra `add file:...`; dsh, PATH'ten bulunan
   paketinin giriş betiğiyle `node <bin.js>` olarak çalıştırılır, Windows'taki `dsh.cmd` aracı
   devreye girmez — [kopya tazelenmiyor](/pitfalls/pnpm-file-copy-not-refreshed.md "remedies").
2. Çalışan sunucu [köprüden bulunur](/mechanisms/dshctl-server-port-owner.md "uses"): `health.pid`
   ve o pid'in başlatılış kaydı; kimliği doğrulanmayan port sahibi durdurulmaz —
   [pkill -f kendi kabuğunu vurur](/pitfalls/pkill-f-matches-own-shell.md "remedies").
3. Başlatma kayıttaki `cwd` ile yapılır; ilk başlatılış `$HOME`'dan olduğu sürece hep oradan
   döner — [başlatma dizini workspace kökü olur](/pitfalls/launch-cwd-becomes-workspace-root.md "remedies").
4. Başarı ölçütü yeni pid'in `health`'te cevap vermesidir; erken ölen süreç `web.log` yoluyla
   hata verir — [port yarışı kaybı](/pitfalls/lost-port-race-keeps-stale-process.md "remedies").

Geçiş bedeli: `health` pid vermeyen eski bir eklenti (0.6.0 öncesi) çalışıyorsa betik onu
durduramaz; dsh web bir kez elle durdurulur. Kurulum biçimi
[profile file: kurulumunu](/mechanisms/profile-file-install.md "extends") genişletir.
