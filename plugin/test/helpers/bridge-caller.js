import { Readable } from 'node:stream'
import { createBridgeRoute } from '../../src/route.js'
import { BUILT_AGAINST_DSH } from '../../src/version-check.js'

export const TOKEN = 'test-only-token'

/** Drives the real route handler without a socket; `attached: false` leaves the session gate closed. */
export function bridgeCaller(handlers, { compatible = true, attached = true } = {}) {
  const versionReport = { builtAgainst: BUILT_AGAINST_DSH, installed: compatible ? BUILT_AGAINST_DSH : 'other', compatible }
  const bridge = createBridgeRoute({ pathPrefix: '/bridge', token: TOKEN, versionReport })
  if (attached) bridge.attach(handlers)
  return async function call(route, { method = 'POST', token = TOKEN } = {}) {
    const headers = token === null ? {} : { authorization: `Bearer ${token}` }
    const request = Object.assign(Readable.from([Buffer.from('{}')]), { method, url: `/bridge/${route}`, headers })
    const answer = {}
    await bridge.route.handler(request, { writeHead: (status) => { answer.status = status }, end: (text) => { answer.body = JSON.parse(text) } })
    return answer
  }
}
