---
type: Pitfall
title: 'link: Kurulan Eklenti Paylaşılan @deepseek-ai Paketlerini Çözemez'
description: Profil node_modules'ına symlink olarak giren eklenti, Node gerçek yoldan
  aradığı için ~/.dsh/profiles/node_modules altındaki @deepseek-ai/* linklerini bulamaz
  ve ilk import'ta düşer.
tags:
- install
generated:
  by: human:berber
  at: '2026-09-10T12:08:29+00:00'
stale_after: '2027-09-10'
sources:
- resource: '@deepseek-ai/dsh@0.1.1-rc.2 (dsh plugin / pnpm 11)'
- resource: plugin/index.js@3110a00
---

Profil dizinine `dsh plugin --profile web add ./yol` ya da `add link:...` ile kurulan eklenti
`~/.dsh/profiles/web/node_modules/<ad>` altında bir **symlink** olur. Node ESM çözümlemesi
import eden dosyanın *gerçek yolundan* yukarı doğru `node_modules` arar; symlink'in bulunduğu
profil ağacı hiç taranmaz. Sonuç, eklenti `@deepseek-ai/*` paketlerinden birini import ettiği
anda:

```
import FAILED: Cannot find package '@deepseek-ai/schemastery'
  imported from ~/dsh-bridge/plugin/index.js
```

Hata mesajı hedef paketi değil eklentinin gerçek yolunu gösterir; ipucu orada. Paylaşılan
`@deepseek-ai/*` linkleri `~/.dsh/profiles/node_modules/@deepseek-ai/` altındadır ve yalnız
profil ağacının **içindeki** gerçek bir dizinden üst-dizin aramasıyla bulunur.

Topluluk eklentisi `dsh-plugin` bu tuzağı görmez çünkü hiçbir `@deepseek-ai/*` paketi import
etmez; import eden ilk eklenti bunu görür. Çare pnpm'in kopyalayan protokolü:
[Profile `file:` kurulumu](/mechanisms/profile-file-install.md "<remedies"). Kopya kurulumun
kendi tuzağı için bkz. [pnpm kopyayı tazelemiyor](/pitfalls/pnpm-file-copy-not-refreshed.md "sibling-of").
