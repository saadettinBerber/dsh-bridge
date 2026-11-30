import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { dshHome } from '../../plugin/src/dsh-home.js'
import { readLaunchRecord, readNewestLaunchRecord } from '../../plugin/src/launch-record.js'
import { bridgePort, createClient, probeHealth } from './client.js'
import { askToStop, forceStop, isAlive, startDetached } from './os-process.js'

const STOP_GRACE_MS = 20_000
const FORCE_GRACE_MS = 2_000
const START_TIMEOUT_MS = 60_000
const POLL_MS = 200
const HTTP_NOT_FOUND = 404
const HTTP_UNAVAILABLE = 503
const RESTART_LOCK = 'bridge.restart.lock'

/**
 * dshctl finds dsh web through the bridge inside it, never through OS tools, so this works the
 * same on Linux, macOS and Windows: health names the pid, and the launch record the plugin wrote
 * under that pid says how to start it again.
 */
export class ServerControlError extends Error {
  constructor(code, message, options) {
    super(message, options)
    this.code = code
  }
}

/** Who holds the bridge port: `absent`, `ours`, `foreign`, `unauthorized` or `plugin-too-old`. */
export async function locateServer(env = process.env) {
  const place = { port: bridgePort(env), home: dshHome(env), env }
  const probe = await probeHealth(env)
  if (probe.kind !== 'answered') return { ...place, state: probe.kind }
  const { health } = probe
  if (!Number.isInteger(health.pid)) return { ...place, state: 'plugin-too-old', bridgeVersion: health.bridgeVersion }
  return { ...place, state: 'ours', pid: health.pid, health, ...launchOf(place.home, health.pid) }
}

/** What `dshctl server` reports about a located server. */
export function describeServer(server) {
  const summary = { port: server.port, state: server.state, running: server.state !== 'absent' }
  if (server.state !== 'ours') return { ...summary, problem: identityProblem(server) }
  const facts = { ...summary, pid: server.pid, ready: server.health.ready, log: logOf(server) }
  const { launch } = server
  if (launch === undefined) return { ...facts, problem: server.launchProblem }
  return { ...facts, startedAt: launch.startedAt, cwd: launch.cwd, outputIsTerminal: launch.outputIsTerminal, command: commandOf(launch).join(' ') }
}

/** Stop the dsh web we identified; a server nobody runs is already stopped. */
export async function stopServer(server) {
  if (server.state === 'absent') return { stopped: false, reason: identityProblem(server) }
  requireOurs(server)
  let how = await requestExit(server)
  if (!(await waitUntil(() => hasStopped(server), STOP_GRACE_MS))) {
    forceStop(server.pid)
    how = 'forced'
    if (!(await waitUntil(() => hasStopped(server), FORCE_GRACE_MS))) throw new ServerControlError('port-still-held', `:${server.port} is still held after stopping pid ${server.pid}`)
  }
  return { stopped: true, pid: server.pid, how }
}

/** Start dsh web again the way it last ran, when nothing holds the port. */
export async function startServer(env = process.env) {
  const server = await locateServer(env)
  if (server.state === 'ours') return { started: false, reason: `already running as pid ${server.pid}` }
  if (server.state !== 'absent') throw identityError(server)
  return startAgain(newestLaunch(server.home), server)
}

/**
 * Stop dsh web, run `whileStopped`, then start it again exactly as it ran, on the same port,
 * also when `whileStopped` fails. Refuses before stopping when it could not start it again.
 */
export async function restartServer(server, whileStopped) {
  const launch = restartableLaunch(server)
  return withRestartLock(server.home, () => restartWith(launch, server, whileStopped))
}

async function restartWith(launch, server, whileStopped) {
  await stopServer(server)
  const work = await settle(() => whileStopped(server))
  let started
  try {
    started = await startAgain(launch, server)
  } catch (error) {
    throw work.failed ? new AggregateError([work.error, error], `${work.error.message}; dsh web did not start again either: ${error.message}`) : error
  }
  if (work.failed) throw work.error
  return { result: work.value, started }
}

/** Keep the caller's port even when the recorded launch asked for another (a sandbox's `--port 0`). */
export function withPort(argv, port) {
  const result = argv.map((arg, index) => (argv[index - 1] === '--port' ? String(port) : arg.startsWith('--port=') ? `--port=${port}` : arg))
  return argv.some((arg) => arg === '--port' || arg.startsWith('--port=')) ? result : [...result, '--port', String(port)]
}

function launchOf(home, pid) {
  try {
    return { launch: readLaunchRecord(home, pid) }
  } catch (error) {
    if (String(error.code).startsWith('launch-record-')) return { launchProblem: error.message }
    throw error
  }
}

function newestLaunch(home) {
  try {
    return readNewestLaunchRecord(home)
  } catch (error) {
    if (error.code !== 'launch-record-missing') throw error
    throw new ServerControlError('no-launch-record', `${error.message}; start dsh web once yourself ("dsh web"), and dshctl can start it again from then on`, { cause: error })
  }
}

