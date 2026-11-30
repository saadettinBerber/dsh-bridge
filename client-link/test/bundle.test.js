import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { bundleClient } from '../scripts/bundle.mjs'
import { BUILT_AGAINST_DSH } from '../src/target.js'
import { manualClock, observable } from './helpers.js'

const BUILT = join(dirname(fileURLToPath(import.meta.url)), '..', 'lib', 'client.js')

/** Values made inside the bundle's realm differ in prototype from ours; compare them as data. */
const plain = (value) => JSON.parse(JSON.stringify(value))

/** Loads the bundle the way DSH's web client does: it registers a factory, which is run later for the exports. */
function load(code, win) {
  const registered = []
  win.__ModuleLoader__ = { load: (definition) => registered.push(definition) }
  runInNewContext(code, { window: win, console: win.console, URLSearchParams })
  assert.equal(registered.length, 1)
  return { id: registered[0].id, exports: registered[0].factory(() => assert.fail('the bundle requires no module')) }
}

function page(search, release = BUILT_AGAINST_DSH) {
  const replaced = []
  const logged = []
  return {
    replaced,
    logged,
    location: { pathname: '/', search, hash: '' },
    history: { state: null, replaceState: (...args) => replaced.push(args) },
    __DSH_BOOT__: { release: { version: release } },
    console: { debug: (...args) => logged.push(args), warn: (...args) => logged.push(['warn', ...args]) },
  }
}

test('lib/client.js is the bundle of the current sources', () => {
  assert.equal(readFileSync(BUILT, 'utf8'), bundleClient(), 'run npm run build')
})

test('the bundle registers itself under the plugin id and exports apply and inject', () => {
  const { id, exports } = load(bundleClient(), page(''))
  assert.equal(id, 'dsh-client-link')
  assert.equal(typeof exports.apply, 'function')
  assert.deepEqual(plain(exports.inject), ['sessions', 'uiWorkspace', 'shortcuts', 'timer'])
})

test('the bundle has no import or export statement left', () => {
  assert.doesNotMatch(bundleClient(), /^\s*(import|export)\s/mu)
})

test('applied with the services of a page that carries a link, the bundle opens the session', async () => {
  const win = page('?dsh-session=s-1')
  const { exports } = load(bundleClient(), win)
  const opened = []
  const clock = manualClock()
  const timeouts = []
  exports.apply({
    sessions: { list: observable({ phase: 'ready', ids: ['s-1'], byId: {} }) },
    uiWorkspace: { openSession: (id) => opened.push(id) },
    shortcuts: undefined,
    timeout: (callback, ms) => { timeouts.push(ms); return clock.schedule(callback) },
  })
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(plain(opened), ['s-1'])
  assert.deepEqual(plain(win.replaced), [[null, '', '/']])
  assert.deepEqual(plain(win.logged), [['[dsh-client-link]', { session: 'opened' }]])
  assert.equal(clock.pendingCount(), 0)
})

test('applied on a page without a link, the bundle touches nothing and logs nothing', async () => {
  const win = page('?a=abc')
  const { exports } = load(bundleClient(), win)
  exports.apply({ sessions: {}, uiWorkspace: {}, timeout: () => assert.fail('no timer is needed') })
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual([win.replaced, win.logged], [[], []])
})

test('applied on a page of another dsh release, the bundle follows nothing and keeps the address', async () => {
  const win = page('?dsh-session=s-1', '99.0.0')
  const { exports } = load(bundleClient(), win)
  exports.apply({ sessions: {}, uiWorkspace: {}, timeout: () => assert.fail('no timer is needed') })
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(win.replaced, [])
  assert.equal(win.logged.length, 1)
  assert.equal(win.logged[0].join(' '), `warn [dsh-client-link] off: built against dsh ${BUILT_AGAINST_DSH}, this page reports 99.0.0`)
})

test('applied on a page without boot data, the bundle follows nothing', async () => {
  const win = page('?dsh-session=s-1')
  delete win.__DSH_BOOT__
  const { exports } = load(bundleClient(), win)
  exports.apply({ sessions: {}, uiWorkspace: {}, timeout: () => assert.fail('no timer is needed') })
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(win.replaced, [])
  assert.match(win.logged[0].join(' '), /this page reports none/u)
})
