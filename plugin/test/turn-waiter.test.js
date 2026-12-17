import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createApprovalBroker } from '../src/approval-broker.js'
import { awaitEventsAfter, awaitTurnEndAfter } from '../src/turn-waiter.js'
import { runtime } from './helpers/runtime.js'

const MINUTE_MS = 60_000

test('unloading the plugin ends a pending wait at once, with nothing new', async () => {
  const { ctx, unload } = quietPluginContext()
  const started = Date.now()
  const pending = awaitEventsAfter(ctx, { sessionId: 's', afterSeq: 0, deadline: started + MINUTE_MS })
  unload()
  assert.deepEqual(await pending, [])
  assert.ok(Date.now() - started < MINUTE_MS)
})

test('a wait that ends on its own releases its unload hook', async () => {
  const { ctx, liveEffects } = quietPluginContext()
  await awaitEventsAfter(ctx, { sessionId: 's', afterSeq: 0, deadline: Date.now() })
  assert.equal(liveEffects(), 0)
})

test('awaitTurnEndAfter returns waiting_approval early when an approval arrives mid-turn and cleans up effects', async (t) => {
  const { ctx, requestApproval, liveEffects } = runtime()
  const approvals = createApprovalBroker(ctx)
  t.after(() => approvals.dispose())
  const { sessionId } = await ctx.sessionController.create({})
  const session = ctx.sessions.get(sessionId)
  session.append('turn/start', { turn: 1 })
  session.append('user/message', { source: { rpcId: 'rpc-1' }, content: [] })
  const afterSeq = session.seq
  session.append('tool/call', { callId: 'c1', name: 'read', arguments: JSON.stringify({ path: 'secret.txt' }) })
  session.append('tool/result', { turn: 1, callId: 'c1', message: { isError: true, content: [{ type: 'text', text: 'permission denied' }] } })

  queueMicrotask(() => {
    session.append('approval/asked', { id: 'ask-1', toolName: 'bash', callId: 'c2', reason: 'run shell' })
    void requestApproval(sessionId, { toolName: 'bash', callId: 'c2', reason: 'run shell' })
  })

  const started = Date.now()
  const outcome = await awaitTurnEndAfter(ctx, { sessionId, rpcId: 'rpc-1', afterSeq, deadline: started + MINUTE_MS, approvals })

  assert.ok(Date.now() - started < MINUTE_MS)
  assert.equal(outcome.status, 'waiting_approval')
  assert.equal(outcome.sessionId, sessionId)
  assert.equal(outcome.rpcId, 'rpc-1')
  assert.equal(outcome.afterSeq, afterSeq)
  assert.equal(outcome.pendingApprovals.length, 1)
  assert.equal(outcome.pendingApprovals[0].requestId, 'ask-1')
  assert.equal(outcome.issues.length, 1)
  assert.equal(outcome.issues[0].kind, 'tool_error')
  assert.equal(outcome.issues[0].target, 'secret.txt')
  assert.equal(liveEffects(), 1)
})

test('awaitTurnEndAfter returns waiting_approval immediately when an approval is already pending', async (t) => {
  const { ctx, requestApproval, liveEffects } = runtime()
  const approvals = createApprovalBroker(ctx)
  t.after(() => approvals.dispose())
  const { sessionId } = await ctx.sessionController.create({})
  const session = ctx.sessions.get(sessionId)
  session.append('turn/start', { turn: 1 })
  session.append('user/message', { source: { rpcId: 'rpc-now' }, content: [] })
  const afterSeq = session.seq
  session.append('approval/asked', { id: 'ask-now', toolName: 'bash', callId: 'c1', reason: 'run immediately' })
  const pendingReq = requestApproval(sessionId, { toolName: 'bash', callId: 'c1', reason: 'run immediately' })

  const outcome = await awaitTurnEndAfter(ctx, { sessionId, rpcId: 'rpc-now', afterSeq, deadline: Date.now() + MINUTE_MS, approvals })

  assert.equal(outcome.status, 'waiting_approval')
  assert.equal(outcome.pendingApprovals.length, 1)
  assert.equal(outcome.pendingApprovals[0].requestId, 'ask-now')
  assert.equal(liveEffects(), 1)
  approvals.dispose()
  await pendingReq
})

