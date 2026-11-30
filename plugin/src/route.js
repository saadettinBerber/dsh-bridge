import { BridgeError, notFound, notReady } from './errors.js'
import { isAuthorized } from './token.js'
import { BRIDGE_VERSION, CONTRACT_VERSION } from './contract.js'

const HTTP_OK = 200
const HTTP_BAD_REQUEST = 400
const HTTP_UNAUTHORIZED = 401
const HTTP_PAYLOAD_TOO_LARGE = 413
const HTTP_INTERNAL = 500
const MAX_BODY_BYTES = 1_000_000

/**
 * The route is registered as soon as the web server exists; session handlers are attached
 * later, only when the dsh version is verified and every session service is present.
 * Until then `health` explains the state, `shutdown` still stops dsh web, and every other route answers 503.
 */
export function createBridgeRoute(options) {
  let sessionHandlers
  const health = () => ({
    ok: true, bridge: 'dsh-bridge', pid: process.pid, ...options.versionReport,
    ready: sessionHandlers !== undefined && options.versionReport.compatible,
    contractVersion: CONTRACT_VERSION, bridgeVersion: BRIDGE_VERSION, pluginVersion: BRIDGE_VERSION,
    dshVersion: options.versionReport.installed,
  })
  /** dsh's launcher disposes every plugin, as on SIGTERM, which Windows cannot deliver; it runs once the reply is sent. */
  const shutdown = (body, { afterReply }) => {
    const exit = options.appExit?.()
    if (typeof exit !== 'function') throw notReady('this dsh launcher offers no bounded exit (ctx.appExit); stop dsh web with a signal')
    afterReply(() => exit(0))
    return { accepted: true, pid: process.pid }
  }
  const alwaysOn = { health, shutdown }
  const handlerFor = (name) => (Object.hasOwn(alwaysOn, name) ? alwaysOn[name] : sessionHandler(sessionHandlers, name))
  const attach = (handlers) => {
    if (!options.versionReport.compatible) return () => {}
    sessionHandlers = handlers
    return () => { sessionHandlers = undefined }
  }
  const route = { kind: 'prefix', path: options.pathPrefix, handler: (request, response) => serve(request, response, handlerFor, options) }
  return { route, attach }
}

function sessionHandler(handlers, name) {
  if (handlers === undefined) throw notReady('bridge session routes are not mounted (unverified dsh version or missing session services); see /bridge/health', { route: name })
  const handler = Object.hasOwn(handlers, name) ? handlers[name] : undefined
  if (handler === undefined) throw notFound(`unknown bridge route "${name}"`)
  return handler
}

/** Everything, including URL parsing, stays inside the catch: this handler runs in the dsh web process, and an escaped rejection would take the whole app down. */
async function serve(request, response, handlerFor, options) {
  try {
    if (!isAuthorized(request, options.token)) throw new BridgeError('unauthorized', { status: HTTP_UNAUTHORIZED, code: 'unauthorized' })
    if (request.method !== 'POST') throw new BridgeError('use POST with a JSON object', { status: 405, code: 'method-not-allowed' })
    const handler = handlerFor(routeName(request.url, options.pathPrefix))
    const body = await readJsonBody(request)
    const afterReply = []
    const payload = await handler(body, { afterReply: (action) => afterReply.push(action) })
    if (payload?.reason?.kind === 'error' && options.token) {
      payload.reason = { ...payload.reason, error: { ...payload.reason.error, message: payload.reason.error.message.replaceAll(options.token, '[redacted]') } }
    }
    reply(response, HTTP_OK, payload, () => runAll(afterReply))
  } catch (error) {
    replyError(response, error, options.token)
  }
}

function routeName(url, prefix) {
  const pathname = new URL(url, 'http://bridge.local').pathname
  return pathname.slice(prefix.length).replace(/^\/+|\/+$/g, '')
}

/** Collect the body, then parse it outside the stream callbacks so a parse failure rejects instead of escaping as an uncaught exception. */
async function readJsonBody(request) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    // Drain oversized requests without retaining them. Throwing from the iterator
    // destroys IncomingMessage's socket before the JSON 413 can reach the client.
    if (size <= MAX_BODY_BYTES) chunks.push(chunk)
  }
  if (size > MAX_BODY_BYTES) throw new BridgeError('request body too large', { status: HTTP_PAYLOAD_TOO_LARGE, code: 'too-large' })
  return parseJson(Buffer.concat(chunks).toString('utf8'))
}

function parseJson(text) {
  if (text.trim() === '') return {}
  try {
    const body = JSON.parse(text)
    if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new Error('body must be a JSON object')
    return body
  } catch (error) {
    throw new BridgeError('body must be a valid JSON object', { status: HTTP_BAD_REQUEST, code: 'bad-request' })
  }
}

function replyError(response, error, token) {
  const known = error instanceof BridgeError
  const message = known ? error.message : 'bridge handler failed'
  if (!known) console.warn('[dsh-bridge] handler failed (internal)')
  reply(response, known ? error.status : HTTP_INTERNAL, {
    error: { code: known ? error.code : 'internal', message: token ? message.replaceAll(token, '[redacted]') : message },
  })
}

function reply(response, status, payload, onSent) {
  const body = JSON.stringify(payload)
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(body) })
  response.end(body, onSent)
}

function runAll(actions) {
  for (const action of actions) {
    try { action() } catch (error) { console.warn(`[dsh-bridge] action after the reply failed: ${error.message}`) }
  }
}
