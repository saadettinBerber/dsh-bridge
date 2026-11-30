#!/usr/bin/env node
// Real pinned DSH + real HTTP bridge + a loopback fake OpenAI provider. No paid model calls.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '../cli/src/client.js'

const script = fileURLToPath(import.meta.url)
if (process.argv.includes('--inside')) {
  await verify()
} else {
  await sandbox()
}

async function verify() {
  const client = createClient()
  const health = await client.call('health')
  assert.equal(health.ready, true)
  assert.equal(health.contractVersion, 1)
  const cwd = join(process.env.DSH_HOME, 'verification-workspace')
  await mkdir(cwd)
  const baseline = await client.call('session/create')
  const created = await Promise.all([0, 1, 2, 3].map((index) => client.call('session/create', {
    cwd, provider: 'bridge-test', model: index % 2 ? 'model-b' : 'model-a',
  })))
  assert.equal(new Set(created.map((session) => session.workspaceId)).size, 1)
  const answers = await Promise.all(created.map(async ({ sessionId, model }) => {
    let outcome = await client.call('session/send', { sessionId, text: 'Say OK.', waitMs: 10_000 }, 10_000)
    const deadline = Date.now() + 30_000
    while (['queued', 'running'].includes(outcome.status) && Date.now() < deadline) outcome = await client.call('session/wait', { sessionId, rpcId: outcome.rpcId, waitMs: 10_000 }, 10_000)
    assert.equal(outcome.status, 'done')
    assert.equal(outcome.reason.kind, 'completed', JSON.stringify(outcome.reason))
    assert.equal(outcome.answer, `OK ${model}`)
    assert.equal(outcome.usage?.inputTokens, 17)
    assert.equal(outcome.usage?.outputTokens, 5)
    assert.equal(outcome.usage?.finish, 'stop')
    const waited = await client.call('session/wait', { sessionId, rpcId: outcome.rpcId })
    assert.deepEqual(waited.usage, outcome.usage)
    return outcome
  }))
  const limited = await client.call('session/create', { provider: 'bridge-test', model: 'length', agentPreset: 'minimal' })
  const limitedOutcome = await client.call('session/send', { sessionId: limited.sessionId, text: 'Say OK.', waitMs: 10_000 }, 10_000)
  assert.equal(limitedOutcome.status, 'done')
  assert.equal(limitedOutcome.usage?.finish, 'length', JSON.stringify(limitedOutcome))
  assert.equal(limitedOutcome.usage?.inputTokens, 17)
  assert.equal(limitedOutcome.usage?.outputTokens, 5)
  assert.deepEqual((await client.call('session/wait', { sessionId: limited.sessionId, rpcId: limitedOutcome.rpcId })).usage, limitedOutcome.usage)
  const inherited = await client.call('session/create')
  assert.equal(inherited.provider, baseline.provider)
  assert.equal(inherited.model, baseline.model)
  await assert.rejects(client.call('session/create', { cwd, provider: 'bridge-test', model: 'missing' }), { status: 422, code: 'model-unavailable' })
  const failed = await client.call('session/create', { provider: 'bridge-test', model: 'rate-limit' })
  const failure = await client.call('session/send', { sessionId: failed.sessionId, text: 'Fail.', waitMs: 10_000 }, 10_000)
  assert.equal(failure.reason?.error?.code, 'RATE_LIMIT', JSON.stringify(failure))
  const waitedFailure = await client.call('session/wait', { sessionId: failed.sessionId, rpcId: failure.rpcId })
  assert.equal(waitedFailure.reason.error.code, 'RATE_LIMIT')
  const slow = await client.call('session/create', { provider: 'bridge-test', model: 'slow' })
  const pending = await client.call('session/send', { sessionId: slow.sessionId, text: 'Wait.', waitMs: 300 }, 300)
  assert.equal(pending.status, 'running')
  await assert.rejects(client.call('session/send', { sessionId: slow.sessionId, text: 'Duplicate.' }), { status: 409, code: 'session-busy' })
  await client.call('session/cancel', { sessionId: slow.sessionId })
  const cancelled = await client.call('session/wait', { sessionId: slow.sessionId, rpcId: pending.rpcId, waitMs: 10_000 }, 10_000)
  assert.equal(cancelled.reason.kind, 'aborted')
  assert.equal(cancelled.reason.reason.kind, 'user')
  const soloCwd = join(process.env.DSH_HOME, 'solo')
  await mkdir(soloCwd)
  const solo = await client.call('session/create', { cwd: soloCwd })
  const archived = await client.call('session/archive', { sessionId: solo.sessionId, stop: true, removeWorkspace: true })
  assert.deepEqual(archived.removedWorkspaceIds, [solo.workspaceId])
  for (const { sessionId } of [baseline, inherited, failed, slow, limited, ...created]) await client.call('session/archive', { sessionId, stop: true })
  console.log(JSON.stringify({ verified: true, contractVersion: health.contractVersion, bridgeVersion: health.bridgeVersion, parallelTurns: answers.length, usage: answers[0].usage, lengthFinish: limitedOutcome.usage.finish, defaultPreserved: true, providerError: failure.reason.error.code, cancelled: cancelled.reason.kind, workspaceRemoved: true }))
}

