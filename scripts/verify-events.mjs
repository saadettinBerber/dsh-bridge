#!/usr/bin/env node
// A real turn of a real local model, followed live through session/events under the bridge-deliver preset.
// Needs the preset and a model patch offering ollama-local, for example:
//   DSH_SANDBOX_PRESET_BUNDLE=$PWD/presets/bridge-deliver DSH_SANDBOX_MODEL_PATCH=/absolute/models.json \
//     node scripts/sandbox.mjs -- node scripts/verify-events.mjs
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { createClient } from '../cli/src/client.js'

const MODEL = process.env.VERIFY_EVENTS_MODEL ?? 'qwen3.5:0.8b'
const TASK = 'Call the deliver tool once with items [{"id":"p1","text":"MERHABA"}]. '
  + 'After the tool answers, reply with only the word OK.'
const EVENT_WAIT_MS = 2_000
const OUTCOME_WAIT_MS = 10_000
const TURN_DEADLINE_MS = 300_000
const MAX_CHARS = 4_000

if (!process.env.DSH_HOME?.includes('dsh-bridge-sandbox-')) {
  throw new Error('run this check through scripts/sandbox.mjs')
}
const client = createClient()
const health = await client.call('health')
assert.equal(health.ready, true, JSON.stringify(health))
const cwd = join(process.env.DSH_HOME, 'events-check')
await mkdir(cwd)
const session = await client.call('session/create', {
  cwd,
  agentPreset: 'bridge-deliver',
  provider: 'ollama-local',
  model: MODEL,
})
try {
  const started = await client.call('session/send', { sessionId: session.sessionId, text: TASK, waitMs: 0 })
  const { items, seenWhileRunning } = await followTurn(session.sessionId)
  const waitForOutcome = { sessionId: session.sessionId, rpcId: started.rpcId, waitMs: OUTCOME_WAIT_MS }
  const outcome = await client.call('session/wait', waitForOutcome, OUTCOME_WAIT_MS)
  assert.equal(outcome.status, 'done', JSON.stringify(outcome))
  assert.equal(outcome.reason.kind, 'completed', JSON.stringify(outcome.reason))
  assert.ok(seenWhileRunning > 0, 'no item arrived while the turn was running')
  const roles = new Set(items.map((item) => item.role))
  for (const role of ['user', 'turn', 'tool_call', 'tool_result']) {
    assert.ok(roles.has(role), `no ${role} item: ${[...roles]}`)
  }
  const toolCalls = items.filter((item) => item.role === 'tool_call')
  const delivered = toolCalls.map((item) => [item.name, JSON.parse(item.arguments)])
  const isPieceDelivered = ([name, args]) => name === 'deliver' && args.items.some((piece) => piece.id === 'p1')
  assert.ok(delivered.some(isPieceDelivered), JSON.stringify(delivered))
  assert.deepEqual(items.filter((item) => item.role === 'context'), [], 'the preset must send no runtime context')
  console.log(JSON.stringify({
    verified: true,
    dshVersion: health.dshVersion,
    model: MODEL,
    roles: [...roles],
    seenWhileRunning,
    items: items.length,
    delivered,
    answer: outcome.answer,
  }))
} finally {
  await client.call('session/archive', { sessionId: session.sessionId, stop: true, removeWorkspace: true })
}

/** The caller's loop the README describes: follow by cursor until the turn ends, then read once more for the tail. */
async function followTurn(sessionId) {
  const items = []
  const deadline = Date.now() + TURN_DEADLINE_MS
  let afterSeq = -1
  let seenWhileRunning = 0
  while (Date.now() < deadline) {
    const nextPage = { sessionId, afterSeq, waitMs: EVENT_WAIT_MS, maxChars: MAX_CHARS }
    const page = await client.call('session/events', nextPage, EVENT_WAIT_MS)
    assert.ok(page.nextSeq >= afterSeq, 'the cursor went backwards')
    items.push(...page.items)
    afterSeq = page.nextSeq
    if (page.running) seenWhileRunning += page.items.length
    if (items.some((item) => item.role === 'turn' && item.phase === 'end')) {
      items.push(...(await client.call('session/events', { sessionId, afterSeq, maxChars: MAX_CHARS })).items)
      return { items, seenWhileRunning }
    }
  }
  throw new Error(`the turn did not end in ${TURN_DEADLINE_MS} ms; items so far: ${JSON.stringify(items)}`)
}
