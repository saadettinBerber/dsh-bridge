import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createApprovalBroker } from '../src/approval-broker.js'
import { runtime } from './helpers/runtime.js'

test('headless mode ignores unavailable next(), exposes cloned metadata, and settles on bridge decision', async (t) => {
  const { ctx, requestApproval, unload, liveEffects } = runtime()
  const broker = createApprovalBroker(ctx)
  t.after(() => broker.dispose())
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

  unload()
  assert.equal(liveEffects(), 0)
})

test('headless mode ignores a rejecting downstream next() and settles on bridge decision', async (t) => {
  const { ctx, requestApproval } = runtime()
  const broker = createApprovalBroker(ctx)
  t.after(() => broker.dispose())
  const { sessionId } = await ctx.sessionController.create({})
  const unlistenFailing = ctx.on('approval/request', () => Promise.reject(new Error('no browser')))
  t.after(() => unlistenFailing())

  const pendingOutcome = requestApproval(sessionId, { toolName: 'write', reason: 'edit file' })
  const [onlyPending] = broker.list(sessionId)
  const rejected = broker.decide({ sessionId, decision: 'reject' })

  assert.equal(rejected.outcome, 'rejected')
  assert.equal(rejected.requestId, onlyPending.requestId)
  assert.equal(await pendingOutcome, 'rejected')
})

test('browser next() decision settles the race cleanly and notifies listeners', async () => {
  for (const browserOutcome of ['allowed-once', 'rejected', 'cancelled']) {
    const { ctx, state, requestApproval } = runtime()
    const broker = createApprovalBroker(ctx)
    try {
      const { sessionId } = await ctx.sessionController.create({})
      const events = []
      const unsubscribe = broker.onChange(() => events.push(broker.list(sessionId).length))
      let resolveBrowser
      state.browserApproval = () => new Promise((resolve) => { resolveBrowser = resolve })

      const pendingOutcome = requestApproval(sessionId, { toolName: 'bash', callId: 'c-browser' })
      await nextMicrotask()
      resolveBrowser(browserOutcome)

      assert.equal(await pendingOutcome, browserOutcome, browserOutcome)
      assert.deepEqual(broker.list(sessionId), [], browserOutcome)
      assert.deepEqual(events, [1, 0], browserOutcome)
      unsubscribe()
    } finally {
      broker.dispose()
    }
  }
})

test('bridge decision settles once even when browser next() resolves later', async (t) => {
  const { ctx, state, requestApproval } = runtime()
  const broker = createApprovalBroker(ctx)
  t.after(() => broker.dispose())
  const { sessionId } = await ctx.sessionController.create({})
  const changeCounts = []
  broker.onChange(() => changeCounts.push(broker.list(sessionId).length))
  let resolveBrowser
  state.browserApproval = () => new Promise((resolve) => { resolveBrowser = resolve })

  const pendingOutcome = requestApproval(sessionId, { toolName: 'bash', callId: 'c-race' })
  await nextMicrotask()
  const decided = broker.decide({ sessionId, decision: 'allow' })
  assert.equal(await pendingOutcome, 'allowed-once')
  assert.equal(decided.outcome, 'allowed-once')

  resolveBrowser('rejected')
  await nextMicrotask()
  assert.deepEqual(changeCounts, [1, 0])
  assert.throws(() => broker.decide({ sessionId, decision: 'reject' }), { name: 'BridgeError', status: 404, code: 'not-found' })
})

test('decide auto-selects single pending request and rejects missing, invalid, or ambiguous requests', async (t) => {
  const { ctx, requestApproval } = runtime()
  const broker = createApprovalBroker(ctx)
  t.after(() => broker.dispose())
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
})

test('decide rejects Object.prototype keys like toString with 400 bad-request', async (t) => {
  const { ctx, requestApproval } = runtime()
  const broker = createApprovalBroker(ctx)
  t.after(() => broker.dispose())
  const { sessionId } = await ctx.sessionController.create({})
  const pending = requestApproval(sessionId, { toolName: 'bash', callId: 'c1' })

  assert.throws(
    () => broker.decide({ sessionId, decision: 'toString' }),
    { name: 'BridgeError', status: 400, code: 'bad-request' },
  )
  assert.equal(broker.list(sessionId).length, 1)

  broker.dispose()
  assert.equal(await pending, 'cancelled')
})

test('already-aborted and in-flight abort signals settle pending approvals with cancelled', async (t) => {
  const { ctx, requestApproval } = runtime()
  const broker = createApprovalBroker(ctx)
  t.after(() => broker.dispose())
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
})

test('plugin unload cancels all pending approvals and releases its effect', async (t) => {
  const { ctx, requestApproval, unload, liveEffects } = runtime()
  const broker = createApprovalBroker(ctx)
  t.after(() => broker.dispose())
  const { sessionId } = await ctx.sessionController.create({})

  const p1 = requestApproval(sessionId, { toolName: 'bash', callId: 'c1' })
  const p2 = requestApproval(sessionId, { toolName: 'read', callId: 'c2' })
  assert.equal(broker.list(sessionId).length, 2)

  unload()

  assert.deepEqual(await Promise.all([p1, p2]), ['cancelled', 'cancelled'])
  assert.deepEqual(broker.list(sessionId), [])
  assert.equal(liveEffects(), 0)
})

test('handleRequest passes through unrelated payloads without recording pending approvals', async (t) => {
  const { broker, registeredHandler } = minimalBroker()
  t.after(() => broker.dispose())

  assert.equal(await registeredHandler({ id: 'session-only', snapshotEvents: () => [] }, () => 'delegated'), 'delegated')
  assert.equal(await registeredHandler(undefined), 'unavailable')
  assert.deepEqual(broker.list(), [])
})

test('resolveRequestId ignores already-decided approval/asked events', async (t) => {
  const { broker, registeredHandler } = minimalBroker()
  t.after(() => broker.dispose())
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

function nextMicrotask() {
  return new Promise((resolve) => queueMicrotask(resolve))
}

function minimalBroker() {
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
  return { broker, registeredHandler }
}
