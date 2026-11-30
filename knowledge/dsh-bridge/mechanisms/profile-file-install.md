---
type: Mechanism
title: 'Profile file: Kurulumu'
description: 'Yerel eklenti profile file: protokolüyle kopya olarak kurulur; gerçek
  dizin olduğu için paylaşılan @deepseek-ai paketleri çözülür. Bedeli her düzenlemede
  kopyayı yenilemek.'
tags:
- install
generated:
  by: human:berber
  at: '2026-09-10T12:10:39+00:00'
stale_after: '2027-09-10'
sources:
- resource: plugin/package.json@3110a00
- resource: README.md@3110a00
---

Yerel bir eklenti dizini profile şu biçimde kurulur:

```
dsh plugin --profile web add file:/mutlak/yol/plugin
```

`file:` protokolü pnpm'e paketi `~/.dsh/profiles/web/node_modules/<ad>` altına
**kopyalamasını** söyler (`link:` ya da çıplak yol symlink yapar). Kopya gerçek bir dizin
olduğu için Node'un üst-dizin araması `~/.dsh/profiles/node_modules/@deepseek-ai/*`
linklerine ulaşır — [symlink kurulumun çözememe tuzağı](/pitfalls/link-install-cannot-resolve-shared-modules.md "remedies")
böyle kapanır. pnpm `files` alanına uyar; `plugin/node_modules` gibi geliştirme
symlink'leri kopyaya girmez.

Kaynak dizinde test koşabilmek için tek seferlik:

```
ln -sfn ~/.dsh/profiles/node_modules plugin/node_modules   # .gitignore'da
node --test plugin/test/
```

Bedeli: her düzenleme sonrası kopya yenilenmeli, ve pnpm bunu kendiliğinden yapmaz
([pnpm kopyayı tazelemiyor](/pitfalls/pnpm-file-copy-not-refreshed.md "produces")).
