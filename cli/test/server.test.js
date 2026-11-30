import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { access, mkdtemp, readdir, realpath, rm, unlink, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { test } from 'node:test'
import { launchRecordPath, processIsAlive } from '../../plugin/src/launch-record.js'
import { locateServer, restartServer, startServer, stopServer, withPort } from '../src/server.js'

const TOKEN = 'test-token'

test('a port nobody listens on is absent', async (t) => {
  const { env } = await emptyHome(t)
  assert.equal((await locateServer(env)).state, 'absent')
})

test('a server that does not answer as the bridge is foreign', async (t) => {
  const { env } = await emptyHome(t, await otherServer(t, (request, response) => response.end('hello')))
  assert.equal((await locateServer(env)).state, 'foreign')
})

test('a bridge that rejects the token is unauthorized', async (t) => {
  const { env } = await emptyHome(t, await otherServer(t, (request, response) => json(response, 401, { error: { code: 'unauthorized', message: 'no' } })))
  assert.equal((await locateServer(env)).state, 'unauthorized')
})

test('a bridge whose health has no pid is too old to control', async (t) => {
  const { env } = await emptyHome(t, await otherServer(t, (request, response) => json(response, 200, { bridge: 'dsh-bridge', bridgeVersion: '0.5.0' })))
  assert.deepEqual([(await locateServer(env)).state, (await locateServer(env)).bridgeVersion], ['plugin-too-old', '0.5.0'])
})

test('our dsh web is found by its health pid, with the launch it recorded', async (t) => {
  const web = await startFakeDshWeb(t, ['--test', 'argument with spaces', ''])
  const server = await locateServer(web.env)
  assert.equal(server.state, 'ours')
  assert.equal(server.pid, web.pid)
  assert.deepEqual(server.launch.args, ['web', '--port', '0', '--test', 'argument with spaces', ''])
  assert.equal(server.launch.cwd, web.home)
})

test('stop asks the bridge to shut down and waits until the process is gone', async (t) => {
  const web = await startFakeDshWeb(t)
  assert.deepEqual(await stopServer(await locateServer(web.env)), { stopped: true, pid: web.pid, how: 'shutdown' })
  assert.equal(processIsAlive(web.pid), false)
  assert.equal((await locateServer(web.env)).state, 'absent')
})

test('stop falls back to a signal when the bridge has no shutdown route', async (t) => {
  const web = await startFakeDshWeb(t, ['--no-shutdown-route'])
  assert.equal((await stopServer(await locateServer(web.env))).how, 'signal')
  assert.equal(processIsAlive(web.pid), false)
})

test('stop refuses a server it cannot identify and leaves it running', async (t) => {
  const other = await otherServer(t, (request, response) => response.end('hello'))
  const { env } = await emptyHome(t, other)
  await assert.rejects(stopServer(await locateServer(env)), { code: 'not-ours' })
  assert.equal(other.listening, true)
})

test('restart starts the same launch again on the same port, with a new pid, after the work ran stopped', async (t) => {
  const web = await startFakeDshWeb(t, ['--test', 'argument with spaces', ''])
  let stateDuringWork
  const { result } = await restartServer(await locateServer(web.env), async () => { stateDuringWork = (await locateServer(web.env)).state; return 'done' })
  const again = await locateServer(web.env)
  assert.deepEqual([result, stateDuringWork, again.state], ['done', 'absent', 'ours'])
  assert.notEqual(again.pid, web.pid)
  assert.deepEqual(again.launch.args, ['web', '--port', String(web.port), '--test', 'argument with spaces', ''])
  assert.equal(again.launch.cwd, web.home)
})

test('restart starts dsh web again when the work in between fails, and rethrows that failure', async (t) => {
  const web = await startFakeDshWeb(t)
  await assert.rejects(restartServer(await locateServer(web.env), async () => { throw new Error('simulated deletion failure') }), /simulated deletion failure/)
  assert.equal((await locateServer(web.env)).state, 'ours')
})

test('restart refuses before stopping when it could not start dsh web again', async (t) => {
  const web = await startFakeDshWeb(t)
  await unlink(launchRecordPath(web.home, web.pid))
  await assert.rejects(restartServer(await locateServer(web.env), async () => assert.fail('must not run')), { code: 'no-launch-record' })
  assert.equal(processIsAlive(web.pid), true)
})

test('restart refuses while another dshctl is restarting the same dsh web', async (t) => {
  const web = await startFakeDshWeb(t)
  await writeFile(join(web.home, 'bridge.restart.lock'), String(process.pid))
  await assert.rejects(restartServer(await locateServer(web.env), async () => assert.fail('must not run')), { code: 'busy' })
  assert.equal(processIsAlive(web.pid), true)
})

test('a restart lock left by a dshctl that died does not block, and is gone afterwards', async (t) => {
  const web = await startFakeDshWeb(t)
  const lock = join(web.home, 'bridge.restart.lock')
  await writeFile(lock, String(await exitedPid()))
  await restartServer(await locateServer(web.env), async () => {})
  await assert.rejects(access(lock), { code: 'ENOENT' })
})

test('start without any recorded launch fails before starting anything', async (t) => {
  const { env } = await emptyHome(t)
  await assert.rejects(startServer(env), { code: 'no-launch-record' })
})

test('start brings the last recorded launch back when nothing runs', async (t) => {
  const web = await startFakeDshWeb(t)
  await stopServer(await locateServer(web.env))
  const started = await startServer(web.env)
  const again = await locateServer(web.env)
  assert.deepEqual([started.started, again.state, again.pid], [true, 'ours', started.pid])
})

test('the restart port replaces a recorded --port, in either spelling, or is added', () => {
  assert.deepEqual(withPort(['web', '--port', '0'], 4000), ['web', '--port', '4000'])
  assert.deepEqual(withPort(['web', '--port=0'], 4000), ['web', '--port=4000'])
  assert.deepEqual(withPort(['web'], 4000), ['web', '--port', '4000'])
})

/**
 * A stand-in for dsh web: the bridge's health and shutdown routes, and the launch record written
 * by the plugin's own code, so these tests also hold the record format to what dshctl reads.
 */
function fakeDshWeb() {
  const record = new URL('../../plugin/src/launch-record.js', import.meta.url).href
  return `import { createServer } from 'node:http'
import { describeLaunch, writeLaunchRecord } from ${JSON.stringify(record)}
const port = Number(process.argv[process.argv.indexOf('--port') + 1])
const server = createServer((request, response) => {
  const reply = (status, body, sent) => { response.writeHead(status, { 'content-type': 'application/json' }); response.end(JSON.stringify(body), sent) }
  const route = request.url.slice('/bridge/'.length)
  if (request.headers.authorization !== 'Bearer ${TOKEN}') return reply(401, { error: { code: 'unauthorized', message: 'wrong token' } })
  if (route === 'health') return reply(200, { bridge: 'dsh-bridge', pid: process.pid, ready: true, compatible: true })
  if (route === 'shutdown' && !process.argv.includes('--no-shutdown-route')) return reply(200, { accepted: true, pid: process.pid }, () => process.exit(0))
  reply(404, { error: { code: 'not-found', message: 'unknown route' } })
})
server.listen(port, '127.0.0.1', () => {
  writeLaunchRecord(process.env.DSH_HOME, describeLaunch(server.address().port))
  console.log('listening ' + server.address().port)
})
`
}

async function startFakeDshWeb(t, extraArgs = []) {
  const { home, started } = await temporaryHome(t)
  const script = join(home, 'fake-dsh.mjs')
  await writeFile(script, fakeDshWeb())
  const child = spawn(process.execPath, [script, 'web', '--port', '0', ...extraArgs], { cwd: home, env: { ...process.env, DSH_HOME: home }, stdio: ['ignore', 'pipe', 'inherit'] })
  started.add(child.pid)
  const port = await listeningPort(child)
  return { home, port, pid: child.pid, env: bridgeEnv(home, port) }
}

async function emptyHome(t, server) {
  const { home } = await temporaryHome(t)
  return { home, env: bridgeEnv(home, server === undefined ? await freePort() : server.address().port) }
}

/**
 * A temporary DSH_HOME under its real path (a process reports its cwd that way; macOS's temp
 * directory is a symlink); the processes started in it, recorded or not, stop before it goes.
 */
async function temporaryHome(t) {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'bridge-server-')))
  const started = new Set()
  t.after(async () => {
    for (const name of await readdir(home)) {
      const pid = /^bridge\.launch\.(\d+)\.json$/.exec(name)?.[1]
      if (pid !== undefined) started.add(Number(pid))
    }
    for (const pid of started) await stopQuietly(pid)
    await rm(home, { recursive: true, force: true, maxRetries: 10 }) // Windows holds a dead process's directory a moment longer
  })
  return { home, started }
}

function bridgeEnv(home, port) {
  return { ...process.env, DSH_HOME: home, DSH_BRIDGE_URL: `http://127.0.0.1:${port}`, DSH_BRIDGE_TOKEN: TOKEN }
}

async function otherServer(t, handler) {
  const server = createServer(handler)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  return server
}

function json(response, status, body) {
  response.writeHead(status, { 'content-type': 'application/json' })
  response.end(JSON.stringify(body))
}

function listeningPort(child) {
  return new Promise((resolve, reject) => {
    let output = ''
    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      output += chunk
      const match = /listening (\d+)/.exec(output)
      if (match !== null) resolve(Number(match[1]))
    })
    child.once('exit', () => reject(new Error(`fake dsh web exited before listening: ${output}`)))
  })
}

async function freePort() {
  const server = createServer()
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  await new Promise((resolve) => server.close(resolve))
  return port
}

async function exitedPid() {
  const child = spawn(process.execPath, ['-e', ''])
  await new Promise((resolve) => child.once('exit', resolve))
  return child.pid
}

async function stopQuietly(pid) {
  try { process.kill(pid, 'SIGKILL') } catch { return }
  for (let attempt = 0; attempt < 100 && processIsAlive(pid); attempt += 1) await delay(20)
}
