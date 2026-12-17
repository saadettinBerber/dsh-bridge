import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { planEmptyWorkspaces, planPurge, planWorkspacePurge, purgePlan, purgeSessions, renameWithRetry, requireNoRunningTurns, sessionIdsOf } from '../src/purge.js'

const OWNER_ONLY = 0o600
const NO_POSIX_MODES = process.platform === 'win32' && 'Windows has no POSIX mode bits'

const ROWS = [
  { sessionId: 'session-old', title: 'old', updatedAt: '2026-09-13T21:02:13Z', archived: true, origin: 'root', parentSessionId: null },
  { sessionId: 'child', title: 'sub', updatedAt: '2026-09-13T21:00:00Z', archived: false, origin: 'subagent', parentSessionId: 'session-old' },
  { sessionId: 'grandchild', title: 'subsub', updatedAt: '2026-09-13T21:00:00Z', archived: false, origin: 'subagent', parentSessionId: 'child' },
  { sessionId: 'session-kept', title: 'kept', updatedAt: '2026-10-01T10:00:00Z', archived: false, origin: 'root', parentSessionId: null },
  { sessionId: 'session-hidden', title: 'hidden', updatedAt: '2026-10-02T10:00:00Z', archived: true, origin: 'root', parentSessionId: null },
]

let home

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'dshctl-purge-test-'))
})

afterEach(() => {
  rmSync(home, { recursive: true, force: true })
})

function writeJson(path, value) {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, { mode: OWNER_ONLY })
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

/** A DSH_HOME holding the purged tree, one kept session, and the stores that name them. */
function seedHome() {
  for (const id of ['session-old', 'child', 'grandchild']) mkdirSync(join(home, 'sessions', '--home-proj--', id), { recursive: true })
  mkdirSync(join(home, 'sessions', '--home-other--', 'session-kept'), { recursive: true })
  for (const id of ['session-old', 'child', 'session-kept']) writeJson(join(home, 'storages', 'session_projcache', 'sessions', `${id}.json`), { version: 7 })
  writeJson(join(home, 'storages', 'workspace.json'), {
    unit: { name: 'workspace', version: 2 },
    global: { initialized: true, workspaceIds: ['ws-1'], archivedSessionIds: ['session-old', 'session-hidden'], pinnedSessionIds: ['session-old'] },
    tables: { workspaces: { 'ws-1': { path: '/home/proj', title: 'proj', sessionIds: ['session-old', 'session-kept'] } } },
  })
  writeJson(join(home, 'storages', 'session_projcache.json'), { unit: { name: 'session_projcache', version: 3 }, global: null, tables: { sessions: { 'session-old': {}, 'session-kept': {} } } })
}

test('plan takes an archived root with every subagent below it', () => {
  const plan = planPurge(ROWS, { ids: ['session-old'], allArchived: false })
  assert.deepEqual(sessionIdsOf(plan), ['session-old', 'child', 'grandchild'])
})

test('plan with allArchived takes archived roots only', () => {
  const plan = planPurge(ROWS, { ids: [], allArchived: true })
  assert.deepEqual(plan.map(({ root }) => root.sessionId), ['session-old', 'session-hidden'])
})

test('plan refuses a session that is not archived, a subagent, and an unknown id', () => {
  assert.throws(() => planPurge(ROWS, { ids: ['session-kept'], allArchived: false }), /not archived.*dshctl archive session-kept/)
  assert.throws(() => planPurge(ROWS, { ids: ['child'], allArchived: false }), /subagent session; purge its root session session-old/)
  assert.throws(() => planPurge(ROWS, { ids: ['session-none'], allArchived: false }), /no session session-none/)
})

