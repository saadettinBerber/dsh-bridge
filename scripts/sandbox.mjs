#!/usr/bin/env node
/**
 * A throwaway dsh web running this checkout's bridge, to try it by hand or from Claude Code
 * without touching the real installation. Everything lives in one temp directory: a fresh
 * DSH_HOME and web profile, the pnpm store, the default workspace, the log. dsh web listens on a
 * port the OS picks (browser cookies are named per host:port, so the :3721 session stays
 * signed in). Only the model settings of the real web profile are read, never written: its
 * `dsh-llm*` and `dsh-agent-default-model` patch entries are copied, and its stored provider
 * keys are passed to the sandbox process as environment variables, never to disk.
 * Ctrl+C, SIGTERM or the end of the `--` command stops dsh web and deletes the directory.
 *
 *   scripts/sandbox.mjs                   stay up for the browser and dshctl until stopped
 *   scripts/sandbox.mjs -- <command...>   run one command against it, then remove it
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir, tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { dshCommand, findDsh } from '../cli/src/dsh-install.js'
import { locateServer, stopServer } from '../cli/src/server.js'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const REAL_HOME = join(homedir(), '.dsh')
const REAL_PROFILE = join(REAL_HOME, 'profiles', 'web')
const MODEL_PLUGIN = /^@deepseek-ai\/dsh-(llm|agent-default-model)/
const READY_LINE = /dsh web: (http:\/\/127\.0\.0\.1:(\d+)\/\S*)/
const START_TIMEOUT_MS = 60_000
const STOP_GRACE_MS = 10_000
const POLL_MS = 200
const KEEP_ALIVE_MS = 2 ** 31 - 1
const EXIT_FAILURE = 1
const EXIT_SIGNAL_BASE = 128
const SIGNAL_NUMBERS = { SIGINT: 2, SIGTERM: 15 }
const EXECUTABLE = 0o755
const PATH_KEY = Object.keys(process.env).find((key) => key.toUpperCase() === 'PATH') ?? 'PATH' // Windows spells it Path

const command = commandAfterSeparator(process.argv.slice(2))
const sandbox = createLayout(mkdtempSync(join(tmpdir(), 'dsh-bridge-sandbox-')))
let web
let bridgeEnv
let stopping

for (const signal of Object.keys(SIGNAL_NUMBERS)) process.on(signal, () => stop(EXIT_SIGNAL_BASE + SIGNAL_NUMBERS[signal]))

try {
  const yaml = dshYaml()
  install(sandbox)
  const copied = writeProfilePatch(sandbox, yaml)
  installOptionalPresetBundles(sandbox)
  const refs = credentialRefs(yaml)
  web = startWeb(sandbox, refs)
  const url = await readyUrl(sandbox, web)
  bridgeEnv = clientEnv(sandbox, url)
  writeEnvFile(sandbox, url)
  if (command === undefined) {
    announce(sandbox, url, copied)
    // dshctl purge and server --stop/--start restart dsh web themselves, so its exit is not the sandbox's end.
    setInterval(() => {}, KEEP_ALIVE_MS)
    web.on('exit', () => stopping ?? console.error(`dsh web pid ${web.pid} exited; if nothing restarted it, see ${sandbox.log}. Ctrl+C removes the sandbox.`))
  } else {
    await stop(await runInside(sandbox, url, command, refs))
  }
} catch (error) {
  await failWith(error.message)
}

function commandAfterSeparator(args) {
  const separator = args.indexOf('--')
  if (args.length === 0) return undefined
  if (separator !== 0 || args.length === 1) {
    console.error('usage: scripts/sandbox.mjs [-- <command...>]')
    process.exit(EXIT_FAILURE)
  }
  return args.slice(1)
}

function createLayout(root) {
  const layout = {
    root,
    home: join(root, 'home'),
    profile: join(root, 'home', 'profiles', 'web'),
    documents: join(root, 'documents'),
    work: join(root, 'work'),
    pnpm: join(root, 'pnpm'),
    bin: join(root, 'bin'),
    log: join(root, 'web.log'),
    envFile: join(root, 'env'),
    envScript: join(root, 'env.ps1'),
  }
  for (const dir of [layout.home, layout.documents, layout.work, layout.pnpm, layout.bin]) mkdirSync(dir, { recursive: true })
  writeDshctlLaunchers(layout.bin)
  return layout
}

/** This checkout's dshctl for the sandbox's PATH: a shell launcher for Linux and macOS, a cmd one for Windows. */
function writeDshctlLaunchers(bin) {
  const dshctl = join(REPO, 'cli', 'dshctl.js')
  writeFileSync(join(bin, 'dshctl'), `#!/bin/sh\nexec ${quote(process.execPath)} ${quote(dshctl)} "$@"\n`, { mode: EXECUTABLE })
  writeFileSync(join(bin, 'dshctl.cmd'), `@"${process.execPath}" "${dshctl}" %*\r\n`)
}

