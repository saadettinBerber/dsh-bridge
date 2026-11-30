import assert from 'node:assert/strict'
import { test } from 'node:test'
import { awaitEventsAfter } from '../src/turn-waiter.js'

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
