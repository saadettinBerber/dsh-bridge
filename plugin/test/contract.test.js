import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Readable } from 'node:stream'
import { mkdtemp, mkdir, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHandlers } from '../src/handlers.js'
import { createBridgeRoute } from '../src/route.js'
import { BridgeError, fromRemoteError } from '../src/errors.js'
import { TURN_ERROR_CODES } from '../src/contract.js'
import { BUILT_AGAINST_DSH } from '../src/version-check.js'
import { runtime } from './helpers/runtime.js'

function setup({ compatible = true, maxPollMs = 50 } = {}) {
  const { ctx, state, requestApproval, finishTurn } = runtime()
  const handlers = createHandlers(ctx, { maxPollMs })
  const installed = compatible ? BUILT_AGAINST_DSH : 'other'
  const versionReport = { builtAgainst: BUILT_AGAINST_DSH, installed, compatible }
  const bridge = createBridgeRoute({ pathPrefix: '/bridge', token: 'test-only-token', versionReport })
  bridge.attach(handlers)
  async function call(name, body = {}, { method = 'POST', token = 'test-only-token', text } = {}) {
    const request = Object.assign(Readable.from([Buffer.from(text ?? JSON.stringify(body))]), { method, url: `/bridge/${name}`, headers: { authorization: `Bearer ${token}` } })
    const result = {}
    await bridge.route.handler(request, { writeHead: (status) => { result.status = status }, end: (value) => { result.body = JSON.parse(value) } })
    return result
  }
  return { ctx, state, handlers, bridge, call, requestApproval, finishTurn }
}

test('health exposes the same version fields while ready and while incompatible', async () => {
  for (const compatible of [true, false]) {
    const { call } = setup({ compatible })
    const { status, body } = await call('health')
    assert.equal(status, 200)
    assert.equal(body.ready, compatible)
    assert.equal(body.contractVersion, 1)
    assert.equal(body.bridgeVersion, '0.7.0')
    assert.equal(body.pid, process.pid)
    assert.equal(body.pluginVersion, body.bridgeVersion)
    assert.equal(body.dshVersion, compatible ? BUILT_AGAINST_DSH : 'other')
    if (!compatible) assert.deepEqual((await call('sessions')).body.error.code, 'not-ready')
  }
})

test('HTTP errors use one envelope for authentication, routing, parsing, size and unexpected errors', async () => {
  const { call, bridge } = setup()
  bridge.attach({ broken: () => { throw new Error('private diagnostic') }, secret: () => { throw new BridgeError('test-only-token', { status: 400, code: 'bad-request' }) } })
  for (const [route, options, status, code] of [
    ['health', { token: '' }, 401, 'unauthorized'],
    ['health', { method: 'GET' }, 405, 'method-not-allowed'],
    ['unknown', {}, 404, 'not-found'], ['constructor', {}, 404, 'not-found'],
    ['health', { text: '{invalid' }, 400, 'bad-request'], ['health', { text: 'null' }, 400, 'bad-request'],
    ['health', { text: '[]' }, 400, 'bad-request'], ['health', { text: '0' }, 400, 'bad-request'],
    ['health', { text: ' '.repeat(1_000_001) }, 413, 'too-large'], ['broken', {}, 500, 'internal'],
  ]) {
    const response = await call(route, {}, options)
    assert.equal(response.status, status, route)
    assert.equal(response.body.error.code, code, route)
    assert.equal(typeof response.body.error.message, 'string')
    assert.deepEqual(Object.keys(response.body), ['error'])
  }
  assert.equal((await call('secret')).body.error.message, '[redacted]')
})

