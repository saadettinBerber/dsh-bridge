import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createApprovalBroker } from '../src/approval-broker.js'
import { runtime } from './helpers/runtime.js'

test('headless mode ignores unavailable and rejecting next() and settles on bridge decision', async () => {
  const { ctx, requestApproval, unload, liveEffects } = runtime()
  const broker = createApprovalBroker(ctx)
  const { sessionId } = await ctx.sessionController.create({})
  const session = ctx.sessions.get(sessionId)

  session.append('approval/asked', { id: 'ask-1', toolName: 'bash', callId: 'c1', reason: 'run tests' })
  const pendingOutcome = requestApproval(sessionId, { toolName: 'bash', callId: 'c1', reason: 'run tests' })

  const listed = broker.list(sessionId)
  assert.equal(listed.length, 1)
  assert.equal(listed[0].requestId, 'ask-1')
  assert.equal(listed[0].toolName, 'bash')
  assert.equal(listed[0].callId, 'c1')
  assert.equal(listed[0].reason, 'run tests')
  assert.equal(typeof listed[0].createdAt, 'string')
  listed[0].toolName = 'mutated'
  assert.equal(broker.list(sessionId)[0].toolName, 'bash')

  const decided = broker.decide({ sessionId, requestId: 'ask-1', decision: 'allow' })
  assert.deepEqual(decided, { sessionId, requestId: 'ask-1', outcome: 'allowed-once' })
  assert.equal(await pendingOutcome, 'allowed-once')
  assert.deepEqual(broker.list(sessionId), [])

  // Next rejecting should also be ignored so headless wait continues.
  const { ctx: rejectCtx, requestApproval: requestWithFailingNext } = runtime()
  const rejectBroker = createApprovalBroker(rejectCtx)
  const created = await rejectCtx.sessionController.create({})
  const failingNextPromise = rejectCtx.on('approval/request', () => Promise.reject(new Error('no browser')))
  assert.equal(typeof failingNextPromise, 'function')
  const secondOutcome = requestWithFailingNext(created.sessionId, { toolName: 'write', reason: 'edit file' })
  const [onlyPending] = rejectBroker.list(created.sessionId)
  const rejected = rejectBroker.decide({ sessionId: created.sessionId, decision: 'reject' })
  assert.equal(rejected.outcome, 'rejected')
  assert.equal(rejected.requestId, onlyPending.requestId)
  assert.equal(await secondOutcome, 'rejected')

  unload()
  assert.equal(liveEffects(), 0)
})

test('browser next() decision settles the race cleanly and notifies listeners', async () => {
  for (const browserOutcome of ['allowed-once', 'rejected', 'cancelled']) {
    const { ctx, state, requestApproval } = runtime()
    const broker = createApprovalBroker(ctx)
    const { sessionId } = await ctx.sessionController.create({})
    const events = []
    const unsubscribe = broker.onChange(() => events.push(broker.list(sessionId).length))
    state.browserApproval = () => new Promise((resolve) => setTimeout(() => resolve(browserOutcome), 5))

    const outcome = await requestApproval(sessionId, { toolName: 'bash', callId: 'c-browser' })
    assert.equal(outcome, browserOutcome)
    assert.deepEqual(broker.list(sessionId), [])
    assert.deepEqual(events, [1, 0])
    unsubscribe()
    broker.dispose()
  }
})

test('decide auto-selects single pending request and rejects missing or ambiguous requests', async () => {
  const { ctx, requestApproval } = runtime()
  const broker = createApprovalBroker(ctx)
  const { sessionId } = await ctx.sessionController.create({})
  const other = await ctx.sessionController.create({})

  assert.throws(() => broker.decide({ sessionId, decision: 'allow' }), { name: 'BridgeError', status: 404, code: 'not-found' })
  assert.throws(() => broker.decide({ sessionId, decision: 'always' }), { name: 'BridgeError', status: 400, code: 'bad-request' })

  const p1 = requestApproval(sessionId, { toolName: 'bash', callId: 'c1' })
  const p2 = requestApproval(sessionId, { toolName: 'write', callId: 'c2' })
  const pending = broker.list(sessionId)
  assert.equal(pending.length, 2)

  assert.throws(
    () => broker.decide({ sessionId, decision: 'allow' }),
    (err) => err.name === 'BridgeError' && err.status === 400 && err.code === 'bad-request' && err.details.requestIds.length === 2,
  )
  assert.throws(() => broker.decide({ sessionId: other.sessionId, requestId: pending[0].requestId, decision: 'allow' }), { status: 404, code: 'not-found' })

  broker.decide({ sessionId, requestId: pending[0].requestId, decision: 'allowed-once' })
  assert.equal(await p1, 'allowed-once')
  const auto = broker.decide({ sessionId, decision: 'rejected' })
  assert.equal(auto.requestId, pending[1].requestId)
  assert.equal(await p2, 'rejected')
  broker.dispose()
})

test('abort signal and plugin unload settle pending approvals with cancelled and clean up effects', async () => {
  const { ctx, requestApproval, unload, liveEffects } = runtime()
  const broker = createApprovalBroker(ctx)
  const { sessionId } = await ctx.sessionController.create({})

  const alreadyAborted = new AbortController()
  alreadyAborted.abort()
  assert.equal(await requestApproval(sessionId, { toolName: 'bash', signal: alreadyAborted.signal }), 'cancelled')
  assert.deepEqual(broker.list(sessionId), [])

  const inFlight = new AbortController()
  const abortedPromise = requestApproval(sessionId, { toolName: 'bash', signal: inFlight.signal })
  assert.equal(broker.list(sessionId).length, 1)
  inFlight.abort()
  assert.equal(await abortedPromise, 'cancelled')
  assert.deepEqual(broker.list(sessionId), [])

  const p1 = requestApproval(sessionId, { toolName: 'bash', callId: 'c1' })
  const p2 = requestApproval(sessionId, { toolName: 'read', callId: 'c2' })
  assert.equal(broker.list(sessionId).length, 2)
  unload()
  assert.deepEqual(await Promise.all([p1, p2]), ['cancelled', 'cancelled'])
  assert.deepEqual(broker.list(sessionId), [])
  assert.equal(liveEffects(), 0)
})

test('guards fake ctx.on payloads and ignores already-decided approval/asked events when deriving requestId', async () => {
  let registeredHandler
  const ctx = {
    on: (name, handler) => {
      if (name === 'approval/request') registeredHandler = handler
      return () => {}
    },
    effect: (execute) => {
      const dispose = execute()
      return async () => dispose()
    },
  }
  const broker = createApprovalBroker(ctx)
  assert.equal(await registeredHandler({ id: 'session-only', snapshotEvents: () => [] }, () => 'delegated'), 'delegated')
  assert.equal(await registeredHandler(undefined), 'unavailable')
  assert.deepEqual(broker.list(), [])

  const events = [
    { type: 'approval/asked', seq: 1, data: { id: 'old-ask', toolName: 'bash', callId: 'c1' } },
    { type: 'approval/decided', seq: 2, data: { id: 'old-ask', outcome: 'allowed-once' } },
  ]
  const session = { id: 's-1', snapshotEvents: () => events }
  const pending = registeredHandler({ agent: { id: 's-1', session }, toolName: 'bash', callId: 'c2' }, async () => 'unavailable')
  const [record] = broker.list('s-1')
  assert.notEqual(record.requestId, 'old-ask')
  assert.ok(record.requestId.length > 0)
  broker.dispose()
  assert.equal(await pending, 'cancelled')
})