/** One restart at a time per DSH_HOME: a second dshctl would stop the dsh web the first is starting. */
async function withRestartLock(home, run) {
  const lock = join(home, RESTART_LOCK)
  takeLock(lock)
  try {
    return await run()
  } finally {
    rmSync(lock, { force: true })
  }
}

function takeLock(lock) {
  if (tryCreate(lock)) return
  const holder = Number(readFileSync(lock, 'utf8'))
  if (isAlive(holder)) throw new ServerControlError('busy', `dshctl pid ${holder} is already restarting this dsh web (${lock})`)
  rmSync(lock, { force: true }) // left by a dshctl that died; whoever creates it next owns it
  if (!tryCreate(lock)) throw new ServerControlError('busy', `another dshctl took ${lock} at the same moment`)
}

function tryCreate(lock) {
  try {
    writeFileSync(lock, String(process.pid), { flag: 'wx' })
    return true
  } catch (error) {
    if (error.code === 'EEXIST') return false
    throw error
  }
}

function restartableLaunch(server) {
  requireOurs(server)
  if (server.launch === undefined) throw new ServerControlError('no-launch-record', `${server.launchProblem}; dshctl could not start this dsh web again, so it does not stop it`)
  return server.launch
}

/** The bridge's shutdown runs dsh's own bounded exit on every OS; without that route dsh web gets SIGTERM, a hard stop on Windows. */
async function requestExit(server) {
  try {
    await createClient(server.env).call('shutdown')
    return 'shutdown'
  } catch (error) {
    if (error.status !== HTTP_NOT_FOUND && error.status !== HTTP_UNAVAILABLE) throw error
    askToStop(server.pid)
    return 'signal'
  }
}

/** A server going away may reset the probe's connection instead of refusing it; that only means not yet. */
async function hasStopped(server) {
  if (isAlive(server.pid)) return false
  const probe = await probeHealth(server.env).catch(() => undefined)
  return probe?.kind === 'absent'
}

async function startAgain(launch, { port, home, env }) {
  const log = join(home, 'web.log')
  let child
  try {
    child = await startDetached({ command: launch.execPath, args: [...launch.execArgv, launch.entry, ...withPort(launch.args, port)], cwd: launch.cwd, env: { ...env, DSH_HOME: home }, log })
  } catch (error) {
    throw new ServerControlError('start-failed', `cannot start ${launch.execPath} in ${launch.cwd} (${error.code ?? error.message})`, { cause: error })
  }
  const health = await waitForNewServer(child, env, log)
  return { started: true, pid: child.pid, ready: health.ready, log }
}

/** Started means this new pid answers health and serves sessions, or knows it cannot (another dsh version). */
async function waitForNewServer(child, env, log) {
  let health
  const answered = await waitUntil(async () => {
    if (child.hasExited()) throw new ServerControlError('start-failed', `dsh web exited during startup; see ${log}`)
    const probe = await probeHealth(env).catch(() => undefined)
    health = probe?.kind === 'answered' && probe.health.pid === child.pid ? probe.health : undefined
    return health !== undefined && (health.ready === true || health.compatible === false)
  }, START_TIMEOUT_MS)
  if (!answered) throw new ServerControlError('start-timeout', `dsh web pid ${child.pid} did not become ready within ${START_TIMEOUT_MS / 1000} s; see ${log}`)
  return health
}

function requireOurs(server) {
  if (server.state !== 'ours') throw identityError(server)
}

function identityError(server) {
  const codes = { absent: 'not-running', foreign: 'not-ours', unauthorized: 'unauthorized', 'plugin-too-old': 'plugin-too-old' }
  return new ServerControlError(codes[server.state], identityProblem(server))
}

function identityProblem(server) {
  const problems = {
    absent: () => `nothing listens on :${server.port}`,
    foreign: () => `:${server.port} answers, but not as dsh-bridge (dsh web without the plugin, or another program); dshctl does not stop what it cannot identify`,
    unauthorized: () => `the bridge on :${server.port} rejected the token in ${server.home}; that dsh web uses another DSH_HOME`,
    'plugin-too-old': () => `the dsh-bridge plugin on :${server.port} (${server.bridgeVersion}) does not report its pid; stop that dsh web yourself once, then reinstall the plugin`,
    ours: () => undefined,
  }
  return problems[server.state]()
}

function commandOf(launch) {
  return [launch.execPath, ...launch.execArgv, launch.entry, ...launch.args]
}

function logOf(server) {
  return join(server.home, 'web.log')
}

async function settle(run) {
  try {
    return { failed: false, value: await run() }
  } catch (error) {
    return { failed: true, error }
  }
}

async function waitUntil(condition, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await condition()) return true
    await new Promise((resolve) => setTimeout(resolve, POLL_MS))
  }
  return false
}
