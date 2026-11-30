---
type: Reference
title: 'dsh Sürüm Pini: 0.2.2-rc.1'
description: Köprünün doğrulandığı dsh sürümü; sürüm tutmazsa yalnız /bridge/health cevap
  verir. Portların nedeni ve sürüme duyarlı dosyalar.
tags:
- version
generated:
  by: agent:claude
  at: '2026-11-30T08:30:00+00:00'
stale_after: '2027-03-13'
sources:
- resource: plugin/src/version-check.js
- resource: plugin/index.js
- resource: plugin/src/route.js
---

| Bileşen | Sürüm |
|---|---|
| `@deepseek-ai/dsh` (global npm) | **0.2.2-rc.1** |
| dsh ile gelen alt paketler (`dsh-api-session-controller`, `dsh-session`, …) | 0.2.2-rc.1 |
| `@deepseek-ai/cordis` (peer) | 4.1.0 |
| Node | 22.20.0 (yerel), 22 (CI: Linux, macOS, Windows) |
| Port tarihi | 2026-11-30 (önceki pinler 0.2.1-rc.5 2026-11-04, 0.2.0-rc.2, 0.1.5-rc.1 2026-09-13, 0.1.1-rc.2 2026-09-10) |

Eklenti açılışta `process.argv[1]`'den dsh'nin `package.json`'ını okur ve `BUILT_AGAINST_DSH` ile
karşılaştırır. **Tutmazsa oturum rotaları bağlanmaz**: `/bridge` rotası yine kaydedilir ama yalnız
`health` cevap verir (`compatible:false, ready:false`), diğer her rota `503 not-ready` döner.
Uyuşsa bile rotalar ancak `ctx.inject(SESSION_SERVICES, …)` tüm servisleri verdiğinde bağlanır.
0.1.1'deki "uyar ama çalış" politikası bırakıldı: değişmiş bir sözleşmede yarım çalışan köprü yanlış
sonuç üretir; rota açık kaldığı için `dshctl health` nedeni yine gösterir. Yeni bir dsh sürümünde
sözleşme doğrulanınca sabit güncellenir.

0.2.2-rc.1 portunda oturum model seçimi `controller.agents.selectionFor/selectForNextRequest` yerine Agent'ın kendi `model.current()`/`model.select()` nesnesine taşındı; `plugin/src/dsh-api.js` bunu yeni yerden okur.

0.2.1-rc.5 portunda köprünün kullandığı Host API çağrıları ve v4 günlük şeması aynı çalışır; değişen, `dsh-base`'in
her ajana `working_directory` aracını ve zorunlu (`required`) `working-directory:current` bağlamını eklemesidir. `includeRuntimeContext:false` bu
bağlamı kaldıramaz, bu yüzden `bridge-isolated` ve `bridge-deliver` onu kendi kapsamlarında zorunlu olmayan boş bir
kayıtla gölgeler. Gölgeleme iki adı yeni sürüme bağlar; `scripts/measure-context.mjs` bu ön ayarların isteğinde görev
metninden başka bir şey görürse başarısız olur.

0.1.5-rc.1 portunun nedeni: köprü `ctx.apiProxy`'ye dayanıyordu, `dsh-host-apiproxy` 0.1.2-alpha'da kaldırıldı ve
0.1.5-rc.1'e yükseltmede eklenti import aşamasında düştü
([kaldırılan paket importu](/pitfalls/removed-package-import-fails-plugin-tree.md "remedies")). Yeni yol
[süreç içi sessionController çağrıları](/mechanisms/in-process-session-controller-calls.md "depends-on") ve
[sözleşme referansı](/references/session-controller-contract.md "depends-on"); olay adları korundu
([oturum günlüğü olayları](/references/session-log-events.md "depends-on")).

Sürüme duyarlı dosyalar: `plugin/src/dsh-api.js` (tüm Host API çağrıları), `plugin/src/turn-waiter.js`
(`ctx.sessions`, `ctx.agents`, `session/event`, `snapshotEvents`), `plugin/src/transcript.js` (olay veri
şekilleri), `plugin/src/version-check.js` (sabit), `plugin/index.js` (servis beklemesi),
`presets/bridge-isolated/src/isolate.js` ve `presets/bridge-deliver/src/install.js` (araç ve bağlam adları).
