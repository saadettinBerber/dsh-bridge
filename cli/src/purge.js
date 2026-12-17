import { existsSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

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

/** Pure query: return workspaces that contain at least one deleted session and will have zero remaining sessions. */
export function planEmptyWorkspaces(workspaces, sessionIdsToDelete) {
  const deleting = sessionIdsToDelete instanceof Set ? sessionIdsToDelete : new Set(sessionIdsToDelete)
  return toList(workspaces).filter((workspace) => {
    const current = workspace.sessionIds ?? []
    const touched = current.some((id) => deleting.has(id))
    return touched && current.every((id) => deleting.has(id))
  })
}

/** Pure query: resolve a workspace by id or path and plan purging every archived session in it. */
export function planWorkspacePurge(sessions, workspaces, target) {
  if (typeof target !== 'string' || target.length === 0) throw new Error('workspace target is required')
  const workspace = resolveWorkspace(workspaces, target)
  const sessionList = toList(sessions)
  const byId = new Map(sessionList.map((item) => [item.sessionId, item]))
  const { rootIds, unarchived } = classifyWorkspaceSessions(byId, workspace.sessionIds ?? [])
  if (unarchived.length > 0) {
    const archiveHints = unarchived.map((id) => `dshctl archive ${id}`).join(', ')
    throw new Error(`workspace ${workspace.workspaceId} has unarchived session(s) ${unarchived.join(', ')}; run ${archiveHints} first`)
  }
  return { workspace, sessions: planPurge(sessionList, { ids: rootIds, allArchived: false }) }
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
 * Purge a plan made while dsh web ran, once it has stopped: the plan and any targeted workspaces
 * are checked again against the archive on disk, since a session may have been unarchived or
 * created in between.
 */
export function purgePlan(dshHome, plan, options = {}) {
  const store = readStore(join(dshHome, 'storages', 'workspace.json'))
  const archived = new Set(store?.global?.archivedSessionIds ?? [])
  const unarchived = plan.map(({ root }) => root.sessionId).filter((id) => !archived.has(id))
  if (unarchived.length > 0) throw new Error(`${unarchived.join(', ')} is no longer archived; nothing was deleted`)
  verifyTargetWorkspacesArchived(store, plan, options.workspaceIds ?? [])
  return executePurge(dshHome, sessionIdsOf(plan), options)
}

/**
 * Remove every trace of these sessions; dsh web must be stopped. Returns the log directories deleted.
 * The stores go first: if one cannot be rewritten, every log is still there and nothing points nowhere.
 */
export function purgeSessions(dshHome, sessionIds, options = {}) {
  return executePurge(dshHome, sessionIds, options).deletedLogs
}

/** Update workspace store membership, removing emptied or targeted workspaces (except defaultWorkspaceId). */
export function dropFromWorkspaces(store, ids, { removeEmptyWorkspaces = true, workspaceIds = [] } = {}) {
  const keep = (list) => (list ?? []).filter((id) => !ids.has(id))
  store.global.archivedSessionIds = keep(store.global.archivedSessionIds)
  store.global.pinnedSessionIds = keep(store.global.pinnedSessionIds)

  const workspaces = store.tables?.workspaces ?? {}
  const explicitTargets = new Set(workspaceIds)
  const defaultWorkspaceId = store.global?.defaultWorkspaceId
  const removedWorkspaceIds = []

  for (const [wsId, workspace] of Object.entries(workspaces)) {
    const current = workspace.sessionIds ?? []
    const touched = current.some((id) => ids.has(id))
    workspace.sessionIds = keep(current)
    const emptied = removeEmptyWorkspaces && touched && workspace.sessionIds.length === 0
    if ((emptied || explicitTargets.has(wsId)) && wsId !== defaultWorkspaceId) {
      delete workspaces[wsId]
      removedWorkspaceIds.push(wsId)
    }
  }

  if (removedWorkspaceIds.length > 0 && Array.isArray(store.global?.workspaceIds)) {
    const removedSet = new Set(removedWorkspaceIds)
    store.global.workspaceIds = store.global.workspaceIds.filter((id) => !removedSet.has(id))
  }
  return removedWorkspaceIds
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

function executePurge(dshHome, sessionIds, options) {
  const ids = new Set(sessionIds)
  const removedWorkspaceIds = rewriteStore(join(dshHome, 'storages', 'workspace.json'), (store) => dropFromWorkspaces(store, ids, options)) ?? []
  rewriteStore(join(dshHome, 'storages', 'session_projcache.json'), (store) => dropFromProjectionCache(store, ids))
  for (const id of ids) rmSync(join(dshHome, 'storages', 'session_projcache', 'sessions', `${id}.json`), { force: true })
  const deletedLogs = sessionIds.flatMap((id) => logDirectories(dshHome, id))
  for (const dir of deletedLogs) rmSync(dir, { recursive: true, force: true })
  return { deletedLogs, removedWorkspaceIds }
}

function verifyTargetWorkspacesArchived(store, plan, workspaceIds) {
  if (workspaceIds.length === 0) return
  const archived = new Set(store?.global?.archivedSessionIds ?? [])
  const plannedSubagents = new Set(plan.flatMap(({ subagents }) => subagents.map((item) => item.sessionId)))
  const workspaces = store?.tables?.workspaces ?? {}
  for (const wsId of workspaceIds) {
    const workspace = workspaces[wsId]
    if (workspace === undefined) continue
    const unarchived = (workspace.sessionIds ?? []).filter((id) => !archived.has(id) && !plannedSubagents.has(id))
    if (unarchived.length > 0) {
      throw new Error(`workspace ${wsId} contains unarchived session(s) ${unarchived.join(', ')}; nothing was deleted`)
    }
  }
}

function resolveWorkspace(workspaces, target) {
  const list = toList(workspaces)
  const byId = list.find((ws) => ws.workspaceId === target)
  if (byId !== undefined) return byId
  const byExactPath = list.find((ws) => ws.path === target)
  if (byExactPath !== undefined) return byExactPath
  const canonicalTarget = canonicalPath(target)
  const byCanonicalPath = list.find((ws) => ws.path !== undefined && canonicalPath(ws.path) === canonicalTarget)
  if (byCanonicalPath !== undefined) return byCanonicalPath
  throw new Error(`no workspace matches "${target}"`)
}

function canonicalPath(pathValue) {
  try {
    return realpathSync(pathValue)
  } catch {
    return resolve(pathValue)
  }
}

function classifyWorkspaceSessions(byId, workspaceSessionIds) {
  const rootIds = []
  const seenRoots = new Set()
  const unarchived = []
  const seenUnarchived = new Set()
  const addRoot = (id) => {
    if (!seenRoots.has(id)) {
      seenRoots.add(id)
      rootIds.push(id)
    }
  }
  const addUnarchived = (id) => {
    if (!seenUnarchived.has(id)) {
      seenUnarchived.add(id)
      unarchived.push(id)
    }
  }

  for (const id of workspaceSessionIds) {
    const item = byId.get(id)
    if (item === undefined) throw new Error(`no session ${id}`)
    if (item.origin !== 'subagent') {
      if (item.archived) addRoot(item.sessionId)
      else addUnarchived(item.sessionId)
      continue
    }
    const root = rootAncestorOf(byId, item)
    if (root !== undefined && root.origin !== 'subagent' && root.archived) {
      addRoot(root.sessionId)
      continue
    }
    if (!item.archived) addUnarchived(root !== undefined && root.origin !== 'subagent' ? root.sessionId : item.sessionId)
  }
  return { rootIds, unarchived }
}

function rootAncestorOf(byId, item) {
  let current = item
  const seen = new Set([current.sessionId])
  while (current.origin === 'subagent' && current.parentSessionId && !seen.has(current.parentSessionId)) {
    const parent = byId.get(current.parentSessionId)
    if (parent === undefined) return undefined
    seen.add(parent.sessionId)
    current = parent
  }
  return current
}

function toList(collection) {
  return Array.isArray(collection) ? collection : (collection?.items ?? [])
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

function dropFromProjectionCache(store, ids) {
  for (const id of ids) delete store.tables?.sessions?.[id]
}

function readStore(file) {
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined
}

/** Read, edit and atomically replace one dsh JSON store, keeping its file mode. */
function rewriteStore(file, edit) {
  const store = readStore(file)
  if (store === undefined) return undefined
  const result = edit(store)
  const temporary = `${file}.purge-${process.pid}`
  writeFileSync(temporary, `${JSON.stringify(store, null, 2)}\n`, { mode: statSync(file).mode })
  renameWithRetry(temporary, file)
  return result
}
