import { readFileSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { BUILT_AGAINST_DSH, isTargetRelease } from './target.js'

/**
 * Same check as the bridge's gate, and the same release; the two packages are installed apart, so each carries its
 * own copy of this small function. `entryPoint` is the script dsh was started from; the installed version is that of
 * the package it belongs to.
 */
export function reportDshVersion(entryPoint = process.argv[1]) {
  const installed = installedDshVersion(entryPoint)
  return { builtAgainst: BUILT_AGAINST_DSH, installed, compatible: isTargetRelease(installed) }
}

/**
 * Throws unless the report is compatible. dsh then logs that the entry did not activate, which tells the operator why
 * the links do nothing; the browser half is gated apart, by `pageRelease`.
 */
export function requireCompatible(report) {
  if (report.compatible) return
  throw new Error(
    `dsh-client-link was verified against dsh ${report.builtAgainst}, but dsh ${report.installed} is installed`,
  )
}

function installedDshVersion(entryPoint) {
  try {
    const packageJson = join(dirname(realpathSync(entryPoint)), '..', 'package.json')
    return JSON.parse(readFileSync(packageJson, 'utf8')).version
  } catch (error) {
    console.warn('[dsh-client-link] could not resolve the installed dsh version:', error.message)
    return 'unknown'
  }
}
