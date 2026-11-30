import assert from 'node:assert/strict'
import { test } from 'node:test'
import { followLink } from '../src/link.js'
import { SETTLE_MS } from '../src/session.js'
import { manualClock, observable } from './helpers.js'

class FakeKeyboardEvent extends Event {
  constructor(type, init) {
    const { bubbles, cancelable, ...keys } = init
    super(type, { bubbles, cancelable })
    Object.assign(this, keys)
  }
}

const BINDING = { code: 'Comma', modifiers: ['alt', 'meta'] }

const BOUND = [{ id: 'settings.open', binding: BINDING }]

/** A page at `/app` with the given query; records address rewrites and the keys pressed on its body. */
function setup({ search, hash = '', ids = ['s-1'], phase = 'ready', rows = BOUND }) {
  const body = new EventTarget()
  const keys = []
  body.addEventListener('keydown', (event) => keys.push(event.code))
  const rewrites = []
  const win = {
    location: { pathname: '/app', search, hash },
    history: { state: { kept: true }, replaceState: (...args) => rewrites.push(args) },
    document: { body },
    KeyboardEvent: FakeKeyboardEvent,
  }
  const clock = manualClock()
  const opened = []
  const list = observable({ phase, ids, byId: {} })
  const catalog = observable(rows)
  const ports = {
    sessions: { list },
    workspace: { openSession: (id) => opened.push(id) },
    shortcuts: { catalog },
    schedule: clock.schedule,
  }
  return { win, ports, rewrites, keys, opened, clock, list, catalog }
}

test('a session link opens the session and clears the link from the address', async () => {
  const { win, ports, opened, rewrites } = setup({ search: '?dsh-session=s-1' })
  assert.deepEqual(await followLink(win, ports), { session: 'opened' })
  assert.deepEqual(opened, ['s-1'])
  assert.deepEqual(rewrites, [[{ kept: true }, '', '/app']])
})

/** Runs the link and lets the page settle: fires the settle wait once the session list has been waited for. */
async function followWithSettle(win, ports, clock) {
  const outcome = followLink(win, ports)
  await new Promise((resolve) => setImmediate(resolve))
  clock.fire(SETTLE_MS)
  return outcome
}

test('a settings link presses the settings key and clears the link', async () => {
  const { win, ports, keys, rewrites, clock } = setup({ search: '?dsh-view=settings' })
  assert.deepEqual(await followWithSettle(win, ports, clock), { settings: 'pressed' })
  assert.deepEqual(keys, ['Comma'])
  assert.equal(rewrites.length, 1)
})

test('a link with both keys opens the session first and the settings after', async () => {
  const { win, ports, opened, keys, clock } = setup({ search: '?dsh-view=settings&dsh-session=s-1' })
  assert.deepEqual(await followWithSettle(win, ports, clock), { session: 'opened', settings: 'pressed' })
  assert.deepEqual([opened, keys], [['s-1'], ['Comma']])
})

test('an address without a link does nothing and is not rewritten', async () => {
  const { win, ports, opened, keys, rewrites, clock } = setup({ search: '?a=abc' })
  assert.deepEqual(await followLink(win, ports), {})
  assert.deepEqual([opened, keys, rewrites, clock.pendingCount()], [[], [], [], 0])
})

test('an address with no query at all does nothing', async () => {
  const { win, ports, rewrites } = setup({ search: '' })
  assert.deepEqual(await followLink(win, ports), {})
  assert.deepEqual(rewrites, [])
})

test('the other keys and the fragment of the address survive the rewrite', async () => {
  const { win, ports, rewrites } = setup({ search: '?a=a%2Bb&dsh-session=s-1&x=1', hash: '#top' })
  await followLink(win, ports)
  assert.equal(rewrites[0][2], '/app?a=a%2Bb&x=1#top')
})

test('an unknown session is left alone and its link is still cleared', async () => {
  const { win, ports, opened, rewrites } = setup({ search: '?dsh-session=s-9' })
  assert.deepEqual(await followLink(win, ports), { session: 'unknown' })
  assert.deepEqual(opened, [])
  assert.equal(rewrites.length, 1)
})

test('a malformed session id asks for nothing but is still cleared from the address', async () => {
  const { win, ports, opened, rewrites, clock } = setup({ search: '?dsh-session=a%2Fb' })
  assert.deepEqual(await followLink(win, ports), {})
  assert.deepEqual([opened, clock.pendingCount()], [[], 0])
  assert.equal(rewrites[0][2], '/app')
})

test('a session list that is not loaded yet is waited for, with the address already cleared', async () => {
  const { win, ports, opened, rewrites, list } = setup({ search: '?dsh-session=s-1', phase: 'pending', ids: [] })
  const outcome = followLink(win, ports)
  assert.equal(rewrites.length, 1)
  list.set({ phase: 'ready', ids: ['s-1'], byId: {} })
  assert.deepEqual(await outcome, { session: 'opened' })
  assert.deepEqual(opened, ['s-1'])
})

test('a session list that never arrives leaves the page as it is', async () => {
  const { win, ports, opened, clock } = setup({ search: '?dsh-session=s-1', phase: 'pending', ids: [] })
  const outcome = followLink(win, ports)
  clock.expire()
  assert.deepEqual(await outcome, { session: 'unavailable' })
  assert.deepEqual(opened, [])
})

test('an unbound settings command is left alone', async () => {
  const rows = [{ id: 'settings.open', binding: null }]
  const { win, ports, keys, clock } = setup({ search: '?dsh-view=settings', rows })
  assert.deepEqual(await followWithSettle(win, ports, clock), { settings: 'unbound' })
  assert.deepEqual(keys, [])
})

test('an address that cannot be rewritten does not stop the link', async () => {
  const { win, ports, opened } = setup({ search: '?dsh-session=s-1' })
  win.history.replaceState = () => { throw new Error('SecurityError') }
  assert.deepEqual(await followLink(win, ports), { session: 'opened' })
  assert.deepEqual(opened, ['s-1'])
})

test('a service that throws while reading is reported, not raised', async () => {
  const { win, ports } = setup({ search: '?dsh-session=s-1&dsh-view=settings' })
  ports.sessions = { list: { getSnapshot: () => { throw new Error('boom') }, subscribe: () => () => {} } }
  ports.shortcuts = { catalog: { getSnapshot: () => { throw new Error('boom') }, subscribe: () => () => {} } }
  assert.deepEqual(await followLink(win, ports), { session: 'failed: boom', settings: 'failed: boom' })
})

test('the same address is not followed twice', async () => {
  const { win, ports, opened } = setup({ search: '?dsh-session=s-1' })
  await followLink(win, ports)
  win.location.search = '' // what the rewrite does to the real address
  assert.deepEqual(await followLink(win, ports), {})
  assert.deepEqual(opened, ['s-1'])
})

test('the settings key waits for the interface to settle after the session list arrived', async () => {
  const { win, ports, keys, clock } = setup({ search: '?dsh-view=settings' })
  const outcome = followLink(win, ports)
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(keys, [])
  clock.fire(SETTLE_MS)
  assert.deepEqual(await outcome, { settings: 'pressed' })
  assert.deepEqual(keys, ['Comma'])
})

test('a settings link on a page whose session list never arrives presses nothing', async () => {
  const { win, ports, keys, clock } = setup({ search: '?dsh-view=settings', phase: 'pending', ids: [] })
  const outcome = followLink(win, ports)
  clock.expire()
  assert.deepEqual(await outcome, { settings: 'unavailable' })
  assert.deepEqual(keys, [])
})
