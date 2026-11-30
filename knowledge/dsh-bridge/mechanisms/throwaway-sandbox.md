---
type: Mechanism
title: Atılabilir Deneme Ortamı (scripts/sandbox.mjs)
description: Köprüyü canlı denemek için sıfırdan kurulan, kurulu dsh web'e dokunmayan ve tek
  komutla açılıp silinen dsh web. Geçici DSH_HOME, OS'un seçtiği port, pnpm deposu dahil her şey
  tek temp dizinde; model ayarları gerçek profilden salt-okunur kopyalanır.
tags:
- dsh
- dsh-0.2
- ops
generated:
  by: agent:claude
  at: '2026-10-12T17:20:00+00:00'
stale_after: '2027-04-12'
sources:
- resource: scripts/sandbox.mjs
- resource: '@deepseek-ai/dsh-api-workspace-controller default-directory.js (0.2.0-rc.2)'
- resource: '@deepseek-ai/dsh-client-connection cookieName (0.2.0-rc.2)'
- resource: '@deepseek-ai/dsh-credentials-local (0.2.0-rc.2)'
---

İlke: deneme ve öğrenme işleri kurulu sistemi değiştirmez; kendi ortamlarını sıfırdan kurar,
iş bitince siler ve bunu tek komutla yapar. `:3080`'deki dsh web dsh-rag, basic-flow ve açık
tarayıcı oturumlarını da taşıdığı için orada denemek
[yeniden kurulum](/mechanisms/reinstall-with-pid-check.md "contrasts-with") demektir ve hepsini keser.

`scripts/sandbox.mjs` tek `mkdtemp` dizininde kurar: `home/` (yeni `DSH_HOME`; `web` profili
ilk `dsh` çağrısında yalnız gelen bundle'larla oluşur, köprü bu checkout'un `plugin/`'inden
`file:` ile eklenir), `documents/`, `work/` (başlatma dizini, bkz.
[başlatma dizini tuzağı](/pitfalls/launch-cwd-becomes-workspace-root.md "avoids")), `pnpm/`, `bin/dshctl`,
`env`, `web.log`. `scripts/sandbox.mjs` açık kalır (Ctrl+C ya da `kill <pid>` siler);
`scripts/sandbox.mjs -- <komut>` komutu ortamda koşturup siler ve komutun çıkış kodunu döner.

Dışarı yazmayı önleyen ayrıntılar, her biri denenerek bulundu:

- **Varsayılan workspace.** İlk açılış `xdg-user-dir DOCUMENTS` altına
  `deepseek-harness/default-workspace` açar; profilin `workspace-controller` girdisine
  `documentsDirectory: <temp>/documents` yazılır.
- **pnpm.** `dsh plugin add` pnpm 11'i çağırır; pnpm ortak depoya (`~/.local/share/pnpm/store`)
  proje kaydı ve `~/.cache/pnpm/lockfile-verified.jsonl` satırı yazar. pnpm 11 yalnız
  `pnpm_config_*` ortam değişkenlerini okur (`npm_config_store_dir` yok sayılır);
  `pnpm_config_store_dir/cache_dir/state_dir` temp dizine yönlenir.
- **Adres ve çerez.** `dsh-host-webserver` host olarak yalnız `127.0.0.1` ya da `0.0.0.0` kabul
  eder (`127.0.0.2` reddedildi). Çerez adı `dsh-auth-<host:port>` olduğu için başka port yeter;
  `--port 0` ile OS seçer, adres log'daki `dsh web: http://127.0.0.1:<port>/?token=…` satırından okunur.
- **Model.** Gerçek profilin `@deepseek-ai/dsh-llm*` ve `dsh-agent-default-model` patch
  girdileri kopyalanır; `.credentials.yaml` `refs` değerleri diske değil yalnız dsh web
  sürecinin ortamına verilir (credentials-local'da süreç ortamı kazanır). `records`
  (tarayıcı oturum sırrı) kopyalanmaz.
- **Durdurma.** dsh web `detached` başlar; süreç grubuna SIGTERM, 10 sn sonra SIGKILL, sonra
  dizin silinir. Süreç adıyla değil PID ile ([pkill -f](/pitfalls/pkill-f-matches-own-shell.md "avoids")).

Doğrulama (2026-10-12): koşu öncesi ve sonrası gerçek profilin `package.json`,
`cordis.patch.yml` ve `.credentials.yaml` özetleri aynı; `~/.local/share/pnpm`, `~/.cache/pnpm`,
`~/Documents`, `~/.agents` altında yeni dosya yok; `:3080` PID'i değişmedi. Bu ortamda yapılan
canlı deneme [slash komutu tuzağının](/pitfalls/slash-command-sent-as-prompt.md "verifies")
`inject` hatasını buldu. Kurulum + açılış yaklaşık 2 sn.
