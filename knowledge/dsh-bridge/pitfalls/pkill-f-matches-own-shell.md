---
type: Pitfall
title: pkill -f Deseni Kendi Kabuğunu da Öldürür
description: Tek satırlık komutta pkill -f, deseni taşıyan kabuğun kendisini vurur;
  komut 144 ile kesilir ve hedef süreç kalır. Süreçleri porttan bulunan PID ile durdur.
tags:
- ops
generated:
  by: human:berber
  at: '2026-09-10T12:08:30+00:00'
sources:
- resource: oturum notu 2026-09-10
---

Çalışan `dsh web`'i durdurmak için tek satırda şu yazıldı:

```
pkill -TERM -f "node .*bin/dsh web"
```

`pkill -f` deseni **tüm komut satırlarında** arar; deseni içeren bash kabuğunun kendisi de
eşleşir. Komut kendi kabuğunu öldürdü, çıkış kodu 144 (128 + sinyal) döndü, satırın geri
kalanı hiç çalışmadı, hedef süreç ise ayakta kaldı.

Kural: ajan ya da betik bağlamında süreç durdururken deseni değil **PID'yi** kullan. PID'yi
dinlenen porttan almak en güvenlisi (`ss -ltnp | grep ':3080 '`), çünkü öldürülmesi gereken
şey "port sahibi"dir, "adı dsh olan bir şey" değil. Betik içindeki `pgrep -f` görece
güvenlidir (betiğin kendi komut satırı `bash reinstall.sh`'tir) ama yine de gereksiz.
[PID doğrulamalı reinstall](/mechanisms/reinstall-with-pid-check.md "<remedies") bu yüzden
yalnız port sahibini hedefler.
