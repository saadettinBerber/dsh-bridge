---
type: Mechanism
title: 'dsh-coder: Claude Code Operatör Ajanı'
description: 'Köprünün üstündeki alt ajan: kod yazmayan katı operatör, workspace''in
  son DSH oturumuna devam eder, işi paralel DSH oturumlarına böler, preset seçer,
  doğrulayıp raporlar; yalnız kullanıcı çağırır.'
tags:
- claude-code
generated:
  by: human:berber
  at: '2026-09-10T12:58:51+00:00'
sources:
- resource: agent/dsh-coder.md@550b073
- resource: skill/dsh-bridge/SKILL.md@550b073
---

`agent/dsh-coder.md` (symlink: `~/.claude/agents/dsh-coder.md`) Claude Code tarafında bir
alt ajandır ve köprünün üstündeki **operatör katmanı**dır. Üç kararla tanımlanır:

- **Katı operatör.** Araçları `Bash, Read, Grep, Glob`; `Edit`/`Write` yok. Kodu yalnız DSH
  ajanları yazar, operatör görev verir, `git diff --stat` ve `dshctl read` ile doğrular,
  raporlar. Commit/push yapmaz.
- **Son oturuma devam.** Workspace'in `cwd`'si eşleşen en son oturum ana oturumdur; yoksa
  ya da kullanıcı "yeni oturum" dediyse `dshctl new --cwd … [--preset …]`.
- **Paralel iş bölümü.** İş bölünebiliyorsa her parça ayrı bir DSH oturumuna gider; her
  işçiye çakışmayan dosya kümesi yazılır, preset `dshctl presets` listesinden seçilir
  (`standard` varsayılan, `ptc` mekanik dönüşümler, bundle ile kurulmuş özel preset uyuyorsa o; `code` diye bir preset hiç olmadı), tüm
  `send`'ler arka planda koşar, birleştirme ve test turu ana oturuma verilir.

Bekleme ve bitiş sinyali [parçalı long-poll](/mechanisms/chunked-long-poll.md "depends-on")
sözleşmesine dayanır; oturum açma ve preset seçimi
[süreç içi sessionController çağrılarına](/mechanisms/in-process-session-controller-calls.md "depends-on")
(`sessions.create`, `agentPresets.list`). Ajan `skills: dsh-bridge` ile skill'i yükler.

Kullanıcı ajanı **yalnız kendisi** çağırmak istedi; Claude Code'da bunun için bayrak yok,
açıklama metniyle çözüldü — bkz.
[alt ajanda yalnız-kullanıcı bayrağı yok](/pitfalls/subagent-has-no-user-only-flag.md "produces").
Ajan tek seferliktir: görev bitince ana sohbete döner, "geri alınacak" bir şey kalmaz
([kapatma yolları](/references/claude-code-switch-off-paths.md "described-in")).
