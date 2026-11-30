/** Query keys of the deep link; the panel builds its links with them. */
export const SESSION_KEY = 'dsh-session'
export const VIEW_KEY = 'dsh-view'
export const SETTINGS_VIEW = 'settings'

const MAX_SESSION_ID_LENGTH = 128
const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

/**
 * What the address asks for: `{ session?: string, view?: 'settings' }`. A key that is absent, repeated, empty or
 * malformed is left out, so the result never holds a value the caller has to distrust again.
 */
export function parseLinkQuery(search) {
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
export function withoutLinkKeys(search) {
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
