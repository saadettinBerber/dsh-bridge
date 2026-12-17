import assert from 'node:assert/strict'
import { basename } from 'node:path'
import { Readable } from 'node:stream'
import { test } from 'node:test'
import { SESSION_SERVICES, supportsSessionModels } from '../src/dsh-api.js'
import { createHandlers } from '../src/handlers.js'
import { createBridgeRoute } from '../src/route.js'
import { BUILT_AGAINST_DSH } from '../src/version-check.js'
import { runtime } from './helpers/runtime.js'

test('permissions route lists available presets and strips host-only fields and missing descriptions', async () => {
  const { call } = setup({ withPermissions: true })

  const response = await call('permissions')

  assert.equal(response.status, 200)
  assert.deepEqual(response.body, {
    available: true,
    defaultPreset: 'default',
    options: [
      { value: 'default', name: 'Default', description: 'Ask before running tools' },
      { value: 'auto-edit', name: 'Auto Edit', description: 'Allow workspace edits' },
      { value: 'full-access', name: 'Full Access' },
    ],
  })
  assert.equal('description' in response.body.options[2], false)
})

test('absent permissionPresets keeps health ready, SESSION_SERVICES unchanged and permissions unavailable', async () => {
  assert.equal(SESSION_SERVICES.includes('permissionPresets'), false)
  assert.equal(SESSION_SERVICES.includes('approval'), false)
  const { ctx, call } = setup({ withPermissions: false })
  assert.equal(supportsSessionModels(ctx), true)

  const health = await call('health')
  const permissions = await call('permissions')

  assert.equal(health.status, 200)
  assert.equal(health.body.ready, true)
  assert.equal(health.body.contractVersion, 1)
  assert.equal(permissions.status, 200)
  assert.deepEqual(permissions.body, { available: false, defaultPreset: null, options: [] })
})

test('session/create inherits default permission without calling set or approval.setPolicy', async () => {
  const { state, call } = setup({ withPermissions: true })

  const created = await call('session/create', { cwd: '/tmp/d2/default' })

  assert.equal(created.status, 200)
  assert.equal(created.body.permission, 'default')
  assert.deepEqual(state.permissionCalls, [])
  assert.deepEqual(state.approvalPolicies, [])
})

test('session/create applies requested permission with live=false and flushes the session', async () => {
  const { state, call } = setup({ withPermissions: true })

  const selected = await call('session/create', { cwd: '/tmp/d2/custom', permission: 'auto-edit' })

  assert.equal(selected.status, 200)
  assert.equal(selected.body.permission, 'auto-edit')
  assert.deepEqual(state.permissionCalls, [{ method: 'set', sessionId: selected.body.sessionId, preset: 'auto-edit' }])
  assert.deepEqual(state.approvalPolicies, [])
  assert.equal(state.flushes >= 2, true)
})

test('session/create rolls back invalid permission by archiving the session and removing only a newly created workspace', async () => {
  const { state, call } = setup({ withPermissions: true })

  const invalidNew = await call('session/create', { cwd: '/tmp/d2/rollback-new', permission: 'nonexistent' })

  assert.equal(invalidNew.status, 422)
  assert.equal(invalidNew.body.error.code, 'permission-unavailable')
  assert.equal(state.archived.size, 1)
  assert.equal(state.workspaces.length, 0)

  const shared = await call('session/create', { cwd: '/tmp/d2/shared-kept' })
  const failedOnShared = await call('session/create', { cwd: '/tmp/d2/shared-kept', permission: 'nonexistent' })

  assert.equal(failedOnShared.status, 422)
  assert.equal(failedOnShared.body.error.code, 'permission-unavailable')
  assert.equal(state.archived.size, 2)
  assert.equal(state.workspaces.length, 1)
  assert.equal(state.workspaces[0].id, shared.body.workspaceId)
  assert.equal(basename(state.workspaces[0].path), 'shared-kept')
})

test('session/create omits permission when permissionPresets is absent and rolls back explicit requests with 503', async () => {
  const { state, call } = setup({ withPermissions: false })

  const clean = await call('session/create', { cwd: '/tmp/d2/absent-ok' })
  assert.equal(clean.status, 200)
  assert.equal('permission' in clean.body, false)

  const explicit = await call('session/create', { cwd: '/tmp/d2/absent-fail', permission: 'auto-edit' })
  assert.equal(explicit.status, 503)
  assert.equal(explicit.body.error.code, 'not-ready')
  assert.equal(state.archived.size, 1)
  assert.equal(state.workspaces.every((ws) => basename(ws.path) !== 'absent-fail'), true)
})

