import { existsSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * dsh (0.2.2-rc.1) can only archive a session; nothing in it deletes one. Purging is therefore
 * done on disk while dsh web is stopped, and only for sessions the user archived first: the
 * archive is the "are you sure" step, purge the irreversible one. A session leaves these traces
 * under DSH_HOME, all removed here: its log directory `sessions/<cwd>/<id>/`, its projection
 * cache `storages/session_projcache/sessions/<id>.json` (plus a row in `session_projcache.json`),
 * and its id in `storages/workspace.json` (archive set, pin set, workspace membership). The
 * session search index is in memory and rebuilt at start; attachments are content-addressed
 * and shared, so they stay.
 */

const TRANSIENT_RENAME_ERRORS = new Set(['EPERM', 'EBUSY', 'EACCES'])
const RENAME_ATTEMPTS = 8
const RENAME_BACKOFF_MS = 20
const RENAME_BACKOFF_MAX_MS = 200

/** Archived top-level sessions named by id (or all of them), each with its subagent descendants, from the bridge's `sessions` rows. */
export function planPurge(items, { ids, allArchived }) {
  const byId = new Map(items.map((item) => [item.sessionId, item]))
  const roots = allArchived ? items.filter((item) => item.archived && item.origin !== 'subagent') : ids.map((id) => requirePurgeable(byId, id))
  return roots.map((root) => ({ root, subagents: descendantsOf(items, root.sessionId) }))
}

export function sessionIdsOf(plan) {
  return plan.flatMap(({ root, subagents }) => [root.sessionId, ...subagents.map((item) => item.sessionId)])
}

/** Purging restarts dsh web, which would cut every running turn short, not only the purged ones. */
export function requireNoRunningTurns(items) {
  const running = items.filter((item) => item.running).map((item) => item.sessionId)
  if (running.length > 0) throw new Error(`purge restarts dsh web, which would interrupt the running turn of ${running.join(', ')}; wait for it or dshctl cancel it first`)
}

/**
 * Purge a plan made while dsh web ran, once it has stopped: the plan is checked again against the
 * archive on disk, since a session may have been unarchived in between.
 */
export function purgePlan(dshHome, plan) {
  const archived = new Set(readStore(join(dshHome, 'storages', 'workspace.json'))?.global?.archivedSessionIds ?? [])
  const unarchived = plan.map(({ root }) => root.sessionId).filter((id) => !archived.has(id))
  if (unarchived.length > 0) throw new Error(`${unarchived.join(', ')} is no longer archived; nothing was deleted`)
  return purgeSessions(dshHome, sessionIdsOf(plan))
}

/**
 * Remove every trace of these sessions; dsh web must be stopped. Returns the log directories deleted.
 * The stores go first: if one cannot be rewritten, every log is still there and nothing points nowhere.
 */
export function purgeSessions(dshHome, sessionIds) {
  const ids = new Set(sessionIds)
  rewriteStore(join(dshHome, 'storages', 'workspace.json'), (store) => dropFromWorkspaces(store, ids))
  rewriteStore(join(dshHome, 'storages', 'session_projcache.json'), (store) => dropFromProjectionCache(store, ids))
  for (const id of ids) rmSync(join(dshHome, 'storages', 'session_projcache', 'sessions', `${id}.json`), { force: true })
  const logs = sessionIds.flatMap((id) => logDirectories(dshHome, id))
  for (const dir of logs) rmSync(dir, { recursive: true, force: true })
  return logs
}

/** Windows can refuse a rename for a moment while a scanner holds the file; dsh's own writer retries the same way. */
export function renameWithRetry(from, to, rename = renameSync) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return rename(from, to)
    } catch (error) {
      if (!TRANSIENT_RENAME_ERRORS.has(error.code) || attempt === RENAME_ATTEMPTS) throw error
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.min(RENAME_BACKOFF_MS * 2 ** (attempt - 1), RENAME_BACKOFF_MAX_MS))
    }
  }
}

function requirePurgeable(byId, id) {
  const item = byId.get(id)
  if (item === undefined) throw new Error(`no session ${id}`)
  if (item.origin === 'subagent') throw new Error(`${id} is a subagent session; purge its root session ${item.parentSessionId} instead`)
  if (!item.archived) throw new Error(`${id} is not archived; only archived sessions can be purged (dshctl archive ${id} first)`)
  return item
}

function descendantsOf(items, parentId) {
  return items.filter((item) => item.parentSessionId === parentId).flatMap((child) => [child, ...descendantsOf(items, child.sessionId)])
}

/** Session logs live under a directory named after their cwd; the id alone does not say which. */
function logDirectories(dshHome, sessionId) {
  const root = join(dshHome, 'sessions')
  if (!existsSync(root)) return []
  return readdirSync(root).map((cwdDir) => join(root, cwdDir, sessionId)).filter((dir) => existsSync(dir))
}

function dropFromWorkspaces(store, ids) {
  const keep = (list) => (list ?? []).filter((id) => !ids.has(id))
  store.global.archivedSessionIds = keep(store.global.archivedSessionIds)
  store.global.pinnedSessionIds = keep(store.global.pinnedSessionIds)
  for (const workspace of Object.values(store.tables.workspaces)) workspace.sessionIds = keep(workspace.sessionIds)
}

function dropFromProjectionCache(store, ids) {
  for (const id of ids) delete store.tables?.sessions?.[id]
}

function readStore(file) {
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined
}

/** Read, edit and atomically replace one dsh JSON store, keeping its file mode. */
function rewriteStore(file, edit) {
  const store = readStore(file)
  if (store === undefined) return
  edit(store)
  const temporary = `${file}.purge-${process.pid}`
  writeFileSync(temporary, `${JSON.stringify(store, null, 2)}\n`, { mode: statSync(file).mode })
  renameWithRetry(temporary, file)
}
