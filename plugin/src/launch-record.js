import { randomBytes } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * How a dsh web process was started, written by the plugin inside it and read by dshctl to
 * restart it the same way on any OS. One file per pid, so a second dsh web on the same
 * DSH_HOME never overwrites the first. The environment is not recorded: it holds secrets,
 * and dsh copies .env values into it, which would freeze later edits.
 */
export const LAUNCH_RECORD_VERSION = 1

const OWNER_ONLY_FILE = 0o600
const RECORD_FILE = /^bridge\.launch\.(\d+)\.json(?:\.[0-9a-f]+\.tmp)?$/
const COMPLETE_RECORD_FILE = /^bridge\.launch\.(\d+)\.json$/

export function launchRecordPath(home, pid) {
  return join(home, `bridge.launch.${pid}.json`)
}

/** This process's launch; `port` is the one dsh web actually listens on. */
export function describeLaunch(port) {
  return {
    version: LAUNCH_RECORD_VERSION,
    pid: process.pid,
    startedAt: new Date(Date.now() - process.uptime() * 1000).toISOString(),
    port,
    execPath: process.execPath,
    execArgv: process.execArgv,
    entry: process.argv[1],
    args: process.argv.slice(2),
    cwd: process.cwd(),
    outputIsTerminal: process.stdout.isTTY === true,
  }
}

/** Publish the record whole: a reader sees either no file or a complete one. */
export function writeLaunchRecord(home, record) {
  const path = launchRecordPath(home, record.pid)
  const temporary = `${path}.${randomBytes(8).toString('hex')}.tmp`
  writeFileSync(temporary, `${JSON.stringify(record, null, 2)}\n`, { mode: OWNER_ONLY_FILE, flag: 'wx' })
  renameSync(temporary, path)
}

export function readLaunchRecord(home, pid) {
  const path = launchRecordPath(home, pid)
  let text
  try {
    text = readFileSync(path, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') throw recordError('launch-record-missing', `no launch record for pid ${pid} at ${path}`, error)
    throw error
  }
  return validRecord(parseRecord(text, path), pid, path)
}

/** The most recently started recorded launch, to start dsh web again once it has stopped. */
export function readNewestLaunchRecord(home) {
  const names = existsSync(home) ? readdirSync(home) : []
  const records = names.map((name) => COMPLETE_RECORD_FILE.exec(name)).filter((match) => match !== null).map((match) => readLaunchRecord(home, Number(match[1])))
  if (records.length === 0) throw recordError('launch-record-missing', `no dsh web launch is recorded in ${home}`)
  return records.reduce((newest, record) => (record.startedAt > newest.startedAt ? record : newest))
}

/** Delete records and leftover temporary files of processes that no longer run. */
export function removeDeadLaunchRecords(home, isAlive = processIsAlive) {
  for (const name of readdirSync(home)) {
    const match = RECORD_FILE.exec(name)
    if (match === null || isAlive(Number(match[1]))) continue
    try { unlinkSync(join(home, name)) } catch (error) { if (error.code !== 'ENOENT') throw error }
  }
}

export function processIsAlive(pid) {
  try {
    return process.kill(pid, 0)
  } catch (error) {
    return error.code === 'EPERM' // it exists but belongs to someone else
  }
}

function parseRecord(text, path) {
  try {
    return JSON.parse(text)
  } catch (error) {
    throw recordError('launch-record-malformed', `launch record ${path} is not JSON`, error)
  }
}

function validRecord(record, pid, path) {
  const problem = recordProblem(record, pid)
  if (problem !== undefined) throw recordError('launch-record-malformed', `launch record ${path} ${problem}`)
  return record
}

function recordProblem(record, pid) {
  if (record?.version !== LAUNCH_RECORD_VERSION) return `has version ${record?.version}, expected ${LAUNCH_RECORD_VERSION}`
  if (record.pid !== pid) return `names pid ${record.pid}, expected ${pid}`
  if (record.port !== undefined && !Number.isInteger(record.port)) return 'has a non-integer port'
  for (const key of ['startedAt', 'execPath', 'entry', 'cwd']) if (typeof record[key] !== 'string') return `has no ${key}`
  for (const key of ['execArgv', 'args']) if (!isStringList(record[key])) return `has no ${key} list`
  if (typeof record.outputIsTerminal !== 'boolean') return 'has no outputIsTerminal'
  return undefined
}

function isStringList(value) {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

function recordError(code, message, cause) {
  return Object.assign(new Error(message, { cause }), { code })
}