test('DSH remote failures map to stable HTTP status and error.code', async () => {
  const { bridge, call } = setup()
  for (const [remoteCode, status, code] of [
    ['session/not-found', 404, 'session-not-found'], ['workspace/not-found', 404, 'not-found'],
    ['session/writer-held', 409, 'session-busy'], ['session/agent-busy', 409, 'session-busy'], ['workspace/session-active', 409, 'session-busy'],
    ['session/model-unavailable', 422, 'model-unavailable'], ['session/projections-unavailable', 503, 'not-ready'],
    ['gateway/bad-request', 400, 'bad-request'], ['gateway/internal', 500, 'internal'],
  ]) {
    bridge.attach({ failed: () => { throw fromRemoteError(Object.assign(new Error('failure'), { code: remoteCode, isDSHRemoteError: true })) } })
    const result = await call('failed')
    assert.equal(result.status, status)
    assert.equal(result.body.error.code, code)
  }
})

test('four simultaneous creations reuse a workspace and preserve global and session models', async () => {
  const { call, state } = setup()
  const created = await Promise.all([0, 1, 2, 3].map((i) => call('session/create', { cwd: '/tmp/bridge-unit/shared', provider: 'local', model: `model-${i}`, reasoningEffort: 'low' })))
  assert.equal(state.workspaceCreates, 1)
  assert.equal(new Set(created.map((response) => response.body.workspaceId)).size, 1)
  assert.deepEqual(state.defaultSelection, { provider: 'original', model: 'default-model' })
  assert.equal(state.saves, 0)
  const outcomes = await Promise.all(created.map(({ body }) => call('session/send', { sessionId: body.sessionId, text: 'hello' })))
  assert.deepEqual(outcomes.map(({ body }) => body.answer), ['model-0', 'model-1', 'model-2', 'model-3'])
  assert.ok(outcomes.every(({ body }) => body.status === 'done'))
  const inherited = await call('session/create')
  assert.equal(inherited.body.provider, 'original')
  assert.equal(inherited.body.model, 'default-model')
  assert.equal(state.saves, 0)
})

test('unavailable model archives the failed session and removes only its new workspace', async () => {
  const { call, state } = setup()
  const result = await call('session/create', { cwd: '/tmp/bridge-unit/failure', provider: 'local', model: 'missing' })
  assert.equal(result.status, 422)
  assert.equal(result.body.error.code, 'model-unavailable')
  assert.equal(state.archived.size, 1)
  assert.equal(state.workspaces.length, 0)
  assert.deepEqual((await call('sessions')).body.items, [])
  const valid = (await call('session/create', { cwd: '/tmp/bridge-unit/shared' })).body
  await call('session/create', { cwd: '/tmp/bridge-unit/shared', provider: 'local', model: 'missing' })
  assert.equal(state.workspaces[0].id, valid.workspaceId)
})

test('archive cleanup preserves a workspace used by any other session, including archived ones', async () => {
  const { call, state } = setup()
  const first = (await call('session/create', { cwd: '/tmp/bridge-unit/shared' })).body
  const second = (await call('session/create', { cwd: '/tmp/bridge-unit/shared' })).body
  const retained = await call('session/archive', { sessionId: first.sessionId, stop: true, removeWorkspace: true })
  assert.deepEqual(retained.body.removedWorkspaceIds, [])
  await call('session/archive', { sessionId: second.sessionId, removeWorkspace: true })
  assert.equal(state.workspaces.length, 1)
  const solo = (await call('session/create', { cwd: '/tmp/bridge-unit/solo' })).body
  const removed = await call('session/archive', { sessionId: solo.sessionId, stop: true, removeWorkspace: true })
  assert.deepEqual(removed.body.removedWorkspaceIds, [solo.workspaceId])
  assert.equal(state.workspaces.length, 1)
})

