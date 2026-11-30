---
type: Reference
title: sessionController Oturum Sözleşmesi (0.1.5-rc.1)
description: Köprünün çağırdığı sessionController, workspaceController, workspaceRegistry
  ve agentPresets metotlarının istek/sonuç şekilleri, RemoteError kodları ve 0.1.1-rc.2
  apiProxy karşılıkları.
tags:
- version
generated:
  by: agent:claude
  at: '2026-09-13T20:37:39+00:00'
stale_after: '2027-03-13'
sources:
- resource: '@deepseek-ai/dsh-api-session-controller@0.1.5-rc.2 lib/types/types.d.ts'
- resource: '@deepseek-ai/dsh-api-session-controller@0.1.5-rc.2 lib/index.js create, prompt, page, follow'
- resource: '@deepseek-ai/dsh-api-workspace-controller@0.1.5-rc.2 lib/index.js workspaceView'
- resource: '@deepseek-ai/dsh-agent-presets@0.1.5-rc.2 lib/types/types.d.ts AgentPresetRoster'
- resource: plugin/src/dsh-api.js
---

dsh CLI 0.1.5-rc.1 ile gelen alt paketler `0.1.5-rc.2` sürümünü taşır. Host içi çağrıda
değer çıplak döner, hata `RemoteError` olarak fırlar; `{ok, value | error}` zarfı yalnız
üretilmiş tarayıcı client'ında vardır.

| Köprü rotası | 0.1.5-rc.1 çağrısı | Sonuç | 0.1.1-rc.2 karşılığı |
|---|---|---|---|
| `sessions` | `sessionController.list({}, signal)` | `{items: SessionSummary[]}`: `sessionId, updatedAt, running, blank, parentSessionId?, origin?, cwd?, projections?.values.title`. **`agentPreset` yok** | `apiProxy.sessions.list` |
| `session/create` | `sessionController.create({workspaceId? \| cwd?, sessionId?, agentPreset?})` | `{sessionId, agentPreset?}`. İkisi birden → `gateway/bad-request`; workspace'e **yalnız `workspaceId` ile** bağlar | `sessions.create` |
| `session/send` | `sessionController.prompt({requestId, sessionId, mode, content:[{type:'text',text}]}, signal)` | `{accepted:true}`. Aynı `requestId` yeni mesaj eklemez; soğuk oturumu sürdürür; `command` alanı yok | `sessions.prompt` (`rpcId`) |
| `session/read` | `sessionController.follow({address:{kind:'session',sessionId}, maxMessages?}, signal)` ilk karesi | `{type:'snapshot', cursor, records:[{type:'event', event}], hasMore, projections:{values}}` | `sessions.history` |
| `session/cancel` | `sessionController.cancel({sessionId})`, senkron | `{accepted:true}` | `sessions.cancel` |
| `workspaces` | `workspaceRegistry.list()` ve `archivedSessionIds` | `Workspace` varlıkları; köprü controller'ın `workspaceView` şekline çevirir | `workspace.list` |
| `workspace/create` | `workspaceController.create({path})` | `{workspace: WorkspaceView, created}` | `workspace.create` |
| `presets` | `agentPresets.remoteExportList()` | `{presets: AgentPresetRow[], authorable}` | `agentPresets.list` |

0.2.0-rc.2 notu (2026-10-03): `remoteExportList()` artık `{presets:[{id, isDefault, name?, description?, broken?}]}` döner; `authorable` ve satırlardaki `trust` kalktı. Preset'ler `~/.dsh/.agent-presets/` yerine bundle'lardaki `@deepseek-ai/dsh-agent-preset` satırlarından gelir.

`WorkspaceController`'da `list` yoktur; tarayıcı listeyi `workspace/follow` akışından alır.
`page({address, throughSeq, beforeSeq?, maxMessages?})` da vardır ama `throughSeq` zorunludur;
köprünün neden follow kullandığı [follow açılış karesinde](/mechanisms/follow-snapshot-history-read.md "<depends-on").

Hata kodları eğik çizgilidir: `session/not-found`, `session/agent-busy`, `workspace/not-found`,
`session/model-unavailable`, `gateway/bad-request`, `gateway/internal`. Köprü `*not-found`→404,
`*conflict` ve `*agent-busy`→409, `gateway/internal`→500, kalanı 400'e eşler; `isDSHRemoteError`
işareti olmayan hata 500 olur.

`inject` adları: `sessionController`, `workspaceController`, `workspaceRegistry`, `agentPresets`,
`agents`, `sessions`. İlk ikisi `dsh-web-app` bundle'ında `session-controller` ve
`workspace-controller` id'leriyle kurulur. Çağrı biçimi
[süreç içi sessionController çağrılarında](/mechanisms/in-process-session-controller-calls.md "<depends-on");
sözleşmenin ömrü [sürüm pinine](/references/dsh-version-pin.md "described-in") bağlı.
