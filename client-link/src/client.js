import { followLink } from './link.js'
import { BUILT_AGAINST_DSH, isTargetRelease, pageRelease } from './target.js'

/**
 * DSH's client services this plugin uses: `sessions` (the session list), `uiWorkspace` (opening a session),
 * `shortcuts` (the key that opens the settings) and `timer` (the waits, released with the plugin). A plain list:
 * DSH's client reads every entry of `inject` as a service name, so the `{ required, optional }` form of cordis would
 * wait forever for services called "required" and "optional" and keep the page from booting.
 */
export const inject = ['sessions', 'uiWorkspace', 'shortcuts', 'timer']

/**
 * DSH's client calls this once the services above exist; it reads the address of the page and follows the link. On a
 * page served by a dsh other than the verified one it does nothing, and leaves the address as it was.
 */
export function apply(ctx) {
  const release = pageRelease(window)
  if (!isTargetRelease(release)) {
    const seen = release ?? 'none'
    console.warn(`[dsh-client-link] off: built against dsh ${BUILT_AGAINST_DSH}, this page reports ${seen}`)
    return
  }
  const schedule = (callback, ms) => ctx.timeout(callback, ms)
  const services = { sessions: ctx.sessions, workspace: ctx.uiWorkspace, shortcuts: ctx.shortcuts, schedule }
  followLink(window, services).then((outcome) => {
    if (Object.keys(outcome).length > 0) console.debug('[dsh-client-link]', outcome)
  })
}