test('same-session competing send is 409; timeout keeps the turn running; cancel ends it', async () => {
  const { call, state } = setup({ maxPollMs: 10 })
  state.promptDelay = null
  const { sessionId } = (await call('session/create')).body
  const responses = await Promise.all([0, 1].map(() => call('session/send', { sessionId, text: 'hello', waitMs: 240_000 })))
  assert.deepEqual(responses.map((response) => response.status).sort(), [200, 409])
  assert.equal(responses.find((response) => response.status === 409).body.error.code, 'session-busy')
  const running = responses.find((response) => response.status === 200).body
  assert.equal(running.status, 'running')
  assert.equal((await call('session/status', { sessionId })).body.running, true)
  assert.equal((await call('session/send', { sessionId, text: 'duplicate' })).status, 409)
  assert.equal((await call('session/archive', { sessionId })).status, 409)
  const waiting = call('session/wait', { sessionId, rpcId: running.rpcId })
  assert.equal((await call('session/cancel', { sessionId })).body.accepted, true)
  const outcome = (await waiting).body
  assert.equal(outcome.status, 'done')
  assert.deepEqual(outcome.reason, { kind: 'aborted', reason: { kind: 'user' } })
  assert.equal((await call('session/status', { sessionId })).body.running, false)
})

test('send and wait retain structured provider errors without parsing human messages', async () => {
  const { call, state } = setup()
  for (const code of [...TURN_ERROR_CODES, 'FUTURE_CODE']) {
    state.failure = { code, message: 'opaque human message', providerBody: 'not part of the contract' }
    const { sessionId } = (await call('session/create')).body
    const sent = (await call('session/send', { sessionId, text: 'hello' })).body
    const waited = (await call('session/wait', { sessionId, rpcId: sent.rpcId })).body
    const expected = { kind: 'error', error: { code: code === 'FUTURE_CODE' ? 'UNKNOWN' : code, message: 'opaque human message' } }
    assert.deepEqual(sent.reason, expected)
    assert.deepEqual(waited.reason, expected)
  }
})

test('completed send and wait return the same aggregated main-turn usage', async () => {
  const { call, state } = setup()
  state.assistantMessages = [
    { text: 'tool step', usage: { inputTokens: 9, outputTokens: 2, totalTokens: 12, cacheReadTokens: 1, cacheWriteTokens: 0, reasoningTokens: 1 }, finishReason: 'tool-calls' },
    { text: 'final', usage: { inputTokens: 4, outputTokens: 3, totalTokens: 8, cacheReadTokens: 1, cacheWriteTokens: 0, reasoningTokens: 2 }, finishReason: 'stop' },
  ]
  const { sessionId } = (await call('session/create')).body
  const sent = (await call('session/send', { sessionId, text: 'hello' })).body
  const waited = (await call('session/wait', { sessionId, rpcId: sent.rpcId })).body
  assert.deepEqual(sent.usage, { inputTokens: 13, outputTokens: 5, totalTokens: 20, cacheReadTokens: 2, cacheWriteTokens: 0, reasoningTokens: 3, finish: 'stop' })
  assert.deepEqual(waited.usage, sent.usage)
})

test('completed send and wait normalize a preserved max-token finish to length', async () => {
  const { call, state } = setup()
  state.assistantMessages = [{ text: 'answer', usage: { inputTokens: 12, outputTokens: 4 }, finishReason: 'max-tokens' }]
  const { sessionId } = (await call('session/create')).body
  const sent = (await call('session/send', { sessionId, text: 'hello' })).body
  const waited = (await call('session/wait', { sessionId, rpcId: sent.rpcId })).body
  assert.deepEqual(sent.usage, { inputTokens: 12, outputTokens: 4, finish: 'length' })
  assert.deepEqual(waited.usage, sent.usage)
})

test('completed send and wait omit unavailable usage counters and finish reasons', async () => {
  const { call, state } = setup()
  state.assistantMessages = [{ text: 'answer', usage: { inputTokens: 12 }, finishReason: 'provider-specific' }]
  const { sessionId } = (await call('session/create')).body
  const sent = (await call('session/send', { sessionId, text: 'hello' })).body
  const waited = (await call('session/wait', { sessionId, rpcId: sent.rpcId })).body
  assert.deepEqual(sent.usage, { inputTokens: 12 })
  assert.deepEqual(waited.usage, sent.usage)
})

