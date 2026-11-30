#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dshCommand } from '../cli/src/dsh-install.js'
import { locateServer, restartServer, startServer } from '../cli/src/server.js'

const env = process.env.DSH_WEB_PORT === undefined ? process.env : { ...process.env, DSH_BRIDGE_URL: `http://127.0.0.1:${process.env.DSH_WEB_PORT}` }
const plugin = fileURLToPath(new URL('../plugin', import.meta.url))
try {
  console.log(`Reinstalling ${plugin} into the web profile`)
  await command(['plugin', '--profile', 'web', 'remove', 'dsh-bridge'])
  await command(['plugin', '--profile', 'web', 'add', `file:${plugin}`])
  // Located after the copy changed: the running dsh web still serves the old code until it restarts.
  const server = await locateServer(env)
  const started = server.state === 'absent' ? await startServer(env) : (await restartServer(server, async () => {})).started
  console.log(JSON.stringify(started, null, 2))
} catch (error) {
  console.error(`reinstall: ${error.message}`)
  process.exitCode = 1
}

function command(args) {
  const dsh = dshCommand(args)
  return new Promise((resolve, reject) => {
    const child = spawn(dsh.command, dsh.args, { stdio: 'inherit' })
    child.once('error', reject)
    child.once('exit', (code) => code === 0 ? resolve() : reject(new Error(`dsh plugin command exited ${code}`)))
  })
}
