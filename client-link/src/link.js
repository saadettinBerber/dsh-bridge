import { failure } from './failure.js'
import { parseLinkQuery, withoutLinkKeys } from './query.js'
import { listSettled, openSession } from './session.js'
import { openSettings, pressKey } from './settings.js'

/**
 * Follows the deep link in the address of `win`, once. The link is consumed up front: its keys leave the address
 * (see `consume`), then the session is opened, then the settings panel. Resolves with the outcome of each step the
 * link asked for, e.g. `{ session: 'opened', settings: 'pressed' }`, and never rejects: whatever goes wrong leaves
 * DSH on the page it opened with.
 */
export async function followLink(win, { sessions, workspace, shortcuts, schedule }) {
  const link = parseLinkQuery(win.location.search)
  consume(win)
  const outcome = {}
  if (link.session !== undefined) {
    outcome.session = await guarded(() => openSession(link.session, { sessions, workspace, schedule }))
  }
  if (link.view === 'settings') {
    const press = (keydown) => pressKey(win, keydown)
    outcome.settings = await guarded(async () => {
      if (!(await listSettled({ sessions, schedule }))) return 'unavailable'
      return openSettings({ shortcuts, press, schedule })
    })
  }
  return outcome
}

/**
 * Takes the link keys out of the address without a new history entry, so a reload or a restored tab does not replay a
 * link that has been followed (and then undo whatever the user did since). Every other key stays exactly as it is;
 * an address that carries no link key is not written at all. The login `?token=` is never here: dsh answers it with
 * a redirect that drops the whole query, so a link works only on a tab that already holds the login cookie.
 */
function consume(win) {
  const { pathname, search, hash } = win.location
  const rest = withoutLinkKeys(search)
  if (rest === search) return
  try {
    win.history.replaceState(win.history.state, '', `${pathname}${rest}${hash}`)
  } catch {
    // An address that cannot be rewritten only means a reload follows the link again.
  }
}

async function guarded(step) {
  try {
    return await step()
  } catch (error) {
    return failure(error)
  }
}
