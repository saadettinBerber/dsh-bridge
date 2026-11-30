---
type: Reference
title: Uçtan Uca Doğrulama Kaydı (2026-09-10)
description: 'İlk gerçek kullanım ölçümü: skill üzerinden oturum açma, README özeti
  ve aynı oturumda takip sorusu; bağlam korunması, bitiş sinyali ve workspace terfisi
  doğrulandı, port listesine version-check.js eklendi.'
tags:
- measurement
generated:
  by: human:berber
  at: '2026-09-10T12:25:50+00:00'
stale_after: '2027-03-10'
sources:
- resource: dshctl oturumu session-8adb65b1-1bfe-4ca4-be69-7afe0e7dc7d3 (2026-09-10)
- resource: skill/dsh-bridge/SKILL.md@d84b45c
---

Köprünün ilk gerçek kullanımı: kullanıcı tarayıcıda `dsh web`'i açıkken Claude Code
skill'i üzerinden bir oturum açtırdı, README'yi özetletti ve aynı oturumda takip sorusu
sordurdu. Kayıt, iddiaların ölçümüdür; aşağıdaki mekanizmaların her biri bu koşuda çalıştı.

| Adım | Komut | Sonuç |
|---|---|---|
| Oturum | `dshctl new --cwd ~/Desktop/2-ai-araclari/dsh-bridge` | `session-8adb65b1-…`, `workspaceId` dolu, kenar çubuğunda dsh-bridge altında göründü |
| Tur 1 | `dshctl send <id> "README.md'yi oku ve 8 maddede özetle"` (arka plan) | `completed`, `read×1`, seq 7..1294, çıkış 0 |
| Tur 2 | `dshctl send <id> "0.1.2 portunda hangi dosyalar değişir?"` | `completed`, araç yok, seq 1299..2736, çıkış 0; ajan tur 1'deki README bilgisini kullandı |

Ölçülen davranışlar:

- **Bağlam korunuyor.** Tur 2 dosya okumadan cevapladı; "README dışına çıkma" talimatına
  uyduğunu kendisi söyledi. Aynı oturuma ardışık `send` çağrılarının tek konuşma
  oluşturduğu doğrulandı — [rpcId eşleştirme](/mechanisms/rpcid-turn-correlation.md "<measured-by")
  iki turda da doğru turu bekledi.
- **Bitiş sinyali çalışıyor.** `send` arka planda koştu, tur bitince komut döndü ve Claude
  Code uyandı; ara yoklama yapılmadı — [parçalı long-poll](/mechanisms/chunked-long-poll.md "<measured-by").
- **Workspace terfisi çalışıyor.** `cwd` ile açılan oturum canonical workspace'e bağlandı —
  süreç içi apiProxy çağrıları (0.1.1-rc.2; 0.2.0'da yerini [süreç içi sessionController çağrıları](/mechanisms/in-process-session-controller-calls.md) aldı).
- **Özet doğru.** Ajanın 8 maddesi README ile karşılaştırıldı, uydurma yok.

Ajanın tur 2 cevabı, README'nin sürüme duyarlı dosya listesine (`handlers.js`,
`turn-waiter.js`, `transcript.js`, `index.js`) kendiliğinden `version-check.js`'i ekledi;
bu doğru bir çıkarımdır ve [sürüm pinine](/references/dsh-version-pin.md "extends") işlenmelidir.
Bir düzeltme: ajan `turn-waiter.js` için olay adlarının "değişebileceğini" söyledi; kaynak
incelemesine göre 0.1.2'de `user/message` ve `turn/end` korunuyor, asıl doğrulanacak şey
`rpcId`'nin yeni session-controller yolunda hâlâ `source`'a yazılıp yazılmadığı.

Ölçüm dsh 0.1.1-rc.2 ve DeepSeek Flash v4 ile yapıldı; sürüm değişince tekrar koşulmalı.
