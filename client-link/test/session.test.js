import assert from 'node:assert/strict'
import { test } from 'node:test'
import { listSettled, openSession } from '../src/session.js'
import { manualClock, observable } from './helpers.js'

const READY = (...ids) => ({ phase: 'ready', ids, byId: {} })

function setup(state) {
  const list = observable(state)
  const clock = manualClock()
  const opened = []
  const workspace = { openSession: (id) => opened.push(id) }
  const ports = { sessions: { list }, workspace, schedule: clock.schedule, waitMs: 1000 }
  return { list, clock, opened, ports }
}

test('a listed session is opened', async () => {
  const { opened, ports } = setup(READY('s-1', 's-2'))
  assert.equal(await openSession('s-2', ports), 'opened')
  assert.deepEqual(opened, ['s-2'])
})

test('an id the Host does not list is left alone', async () => {
  const { opened, ports } = setup(READY('s-1'))
  assert.equal(await openSession('s-9', ports), 'unknown')
  assert.deepEqual(opened, [])
})

test('an empty ready list knows no session', async () => {
  const { opened, ports } = setup(READY())
  assert.equal(await openSession('s-1', ports), 'unknown')
  assert.deepEqual(opened, [])
})

test('a list that is not loaded yet is waited for', async () => {
  const { list, opened, ports } = setup({ phase: 'pending', ids: [], byId: {} })
  const outcome = openSession('s-1', ports)
  await Promise.resolve()
  assert.deepEqual(opened, [])
  list.set(READY('s-1'))
  assert.equal(await outcome, 'opened')
  assert.deepEqual(opened, ['s-1'])
})

test('an id listed only by a later pending state is not opened early', async () => {
  const { list, opened, ports } = setup({ phase: 'pending', ids: ['s-1'], byId: {} })
  const outcome = openSession('s-1', ports)
  list.set({ phase: 'pending', ids: ['s-1', 's-2'], byId: {} })
  assert.deepEqual(opened, [])
  list.set(READY('s-1'))
  assert.equal(await outcome, 'opened')
})

test('a list that never arrives ends the wait without opening anything', async () => {
  const { list, clock, opened, ports } = setup({ phase: 'pending', ids: [], byId: {} })
  const outcome = openSession('s-1', ports)
  clock.expire()
  assert.equal(await outcome, 'unavailable')
  list.set(READY('s-1'))
  assert.deepEqual(opened, [])
})

test('the wait releases its subscription and its timer after the list arrived', async () => {
  const { list, clock, ports } = setup({ phase: 'pending', ids: [], byId: {} })
  const outcome = openSession('s-1', ports)
  list.set(READY('s-1'))
  await outcome
  assert.equal(list.listenerCount(), 0)
  assert.equal(clock.pendingCount(), 0)
})

test('the wait releases its subscription after the timeout', async () => {
  const { list, clock, ports } = setup({ phase: 'pending', ids: [], byId: {} })
  const outcome = openSession('s-1', ports)
  clock.expire()
  await outcome
  assert.equal(list.listenerCount(), 0)
})

test('the session is opened once however often the list changes', async () => {
  const { list, opened, ports } = setup({ phase: 'pending', ids: [], byId: {} })
  const outcome = openSession('s-1', ports)
  list.set(READY('s-1'))
  list.set(READY('s-1', 's-2'))
  await outcome
  assert.deepEqual(opened, ['s-1'])
})

test('a list without ids knows no session', async () => {
  for (const state of [{ phase: 'ready' }, { phase: 'ready', ids: null }, { phase: 'ready', ids: 'session' }]) {
    const { opened, ports } = setup(state)
    assert.equal(await openSession('s-1', ports), 'unknown')
    assert.deepEqual(opened, [])
  }
})

test('a missing or odd list state waits and ends as unavailable', async () => {
  for (const state of [undefined, null, {}, { phase: 'pending' }, { phase: 'READY', ids: ['s-1'] }]) {
    const { clock, opened, ports } = setup(state)
    const outcome = openSession('s-1', ports)
    clock.expire()
    assert.equal(await outcome, 'unavailable')
    assert.deepEqual(opened, [])
  }
})

test('a navigation that throws is reported, not raised', async () => {
  const { ports } = setup(READY('s-1'))
  ports.workspace = { openSession: () => { throw new Error('boom') } }
  assert.equal(await openSession('s-1', ports), 'failed: boom')
})

test('a settled list resolves true only after the settle time has passed', async () => {
  const { clock, ports } = setup(READY('s-1'))
  let result
  listSettled({ ...ports, settleMs: 250 }).then((settled) => { result = settled })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(result, undefined)
  assert.deepEqual(clock.delays(), [250])
  clock.fire(250)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(result, true)
})

test('a list that arrives later starts the settle time then', async () => {
  const { list, clock, ports } = setup({ phase: 'pending', ids: [], byId: {} })
  const settled = listSettled({ ...ports, settleMs: 250 })
  assert.deepEqual(clock.delays(), [1000])
  list.set(READY())
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(clock.delays(), [250])
  clock.fire(250)
  assert.equal(await settled, true)
})

test('a list that never arrives is not settled', async () => {
  const { clock, ports } = setup({ phase: 'pending', ids: [], byId: {} })
  const settled = listSettled(ports)
  clock.expire()
  assert.equal(await settled, false)
})