test('session/permission queries current preset and catalog for a session', async () => {
  const { call } = setup({ withPermissions: true })
  const { sessionId } = (await call('session/create', { cwd: '/tmp/d2/perm' })).body

  const response = await call('session/permission', { sessionId })

  assert.equal(response.status, 200)
  assert.deepEqual(response.body, {
    sessionId,
    available: true,
    permission: 'default',
    defaultPreset: 'default',
    options: [
      { value: 'default', name: 'Default', description: 'Ask before running tools' },
      { value: 'auto-edit', name: 'Auto Edit', description: 'Allow workspace edits' },
      { value: 'full-access', name: 'Full Access' },
    ],
  })
})

test('session/permission applies live permission with approval.setPolicy and flushes', async () => {
  const { state, call } = setup({ withPermissions: true })
  const { sessionId } = (await call('session/create', { cwd: '/tmp/d2/perm' })).body
  const flushesBefore = state.flushes

  const updated = await call('session/permission', { sessionId, permission: 'full-access' })

  assert.equal(updated.status, 200)
  assert.deepEqual(updated.body, { sessionId, permission: 'full-access' })
  assert.deepEqual(state.permissionCalls, [{ method: 'apply', sessionId, preset: 'full-access' }])
  assert.deepEqual(state.approvalPolicies, [{ sessionId, policy: { preset: 'full-access' } }])
  assert.equal(state.flushes, flushesBefore + 1)
  assert.equal((await call('session/permission', { sessionId })).body.permission, 'full-access')
})

test('session/permission rejects unknown presets without mutating the session and returns 404 for missing sessions', async () => {
  const { call } = setup({ withPermissions: true })
  const { sessionId } = (await call('session/create', { cwd: '/tmp/d2/perm' })).body
  await call('session/permission', { sessionId, permission: 'full-access' })

  const badPreset = await call('session/permission', { sessionId, permission: 'bogus' })
  assert.equal(badPreset.status, 422)
  assert.equal(badPreset.body.error.code, 'permission-unavailable')
  assert.equal((await call('session/permission', { sessionId })).body.permission, 'full-access')

  const missingSession = await call('session/permission', { sessionId: 'missing' })
  assert.equal(missingSession.status, 404)
  assert.equal(missingSession.body.error.code, 'session-not-found')
})

test('session/permission falls back to set when approval service is absent', async () => {
  const { state, call } = setup({
    withPermissions: true,
    customizeCtx: (ctx) => {
      const originalGet = ctx.get
      ctx.get = (name) => (name === 'approval' ? undefined : originalGet(name))
    },
  })
  const { sessionId } = (await call('session/create')).body

  const updated = await call('session/permission', { sessionId, permission: 'auto-edit' })

  assert.equal(updated.status, 200)
  assert.deepEqual(updated.body, { sessionId, permission: 'auto-edit' })
  assert.deepEqual(state.permissionCalls, [{ method: 'set', sessionId, preset: 'auto-edit' }])
  assert.deepEqual(state.approvalPolicies, [])
})

test('session/permission reports unavailable on query and returns 503 on set when permissionPresets is absent', async () => {
  const { call } = setup({ withPermissions: false })
  const { sessionId } = (await call('session/create')).body

  const query = await call('session/permission', { sessionId })
  assert.equal(query.status, 200)
  assert.deepEqual(query.body, {
    sessionId,
    available: false,
    permission: null,
    defaultPreset: null,
    options: [],
  })

  const explicit = await call('session/permission', { sessionId, permission: 'auto-edit' })
  assert.equal(explicit.status, 503)
  assert.equal(explicit.body.error.code, 'not-ready')
})

test('session/send applies live permission and persists it for the session', async () => {
  const { state, call } = setup({ withPermissions: true })
  const { sessionId } = (await call('session/create')).body

  const sent = await call('session/send', { sessionId, text: 'hello', permission: 'auto-edit' })

  assert.equal(sent.status, 200)
  assert.equal(sent.body.status, 'done')
  assert.deepEqual(state.permissionCalls, [{ method: 'apply', sessionId, preset: 'auto-edit' }])
  assert.deepEqual(state.approvalPolicies, [{ sessionId, policy: { preset: 'auto-edit' } }])
  assert.equal((await call('session/permission', { sessionId })).body.permission, 'auto-edit')
})

