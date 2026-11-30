// Learning tests: what Node's process API does on each OS, the facts the OS-independent
// dshctl server relies on. Run them again after a Node upgrade.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { test } from 'node:test'

const IDLE = 'setInterval(() => {}, 1000)'
const IS_WINDOWS = process.platform === 'win32'

test('kill with signal 0 tells a live process from an exited one', async (t) => {
  const child = startNode(`process.stdout.write('ready'); ${IDLE}`)
  t.after(() => child.kill('SIGKILL'))
  await outputOf(child, 'ready')
  assert.equal(process.kill(child.pid, 0), true)
  child.kill('SIGKILL')
  await exitOf(child)
  assert.throws(() => process.kill(child.pid, 0), { code: 'ESRCH' })
})

test('SIGTERM runs the handler on POSIX and terminates without it on Windows', async (t) => {
  const child = startNode(`process.on('SIGTERM', () => { process.stdout.write('handled'); process.exit(0) }); process.stdout.write('ready'); ${IDLE}`)
  t.after(() => child.kill('SIGKILL'))
  await outputOf(child, 'ready')
  child.kill('SIGTERM')
  await exitOf(child)
  assert.equal(child.output.includes('handled'), !IS_WINDOWS)
})

test('spawn hands every argument to the child unchanged', async () => {
  const args = ['', 'with space', 'quote"inside', 'back\\slash', 'trailing\\', '%PATH%', '$HOME', 'ünicode']
  const child = startNode('process.stdout.write(JSON.stringify(process.argv.slice(1)))', args)
  await exitOf(child)
  assert.deepEqual(JSON.parse(child.output), args)
})

test('a detached child outlives the process that started it', async (t) => {
  const parent = startNode(`const { spawn } = require('node:child_process'); const child = spawn(process.execPath, ['-e', ${JSON.stringify(IDLE)}], { detached: true, stdio: 'ignore', windowsHide: true }); child.unref(); process.stdout.write(String(child.pid))`)
  await exitOf(parent)
  const orphan = Number(parent.output)
  t.after(() => stopQuietly(orphan))
  assert.equal(process.kill(orphan, 0), true)
})

test('fetch to a closed port fails with ECONNREFUSED as its cause', async () => {
  const port = await freePort()
  const error = await fetch(`http://127.0.0.1:${port}/`).catch((failure) => failure)
  assert.equal(error.cause?.code, 'ECONNREFUSED')
})

test('homedir follows HOME on POSIX but not on Windows', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'bridge-home-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const child = startNode(`process.stdout.write(require('node:os').homedir())`, [], { ...process.env, HOME: home })
  await exitOf(child)
  assert.equal(child.output === home, !IS_WINDOWS)
})

function startNode(code, args = [], env = process.env) {
  const child = spawn(process.execPath, ['-e', code, ...args], { env, stdio: ['ignore', 'pipe', 'inherit'] })
  child.output = ''
  child.stdout.setEncoding('utf8').on('data', (chunk) => { child.output += chunk })
  return child
}

function outputOf(child, expected) {
  return new Promise((resolve, reject) => {
    const check = () => { if (child.output.includes(expected)) resolve() }
    child.stdout.on('data', check)
    child.once('exit', () => reject(new Error(`exited before printing ${expected}`)))
    check()
  })
}

function exitOf(child) {
  return child.exitCode !== null || child.signalCode !== null ? Promise.resolve() : new Promise((resolve) => child.once('exit', resolve))
}

async function freePort() {
  const server = createServer()
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  await new Promise((resolve) => server.close(resolve))
  return port
}

async function stopQuietly(pid) {
  try { process.kill(pid, 'SIGKILL') } catch { return }
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try { process.kill(pid, 0) } catch { return }
    await delay(20)
  }
}
