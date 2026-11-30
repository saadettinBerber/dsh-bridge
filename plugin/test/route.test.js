import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { createBridgeRoute } from '../src/route.js'
import { BUILT_AGAINST_DSH } from '../src/version-check.js'

const TOKEN = 'secret'
const HTTP_OK = 200
const HTTP_UNAUTHORIZED = 401
const HTTP_UNAVAILABLE = 503

function fakeRequest(route, token) {
  return Object.assign(Readable.from([Buffer.from('{}')]), { method: 'POST', url: `/bridge/${route}`, headers: { authorization: `Bearer ${token}` } })
}

async function call(bridge, route, token = TOKEN) {
  const answer = {}
  const response = { writeHead: (status) => { answer.status = status }, end: (text) => { answer.payload = JSON.parse(text) } }
  await bridge.route.handler(fakeRequest(route, token), response)
  return answer
}

function createBridge(options = {}) {
  const versionReport = { builtAgainst: BUILT_AGAINST_DSH, installed: BUILT_AGAINST_DSH, compatible: true }
  return createBridgeRoute({ pathPrefix: '/bridge', token: TOKEN, versionReport, ...options })
}

test('health answers before session routes are attached; session routes are 503 not-ready', async () => {
  const bridge = createBridge()
  const health = await call(bridge, 'health')
  assert.equal(health.status, HTTP_OK)
  assert.equal(health.payload.ready, false)
  assert.equal(health.payload.compatible, true)
  const sessions = await call(bridge, 'sessions')
  assert.deepEqual([sessions.status, sessions.payload.error.code], [HTTP_UNAVAILABLE, 'not-ready'])
})

test('attached session routes serve until their effect is disposed', async () => {
  const bridge = createBridge()
  const detach = bridge.attach({ sessions: () => ({ items: [] }) })
  assert.deepEqual(await call(bridge, 'sessions'), { status: HTTP_OK, payload: { items: [] } })
  assert.equal((await call(bridge, 'health')).payload.ready, true)
  detach()
  assert.equal((await call(bridge, 'sessions')).status, HTTP_UNAVAILABLE)
})

test('a wrong token is rejected before any handler runs', async () => {
  const bridge = createBridge()
  bridge.attach({ sessions: () => assert.fail('handler must not run') })
  assert.equal((await call(bridge, 'sessions', 'wrong')).status, HTTP_UNAUTHORIZED)
})

test('an oversized real HTTP request receives JSON 413 instead of a destroyed socket', async (t) => {
  const bridge = createBridge()
  const server = createServer(bridge.route.handler)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const response = await fetch(`http://127.0.0.1:${server.address().port}/bridge/health`, {
    method: 'POST',
    headers: { authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ data: 'x'.repeat(1_000_000) }),
  })
  assert.equal(response.status, 413)
  assert.equal((await response.json()).error.code, 'too-large')
})

test('shutdown answers with the pid, then asks the launcher for a bounded exit with code 0, even before session routes attach', async (t) => {
  const exits = []
  const bridge = createBridge({ appExit: () => (code) => exits.push(code) })
  const server = createServer(bridge.route.handler)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const response = await fetch(`http://127.0.0.1:${server.address().port}/bridge/shutdown`, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}` } })
  assert.deepEqual(await response.json(), { accepted: true, pid: process.pid })
  await until(() => exits.length > 0)
  assert.deepEqual(exits, [0])
})

test('shutdown without a launcher exit is 503 not-ready', async () => {
  const shutdown = await call(createBridge({ appExit: () => undefined }), 'shutdown')
  assert.deepEqual([shutdown.status, shutdown.payload.error.code], [HTTP_UNAVAILABLE, 'not-ready'])
})

async function until(condition) {
  for (let attempt = 0; attempt < 100 && !condition(); attempt += 1) await new Promise((resolve) => setTimeout(resolve, 10))
}