test('invalid fields and unknown sessions fail before mutating state', async () => {
  const { call, state } = setup()
  for (const body of [{ cwd: 3 }, { cwd: '/tmp/a', workspaceId: 'w' }, { provider: 'p' }, { model: 'm' }, { reasoningEffort: 'low' }, { waitMs: -1 }, { waitMs: '3' }, { stop: 'yes' }, { agentPreset: '' }]) {
    const result = await call('session/create', body)
    assert.equal(result.status, 400, JSON.stringify(body))
    assert.equal(result.body.error.code, 'bad-request')
  }
  assert.equal(state.sessions.size, 0)
  for (const route of ['wait', 'status', 'cancel', 'archive', 'unarchive', 'read', 'send', 'commands']) {
    const result = await call(`session/${route}`, { sessionId: 'missing', text: 'hello' })
    assert.equal(result.status, 404, route)
    assert.equal(result.body.error.code, 'session-not-found')
  }
})

test('provider error messages cannot echo the bearer token', async () => {
  const { call, state } = setup()
  state.failure = { code: 'TRANSPORT', message: 'echo test-only-token' }
  const { sessionId } = (await call('session/create')).body
  const outcome = await call('session/send', { sessionId, text: 'hello' })
  assert.equal(outcome.body.reason.error.message, 'echo [redacted]')
})

test('workspace creation and deletion recognize canonical paths and older symlink registrations', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'bridge-path-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const actual = join(root, 'actual')
  const alias = join(root, 'alias')
  await mkdir(actual)
  await symlink(actual, alias, 'junction') // a junction needs no admin rights on Windows; other systems ignore the type
  const { call, state } = setup()
  state.workspaces.push({ id: 'older-alias', path: alias, sessionIds: new Set() })
  const result = await call('workspace/create', { path: actual })
  assert.equal(result.body.created, false)
  assert.equal(result.body.workspace.workspaceId, 'older-alias')
  assert.equal(state.workspaceCreates, 0)
  assert.equal((await call('workspace/delete', { path: actual })).status, 200)
  assert.equal(state.workspaces.length, 0)
})

test('session/send returns waiting_approval with issues; session/approvals and session/approval/decide resume to done', async () => {
  const { ctx, state, call, requestApproval, finishTurn } = setup({ maxPollMs: 500 })
  state.promptDelay = null
  const { sessionId } = (await call('session/create')).body
  const session = ctx.sessions.get(sessionId)

  let triggered = false
  let approvalPromise
  const unlisten = ctx.on('session/event', () => {
    const events = session.snapshotEvents()
    if (events.some((e) => e.type === 'user/message') && !triggered) {
      triggered = true
      session.append('tool/call', { callId: 'c1', name: 'read', arguments: '{"path":"protected.env"}' })
      session.append('tool/result', { turn: 1, callId: 'c1', message: { isError: true, content: [{ type: 'text', text: 'EACCES' }] } })
      session.append('approval/asked', { id: 'ask-route-1', toolName: 'bash', callId: 'c2', reason: 'needs shell' })
      approvalPromise = requestApproval(sessionId, { toolName: 'bash', callId: 'c2', reason: 'needs shell' })
    }
  })

  const sent = await call('session/send', { sessionId, text: 'deploy', waitMs: 500 })
  unlisten()
  assert.equal(sent.status, 200)
  assert.equal(sent.body.status, 'waiting_approval')
  assert.equal(sent.body.pendingApprovals.length, 1)
  assert.equal(sent.body.pendingApprovals[0].requestId, 'ask-route-1')
  assert.equal(sent.body.issues.length, 1)
  assert.equal(sent.body.issues[0].kind, 'tool_error')

  const statusRes = await call('session/status', { sessionId })
  assert.equal(statusRes.status, 200)
  assert.equal(statusRes.body.pendingApprovals.length, 1)

  const listRes = await call('session/approvals', { sessionId })
  assert.equal(listRes.status, 200)
  assert.equal(listRes.body.sessionId, sessionId)
  assert.equal(listRes.body.items.length, 1)
  assert.equal(listRes.body.items[0].requestId, 'ask-route-1')

  const decided = await call('session/approval/decide', { sessionId, requestId: 'ask-route-1', decision: 'allowed-once' })
  assert.equal(decided.status, 200)
  assert.deepEqual(decided.body, { sessionId, requestId: 'ask-route-1', outcome: 'allowed-once' })
  assert.equal(await approvalPromise, 'allowed-once')
  session.append('approval/decided', { id: 'ask-route-1', outcome: 'allowed-once' })

  const waitPromise = call('session/wait', { sessionId, rpcId: sent.body.rpcId, waitMs: 500 })
  queueMicrotask(() => finishTurn(sessionId))
  const done = await waitPromise
  assert.equal(done.status, 200)
  assert.equal(done.body.status, 'done')
  assert.equal(done.body.issues.length, 1)
  assert.equal(done.body.issues[0].toolName, 'read')
})

