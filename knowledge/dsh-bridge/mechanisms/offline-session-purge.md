---
type: Mechanism
title: Arşivlenmiş Oturumu Kalıcı Silme (dshctl purge)
description: dsh'ta oturum silen bir işlem yok; dshctl purge yalnız arşivlenmiş ana
  oturumları alt ajanlarıyla birlikte, dsh web durdurulmuşken diskten siler ve sunucuyu
  başlatılış kaydından aynı argv, dizin ve portla yeniden başlatır.
tags:
- dsh
- dsh-0.2
- ops
generated:
  by: agent:claude
  at: '2026-11-30T08:30:00+00:00'
stale_after: '2027-04-12'
sources:
- resource: cli/src/purge.js (purgePlan, requireNoRunningTurns), cli/src/server.js restartServer
- resource: '@deepseek-ai/dsh-client-ui-workspace README, Known Limitations: No Session deletion (0.2.0-rc.2)'
- resource: '@deepseek-ai/dsh-session-query-sqlite config path :memory: (web profile, 0.2.0-rc.2)'
---

Web arayüzü ve Host API oturumu yalnız arşivler (`workspaceController.archiveSession`);
arşivlenmiş satır griye döner, açılamaz, üzerinde Rename, Fork ve Unarchive vardır ama Delete
yoktur. Arşiv dosyaları taşımaz: kimlik yalnız `storages/workspace.json` içindeki
`global.archivedSessionIds` listesine girer.

Bir oturumun DSH_HOME altındaki izleri (0.2.0-rc.2 düzeni):

- `sessions/<cwd kodu>/<id>/` — günlük (`session.v3|v4.jsonl.zstd`) ve `session.lock`.
  Alt ajan oturumları aynı cwd dizininde, `session-` öneki olmadan durur.
- `storages/session_projcache/sessions/<id>.json` ve `storages/session_projcache.json`
  içindeki `tables.sessions[<id>]` satırı.
- `storages/workspace.json`: `global.archivedSessionIds`, `global.pinnedSessionIds`,
  `tables.workspaces.*.sessionIds`.
- Oturum arama dizini web profilinde `:memory:`; her açılışta yeniden kurulur, dosyası yok.
  Ekler (`attachments/v1/objects`) içerik adreslidir ve paylaşılır; silinmez.

0.2.1-rc.5 notu (2026-11-04): düzen aynı; deneme ortamında bir oturumun bıraktığı izler listelendi, `dsh-client-ui-workspace`
README'si silme olmadığını hâlâ yazıyor. Bu port sırasında `dshctl purge` çalıştırılmadı.

Çalışan dsh web oturumları kilitli ve önbellekte tuttuğu için silme sunucu dururken yapılır.
Bu yüzden komut köprüde değil CLI'dadır: plan köprünün `sessions` satırlarından çıkar (yalnız
`archived` ana oturumlar, `parentSessionId` zinciriyle alt ajanlar). `--yes` yoksa yalnız liste
basılır. Herhangi bir oturumda çalışan bir tur varsa `--yes` reddeder, çünkü yeniden başlatma
o turu da keser. `--yes` ile `restartServer` sunucuyu [köprüden bulur](/mechanisms/dshctl-server-port-owner.md "uses")
(health pid'i ve o pid'in başlatılış kaydı), kayıt yoksa hiçbir şeyi durdurmadan reddeder,
`/bridge/shutdown` ile durdurur, silmeyi yapar ve silme hata verse de kayıttan aynı biçimde
yeniden başlatır (`--port 0` gerçek portla değiştirilir); yeni pid hazır olana dek beklenir.
Aynı DSH_HOME'da ikinci bir yeniden başlatma `bridge.restart.lock` ile reddedilir.

Sunucu durduktan sonra plan `workspace.json`'daki arşiv listesine karşı yeniden denetlenir: arada
arşivden çıkarılan bir oturum varsa hiçbir şey silinmez. Önce mağazalar yeniden yazılır, sonra
günlük dizinleri silinir; bir mağaza okunamazsa günlükler yerinde kalır. Mağaza dosyaları geçici
dosyaya yazılıp `rename` ile atomik değiştirilir, dosya kipi korunur; Windows'ta geçici
`EPERM`/`EBUSY` için `rename` sekiz kez yeniden denenir.

Yeniden başlatılan süreç ortamı çağıran `dshctl`'den alır, kayıtta ortam yoktur. Bu yüzden
[deneme ortamı](/mechanisms/throwaway-sandbox.md "verified-by") model anahtarlarını `--` ile
çalıştırdığı komutun ortamına da verir; yoksa purge'den sonra model anahtarsız kalırdı. Deneme
ortamı kapanırken portunda dinleyen dsh web'i köprü üzerinden durdurur, yoksa purge'ün yeniden
başlattığı sunucu sahipsiz kalırdı.

Doğrulama (2026-10-12, deneme ortamı): arşivlenmemiş oturum reddedildi; model'in açtığı bir
alt ajanla birlikte 2 günlük dizini silindi, `workspace.json`'da iz kalmadı; sunucu aynı dizin
ve portla döndü, diğer oturum yeniden başlatmadan sonra modelle cevap verdi; kapanışta sahipsiz
süreç kalmadı.

Doğrulama (2026-11-30, deneme ortamı, dsh 0.2.2-rc.1): arşivlenen bir oturum `purge --yes` ile
silindi, `sessions --all` içinde iz kalmadı, sunucu yeni pid ile `/bridge/shutdown` üzerinden
durup kayıttan döndü. CI'da Linux, macOS ve Windows'ta yeniden doğrulama, silme sırası ve
`rename` yeniden denemesi testlerle sınanıyor.
