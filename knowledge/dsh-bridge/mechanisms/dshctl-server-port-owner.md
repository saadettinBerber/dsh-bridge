---
type: Mechanism
title: 'dshctl server: dsh web''i Köprüden Bulma, Durdurma, Yeniden Başlatma'
description: 'dshctl, portu tutan dsh web''i işletim sistemi araçlarıyla değil köprünün
  health yanıtındaki pid ve eklentinin yazdığı başlatılış kaydıyla bulur; durdurmayı
  /bridge/shutdown ile, yeniden başlatmayı kayıttan yapar. Linux, macOS ve Windows''ta aynı kod.'
tags:
- ops
- portability
generated:
  by: agent:claude
  at: '2026-11-30T08:30:00+00:00'
sources:
- resource: cli/src/server.js, cli/src/os-process.js, plugin/src/launch-record.js
- resource: cli/test/server.test.js, cli/test/node-process-learning.test.js (CI matrisi Linux, macOS, Windows)
---

İlk soru "`dsh web` nerede çalışıyor, hangi terminalde?" idi; cevap terminallerde değil **portta**
arandı. İlk sürüm portun sahibini sistem araçlarıyla buluyordu: Linux'ta `ss -ltnp` ve `/proc`,
macOS'ta `lsof`, `ps` ve bir Python yardımcısı. Windows'ta bunların karşılığı yok, üstelik başka
bir sürecin ortam değişkenlerini okumanın desteklenen bir yolu da yok. Kod Windows'ta Linux koluna
düşüp `ss` bulunamadı diye hata veriyordu.

Şimdiki kural: dsh web'i **içindeki köprüye sorarak** bul. Eklenti aynı süreçte çalıştığı için
`process.pid`, `argv`, `execPath`, `cwd` gibi bilgileri Node her sistemde aynı biçimde verir.

| Parça | Görevi |
|---|---|
| `health.pid` | Portta cevap veren sürecin kimliği |
| `$DSH_HOME/bridge.launch.<pid>.json` | Eklentinin açılışta yazdığı başlatılış: `node` yolu, `execArgv`, giriş betiği, argümanlar, `cwd`, gerçek port; ortam yazılmaz |
| `/bridge/shutdown` | Yanıttan sonra dsh'ın `appExit(0)` kapanışı; SIGTERM ile aynı yol, Windows'ta da çalışır |

`locateServer` sonucu kapalı bir durum listesidir: `absent` (kimse dinlemiyor), `ours` (pid ve
kayıt), `foreign` (köprü olmayan bir şey), `unauthorized` (başka DSH_HOME'un tokeni),
`plugin-too-old` (health pid vermiyor). Yalnız `ours` durdurulur; diğerleri açık bir mesajla
reddedilir, çünkü kimliği doğrulanmamış bir pid'i öldürmek güvenlik önlemini atlamak olur.

| Komut | Yaptığı |
|---|---|
| `dshctl server` | pid, başlama zamanı, `cwd`, komut satırı, çıktının terminale gidip gitmediği |
| `dshctl server --stop` | `/bridge/shutdown`; rota yoksa SIGTERM (Windows'ta sert); süreç bitene ve port boşalana dek bekler, 20 sn sonra zorla |
| `dshctl server --start` | kimse dinlemiyorsa en son kaydı aynı `cwd` ve portla ayrık başlatır, çıktı `$DSH_HOME/web.log` |

Kayıt dosyası pid adlıdır, böylece portu alamayan ikinci bir `dsh web` canlı sunucunun kaydını
ezemez; ölü süreçlerin kayıtları bir sonraki açılışta silinir. Yeniden başlatılan süreç ortamı
çağıran `dshctl`'den alır, `DSH_HOME` kaydın bulunduğu dizindir. Başlatma yeni pid `health`'te
görünene ve köprü hazır olana dek beklenir; erken ölen süreç hemen hata olur
([port yarışı tuzağı](/pitfalls/lost-port-race-keeps-stale-process.md "remedies")).

Kaybedilen tek şey: köprü eklentisi olmadan çalışan bir dsh web'i `dshctl` artık durduramaz,
yalnız "bizim sunucu değil" der. Ad ile süreç aramaya hiç dönülmedi
([pkill -f tuzağı](/pitfalls/pkill-f-matches-own-shell.md "remedies")); aynı mekanizmayı
[reinstall betiği](/mechanisms/reinstall-with-pid-check.md "sibling-of") ve
[purge](/mechanisms/offline-session-purge.md "sibling-of") kullanır.

Zihinsel model, kullanıcıya anlatıldığı hâliyle: `dsh web` bir hizmettir, terminal ona
sadece bir penceredir; pencere olmadan da çalışır, pencere istiyorsan önce hizmeti
durdurup (`--stop`) pencereden (`dsh web`) başlatırsın.
