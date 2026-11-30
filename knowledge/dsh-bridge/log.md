# Change Log

## 2026-09-10
* **Creation**: Bundle 22 concept içeriyor.

## 2026-09-13
* **Port**: dsh 0.1.5-rc.1 portu (eklenti 0.2.0); bundle 25 concept içeriyor.
* **Eklendi**: references/session-controller-contract, mechanisms/in-process-session-controller-calls, mechanisms/follow-snapshot-history-read, pitfalls/removed-package-import-fails-plugin-tree, references/e2e-validation-2026-09-13.
* **Kaldırıldı**: references/apiproxy-session-contract, mechanisms/in-process-apiproxy-calls (yerlerini sessionController notları aldı).
* **Güncellendi**: references/dsh-version-pin, mechanisms/loopback-bridge-route, mechanisms/rpcid-turn-correlation, references/session-log-events, overview/dsh-bridge-overview, mechanisms/dsh-coder-operator-agent, references/e2e-validation-2026-09-10 (link).

## 2026-10-12
* **Eklendi**: pitfalls/slash-command-sent-as-prompt (köprü host slash komutlarını commands.execute ile çalıştırır; oturum arşivleme ve workspace silme uçları).
* **Köprü**: workspace/prune ucu ve dshctl workspace-prune (hiç oturumu olmayan workspace kayıtlarını siler; o gün gerçek kurulumda 86 workspace'in 73'ü boştu, çoğu silinmiş /tmp deneme dizinleri). :3080'e kurulup koşturuldu: yeniden başlatmadan sonra 77 boş göründü, çünkü kayıt defteri açılışta cwd'si artık çözülmeyen oturumları üyelikten düşürür; 77 kayıt silindi, 9 workspace ve tüm oturumlar kaldı.
* **Eklendi**: mechanisms/throwaway-sandbox (scripts/sandbox.mjs: tek komutla kurulan ve silinen yalıtılmış dsh web).
* **Güncellendi**: overview/dsh-bridge-overview (iki satır), index, pitfalls/slash-command-sent-as-prompt (inject bildirimi tur açmaz).
* **Eklendi**: mechanisms/offline-session-purge (dshctl purge: arşivlenmiş oturumları alt ajanlarıyla diskten siler, dsh web'i çalıştığı gibi yeniden başlatır; deneme ortamında doğrulandı).

## 2026-11-04
* **Port**: dsh 0.2.1-rc.5 portu; sürüm kapısı, bridge-deliver peer'i, README ve beceri yeni sürümü söyler.
* **Ön ayarlar**: dsh-base'in eklediği working_directory aracı ile zorunlu çalışma dizini bağlamı bridge-isolated ve bridge-deliver kapsamında geri alındı.
* **Eklendi**: references/context-measurement-2026-11-04.json (eski kayıt tarihli ölçüm olarak kalır).
* **Güncellendi**: references/dsh-version-pin, mechanisms/offline-session-purge, references/post-measurement-host-api, index.

## 2026-11-30
* **Port**: dsh 0.2.2-rc.1; oturum model seçimi Agent'ın kendi `model` nesnesine taşındı.
* **Taşınabilirlik**: dshctl server, purge ve reinstall Linux, macOS ve Windows'ta aynı kodla çalışır; `ss`, `lsof`, `ps`, `/proc` ve `darwin-process.py` kalktı. dsh web köprünün `health.pid` değeri ve eklentinin yazdığı `bridge.launch.<pid>.json` kaydıyla bulunur, `/bridge/shutdown` (dsh `appExit`) ile durur. GitHub Actions matrisi üç sistemde test koşar.
* **Eklendi**: pitfalls/pending-wait-holds-shutdown (bekleyen long-poll zamanlayıcısı kapanmayı engelliyordu; bekleme artık eklenti kapanınca biten bir etki).
* **Güncellendi**: mechanisms/dshctl-server-port-owner, mechanisms/reinstall-with-pid-check, mechanisms/offline-session-purge, references/dsh-version-pin, index.
