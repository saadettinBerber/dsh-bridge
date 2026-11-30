window.__ModuleLoader__.load({ id: "dsh-client-link", factory: (require) => {
"use strict";
var module = { exports: {} }; var exports = module.exports;
// src/target.js
/**
 * The dsh release whose client services (`sessions`, `uiWorkspace`, the `settings.open` shortcut) this plugin was
 * verified against. Same strict equality as the bridge's gate: any other release, newer or older, closes it.
 */
const BUILT_AGAINST_DSH = '0.2.2-rc.1'

function isTargetRelease(version) {
  return version === BUILT_AGAINST_DSH
}

/**
 * The release the Host wrote into the boot data of the page, or undefined when the page carries none. The server
 * half of dsh keeps loading this plugin's entry whatever its own gate says, so the browser half has to check the page
 * it runs in; reading nothing counts as a mismatch, which is the safe direction.
 */
function pageRelease(win) {
  const version = win.__DSH_BOOT__?.release?.version
  return typeof version === 'string' ? version : undefined
}

// src/failure.js
/** The outcome text of a step that threw: `failed` and why, so a link that did nothing can be explained afterwards. */
function failure(error) {
  return `failed: ${error instanceof Error ? error.message : String(error)}`
}

// src/query.js
/** Query keys of the deep link; the panel builds its links with them. */
const SESSION_KEY = 'dsh-session'
const VIEW_KEY = 'dsh-view'
const SETTINGS_VIEW = 'settings'

const MAX_SESSION_ID_LENGTH = 128
const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

/**
 * What the address asks for: `{ session?: string, view?: 'settings' }`. A key that is absent, repeated, empty or
 * malformed is left out, so the result never holds a value the caller has to distrust again.
 */
function parseLinkQuery(search) {
  if (typeof search !== 'string') return {}
  const params = new URLSearchParams(search)
  const session = single(params, SESSION_KEY)
  const view = single(params, VIEW_KEY)
  return {
    ...(isSessionId(session) ? { session } : {}),
    ...(view === SETTINGS_VIEW ? { view } : {}),
  }
}

function single(params, key) {
  const values = params.getAll(key)
  return values.length === 1 ? values[0] : undefined
}

function isSessionId(value) {
  return typeof value === 'string' && value.length <= MAX_SESSION_ID_LENGTH && SESSION_ID.test(value)
}

const LINK_KEYS = new Set([SESSION_KEY, VIEW_KEY])

/**
 * The query without the link keys. Every other pair stays byte for byte, so the query is never re-encoded; when no
 * link key is present the very same string comes back.
 */
function withoutLinkKeys(search) {
  const pairs = search.replace(/^\?/, '').split('&')
  const kept = pairs.filter((pair) => !LINK_KEYS.has(keyOf(pair)))
  if (kept.length === pairs.length) return search
  const rest = kept.filter((pair) => pair !== '')
  return rest.length === 0 ? '' : `?${rest.join('&')}`
}

function keyOf(pair) {
  const raw = pair.split('=', 1)[0]
  try {
    return decodeURIComponent(raw.replaceAll('+', ' '))
  } catch {
    return raw
  }
}

// src/wait.js
/** How long a page service (the session list, the shortcut catalog) may take to show what a link needs. */
const SERVICE_WAIT_MS = 15_000

/**
 * Resolves with the first value `pick` extracts from the source's snapshot, or with undefined once `ms` has passed.
 * `source` is a DSH observable snapshot (`getSnapshot`, `subscribe`); `schedule(callback, ms)` returns a disposer.
 * The subscription and the timer are both released whichever comes first, and also when reading the snapshot throws
 * (the promise then rejects with that error).
 */
function waitFor(source, pick, schedule, ms) {
  return new Promise((resolve, reject) => {
    const releases = []
    let done = false
    const finish = (settle, value) => {
      if (done) return
      done = true
      for (const release of releases) release()
      settle(value)
    }
    const check = () => {
      try {
        const value = pick(source.getSnapshot())
        if (value !== undefined) finish(resolve, value)
      } catch (error) {
        finish(reject, error)
      }
    }
    releases.push(source.subscribe(check))
    releases.push(schedule(() => finish(resolve, undefined), ms))
    check()
  })
}

// src/session.js
/**
 * Opens the session `id` in the main area, but only a session the Host has listed: DSH would retain an unknown id
 * and show a broken conversation. `sessions` and `workspace` are DSH's `ctx.sessions` and `ctx.uiWorkspace`.
 * Resolves with what happened (`opened`, `unknown`, `unavailable` while the list never arrived, `failed: <why>`); it
 * never rejects, so a bad link cannot take the page down.
 */
async function openSession(id, { sessions, workspace, schedule, waitMs = SERVICE_WAIT_MS }) {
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
const SETTLE_MS = 500

/**
 * Resolves true once the session list has arrived and the interface has had `settleMs` to react to it; false when the
 * list never arrived. DSH's settings shell closes the panel when a first-run step appears, and that happens on the
 * render after the list is ready (a blank main session shows the step), so a panel opened any earlier is closed again.
 */
async function listSettled({ sessions, schedule, waitMs = SERVICE_WAIT_MS, settleMs = SETTLE_MS }) {
  const catalog = await waitFor(sessions.list, readyCatalog, schedule, waitMs)
  if (catalog === undefined) return false
  await new Promise((resolve) => schedule(resolve, settleMs))
  return true
}

/** `phase: 'ready'` with no ids means "truly no sessions"; `pending` means the Host has not answered yet. */
function readyCatalog(state) {
  return state?.phase === 'ready' ? state : undefined
}

// src/settings.js
/** The shortcut command that opens DSH's settings panel; it appears in the public shortcut catalog. */
const SETTINGS_COMMAND = 'settings.open'

/**
 * Opens the settings panel the way the user would: by pressing the key DSH binds to its settings command.
 * DSH exposes no function for it, only that command, so the binding is read from the shortcut catalog (`shortcuts`
 * is `ctx.shortcuts`) and `press` delivers it. Resolves with `pressed`, `unbound` (the user or the platform leaves
 * the command without a key, Linux web by default), `rejected: <issue>` or `conflict: <commands>` (the catalog flags
 * the binding, so no key is sent), `unavailable` (the catalog never listed it) or `failed: <why>`; it
 * never rejects. `pressed` only says the key was sent: a modal that is open makes DSH ignore it.
 */
async function openSettings({ shortcuts, press, schedule, waitMs = SERVICE_WAIT_MS }) {
  const row = await waitFor(shortcuts.catalog, settingsRow, schedule, waitMs)
  if (row === undefined) return 'unavailable'
  const keydown = keydownFor(row.binding)
  if (keydown === undefined) return 'unbound'
  const trouble = bindingTrouble(row)
  if (trouble !== undefined) return trouble
  try {
    press(keydown)
    return 'pressed'
  } catch (error) {
    return failure(error)
  }
}

function settingsRow(rows) {
  return Array.isArray(rows) ? rows.find((row) => row?.id === SETTINGS_COMMAND) : undefined
}

/**
 * Why the catalog says this binding would not run the settings command (`issue`: DSH rejects the binding;
 * `conflicts`: other commands share it, so the key may do something else), or undefined when it is clean.
 */
function bindingTrouble({ issue, conflicts }) {
  if (issue !== null && issue !== undefined) {
    return `rejected: ${typeof issue === 'string' ? issue : JSON.stringify(issue)}`
  }
  if (Array.isArray(conflicts) && conflicts.length > 0) return `conflict: ${conflicts.join(', ')}`
  return undefined
}

/** The keydown that matches a catalog binding, or undefined for a missing one or a two-key chord. */
function keydownFor(binding) {
  if (typeof binding?.code !== 'string' || binding.code === '' || binding.secondCode !== undefined) return undefined
  const modifiers = Array.isArray(binding.modifiers) ? binding.modifiers : []
  return {
    code: binding.code,
    ctrlKey: modifiers.includes('control'),
    altKey: modifiers.includes('alt'),
    shiftKey: modifiers.includes('shift'),
    metaKey: modifiers.includes('meta'),
  }
}

/**
 * Sends one keydown from the page body, so it bubbles to the window where DSH listens and counts as a key pressed
 * on the page, not in a text field.
 */
function pressKey(win, keydown) {
  const target = win.document.body ?? win.document.documentElement
  target.dispatchEvent(new win.KeyboardEvent('keydown', { ...keydown, bubbles: true, cancelable: true }))
}

// src/link.js
/**
 * Follows the deep link in the address of `win`, once. The link is consumed up front: its keys leave the address
 * (see `consume`), then the session is opened, then the settings panel. Resolves with the outcome of each step the
 * link asked for, e.g. `{ session: 'opened', settings: 'pressed' }`, and never rejects: whatever goes wrong leaves
 * DSH on the page it opened with.
 */
async function followLink(win, { sessions, workspace, shortcuts, schedule }) {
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

// src/client.js
/**
 * DSH's client services this plugin uses: `sessions` (the session list), `uiWorkspace` (opening a session),
 * `shortcuts` (the key that opens the settings) and `timer` (the waits, released with the plugin). A plain list:
 * DSH's client reads every entry of `inject` as a service name, so the `{ required, optional }` form of cordis would
 * wait forever for services called "required" and "optional" and keep the page from booting.
 */
const inject = ['sessions', 'uiWorkspace', 'shortcuts', 'timer']

/**
 * DSH's client calls this once the services above exist; it reads the address of the page and follows the link. On a
 * page served by a dsh other than the verified one it does nothing, and leaves the address as it was.
 */
function apply(ctx) {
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

exports.apply = apply; exports.inject = inject;
return module.exports; } });
