---
type: Pitfall
title: Host Slash Komutu Prompt Olarak Gönderilince Hiç Çalışmaz
description: Web composer /isim satırını, isim oturumun host komutuysa commands.execute ile
  çalıştırır; köprü her metni sessionController.prompt'a verince /knowledge-use modele düz
  metin olarak gitti ve uzun, alakasız bir tur başladı. Skill'ler ise prompt metninde kalır.
tags:
- dsh
- dsh-0.2
generated:
  by: agent:claude
  at: '2026-10-12T17:00:00+00:00'
stale_after: '2027-04-12'
sources:
- resource: '@deepseek-ai/dsh-commands README ve lib/types/index.js (0.2.0-rc.2)'
- resource: '@deepseek-ai/dsh-client-ui-commands lib/client.js matchEnter (0.2.0-rc.2)'
- resource: '@deepseek-ai/dsh-tool-skill lib/index.js SKILL_GESTURE (0.2.0-rc.2)'
- resource: '@deepseek-ai/dsh-agent-loop lib/index.js send/inject/wakeDriver (0.2.0-rc.2)'
- resource: session-04dc0fee-409b-40e0-bb73-b4d5299b1f63 günlüğü (2026-10-10)
- resource: scripts/sandbox.mjs ile canlı deneme (2026-10-12)
---

DSH 0.2'de `/` ile başlayan iki ayrı şey var ve ikisi farklı yoldan gider:

- **Host komutları** (`ctx.commands.register`: dsh-rag'in `/knowledge-use`, `/knowledge-add`,
  `/knowledge-remove`; yerleşik `/plan`, `/goal`, `/compact`, `/permission`, `/feedback`).
  Web composer satırın ilk `/isim` jetonunu oturumun komut listesinde bulursa satırı
  `commands.execute(sessionId, line)` ile çalıştırır. Model satırı hiç görmez; sonuç
  `command/run` ve `command/done` olayları olarak günlüğe yazılır. Girdi almayan bir komut
  yalnız argümansız yazıldığında komuttur.
- **Skill'ler** prompt metninde kalır. Host, iddia edilen kullanıcı mesajında boşlukla
  sınırlı `/isim` jetonunu tarar ve skill'in talimatını o adıma ekler (`dsh-tool-skill`).

Köprü 2026-10-12'ye kadar her metni `sessionController.prompt`'a verdi. `dshctl send <id>
"/knowledge-use both manuals"` komutu çalıştırmadı: satır `user/message` oldu, model onu anlamsız
bir istek sanıp video üretimine girişti. dsh-rag seçimi ilk mesajdan önce istediği için o
oturumda sonraki bir `/knowledge-use` da artık reddedilir.

**Belirti:** komut çalışmış gibi bir yanıt yok, `dshctl read` satırı `[user]` olarak gösteriyor,
günlükte `command/run` yok; skill'ler ise çalışıyor.

**Çare:** `session/send` composer'ın kararını taklit eder (`plugin/src/slash-command.js`):
`sessionController.resolveAgent` ile ajanı çözer, `ctx.commands.find` isim için tanım
döndürürse `ctx.commands.execute` çağırır, yoksa prompt gönderir. Komut modele iş bırakırsa
(`/goal`, `/plan <mesaj>`) kuyruğa koyduğu mesajın kimliği, o komutun `command/run` ve
`command/done` olayları arasındaki `agent/inbox/spliced` olayından okunur ve turu
[rpcId eşleştirmesiyle](/mechanisms/rpcid-turn-correlation.md "extends") aynı biçimde, mesaj
kimliğiyle beklenir. Yalnız ajanı uyandıran gönderim (`followup`, `steer`) tur açar ve boştaki
ajanda bunu handler dönmeden yapar; `inject` ise sonraki bir tura bildirim bırakır (`/plan off`
"default mode" notu) ve ajan boşta kalır. Köprü bu yüzden kuyruktaki mesajı yalnız komuttan
sonra ajan `running` iken bekler. İlk sürüm bu ayrımı yapmıyordu ve canlı denemede `/plan off`
hiç gelmeyecek bir turu bekleyip asılı kaldı; sahte servisli birim testi bunu göstermedi.
`dshctl commands <id>` iki listeyi ayrı gösterir.