test('session/send rejects invalid or unavailable permission presets before starting a turn', async () => {
  const mounted = setup({ withPermissions: true })
  const { sessionId } = (await mounted.call('session/create')).body

  const invalid = await mounted.call('session/send', { sessionId, text: 'should not run', permission: 'invalid' })
  assert.equal(invalid.status, 422)
  assert.equal(invalid.body.error.code, 'permission-unavailable')
  assert.equal(mounted.state.sessions.get(sessionId).snapshotEvents().filter((event) => event.type === 'turn/start').length, 0)

  const absent = setup({ withPermissions: false })
  const absentId = (await absent.call('session/create')).body.sessionId
  const absentSend = await absent.call('session/send', { sessionId: absentId, text: 'blocked', permission: 'auto-edit' })
  assert.equal(absentSend.status, 503)
  assert.equal(absentSend.body.error.code, 'not-ready')
  assert.equal(absent.state.sessions.get(absentId).snapshotEvents().length, 1)
})

test('session/send applies live permission before runIfCommand and api.prompt', async () => {
  const callOrder = []
  const { state, call } = setup({
    withPermissions: true,
    customizeCtx: (ctx) => {
      const permissionPresets = ctx.get('permissionPresets')
      const originalApply = permissionPresets.apply
      permissionPresets.apply = (session, preset, setApproval) => {
        callOrder.push(`apply:${preset}`)
        return originalApply(session, preset, setApproval)
      }
      ctx.commands = {
        find: (_agent, name) => {
          callOrder.push(`find:${name}`)
          return undefined
        },
      }
      const originalPrompt = ctx.sessionController.prompt
      ctx.sessionController.prompt = (request, signal) => {
        callOrder.push(`prompt:${request.sessionId}`)
        return originalPrompt(request, signal)
      }
    },
  })
  const { sessionId } = (await call('session/create')).body

  const response = await call('session/send', { sessionId, text: '/ping', permission: 'full-access' })

  assert.equal(response.status, 200)
  assert.equal(response.body.status, 'done')
  assert.deepEqual(callOrder, ['apply:full-access', 'find:ping', `prompt:${sessionId}`])
  assert.deepEqual(state.approvalPolicies, [{ sessionId, policy: { preset: 'full-access' } }])
})

test('validation rejects blank or non-string permission with 400 bad-request', async () => {
  const { state, call } = setup({ withPermissions: true })
  const { sessionId } = (await call('session/create')).body

  for (const permission of ['', '   ', 123, null, true]) {
    const label = `permission=${String(permission)}`

    const createRes = await call('session/create', { permission })
    assert.equal(createRes.status, 400, `session/create ${label}`)
    assert.equal(createRes.body.error.code, 'bad-request', `session/create ${label}`)

    const permRes = await call('session/permission', { sessionId, permission })
    assert.equal(permRes.status, 400, `session/permission ${label}`)
    assert.equal(permRes.body.error.code, 'bad-request', `session/permission ${label}`)

    const sendRes = await call('session/send', { sessionId, text: 'hi', permission })
    assert.equal(sendRes.status, 400, `session/send ${label}`)
    assert.equal(sendRes.body.error.code, 'bad-request', `session/send ${label}`)
  }
  assert.equal(state.sessions.size, 1)
  assert.deepEqual(state.permissionCalls, [])
})

function setup({ withPermissions = true, customizeCtx } = {}) {
  const { ctx, state } = runtime({ withPermissions })
  if (customizeCtx) customizeCtx(ctx)
  const handlers = createHandlers(ctx, { maxPollMs: 50 })
  const versionReport = { builtAgainst: BUILT_AGAINST_DSH, installed: BUILT_AGAINST_DSH, compatible: true }
  const bridge = createBridgeRoute({ pathPrefix: '/bridge', token: 'test-only-token', versionReport })
  bridge.attach(handlers)
  async function call(name, body = {}) {
    const request = Object.assign(
      Readable.from([Buffer.from(JSON.stringify(body))]),
      { method: 'POST', url: `/bridge/${name}`, headers: { authorization: 'Bearer test-only-token' } },
    )
    const result = {}
    await bridge.route.handler(request, {
      writeHead: (status) => { result.status = status },
      end: (value) => { result.body = JSON.parse(value) },
    })
    return result
  }
  return { ctx, state, call }
}
