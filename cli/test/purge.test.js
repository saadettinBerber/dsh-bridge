import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { planPurge, purgePlan, purgeSessions, renameWithRetry, requireNoRunningTurns, sessionIdsOf } from '../src/purge.js'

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
