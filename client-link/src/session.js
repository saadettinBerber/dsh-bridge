import { failure } from './failure.js'
import { SERVICE_WAIT_MS, waitFor } from './wait.js'

/**
 * Opens the session `id` in the main area, but only a session the Host has listed: DSH would retain an unknown id
 * and show a broken conversation. `sessions` and `workspace` are DSH's `ctx.sessions` and `ctx.uiWorkspace`.
 * Resolves with what happened (`opened`, `unknown`, `unavailable` while the list never arrived, `failed: <why>`); it
 * never rejects, so a bad link cannot take the page down.
 */
export async function openSession(id, { sessions, workspace, schedule, waitMs = SERVICE_WAIT_MS }) {
  const catalog = await waitFor(sessions.list, readyCatalog, schedule, waitMs)
  if (catalog === undefined) return 'unavailable'
  if (!Array.isArray(catalog.ids) || !catalog.ids.includes(id)) return 'unknown'
  try {
    workspace.openSession(id)
    return 'opened'
  } catch (error) {
    return failure(error)
  }
}

/** How long DSH's interface gets to react to the arrived session list. */
export const SETTLE_MS = 500

/**
 * Resolves true once the session list has arrived and the interface has had `settleMs` to react to it; false when the
 * list never arrived. DSH's settings shell closes the panel when a first-run step appears, and that happens on the
 * render after the list is ready (a blank main session shows the step), so a panel opened any earlier is closed again.
 */
export async function listSettled({ sessions, schedule, waitMs = SERVICE_WAIT_MS, settleMs = SETTLE_MS }) {
  const catalog = await waitFor(sessions.list, readyCatalog, schedule, waitMs)
  if (catalog === undefined) return false
  await new Promise((resolve) => schedule(resolve, settleMs))
  return true
}

/** `phase: 'ready'` with no ids means "truly no sessions"; `pending` means the Host has not answered yet. */
function readyCatalog(state) {
  return state?.phase === 'ready' ? state : undefined
}
