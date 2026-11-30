import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { dshHome } from '../../plugin/src/dsh-home.js'

export const DEFAULT_BASE_URL = 'http://127.0.0.1:3721'
const ROUTE_PREFIX = '/bridge'
const HTTP_GRACE_MS = 30_000
const PROBE_TIMEOUT_MS = 5_000
const HTTP_UNAUTHORIZED = 401

export function createClient(env = process.env) {
  const baseUrl = env.DSH_BRIDGE_URL ?? DEFAULT_BASE_URL
  const token = readToken(env)
  return {
    call: (route, body = {}, waitMs = 0) => call(baseUrl, token, route, body, waitMs),
    baseUrl,
  }
}

/** The port dsh web serves the bridge on, taken from the same URL the client calls. */
export function bridgePort(env = process.env) {
  const url = new URL(env.DSH_BRIDGE_URL ?? DEFAULT_BASE_URL)
  return Number(url.port || (url.protocol === 'https:' ? 443 : 80))
}

/**
 * Who answers the bridge URL: `absent` (nothing listens), `foreign` (something that is not the
 * bridge), `unauthorized` (a bridge with another DSH_HOME's token) or `answered` with its health.
 * A missing token file is no error here: the answer tells which of the others it is.
 */
export async function probeHealth(env = process.env) {
  const baseUrl = env.DSH_BRIDGE_URL ?? DEFAULT_BASE_URL
  try {
    return { kind: 'answered', health: await call(baseUrl, tokenOrNone(env), 'health', {}, 0, PROBE_TIMEOUT_MS) }
  } catch (error) {
    if (error.code === 'unreachable') return { kind: 'absent' }
    if (error.code === 'not-bridge') return { kind: 'foreign', reason: error.message }
    if (error.status === HTTP_UNAUTHORIZED) return { kind: 'unauthorized' }
    throw error
  }
}

function readToken(env) {
  const token = tokenOrNone(env)
  if (token === undefined) throw clientError('no-token', `bridge token not found at ${tokenPath(env)}; is the dsh-bridge plugin installed and dsh web running?`)
  return token
}

function tokenOrNone(env) {
  if (env.DSH_BRIDGE_TOKEN !== undefined) return env.DSH_BRIDGE_TOKEN
  try {
    return readFileSync(tokenPath(env), 'utf8').trim()
  } catch (error) {
    if (error.code === 'ENOENT') return undefined
    throw clientError('no-token', `cannot read the bridge token at ${tokenPath(env)}: ${error.code ?? error.message}`, error)
  }
}

function tokenPath(env) {
  return env.DSH_BRIDGE_TOKEN_FILE ?? join(dshHome(env), 'bridge.token')
}

async function call(baseUrl, token, route, body, waitMs, timeoutMs = waitMs + HTTP_GRACE_MS) {
  const url = `${baseUrl}${ROUTE_PREFIX}/${route}`
  const response = await fetchOrExplain(url, {
    method: 'POST',
    headers: { ...(token === undefined ? {} : { authorization: `Bearer ${token}` }), 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  })
  const payload = await readPayload(response, url)
  if (!response.ok) {
    const code = payload.error?.code ?? payload.code ?? response.status
    const message = payload.error?.message ?? (typeof payload.error === 'string' ? payload.error : 'request failed')
    throw Object.assign(new Error(`${code}: ${message}`), { code, status: response.status })
  }
  return payload
}

/** A non-JSON answer means something other than the bridge owns the path: dsh web without the plugin, or another program. */
async function readPayload(response, url) {
  const text = await response.text()
  try {
    return JSON.parse(text)
  } catch (error) {
    throw clientError('not-bridge', `${url} answered HTTP ${response.status} without JSON, so the dsh-bridge plugin is not serving it; check that the web profile lists dsh-bridge and read web.log`, error)
  }
}

async function fetchOrExplain(url, init) {
  try {
    return await fetch(url, init)
  } catch (error) {
    if (error.cause?.code === 'ECONNREFUSED') throw clientError('unreachable', `cannot reach ${url} (ECONNREFUSED); is dsh web running?`, error)
    throw new Error(`cannot reach ${url} (${error.cause?.code ?? error.message}); is dsh web running?`, { cause: error })
  }
}

function clientError(code, message, cause) {
  return Object.assign(new Error(message, { cause }), { code })
}
