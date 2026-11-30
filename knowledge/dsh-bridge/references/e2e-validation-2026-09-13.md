---
type: Reference
title: Uçtan Uca Doğrulama Kaydı (2026-09-13, dsh 0.1.5-rc.1)
description: '0.1.5-rc.1 portunun canlı ölçümü: reinstall, health ready, liste uçları,
  404 eşlemesi, workspace terfisi, araçlı tur, bağlam korunması, rpcId ile yeniden bekleme,
  döküm, durum ve iptal; ölçülmeyen yollar ayrıca listelendi.'
tags:
- measurement
generated:
  by: agent:claude
  at: '2026-09-13T20:45:40+00:00'
stale_after: '2027-03-13'
sources:
- resource: dshctl oturumu session-e8a60600-87af-4a97-bc30-24a8a91efe50 (2026-09-13)
- resource: ~/.dsh/web.log (pid 229414 açılışı)
- resource: plugin/src/dsh-api.js (eklenti 0.2.0)
---

Port sonrası ilk canlı koşu. `scripts/reinstall.sh` eklentiyi web profiline yeniden ekledi, eski
dsh web'i (pid 102365) durdurup `$HOME`'dan yenisini (pid 229414) başlattı. Log'da
`[dsh-basic-flow] mounted flow engine (dsh 0.1.5-rc.1)` ve `[dsh-bridge] mounted at /bridge
(dsh 0.1.5-rc.1)` göründü; aynı süreçteki basic-flow da ayağa kalktı.

| Adım | Komut | Sonuç |
|---|---|---|
| Sağlık | `dshctl health` | `ready:true`, `compatible:true`, `installed: 0.1.5-rc.1` |
| Liste | `dshctl sessions`, `workspaces`, `presets` | başlıklar `projections.values.title`'dan, workspace görünümü registry'den, roster `remoteExportList`'ten geldi; basic-flow'un `flow-*` preset'leri de listede |
| Hata eşleme | `dshctl read session-0000…` | `session/not-found` kodu korunarak 404, çıkış 1 |
| Oturum | `dshctl new --cwd ~/Desktop/2-ai-araclari/dsh-bridge` | `session-e8a60600-…`; `dsh-bridge` workspace'i 6 → 7 oturum, yeni id listede |
| Tur 1 | `dshctl send <id> "plugin/package.json dosyasını oku ve yalnızca dshTarget alanının değerini yaz."` | `completed`, `read×1`, seq 8..21, cevap `0.1.5-rc.1`, çıkış 0 |
| Tur 2 | aynı oturumda takip sorusu, `--timeout 1 --json` | tur 1 sn içinde bitti: `done`, seq 26..29, cevap `1.cr-5.1.0` (bağlam korundu) |
| Yeniden bekleme | `dshctl wait <id> --rpc bridge-b6fea959-…` | biten turu günlükten yeniden buldu, `done`, çıkış 0 |
| Döküm | `dshctl read <id> --max 20 --chars 200` | başlık, iki tur, araç çağrısı ve sonucu, `dsh-system-prompt` bağlam satırı |
| Durum, iptal | `dshctl status <id>`, `dshctl cancel <id>` | `idle seq=30 lastTurn=2`; boştaki canlı oturumda iptal `{accepted:true}` |

Kanıtlananlar:

- `sessionController.prompt`'a verilen `requestId` günlükte `user/message.source.rpcId` olarak
  bulundu ([tur eşleştirme](/mechanisms/rpcid-turn-correlation.md "<measured-by")).
- Tur 1 ilk yoklamada bitmemişti; sonuç ancak `session/event` dinleyicisiyle gelebilirdi, yani
  `{ global: true }` dinleyici Agent scope'undan yayılan olayları alıyor.
- Geçmiş, ajanı başlatmadan [follow açılış karesinden](/mechanisms/follow-snapshot-history-read.md "<measured-by")
  döküm ve başlıkla okundu.
- `cwd` ile açılan oturum `workspaceController.create` terfisiyle kenar çubuğundaki workspace'e bağlandı
  ([süreç içi sessionController çağrıları](/mechanisms/in-process-session-controller-calls.md "<measured-by")).

Ölçülmeyenler: koşan bir turun arkasında kuyruğa giren prompt (`queued`), gerçekten uzun bir turda
`exit 3` + `wait --rpc` zinciri, `--steer`, sürüm uyuşmazlığında health-only modu (yalnız birim
testte, `plugin/test/route.test.js`) ve alt ajan oturumları.
