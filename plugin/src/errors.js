const HTTP_BAD_REQUEST = 400
const HTTP_NOT_FOUND = 404
const HTTP_CONFLICT = 409
const HTTP_UNPROCESSABLE = 422
const HTTP_INTERNAL = 500
const HTTP_UNAVAILABLE = 503

export class BridgeError extends Error {
  constructor(message, { status = HTTP_INTERNAL, code = 'internal', details = {} } = {}) {
    super(message)
    this.name = 'BridgeError'
    this.status = status
    this.code = code
    this.details = details
  }
}

export function badRequest(message, details = {}) {
  return new BridgeError(message, { status: HTTP_BAD_REQUEST, code: 'bad-request', details })
}

export function notFound(message, details = {}) {
  return new BridgeError(message, { status: HTTP_NOT_FOUND, code: 'not-found', details })
}

export function notReady(message, details = {}) {
  return new BridgeError(message, { status: HTTP_UNAVAILABLE, code: 'not-ready', details })
}

export function sessionBusy() {
  return new BridgeError('session already has an active writer or turn', { status: HTTP_CONFLICT, code: 'session-busy' })
}

export function modelUnavailable(message) {
  return new BridgeError(message, { status: HTTP_UNPROCESSABLE, code: 'model-unavailable' })
}

export function permissionUnavailable(message) {
  return new BridgeError(message, { status: HTTP_UNPROCESSABLE, code: 'permission-unavailable' })
}

/**
 * Typert marks its failures structurally (`isDSHRemoteError` plus a string code such as
 * `session/not-found`); anything without that marker is returned unchanged and ends up a 500.
 */
export function fromRemoteError(error) {
  if (error?.isDSHRemoteError !== true || typeof error.code !== 'string') return error
  const [status, code] = contractError(error.code)
  return new BridgeError(error.message, { status, code, details: error.details ?? {} })
}

const CONFLICT_CODE_SUFFIXES = ['conflict', 'agent-busy', 'writer-held', 'session-active']

function contractError(code) {
  if (code === 'session/not-found') return [HTTP_NOT_FOUND, 'session-not-found']
  if (code.endsWith('not-found')) return [HTTP_NOT_FOUND, 'not-found']
  if (code === 'session/model-unavailable' || code === 'session/provider-models-unavailable') return [HTTP_UNPROCESSABLE, 'model-unavailable']
  if (CONFLICT_CODE_SUFFIXES.some((suffix) => code.endsWith(suffix))) return [HTTP_CONFLICT, 'session-busy']
  if (code === 'session/projections-unavailable') return [HTTP_UNAVAILABLE, 'not-ready']
  if (code === 'gateway/internal') return [HTTP_INTERNAL, 'internal']
  return [HTTP_BAD_REQUEST, 'bad-request']
}