async function sandbox() {
  const root = await mkdtemp(join(tmpdir(), 'bridge-verification-'))
  const sockets = new Set()
  const calls = { main: 0, title: 0 }
  const server = createServer(async (request, response) => {
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks).toString() || '{}')
    const { model } = body
    const mainRequest = Array.isArray(body.tools) && body.tools.length > 0
    calls[mainRequest ? 'main' : 'title']++
    if (model === 'rate-limit') {
      response.writeHead(429, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ error: { message: 'synthetic rate limit', type: 'rate_limit_error', code: 'rate_limit_exceeded' } }))
      return
    }
    const respond = () => {
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      for (const [delta, finish_reason] of [[{ role: 'assistant', content: `OK ${model}` }, null], [{}, model === 'length' && mainRequest ? 'length' : 'stop']]) {
        response.write(`data: ${JSON.stringify({ id: 'test-completion', object: 'chat.completion.chunk', created: 0, model, choices: [{ index: 0, delta, finish_reason }] })}\n\n`)
      }
      // Auxiliary titles deliberately use different counters. They must never enter turn usage.
      response.write(`data: ${JSON.stringify({ id: 'test-completion', object: 'chat.completion.chunk', created: 0, model, choices: [], usage: mainRequest ? { prompt_tokens: 17, completion_tokens: 5, total_tokens: 22 } : { prompt_tokens: 901, completion_tokens: 73, total_tokens: 974 } })}\n\n`)
      response.end('data: [DONE]\n\n')
    }
    if (model === 'slow') {
      const timer = setTimeout(respond, 30_000)
      response.on('close', () => clearTimeout(timer))
    } else respond()
  })
  server.on('connection', (socket) => { sockets.add(socket); socket.once('close', () => sockets.delete(socket)) })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const patch = join(root, 'models.json')
    await writeFile(patch, JSON.stringify([
      { id: 'llm-pi-ai', name: '@deepseek-ai/dsh-llm-pi-ai', config: { providers: { 'bridge-test': {
        api: 'openai-completions', baseURL: `http://127.0.0.1:${server.address().port}/v1`,
        compat: { supportsUsageInStreaming: true },
        headers: { Authorization: 'Bearer local-test-placeholder' }, retryPolicy: { mode: 'normal', maxRetries: 0 },
        models: ['model-a', 'model-b', 'length', 'slow', 'rate-limit'].map((id) => ({ id })),
      } } } },
      { id: 'agent-default-model', name: '@deepseek-ai/dsh-agent-default-model', config: { provider: 'bridge-test', model: 'model-a' } },
    ]))
    const exitCode = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [fileURLToPath(new URL('./sandbox.mjs', import.meta.url)), '--', process.execPath, script, '--inside'], {
        // homedir() reads USERPROFILE on Windows, HOME elsewhere; both point away from the real keys.
        env: { ...process.env, HOME: join(root, 'isolated-home'), USERPROFILE: join(root, 'isolated-home'), DSH_SANDBOX_MODEL_PATCH: patch }, stdio: 'inherit',
      })
      child.once('error', reject)
      child.once('exit', resolve)
    })
    assert.equal(exitCode, 0, 'sandbox integration checks failed')
    assert.ok(calls.title > 0, 'verification must include auxiliary title calls with distinct usage')
    console.log(JSON.stringify({ providerCalls: calls, auxiliaryTitleUsageExcluded: true }))
  } finally {
    for (const socket of sockets) socket.destroy()
    await new Promise((resolve) => server.close(resolve))
    await rm(root, { recursive: true, force: true })
  }
}
