import { readFileSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'

/** The dsh release whose sessionController/session-log contract this bridge was verified against. */
export const BUILT_AGAINST_DSH = '0.2.2-rc.1'

/** `entryPoint` is the script dsh was started from; the installed version is that of the package it belongs to. */
export function reportDshVersion(entryPoint = process.argv[1]) {
  const installed = installedDshVersion(entryPoint)
  return { builtAgainst: BUILT_AGAINST_DSH, installed, compatible: installed === BUILT_AGAINST_DSH }
}

function installedDshVersion(entryPoint) {
  try {
    const packageJson = join(dirname(realpathSync(entryPoint)), '..', 'package.json')
    return JSON.parse(readFileSync(packageJson, 'utf8')).version
  } catch (error) {
    console.warn('[dsh-bridge] could not resolve the installed dsh version:', error.message)
    return 'unknown'
  }
}
