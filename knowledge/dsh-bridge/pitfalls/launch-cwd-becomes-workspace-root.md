---
type: Pitfall
title: dsh web'in Başlatıldığı Dizin Varsayılan Workspace Kökü Olur
description: Yeniden başlatma betiği proje dizininden koşulunca yeni sunucu o dizini
  varsayılan workspace yaptı; belirti sessiz, teşhis /proc/<pid>/cwd, çare sunucuyu
  $HOME'dan başlatmak.
tags:
- ops
generated:
  by: human:berber
  at: '2026-09-10T12:08:30+00:00'
stale_after: '2027-09-10'
sources:
- resource: '@deepseek-ai/dsh@0.1.1-rc.2 apps/cli README'
- resource: scripts/reinstall.sh@3110a00
---

`dsh web`'in çağrıldığı dizin **varsayılan workspace kökü** olur; `dsh --help` bunu
"The invoking directory is the default workspace root" diye söyler. Yeniden başlatma betiği
proje dizininden koşulunca yeni süreç `cwd=~/dsh-bridge` ile ayağa kalktı;
`/proc/<pid>/cwd` bunu gösterdi. Bundan sonra `cwd` verilmeden açılan her oturum o
projeye bağlanacaktı.

Belirti sessizdir: sunucu çalışır, UI açılır, sadece "New Session" beklenmedik bir
workspace'e düşer. Kontrolü ucuz: `readlink /proc/$(pid)/cwd`.

Çare, sunucuyu her zaman kullanıcının normal başlattığı yerden başlatmak;
[PID doğrulamalı reinstall](/mechanisms/reinstall-with-pid-check.md "<remedies") `cd "$HOME"`
ile başlatır ve çıktısında cwd'yi basar.