test('awaitTurnEndAfter ignores approval changes belonging to other sessions', async (t) => {
  const { ctx, requestApproval } = runtime()
  const approvals = createApprovalBroker(ctx)
  t.after(() => approvals.dispose())
  const { sessionId: sessionA } = await ctx.sessionController.create({})
  const { sessionId: sessionB } = await ctx.sessionController.create({})
  const logA = ctx.sessions.get(sessionA)
  logA.append('turn/start', { turn: 1 })
  logA.append('user/message', { source: { rpcId: 'rpc-a' }, content: [] })
  const afterSeq = logA.seq

  const waiting = awaitTurnEndAfter(ctx, { sessionId: sessionA, rpcId: 'rpc-a', afterSeq, deadline: Date.now() + MINUTE_MS, approvals })
  let probesA = 0
  const originalSnapshot = logA.snapshotEvents.bind(logA)
  logA.snapshotEvents = (from) => {
    probesA++
    return originalSnapshot(from)
  }

  const otherPending = requestApproval(sessionB, { toolName: 'bash', callId: 'c-other' })
  approvals.decide({ sessionId: sessionB, decision: 'allow' })
  assert.equal(await otherPending, 'allowed-once')
  assert.equal(probesA, 0)

  logA.append('assistant/message', { turn: 1, message: { content: [{ type: 'text', text: 'session A done' }] } })
  logA.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
  const outcome = await waiting

  assert.equal(outcome.status, 'done')
  assert.equal(outcome.answer, 'session A done')
})

test('awaitTurnEndAfter includes live issues when returning running on timeout', async (t) => {
  const { ctx } = runtime()
  const approvals = createApprovalBroker(ctx)
  t.after(() => approvals.dispose())
  const { sessionId } = await ctx.sessionController.create({})
  const session = ctx.sessions.get(sessionId)
  session.append('turn/start', { turn: 1 })
  session.append('user/message', { source: { rpcId: 'rpc-2' }, content: [] })
  const afterSeq = session.seq
  session.append('tool/call', { callId: 'c1', name: 'bash', arguments: '{"command":"cat x"}' })
  session.append('tool/result', { turn: 1, callId: 'c1', message: { isError: true, content: [{ type: 'text', text: 'failed' }] } })

  const running = await awaitTurnEndAfter(ctx, { sessionId, rpcId: 'rpc-2', afterSeq, deadline: Date.now(), approvals })

  assert.equal(running.status, 'running')
  assert.equal(running.issues.length, 1)
  assert.equal(running.issues[0].toolName, 'bash')
})

test('awaitTurnEndAfter prioritizes done over a pending approval', async (t) => {
  const { ctx, requestApproval } = runtime()
  const approvals = createApprovalBroker(ctx)
  t.after(() => approvals.dispose())
  const { sessionId } = await ctx.sessionController.create({})
  const session = ctx.sessions.get(sessionId)
  session.append('turn/start', { turn: 1 })
  session.append('user/message', { source: { rpcId: 'rpc-3' }, content: [] })
  const afterSeq = session.seq
  session.append('tool/call', { callId: 'c1', name: 'bash', arguments: '{"command":"cat x"}' })
  session.append('tool/result', { turn: 1, callId: 'c1', message: { isError: true, content: [{ type: 'text', text: 'failed' }] } })

  const pendingReq = requestApproval(sessionId, { toolName: 'bash', callId: 'c2' })
  session.append('assistant/message', { turn: 1, message: { content: [{ type: 'text', text: 'finished anyway' }] } })
  session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })

  const done = await awaitTurnEndAfter(ctx, { sessionId, rpcId: 'rpc-3', afterSeq, deadline: Date.now() + MINUTE_MS, approvals })

  assert.equal(done.status, 'done')
  assert.equal(done.answer, 'finished anyway')
  assert.equal(done.issues.length, 1)
  approvals.dispose()
  await pendingReq
})

/** A session with no events, inside a plugin scope that runs its effect disposers on unload, like Cordis. */
function quietPluginContext() {
  const disposers = new Set()
  const ctx = {
    sessions: { get: () => ({ snapshotEvents: () => [] }) },
    on: () => () => {},
    effect: (execute) => {
      const dispose = execute()
      disposers.add(dispose)
      return async () => { if (disposers.delete(dispose)) dispose() }
    },
  }
  return { ctx, unload: () => { for (const dispose of [...disposers]) { disposers.delete(dispose); dispose() } }, liveEffects: () => disposers.size }
}