test('slash-command turns return waiting_approval when a command-triggered turn hits a pending approval', async () => {
  const { ctx, call, requestApproval } = setup({ maxPollMs: 500 })
  const { sessionId } = (await call('session/create')).body
  let approvalPromise
  ctx.commands = {
    find: (_agent, name) => (name === 'plan' ? { name: 'plan', input: { hint: '<task>' } } : undefined),
    execute: async (agent) => {
      agent.status = 'running'
      agent.session.append('command/run', { commandId: 'cmd-1' })
      agent.session.append('agent/inbox/spliced', { inserted: [{ id: 'msg-cmd-1', role: 'user' }] })
      agent.session.append('command/done', { commandId: 'cmd-1' })
      agent.session.append('turn/start', { turn: 1 })
      agent.session.append('user/message', { id: 'msg-cmd-1', content: [] })
      agent.session.append('approval/asked', { id: 'ask-cmd-1', toolName: 'bash', callId: 'c1', reason: 'plan needs shell' })
      approvalPromise = requestApproval(agent.id, { toolName: 'bash', callId: 'c1', reason: 'plan needs shell' })
      return { commandId: 'cmd-1', result: { kind: 'success', text: 'Plan started' } }
    },
  }

  const sent = await call('session/send', { sessionId, text: '/plan deploy', waitMs: 500 })

  assert.equal(sent.status, 200)
  assert.equal(sent.body.status, 'waiting_approval')
  assert.equal(sent.body.messageId, 'msg-cmd-1')
  assert.deepEqual(sent.body.command, { name: 'plan', commandId: 'cmd-1', kind: 'success', text: 'Plan started' })
  assert.equal(sent.body.pendingApprovals.length, 1)
  assert.equal(sent.body.pendingApprovals[0].requestId, 'ask-cmd-1')

  const decided = await call('session/approval/decide', { sessionId, requestId: 'ask-cmd-1', decision: 'allowed-once' })
  assert.equal(decided.status, 200)
  assert.equal(await approvalPromise, 'allowed-once')
})

test('session/approval/decide validates requestId, decision, and session existence', async () => {
  const { call } = setup()
  const { sessionId } = (await call('session/create')).body

  for (const [label, route, body, status, code] of [
    ['blank requestId', 'session/approval/decide', { sessionId, decision: 'allow', requestId: '' }, 400, 'bad-request'],
    ['unknown decision', 'session/approval/decide', { sessionId, decision: 'always' }, 400, 'bad-request'],
    ['prototype decision key', 'session/approval/decide', { sessionId, decision: 'toString' }, 400, 'bad-request'],
    ['missing decision', 'session/approval/decide', { sessionId }, 400, 'bad-request'],
    ['unknown session on decide', 'session/approval/decide', { sessionId: 'missing', decision: 'allow' }, 404, 'session-not-found'],
    ['unknown session on approvals', 'session/approvals', { sessionId: 'missing' }, 404, 'session-not-found'],
  ]) {
    const response = await call(route, body)
    assert.equal(response.status, status, label)
    assert.equal(response.body.error.code, code, label)
  }
})
