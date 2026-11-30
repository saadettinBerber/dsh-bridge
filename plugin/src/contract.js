import { readFileSync } from 'node:fs'

export const CONTRACT_VERSION = 1
export const BRIDGE_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version

// A closed vocabulary: adding a public code requires a contract version bump.
export const TURN_ERROR_CODES = new Set([
  'RATE_LIMIT', 'QUOTA', 'SERVER', 'TIMEOUT', 'TRANSPORT', 'EMPTY_RESPONSE',
  'MISSING_CREDENTIAL', 'INVALID_CREDENTIAL', 'UNKNOWN_MODEL',
  'ACCOUNT_QUOTA', 'CONTEXT_WINDOW_EXCEEDED', 'AUTH', 'NO_ADAPTER',
  'IMAGE_OFFLOAD_REQUIRED', 'UNKNOWN',
])

export function turnReason(reason) {
  if (reason?.kind !== 'error') return reason ?? { kind: 'unknown' }
  const failure = reason.error
  return {
    kind: 'error',
    error: {
      code: TURN_ERROR_CODES.has(failure?.code) ? failure.code : 'UNKNOWN',
      message: typeof failure?.message === 'string' ? failure.message : 'model turn failed',
    },
  }
}
