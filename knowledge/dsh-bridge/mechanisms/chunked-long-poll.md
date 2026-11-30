---
type: Mechanism
title: Parçalı Long-Poll ve Çıkış Kodu Sözleşmesi
description: Sunucu tarafı bekleme 240 sn ile sınırlı; CLI toplam bütçesine kadar
  wait --rpc zincirler. Çıkış kodları 0 tamam, 2 anormal bitiş, 3 hâlâ koşuyor, 1
  hata.
tags:
- cli
generated:
  by: human:berber
  at: '2026-09-10T12:10:39+00:00'
stale_after: '2027-09-10'
sources:
- resource: cli/src/commands.js@3110a00
- resource: plugin/src/handlers.js@3110a00
---

Köprü HTTP long-poll ile bekler ama sunucuyu eklenti yönetmez: Node'un varsayılan
`requestTimeout`'u yaklaşık 300 sn'dir ve daha uzun açık kalan bir istek kesilir. Bu yüzden
tek bir bekleme `maxPollMs` (varsayılan 240 000 ms) ile sınırlıdır; süre dolunca sunucu
`{status: 'running' | 'queued', rpcId, afterSeq}` döner.

Toplam bütçe CLI'dadır: `dshctl send --timeout <sn>` (varsayılan 1800) kendi son tarihine
kadar `session/wait {rpcId}` çağrılarını zincirler; her çağrının süresi
`min(240 sn, kalan bütçe)`. Bütçe de biterse çıkış kodu **3** ve ekranda
`resume with: dshctl wait <id> --rpc <rpcId>` satırı. `wait` aynı `rpcId` ile başlar, çünkü
[eşleştirme günlükten yeniden sorgulanır](/mechanisms/rpcid-turn-correlation.md "depends-on").

Çıkış kodları sözleşmedir: `0` tur `completed`, `2` tur bitti ama neden anormal
(`error`, `aborted`, `max-tokens`, `blocked`), `3` hâlâ koşuyor, `1` CLI hatası. Claude Code
tarafında `send` arka planda çalıştırılır; komutun bitişi "DSH turu bitti" sinyalidir.
