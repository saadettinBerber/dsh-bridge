import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openSettings, pressKey } from '../src/settings.js'
import { manualClock, observable } from './helpers.js'

const MAC_BINDING = { code: 'Comma', modifiers: ['alt', 'meta'] }
const row = (binding, id = 'settings.open') => ({ id, label: 'Open settings', binding })

function setup(rows) {
  const catalog = observable(rows)
  const clock = manualClock()
  const pressed = []
  const press = (keydown) => pressed.push(keydown)
  const ports = { shortcuts: { catalog }, press, schedule: clock.schedule, waitMs: 1000 }
  return { catalog, clock, pressed, ports }
}

test('the key bound to the settings command is pressed', async () => {
  const { pressed, ports } = setup([row({ code: 'KeyN', modifiers: ['meta'] }, 'session.new'), row(MAC_BINDING)])
  assert.equal(await openSettings(ports), 'pressed')
  assert.deepEqual(pressed, [{ code: 'Comma', ctrlKey: false, altKey: true, shiftKey: false, metaKey: true }])
})

test('every modifier of the binding is carried', async () => {
  const { pressed, ports } = setup([row({ code: 'Comma', modifiers: ['control', 'alt', 'shift', 'meta'] })])
  await openSettings(ports)
  assert.deepEqual(pressed, [{ code: 'Comma', ctrlKey: true, altKey: true, shiftKey: true, metaKey: true }])
})

test('a binding without modifiers is pressed bare', async () => {
  const { pressed, ports } = setup([row({ code: 'F2', modifiers: [] })])
  await openSettings(ports)
  assert.deepEqual(pressed, [{ code: 'F2', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false }])
})

test('a catalog that lists the command later is waited for', async () => {
  const { catalog, pressed, ports } = setup([])
  const outcome = openSettings(ports)
  catalog.set([row(MAC_BINDING)])
  assert.equal(await outcome, 'pressed')
  assert.equal(pressed.length, 1)
})

test('a catalog that never lists the command ends the wait without a key', async () => {
  const { clock, catalog, pressed, ports } = setup([row(MAC_BINDING, 'other.command')])
  const outcome = openSettings(ports)
  clock.expire()
  assert.equal(await outcome, 'unavailable')
  assert.deepEqual(pressed, [])
  assert.equal(catalog.listenerCount(), 0)
})

test('a command without a key is left alone', async () => {
  const { pressed, ports } = setup([row(null)])
  assert.equal(await openSettings(ports), 'unbound')
  assert.deepEqual(pressed, [])
})

test('a two-key chord cannot be pressed with one event', async () => {
  const { pressed, ports } = setup([row({ code: 'KeyA', secondCode: 'KeyB', modifiers: [] })])
  assert.equal(await openSettings(ports), 'unbound')
  assert.deepEqual(pressed, [])
})

test('a binding without a usable code is left alone', async () => {
  for (const binding of [undefined, {}, { code: '' }, { code: 7 }, 'Comma']) {
    const { pressed, ports } = setup([row(binding)])
    assert.equal(await openSettings(ports), 'unbound', JSON.stringify(binding))
    assert.deepEqual(pressed, [])
  }
})

test('a binding whose modifiers are not a list is pressed bare', async () => {
  const { pressed, ports } = setup([row({ code: 'F2', modifiers: 'alt' })])
  await openSettings(ports)
  assert.equal(pressed[0].altKey, false)
})

test('a catalog that is not a list ends as unavailable', async () => {
  for (const rows of [undefined, null, {}, 'settings.open']) {
    const { clock, pressed, ports } = setup(rows)
    const outcome = openSettings(ports)
    clock.expire()
    assert.equal(await outcome, 'unavailable')
    assert.deepEqual(pressed, [])
  }
})

test('the key is pressed once however often the catalog changes', async () => {
  const { catalog, pressed, ports } = setup([])
  const outcome = openSettings(ports)
  catalog.set([row(MAC_BINDING)])
  catalog.set([row(MAC_BINDING)])
  await outcome
  assert.equal(pressed.length, 1)
})

test('a press that throws is reported, not raised', async () => {
  const { ports } = setup([row(MAC_BINDING)])
  ports.press = () => { throw new Error('boom') }
  assert.equal(await openSettings(ports), 'failed: boom')
})

class FakeKeyboardEvent extends Event {
  constructor(type, init) {
    const { bubbles, cancelable, ...keys } = init
    super(type, { bubbles, cancelable })
    Object.assign(this, keys)
  }
}

test('pressKey sends a bubbling keydown from the body', () => {
  const body = new EventTarget()
  const seen = []
  body.addEventListener('keydown', (event) => seen.push(event))
  pressKey({ document: { body }, KeyboardEvent: FakeKeyboardEvent }, { code: 'Comma', altKey: true, metaKey: true })
  assert.equal(seen.length, 1)
  assert.equal(seen[0].type, 'keydown')
  assert.equal(seen[0].code, 'Comma')
  assert.equal(seen[0].altKey && seen[0].metaKey, true)
  assert.equal(seen[0].bubbles, true)
  assert.equal(seen[0].cancelable, true)
})

test('pressKey falls back to the document element when there is no body', () => {
  const documentElement = new EventTarget()
  let seen = 0
  documentElement.addEventListener('keydown', () => seen++)
  pressKey({ document: { body: null, documentElement }, KeyboardEvent: FakeKeyboardEvent }, { code: 'Comma' })
  assert.equal(seen, 1)
})

test('a binding the catalog flags as an issue is not pressed and the issue is named', async () => {
  const { pressed, ports } = setup([{ ...row(MAC_BINDING), issue: 'reserved' }])
  assert.equal(await openSettings(ports), 'rejected: reserved')
  assert.deepEqual(pressed, [])
})

test('an issue that is not text is named as JSON', async () => {
  const { ports } = setup([{ ...row(MAC_BINDING), issue: { reason: 'browser' } }])
  assert.equal(await openSettings(ports), 'rejected: {"reason":"browser"}')
})

test('a binding shared with other commands is not pressed and they are named', async () => {
  const { pressed, ports } = setup([{ ...row(MAC_BINDING), conflicts: ['session.new', 'search'] }])
  assert.equal(await openSettings(ports), 'conflict: session.new, search')
  assert.deepEqual(pressed, [])
})

test('a clean row with a null issue and no conflicts is pressed', async () => {
  const { pressed, ports } = setup([{ ...row(MAC_BINDING), issue: null, conflicts: [] }])
  assert.equal(await openSettings(ports), 'pressed')
  assert.equal(pressed.length, 1)
})
