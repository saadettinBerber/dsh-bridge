---
type: Pitfall
title: Portu Alamayan Yeni Süreç Sessizce Ölür, Eski Kod Çalışmaya Devam Eder
description: Eski dsh web durdurulamazsa yenisi EADDRINUSE ile sessizce çıkar; port
  dinlendiği için restart başarılı sanılır ve eski eklenti kopyası çalışır. Ölçüt
  PID değişimi, port değil.
tags:
- ops
generated:
  by: human:berber
  at: '2026-09-10T12:08:29+00:00'
stale_after: '2027-09-10'
sources:
- resource: ~/.dsh/web.log 2026-09-10
- resource: scripts/reinstall.sh@3110a00
---

Yeniden başlatma betiği eski `dsh web` sürecini durduramazsa, yeni başlatılan süreç
`:3080`'i alamaz ve **sessizce** çıkar. Log'a düşen tek iz, `dsh web:` satırının altında
kalan bir yığın:

```
code: 'EADDRINUSE', syscall: 'listen'
```

Port hâlâ dinlendiği için "sunucu ayakta" görünür; ayakta olan **eski** süreçtir ve eski
eklenti kopyasını çalıştırmaya devam eder. Bu oturumda iki yeniden başlatma bu şekilde
kayboldu; o sırada yapılan düzeltmeler "çalışmıyor" sanıldı.

Tetikleyen hata betiğin PID yakalama satırıydı: `awk '$4 ~ ":3080 "'` deseni, alanın sonunda
boşluk olmadığı için hiçbir satırla eşleşmiyordu; betik "durduracak süreç yok" deyip
doğrudan başlatmaya geçiyordu.

Ders: yeniden başlatmanın başarısı "port dinleniyor" ile değil **"dinleyen PID değişti"**
ile ölçülür. [PID doğrulamalı reinstall](/mechanisms/reinstall-with-pid-check.md "<remedies")
hem eski PID'yi `ss -ltnp`'den alıp bekler hem de yeni PID'nin farklı olduğunu basar.
Aynı belirtiyi veren kardeş tuzak: [pnpm kopyayı tazelemiyor](/pitfalls/pnpm-file-copy-not-refreshed.md "sibling-of").