test('purge deletes the logs, projection caches and registry mentions of exactly those sessions', () => {
  seedHome()
  const deleted = purgeSessions(home, ['session-old', 'child', 'grandchild'])
  assert.deepEqual(deleted.map((dir) => relative(home, dir)), ['session-old', 'child', 'grandchild'].map((id) => join('sessions', '--home-proj--', id)))
  assert.equal(existsSync(join(home, 'sessions', '--home-other--', 'session-kept')), true)
  assert.equal(existsSync(join(home, 'storages', 'session_projcache', 'sessions', 'session-old.json')), false)
  assert.equal(existsSync(join(home, 'storages', 'session_projcache', 'sessions', 'session-kept.json')), true)
  const workspaces = readJson(join(home, 'storages', 'workspace.json'))
  assert.deepEqual(workspaces.global.archivedSessionIds, ['session-hidden'])
  assert.deepEqual(workspaces.global.pinnedSessionIds, [])
  assert.deepEqual(workspaces.tables.workspaces['ws-1'].sessionIds, ['session-kept'])
  assert.deepEqual(Object.keys(readJson(join(home, 'storages', 'session_projcache.json')).tables.sessions), ['session-kept'])
})

test('purge keeps a rewritten store owner-only', { skip: NO_POSIX_MODES }, () => {
  seedHome()
  purgeSessions(home, ['session-old', 'child', 'grandchild'])
  assert.equal(statSync(join(home, 'storages', 'workspace.json')).mode & 0o777, OWNER_ONLY)
})

test('purge of a home without stores or logs is a no-op', () => {
  assert.deepEqual(purgeSessions(home, ['session-old']), [])
})

test('a planned session that was unarchived before the purge ran is refused, and nothing is deleted', () => {
  seedHome()
  const plan = planPurge(ROWS, { ids: ['session-old'], allArchived: false })
  const workspaces = readJson(join(home, 'storages', 'workspace.json'))
  writeJson(join(home, 'storages', 'workspace.json'), { ...workspaces, global: { ...workspaces.global, archivedSessionIds: ['session-hidden'] } })
  assert.throws(() => purgePlan(home, plan), /session-old is no longer archived; nothing was deleted/)
  assert.equal(existsSync(join(home, 'sessions', '--home-proj--', 'session-old')), true)
})

test('a store that cannot be read stops the purge before any log is deleted', () => {
  seedHome()
  writeFileSync(join(home, 'storages', 'session_projcache.json'), '{broken')
  assert.throws(() => purgeSessions(home, ['session-old']), SyntaxError)
  assert.equal(existsSync(join(home, 'sessions', '--home-proj--', 'session-old')), true)
})

test('purge refuses while any session runs a turn, since dsh web restarts', () => {
  assert.throws(() => requireNoRunningTurns([...ROWS, { sessionId: 'busy', running: true }]), /interrupt the running turn of busy/)
  assert.doesNotThrow(() => requireNoRunningTurns(ROWS))
})

test('a rename refused for a moment is retried, any other failure is not', () => {
  const busyTwice = failingRename(['EBUSY', 'EPERM'])
  renameWithRetry('from', 'to', busyTwice)
  assert.equal(busyTwice.calls, 3)
  const full = failingRename(['ENOSPC'])
  assert.throws(() => renameWithRetry('from', 'to', full), { code: 'ENOSPC' })
  assert.equal(full.calls, 1)
})

function failingRename(codes) {
  const rename = () => {
    rename.calls += 1
    const code = codes[rename.calls - 1]
    if (code !== undefined) throw Object.assign(new Error(code), { code })
  }
  rename.calls = 0
  return rename
}

function writeWorkspaceStore({ defaultWorkspaceId, workspaceIds, archivedSessionIds, workspaces }) {
  writeJson(join(home, 'storages', 'workspace.json'), {
    unit: { name: 'workspace', version: 2 },
    global: {
      initialized: true,
      ...(defaultWorkspaceId === undefined ? {} : { defaultWorkspaceId }),
      workspaceIds,
      archivedSessionIds,
    },
    tables: { workspaces },
  })
}

test('purging the last session of a workspace removes that workspace entry while keeping its directory on disk', () => {
  const projectDir = join(home, 'projects', 'app')
  mkdirSync(projectDir, { recursive: true })
  mkdirSync(join(home, 'sessions', '--app--', 'session-old'), { recursive: true })
  writeWorkspaceStore({
    defaultWorkspaceId: 'ws-default',
    workspaceIds: ['ws-default', 'ws-app', 'ws-already-empty'],
    archivedSessionIds: ['session-old'],
    workspaces: {
      'ws-default': { path: join(home, 'default'), title: 'default', sessionIds: [] },
      'ws-app': { path: projectDir, title: 'app', sessionIds: ['session-old'] },
      'ws-already-empty': { path: join(home, 'empty'), title: 'empty', sessionIds: [] },
    },
  })

  purgeSessions(home, ['session-old'])

  const store = readJson(join(home, 'storages', 'workspace.json'))
  assert.equal(store.tables.workspaces['ws-app'], undefined)
  assert.deepEqual(store.global.workspaceIds, ['ws-default', 'ws-already-empty'])
  assert.equal(existsSync(projectDir), true)
})

