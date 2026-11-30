import assert from 'node:assert/strict'
import { test } from 'node:test'
import { waitFor } from '../src/wait.js'
import { manualClock, observable } from './helpers.js'

const positive = (value) => (value > 0 ? value : undefined)

test('a value that is already there resolves at once', async () => {
  const clock = manualClock()
  assert.equal(await waitFor(observable(5), positive, clock.schedule, 100), 5)
  assert.equal(clock.pendingCount(), 0)
})

test('a value that arrives later resolves the wait', async () => {
  const source = observable(0)
  const waiting = waitFor(source, positive, manualClock().schedule, 100)
  source.set(7)
  assert.equal(await waiting, 7)
  assert.equal(source.listenerCount(), 0)
})

test('the timeout resolves with undefined and releases the subscription', async () => {
  const source = observable(0)
  const clock = manualClock()
  const waiting = waitFor(source, positive, clock.schedule, 100)
  clock.expire()
  assert.equal(await waiting, undefined)
  assert.equal(source.listenerCount(), 0)
})

test('the timeout is scheduled with the given duration', async () => {
  const durations = []
  const waiting = waitFor(observable(1), positive, (callback, ms) => { durations.push(ms); return () => {} }, 321)
  await waiting
  assert.deepEqual(durations, [321])
})

test('a snapshot that cannot be read rejects the wait and releases everything', async () => {
  const clock = manualClock()
  let released = 0
  const source = { getSnapshot: () => { throw new Error('boom') }, subscribe: () => () => { released++ } }
  await assert.rejects(waitFor(source, positive, clock.schedule, 100), /boom/)
  assert.equal(released, 1)
  assert.equal(clock.pendingCount(), 0)
})