/** js-yaml from the dsh install itself, so the bridge stays dependency-free and parses exactly as dsh does. */
function dshYaml() {
  const dshPackage = join(findDsh().packageDir, 'package.json')
  const yaml = createRequire(dshPackage)('js-yaml')
  // The `!!js` expression tag of dsh profiles, as cordis-plugin-include's entryListSchema defines it (that package is ESM-only).
  const expression = new yaml.Type('tag:yaml.org,2002:js', { kind: 'scalar', construct: (data) => ({ __jsExpr: data }), predicate: (value) => typeof value?.__jsExpr === 'string', represent: (value) => value.__jsExpr })
  const schema = yaml.JSON_SCHEMA.extend(expression)
  return { load: (text) => yaml.load(text, { schema }), dump: (value) => yaml.dump(value, { schema }) }
}

/** pnpm (11 reads only `pnpm_config_*`) keeps its store, cache and state under the sandbox too, not under ~/.local or ~/.cache. */
function addPlugin(layout, bundle) {
  const env = {
    ...process.env,
    DSH_HOME: layout.home,
    pnpm_config_store_dir: join(layout.pnpm, 'store'),
    pnpm_config_cache_dir: join(layout.pnpm, 'cache'),
    pnpm_config_state_dir: join(layout.pnpm, 'state'),
    pnpm_config_update_notifier: 'false',
  }
  const dsh = dshCommand(['plugin', '--profile', 'web', 'add', `file:${bundle}`])
  return spawnSync(dsh.command, dsh.args, { cwd: layout.work, env, encoding: 'utf8' })
}

function install(layout) {
  const result = addPlugin(layout, join(REPO, 'plugin'))
  if (result.status !== 0) throw new Error(`installing the bridge failed:\n${result.stdout}${result.stderr}`)
}

/** Optional additive preset bundles for measurements, listed like PATH; the default sandbox path stays unchanged. */
function installOptionalPresetBundles(layout) {
  for (const bundle of process.env.DSH_SANDBOX_PRESET_BUNDLE?.split(delimiter) ?? []) {
    const result = addPlugin(layout, bundle)
    if (result.status !== 0) {
      throw new Error(`installing the optional sandbox preset failed:\n${result.stdout}${result.stderr}`)
    }
  }
}

/** The sandbox's own patch: first-use workspace inside the sandbox, plus the real profile's model settings. Returns the copied entry ids. */
function writeProfilePatch(layout, yaml) {
  const workspace = { id: 'workspace-controller', name: '@deepseek-ai/dsh-api-workspace-controller', config: { documentsDirectory: layout.documents } }
  const models = modelEntries(yaml)
  writeFileSync(join(layout.profile, 'cordis.patch.yml'), yaml.dump([workspace, ...models]))
  return models.map((entry) => entry.id ?? entry.name)
}

function modelEntries(yaml) {
  const patch = process.env.DSH_SANDBOX_MODEL_PATCH ?? join(REAL_PROFILE, 'cordis.patch.yml')
  if (!existsSync(patch)) return []
  const entries = yaml.load(readFileSync(patch, 'utf8')) ?? []
  return entries.filter((entry) => typeof entry?.name === 'string' && MODEL_PLUGIN.test(entry.name))
}

/** Stored provider keys (`refs`), as dsh itself would read them; browser-session records stay behind. */
function credentialRefs(yaml) {
  const file = join(REAL_HOME, '.credentials.yaml')
  if (!existsSync(file)) return {}
  return yaml.load(readFileSync(file, 'utf8'))?.refs ?? {}
}

/** Started from the sandbox's work directory, because the launch directory becomes the default workspace root. */
function startWeb(layout, refs) {
  const log = openSync(layout.log, 'a')
  const env = { ...refs, ...process.env, DSH_HOME: layout.home }
  const dsh = dshCommand(['web', '--no-open', '--port', '0'])
  return spawn(dsh.command, dsh.args, { cwd: layout.work, env, detached: true, windowsHide: true, stdio: ['ignore', log, log] })
}