test('purge never removes defaultWorkspaceId (even when explicitly targeted) or untargeted empty workspaces', () => {
  mkdirSync(join(home, 'sessions', '--def--', 'session-old'), { recursive: true })
  writeWorkspaceStore({
    defaultWorkspaceId: 'ws-default',
    workspaceIds: ['ws-default', 'ws-empty'],
    archivedSessionIds: ['session-old'],
    workspaces: {
      'ws-default': { path: join(home, 'default'), title: 'default', sessionIds: ['session-old'] },
      'ws-empty': { path: join(home, 'empty'), title: 'empty', sessionIds: [] },
    },
  })

  const plan = planPurge(ROWS, { ids: ['session-old'], allArchived: false })
  const result = purgePlan(home, plan, { workspaceIds: ['ws-default'] })

  assert.deepEqual(result.removedWorkspaceIds, [])
  const store = readJson(join(home, 'storages', 'workspace.json'))
  assert.deepEqual(store.tables.workspaces['ws-default'].sessionIds, [])
  assert.deepEqual(store.global.workspaceIds, ['ws-default', 'ws-empty'])
})

test('purge with removeEmptyWorkspaces false keeps the emptied workspace', () => {
  mkdirSync(join(home, 'sessions', '--app--', 'session-old'), { recursive: true })
  writeWorkspaceStore({
    workspaceIds: ['ws-app'],
    archivedSessionIds: ['session-old'],
    workspaces: {
      'ws-app': { path: join(home, 'app'), title: 'app', sessionIds: ['session-old'] },
    },
  })

  const plan = planPurge(ROWS, { ids: ['session-old'], allArchived: false })
  const result = purgePlan(home, plan, { removeEmptyWorkspaces: false })

  assert.deepEqual(result.removedWorkspaceIds, [])
  const store = readJson(join(home, 'storages', 'workspace.json'))
  assert.deepEqual(store.tables.workspaces['ws-app'].sessionIds, [])
  assert.deepEqual(store.global.workspaceIds, ['ws-app'])
})

test('planEmptyWorkspaces returns only touched workspaces that become empty without mutating inputs', () => {
  const workspaces = {
    items: [
      { workspaceId: 'ws-1', path: '/a', sessionIds: ['s1', 's2'] },
      { workspaceId: 'ws-2', path: '/b', sessionIds: ['s3'] },
      { workspaceId: 'ws-3', path: '/c', sessionIds: [] },
    ],
  }
  const toDelete = ['s1', 's3']

  const result = planEmptyWorkspaces(workspaces, new Set(toDelete))

  assert.deepEqual(result.map((workspace) => workspace.workspaceId), ['ws-2'])
  assert.deepEqual(workspaces.items[0].sessionIds, ['s1', 's2'])
  assert.deepEqual(workspaces.items[1].sessionIds, ['s3'])
})

test('planWorkspacePurge resolves by id, exact path, or canonical symlink path and includes archived root subagents', () => {
  const realDir = join(home, 'real-proj')
  const linkDir = join(home, 'link-proj')
  mkdirSync(realDir, { recursive: true })
  symlinkSync(realDir, linkDir, 'junction')
  const workspaces = {
    items: [
      { workspaceId: 'ws-1', path: realDir, title: 'real', sessionIds: ['session-old', 'child'] },
      { workspaceId: 'ws-empty', path: join(home, 'empty-proj'), title: 'empty', sessionIds: [] },
    ],
  }

  const byId = planWorkspacePurge(ROWS, workspaces, 'ws-1')
  assert.equal(byId.workspace.workspaceId, 'ws-1')
  assert.deepEqual(sessionIdsOf(byId.sessions), ['session-old', 'child', 'grandchild'])

  const byExact = planWorkspacePurge(ROWS, workspaces, realDir)
  assert.equal(byExact.workspace.workspaceId, 'ws-1')

  const byLink = planWorkspacePurge(ROWS, workspaces, linkDir)
  assert.equal(byLink.workspace.workspaceId, 'ws-1')

  const emptyPlan = planWorkspacePurge(ROWS, workspaces, 'ws-empty')
  assert.equal(emptyPlan.workspace.workspaceId, 'ws-empty')
  assert.deepEqual(emptyPlan.sessions, [])
})

