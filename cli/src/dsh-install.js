import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'

const DSH_PACKAGE = '@deepseek-ai/dsh'

/**
 * The installed dsh package, found on PATH the way a shell finds `dsh`: on Linux and macOS npm
 * links `dsh` to the package's bin script, on Windows it puts a `dsh.cmd` shim beside its
 * node_modules. Spawning `dsh` fails for that shim, so callers run `node <entry>` instead.
 */
export function findDsh(env = process.env) {
  for (const dir of searchPath(env)) {
    const packageDir = packageBehind(dir)
    if (packageDir !== undefined) return { packageDir, entry: join(packageDir, binScript(packageDir)) }
  }
  throw new Error(`dsh is not on PATH; install it with npm install -g ${DSH_PACKAGE}`)
}

/** How to spawn dsh with these arguments: this Node running dsh's own bin script. */
export function dshCommand(args, env = process.env) {
  return { command: process.execPath, args: [findDsh(env).entry, ...args] }
}

function searchPath(env) {
  return (env.PATH ?? env.Path ?? '').split(delimiter).filter((dir) => dir !== '')
}

function packageBehind(dir) {
  const link = join(dir, 'dsh')
  const candidates = [join(dir, 'node_modules', ...DSH_PACKAGE.split('/'))]
  if (existsSync(link)) candidates.unshift(dirname(dirname(realpathSync(link)))) // <package>/lib/bin.js
  return candidates.find((candidate) => readPackage(candidate)?.name === DSH_PACKAGE)
}

function binScript(packageDir) {
  const { bin } = readPackage(packageDir)
  return typeof bin === 'string' ? bin : bin.dsh
}

function readPackage(dir) {
  try {
    return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  } catch {
    return undefined
  }
}
