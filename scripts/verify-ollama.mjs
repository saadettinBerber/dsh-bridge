#!/usr/bin/env node
// Run with: node scripts/sandbox.mjs -- node scripts/verify-ollama.mjs
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { createClient } from '../cli/src/client.js'

if (!process.env.DSH_HOME?.includes('dsh-bridge-sandbox-')) throw new Error('run this check through scripts/sandbox.mjs')
const client = createClient()
const cwd = join(process.env.DSH_HOME, 'ollama-check')
await mkdir(cwd)
const baseline = await client.call('session/create')
let created
let inherited
try {
  created = await client.call('session/create', { cwd, provider: 'ollama-local', model: 'qwen3.5:0.8b' })
  assert.equal(created.provider, 'ollama-local')
  assert.equal(created.model, 'qwen3.5:0.8b')
  let outcome = await client.call('session/send', { sessionId: created.sessionId, text: 'Reply with only the word MERHABA. Do not use any tools.', waitMs: 10_000 }, 10_000)
  const deadline = Date.now() + 120_000
  while (['queued', 'running'].includes(outcome.status) && Date.now() < deadline) {
    outcome = await client.call('session/wait', { sessionId: created.sessionId, rpcId: outcome.rpcId, waitMs: 10_000 }, 10_000)
  }
  assert.equal(outcome.status, 'done', JSON.stringify(outcome))
  assert.equal(outcome.reason.kind, 'completed', JSON.stringify(outcome.reason))
  assert.ok(outcome.answer.trim().length > 0)
  inherited = await client.call('session/create')
  assert.equal(inherited.provider, baseline.provider)
  assert.equal(inherited.model, baseline.model)
  console.log(JSON.stringify({ verified: true, provider: created.provider, model: created.model, answer: outcome.answer, defaultPreserved: true }))
} finally {
  for (const session of [baseline, created, inherited].filter(Boolean)) await client.call('session/archive', { sessionId: session.sessionId, stop: true, removeWorkspace: true })
}
