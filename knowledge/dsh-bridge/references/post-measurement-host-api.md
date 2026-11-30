---
type: Reference
title: DSH 0.2.0-rc.2 Session Title Control Audit
description: Installed Host API and title-service behavior for controlling automatic session titles.
tags:
- version
- host-api
sources:
- resource: '@deepseek-ai/dsh@0.2.0-rc.2 installed package under /opt/homebrew/lib/node_modules/@deepseek-ai/dsh'
- resource: '@deepseek-ai/dsh-session-title@0.2.0-rc.2 installed package'
- resource: '@deepseek-ai/dsh-api-session-controller@0.2.0-rc.2 installed package'
---

0.2.1-rc.5 note (2026-11-04): the title configuration keys are unchanged, neither the title service nor the session
controller knows `autoTitle`, and measured sessions still make the auxiliary title request. Line references below are
for 0.2.0-rc.2.

The installed DSH `0.2.0-rc.2` title service exposes no per-session `autoTitle: false`
setting. Its configuration accepts only `fallbackMaxWords`, `fallbackMaxBytes`, and
`maxTitleBytes` (`dsh-session-title/lib/index.js:202-223`; package README, lines 34-53).
The model-backed provider configuration controls prompt limits and the provider/model
route, not whether automatic generation is enabled (`dsh-session-title-first-prompt-llm/README.md`,
lines 30-36). Providers are mounted as optional deployment plugins (`dsh-session-title/README.md`,
lines 28, 55-57).

There is a supported per-session **pin by rename**. The title-service README says the
latest user-sourced title pins a session and later user messages schedule no automatic
revision (`dsh-session-title/README.md`, lines 30-32). The implementation appends a durable
`session/title` event with `source: { kind: 'user' }`, superseding in-flight automatic
generation (`dsh-session-title/lib/index.js:285-310`); the user-message handler returns
early when the current title is user sourced (`dsh-session-title/lib/index.js:378-383`).
The first-prompt provider generates only for a fresh, non-fork session without a prior
title, after its first eligible human message (`dsh-session-title-first-prompt-llm/README.md`,
lines 30-32).

The supported Host RPC is `sessionController.session.rename` with one JSON request:

```js
remote.session.rename({ sessionId, title: 'Chosen visible title' })
// Resolves to { title: string, seq: number }
```

The RPC catalog records the `sessionController` service, `session` namespace, `rename`
method, and strict request payload (`dsh-api-session-controller/lib/typert.host.js:1255-1279`).
The request and result types are `{ sessionId, title }` and `{ title, seq }`
(`dsh-api-session-controller/lib/types/types.d.ts:298-306`); the Host implementation
calls `titles.rename(agent.session, request.title)` (`dsh-api-session-controller/lib/types/commands.js:177-197`).
The client uses the same payload shape (`dsh-api-session-controller/lib/types/client/sessions/session.js:278`).

Calling rename before the first eligible prompt prevents the automatic title request and
pins the explicitly chosen title. Calling it after a request has started supersedes title
generation but cannot undo a request already dispatched. `sessionTitle.refresh()` is an
explicit way to unpin and resume automatic generation (`dsh-session-title/README.md`,
lines 59-61). Rename changes the visible title, so it is not equivalent to disabling
automatic titles while preserving a blank or generated title. Do not describe it as an
`autoTitle` switch or add an `autoTitle` field to the API payload.

## Custom presets and title scope

Presets are editable child-plugin compositions, not fixed Agent modes. The installed
`dsh-persona` supports `complete: true` (the prefix is the entire system prompt) and
`includeRuntimeContext: false` (omit runtime-context contributions). An empty prefix
and no tool plugins allow a custom isolation preset to remove preset-owned prompt and
tool overhead. The bridge already forwards any registered `agentPreset` id at creation.
Existing Agents retain their earlier composition/history; test with a new session.

This does not disable the auxiliary title request. The installed deployment mounts
`dsh-session-title` and `dsh-session-title-first-prompt-llm` on the Host root
(`dsh-base/cordis.patch.yml:55-70`), while the session controller mounts the selected
preset into an Agent child scope (`dsh-api-session-controller/lib/types/agent.js:388-400`).
Omitting title plugins from that child cannot remove the root provider. A custom
preset can reduce the main request context independently of the title policy.