async function readyUrl(layout, child) {
  const deadline = Date.now() + START_TIMEOUT_MS
  while (Date.now() < deadline) {
    const match = readFileSync(layout.log, 'utf8').match(READY_LINE)
    if (match !== null) return { browser: match[1], bridge: `http://127.0.0.1:${match[2]}` }
    if (child.exitCode !== null) break
    await sleep(POLL_MS)
  }
  throw new Error(`dsh web did not come up; last log lines:\n${tail(layout.log)}`)
}

/** What dshctl (and dsh itself) needs to talk to the sandbox instead of ~/.dsh and :3721. */
function clientEnv(layout, url) {
  return { DSH_HOME: layout.home, DSH_BRIDGE_URL: url.bridge }
}

function writeEnvFile(layout, url) {
  const exports = Object.entries(clientEnv(layout, url)).map(([name, value]) => `export ${name}=${quote(value)}`)
  writeFileSync(layout.envFile, `${[...exports, `export PATH=${quote(layout.bin)}:"$PATH"`].join('\n')}\n`)
  const assignments = Object.entries(clientEnv(layout, url)).map(([name, value]) => `$env:${name} = '${value.replaceAll("'", "''")}'`)
  writeFileSync(layout.envScript, `${[...assignments, `$env:Path = '${layout.bin.replaceAll("'", "''")};' + $env:Path`].join('\r\n')}\r\n`)
}

function announce(layout, url, copied) {
  console.log(`dsh-bridge sandbox in ${layout.root}`)
  console.log(`  browser  ${url.browser}`)
  console.log(`  dshctl   source ${layout.envFile}   or in PowerShell: . ${layout.envScript}   (this checkout's dshctl, pointed at the sandbox)`)
  console.log(`  model    ${copied.length === 0 ? 'none configured; set one in the web UI' : `${copied.join(', ')} copied read-only from ${REAL_PROFILE}`}`)
  console.log(`  stop     Ctrl+C or kill ${process.pid}: dsh web stops and ${layout.root} is deleted`)
}

/** The command also carries the provider keys: dshctl restarts dsh web with its own environment, so a purge keeps the model working. */
function runInside(layout, url, args, refs) {
  const env = { ...refs, ...process.env, ...clientEnv(layout, url), [PATH_KEY]: `${layout.bin}${delimiter}${process.env[PATH_KEY]}` }
  return new Promise((resolve) => {
    const child = spawn(args[0], args.slice(1), { env, stdio: 'inherit' })
    child.on('error', (error) => { console.error(`sandbox: ${error.message}`); resolve(EXIT_FAILURE) })
    child.on('exit', (code, signal) => resolve(code ?? EXIT_SIGNAL_BASE + (SIGNAL_NUMBERS[signal] ?? 0)))
  })
}

function failWith(message) {
  console.error(`sandbox: ${message}`)
  return stop(EXIT_FAILURE)
}

/**
 * Idempotent: stop whichever dsh web serves the sandbox's port (the one started here, or one a
 * purge restarted) through the bridge, which works on every OS, then the started child if it
 * never got that far, then delete the sandbox directory.
 */
function stop(exitCode) {
  stopping ??= (async () => {
    if (bridgeEnv !== undefined) await stopServer(await locateServer({ ...process.env, ...bridgeEnv })).catch((error) => console.error(`sandbox: ${error.message}`))
    await stopWeb()
    rmSync(sandbox.root, { recursive: true, force: true, maxRetries: 10 })
    console.error(`sandbox removed: ${sandbox.root}`)
    process.exit(exitCode)
  })()
  return stopping
}

async function stopWeb() {
  if (web === undefined || web.exitCode !== null || web.signalCode !== null) return
  const exited = new Promise((resolve) => web.once('exit', resolve))
  web.kill('SIGTERM')
  const timer = setTimeout(() => web.kill('SIGKILL'), STOP_GRACE_MS)
  await exited
  clearTimeout(timer)
}

function tail(file) {
  return readFileSync(file, 'utf8').trimEnd().split('\n').slice(-30).join('\n')
}

function quote(value) {
  return `'${value.replaceAll("'", "'\\''")}'`
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
