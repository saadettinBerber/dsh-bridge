import z from '@deepseek-ai/schemastery'
import { SESSION_SERVICES, supportsSessionModels } from './src/dsh-api.js'
import { createHandlers } from './src/handlers.js'
import { dshHome } from './src/dsh-home.js'
import { describeLaunch, removeDeadLaunchRecords, writeLaunchRecord } from './src/launch-record.js'
import { createBridgeRoute } from './src/route.js'
import { ensureToken, resolveTokenPath } from './src/token.js'
import { reportDshVersion } from './src/version-check.js'

export const name = 'dsh-bridge'

/**
 * Only the web server is a hard dependency, so /bridge/health still answers on a dsh release
 * whose session services moved. No dsh API package is imported statically: one unresolvable
 * import fails the whole plugin tree, and dsh web does not start.
 */
export const inject = ['webServer']

export const Config = z.object({
  pathPrefix: z.string().default('/bridge'),
  tokenFile: z.string().default(''),
  maxPollMs: z.natural().default(240_000),
})

export function apply(ctx, config) {
  const versionReport = reportDshVersion()
  const bridge = createBridgeRoute({ ...config, token: ensureToken(resolveTokenPath(config.tokenFile)), versionReport, appExit: () => ctx.get('appExit') })
  ctx.effect(() => ctx.webServer.register(bridge.route), 'dsh-bridge: loopback route')
  recordLaunch(ctx.webServer.port)
  if (!versionReport.compatible) {
    console.warn(`[dsh-bridge] health-only at ${config.pathPrefix}: dsh ${versionReport.installed} is not the verified ${versionReport.builtAgainst}`)
    return
  }
  ctx.inject(SESSION_SERVICES, (services) => {
    if (!supportsSessionModels(services)) {
      console.warn('[dsh-bridge] health-only: session-local model selection primitives are missing')
      return
    }
    services.effect(() => bridge.attach(createHandlers(services, config)), 'dsh-bridge: session routes')
  })
  console.warn(`[dsh-bridge] mounted at ${config.pathPrefix} (dsh ${versionReport.installed})`)
}

/** A failure here must not reach dsh: it only costs dshctl the ability to restart this process. */
function recordLaunch(port) {
  try {
    removeDeadLaunchRecords(dshHome())
    writeLaunchRecord(dshHome(), describeLaunch(port))
  } catch (error) {
    console.warn(`[dsh-bridge] launch record not written, so dshctl cannot restart this dsh web: ${error.message}`)
  }
}
