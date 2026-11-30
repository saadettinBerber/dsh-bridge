import { spawn } from 'node:child_process'
import { closeSync, openSync } from 'node:fs'

export { processIsAlive as isAlive } from '../../plugin/src/launch-record.js'

const OWNER_ONLY_FILE = 0o600

/**
 * The only place dshctl touches processes. Each call behaves the same on every OS except where
 * Node itself differs: on Windows a signal terminates at once and runs no handler.
 */
export function askToStop(pid) {
  signal(pid, 'SIGTERM')
}

export function forceStop(pid) {
  signal(pid, 'SIGKILL')
}

/** Start a process that outlives dshctl, with its output appended to `log`; resolves once it has started. */
export async function startDetached({ command, args, cwd, env, log }) {
  const output = openSync(log, 'a', OWNER_ONLY_FILE)
  let child
  try {
    child = spawn(command, args, { cwd, env, detached: true, windowsHide: true, stdio: ['ignore', output, output] })
  } finally {
    closeSync(output)
  }
  await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject) })
  child.unref()
  return { pid: child.pid, hasExited: () => child.exitCode !== null || child.signalCode !== null }
}

function signal(pid, name) {
  try {
    process.kill(pid, name)
  } catch (error) {
    if (error.code !== 'ESRCH') throw error // already gone is what the caller wants
  }
}
