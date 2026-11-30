---
type: Overview
title: dsh-bridge Genel Bakış ve Belirti Haritası
description: Köprünün üç parçası, tasarım kararı ve karşılaşılan her belirtiyi ilgili
  tuzak/mekanizma düğümüne yönlendiren tablo; bundle'a giriş kapısı.
tags:
- overview
generated:
  by: human:berber
  at: '2026-09-10T12:10:40+00:00'
sources:
- resource: README.md@3110a00
---

dsh-bridge, Claude Code'un `dsh web` oturumlarına görev gönderip cevabı beklemesini
sağlayan üç parçadır: web sürecine mount olan eklenti
([loopback köprü rotası](/mechanisms/loopback-bridge-route.md)), `dshctl` CLI'ı
([parçalı long-poll](/mechanisms/chunked-long-poll.md)) ve Claude Code skill'i. Tasarım
kararı, tüm iş mantığını [süreç içi sessionController çağrılarına](/mechanisms/in-process-session-controller-calls.md)
devredip yalnız beklemeyi ([rpcId ile tur eşleştirme](/mechanisms/rpcid-turn-correlation.md))
eklemek; böylece oturumlar UI'da birebir görünür. Hepsi
[0.1.5-rc.1 pinine](/references/dsh-version-pin.md) bağlıdır.

## Belirtiden düğüme

| Belirti | Bak |
|---|---|
| `Cannot find package '@deepseek-ai/...' imported from <eklenti yolu>` | [symlink kurulum](/pitfalls/link-install-cannot-resolve-shared-modules.md) |
| dsh yükseltmesinden sonra log'da `plugin tree failed to load` ve kaldırılmış bir `@deepseek-ai/dsh-*` paketi; dsh web açılmıyor | [kaldırılan paket importu](/pitfalls/removed-package-import-fails-plugin-tree.md) |
| `dshctl health`: `answered HTTP … without JSON` (eski CLI: `Unexpected end of JSON input`) | [kaldırılan paket importu](/pitfalls/removed-package-import-fails-plugin-tree.md) |
| Oturum rotaları `503 not-ready`, health `compatible:false` ya da `ready:false` | [sürüm pini](/references/dsh-version-pin.md) |
| Düzelttim ama davranış aynı; `diff -rq plugin/src …/node_modules/dsh-bridge/src` fark veriyor | [pnpm kopya tazelemiyor](/pitfalls/pnpm-file-copy-not-refreshed.md) |
| Düzelttim, kopya aynı, davranış yine eski; log'da `EADDRINUSE` | [port yarışı kaybı](/pitfalls/lost-port-race-keeps-stale-process.md) |
| Bozuk bir istek sonrası `dsh web` kayboldu, log'da yığın | [stream callback throw](/pitfalls/stream-callback-throw-crashes-host.md) |
| Tek satırlık komut 144 ile bitti, süreç hâlâ yaşıyor | [pkill -f](/pitfalls/pkill-f-matches-own-shell.md) |
| "New Session" beklenmedik workspace'e düşüyor | [başlatma dizini](/pitfalls/launch-cwd-becomes-workspace-root.md) |
| `/api/...` çağrısı 401 | [çerez çiti](/pitfalls/api-route-requires-browser-cookie.md) |
| Bir oturumu arşivden de kaldırıp kalıcı silmek istiyorum | [dshctl purge](/mechanisms/offline-session-purge.md) |
| Bir köprü değişikliğini `:3080`'i yeniden başlatmadan canlı denemek istiyorum | [atılabilir deneme ortamı](/mechanisms/throwaway-sandbox.md) |
| `dshctl send <id> "/komut ..."` komutu çalıştırmadı; `dshctl read` satırı `[user]` gösteriyor, günlükte `command/run` yok | [slash komutu prompt oldu](/pitfalls/slash-command-sent-as-prompt.md) |
| `dsh web` → `EADDRINUSE`, "hangi terminalde çalışıyor?" | [dshctl server](/mechanisms/dshctl-server-port-owner.md) |
| `dshctl send` 3 ile çıktı | normal: [long-poll](/mechanisms/chunked-long-poll.md), `wait --rpc` ile sür |
| Döküm'de araç sonucu boş | [olay şekilleri](/references/session-log-events.md) |

## Claude Code katmanı

Köprünün üstünde [dsh-coder operatör ajanı](/mechanisms/dsh-coder-operator-agent.md) var;
"yalnız kullanıcı çağırır" isteği [bayrak olmadığı için](/pitfalls/subagent-has-no-user-only-flag.md)
açıklamayla çözüldü, durdurma ve kapatma yolları [ayrı referansta](/references/claude-code-switch-off-paths.md).

| Belirti | Bak |
|---|---|
| Ajan ya da skill'i bu sohbette artık istemiyorum | [kapatma yolları](/references/claude-code-switch-off-paths.md) |
| Claude ajanı ben çağırmadan kullandı | [bayrak yok](/pitfalls/subagent-has-no-user-only-flag.md) |

## Ölçüm

İlk gerçek koşunun kaydı ve neyi kanıtladığı:
[uçtan uca doğrulama (2026-09-10)](/references/e2e-validation-2026-09-10.md "measured-by").
0.1.5-rc.1 portunun canlı ölçümü:
[uçtan uca doğrulama (2026-09-13)](/references/e2e-validation-2026-09-13.md "measured-by").

## Sıra

Kurulum ve döngü: [file: kurulumu](/mechanisms/profile-file-install.md) →
[reinstall betiği](/mechanisms/reinstall-with-pid-check.md). Sözleşme:
[sessionController oturum sözleşmesi](/references/session-controller-contract.md), geçmiş okuma
[follow açılış karesinden](/mechanisms/follow-snapshot-history-read.md).