test('planWorkspacePurge rejects unknown workspaces and workspaces containing unarchived sessions', () => {
  const workspaces = {
    items: [
      { workspaceId: 'ws-mixed', path: '/mixed', sessionIds: ['session-old', 'session-kept'] },
      { workspaceId: 'ws-orphan-sub', path: '/orphan', sessionIds: ['orphan-child'] },
    ],
  }
  const rows = [
    ...ROWS,
    { sessionId: 'orphan-child', title: 'orphan', updatedAt: '2026-10-01T10:00:00Z', archived: false, origin: 'subagent', parentSessionId: 'session-kept' },
  ]

  assert.throws(() => planWorkspacePurge(rows, workspaces, 'ws-missing'), /no workspace/i)
  assert.throws(() => planWorkspacePurge(rows, workspaces, 'ws-mixed'), /session-kept.*dshctl archive session-kept/)
  assert.throws(() => planWorkspacePurge(rows, workspaces, 'ws-orphan-sub'), /dshctl archive/)
})

test('purgePlan removes an already-empty targeted workspace while keeping its directory on disk', () => {
  const projectDir = join(home, 'target-proj')
  mkdirSync(projectDir, { recursive: true })
  writeWorkspaceStore({
    workspaceIds: ['ws-empty'],
    archivedSessionIds: [],
    workspaces: {
      'ws-empty': { path: projectDir, title: 'empty', sessionIds: [] },
    },
  })

  const result = purgePlan(home, [], { workspaceIds: ['ws-empty'] })

  assert.deepEqual(result, { deletedLogs: [], removedWorkspaceIds: ['ws-empty'] })
  assert.equal(readJson(join(home, 'storages', 'workspace.json')).tables.workspaces['ws-empty'], undefined)
  assert.equal(existsSync(projectDir), true)
})

test('purgePlan aborts when a targeted workspace gained an unarchived session on disk', () => {
  mkdirSync(join(home, 'sessions', '--race--', 'session-old'), { recursive: true })
  writeWorkspaceStore({
    workspaceIds: ['ws-race'],
    archivedSessionIds: ['session-old'],
    workspaces: {
      'ws-race': { path: join(home, 'race'), title: 'race', sessionIds: ['session-old', 'session-kept'] },
    },
  })
  const plan = planPurge(ROWS, { ids: ['session-old'], allArchived: false })

  assert.throws(() => purgePlan(home, plan, { workspaceIds: ['ws-race'] }), /session-kept.*nothing was deleted/)
  assert.equal(existsSync(join(home, 'sessions', '--race--', 'session-old')), true)
  assert.ok(readJson(join(home, 'storages', 'workspace.json')).tables.workspaces['ws-race'])
})

test('purgePlan removes a targeted workspace holding an archived root and its unarchived subagents', () => {
  for (const id of ['session-old', 'child', 'grandchild']) mkdirSync(join(home, 'sessions', '--sub--', id), { recursive: true })
  writeWorkspaceStore({
    workspaceIds: ['ws-sub'],
    archivedSessionIds: ['session-old'],
    workspaces: {
      'ws-sub': { path: join(home, 'sub'), title: 'sub', sessionIds: ['session-old', 'child', 'grandchild'] },
    },
  })
  const plan = planPurge(ROWS, { ids: ['session-old'], allArchived: false })

  const result = purgePlan(home, plan, { workspaceIds: ['ws-sub'] })

  assert.deepEqual(result.removedWorkspaceIds, ['ws-sub'])
  assert.equal(result.deletedLogs.length, 3)
  assert.equal(readJson(join(home, 'storages', 'workspace.json')).tables.workspaces['ws-sub'], undefined)
})
