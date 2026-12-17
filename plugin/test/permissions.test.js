import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { test } from 'node:test'
import { SESSION_SERVICES, supportsSessionModels } from '../src/dsh-api.js'
import { createHandlers } from '../src/handlers.js'
import { createBridgeRoute } from '../src/route.js'
import { BUILT_AGAINST_DSH } from '../src/version-check.js'
import { runtime } from './helpers/runtime.js'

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
  assert.equal(health.status, 200)
  assert.equal(health.body.ready, true)
  assert.equal(health.body.contractVersion, 1)
  const permissions = await call('permissions')
  assert.equal(permissions.status, 200)
  assert.deepEqual(permissions.body, { available: false, defaultPreset: null, options: [] })
})

test('session/create applies permission with live=false, omits when absent, and rolls back on failure', async () => {
  const mounted = setup({ withPermissions: true })
  const defaultCreated = await mounted.call('session/create', { cwd: '/tmp/d2/default' })
  assert.equal(defaultCreated.status, 200)
  assert.equal(defaultCreated.body.permission, 'default')
  assert.deepEqual(mounted.state.permissionCalls, [])
  assert.deepEqual(mounted.state.approvalPolicies, [])

  const selected = await mounted.call('session/create', { cwd: '/tmp/d2/custom', permission: 'auto-edit' })
  assert.equal(selected.status, 200)
  assert.equal(selected.body.permission, 'auto-edit')
  assert.deepEqual(mounted.state.permissionCalls, [{ method: 'set', sessionId: selected.body.sessionId, preset: 'auto-edit' }])
  assert.deepEqual(mounted.state.approvalPolicies, [])
  assert.equal(mounted.state.flushes >= 2, true)

  const invalid = await mounted.call('session/create', { cwd: '/tmp/d2/rollback-new', permission: 'nonexistent' })
  assert.equal(invalid.status, 422)
  assert.equal(invalid.body.error.code, 'permission-unavailable')
  assert.equal(mounted.state.archived.has(invalid.body.error.sessionId ?? 'session-2'), true)
  assert.equal(mounted.state.workspaces.some((ws) => ws.path.endsWith('/rollback-new')), false)

  await mounted.call('session/create', { cwd: '/tmp/d2/shared-ws', permission: 'nonexistent' }).catch(() => {})
  const shared = await mounted.call('session/create', { cwd: '/tmp/d2/shared-kept' })
  const failedOnShared = await mounted.call('session/create', { cwd: '/tmp/d2/shared-kept', permission: 'nonexistent' })
  assert.equal(failedOnShared.status, 422)
  assert.equal(mounted.state.workspaces.some((ws) => ws.id === shared.body.workspaceId), true)

  const absent = setup({ withPermissions: false })
  const cleanAbsent = await absent.call('session/create', { cwd: '/tmp/d2/absent-ok' })
  assert.equal(cleanAbsent.status, 200)
  assert.equal('permission' in cleanAbsent.body, false)

  const explicitAbsent = await absent.call('session/create', { cwd: '/tmp/d2/absent-fail', permission: 'auto-edit' })
  assert.equal(explicitAbsent.status, 503)
  assert.equal(explicitAbsent.body.error.code, 'not-ready')
  assert.equal(absent.state.archived.size, 1)
  assert.equal(absent.state.workspaces.some((ws) => ws.path.endsWith('/absent-fail')), false)
})

test('session/permission queries and sets live permission with approval.setPolicy', async () => {
  const { state, call } = setup({ withPermissions: true })
  const { sessionId } = (await call('session/create', { cwd: '/tmp/d2/perm' })).body

  const initial = await call('session/permission', { sessionId })
  assert.equal(initial.status, 200)
  assert.deepEqual(initial.body, {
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

  const flushesBefore = state.flushes
  const updated = await call('session/permission', { sessionId, permission: 'full-access' })
  assert.equal(updated.status, 200)
  assert.deepEqual(updated.body, { sessionId, permission: 'full-access' })
  assert.deepEqual(state.permissionCalls, [{ method: 'apply', sessionId, preset: 'full-access' }])
  assert.deepEqual(state.approvalPolicies, [{ sessionId, policy: { preset: 'full-access' } }])
  assert.equal(state.flushes, flushesBefore + 1)

  const after = await call('session/permission', { sessionId })
  assert.equal(after.body.permission, 'full-access')

  const badPreset = await call('session/permission', { sessionId, permission: 'bogus' })
  assert.equal(badPreset.status, 422)
  assert.equal(badPreset.body.error.code, 'permission-unavailable')
  assert.equal((await call('session/permission', { sessionId })).body.permission, 'full-access')

  const missingSession = await call('session/permission', { sessionId: 'missing' })
  assert.equal(missingSession.status, 404)
  assert.equal(missingSession.body.error.code, 'session-not-found')
})

test('session/permission falls back to set when approval is absent and returns 503 when permissionPresets is absent', async () => {
  const noApproval = setup({
    withPermissions: true,
    customizeCtx: (ctx) => {
      const originalGet = ctx.get
      ctx.get = (name) => (name === 'approval' ? undefined : originalGet(name))
    },
  })
  const { sessionId } = (await noApproval.call('session/create')).body
  const updated = await noApproval.call('session/permission', { sessionId, permission: 'auto-edit' })
  assert.equal(updated.status, 200)
  assert.deepEqual(updated.body, { sessionId, permission: 'auto-edit' })
  assert.deepEqual(noApproval.state.permissionCalls, [{ method: 'set', sessionId, preset: 'auto-edit' }])
  assert.deepEqual(noApproval.state.approvalPolicies, [])

  const absent = setup({ withPermissions: false })
  const absentSession = (await absent.call('session/create')).body.sessionId
  const query = await absent.call('session/permission', { sessionId: absentSession })
  assert.equal(query.status, 200)
  assert.deepEqual(query.body, {
    sessionId: absentSession,
    available: false,
    permission: null,
    defaultPreset: null,
    options: [],
  })
  const explicit = await absent.call('session/permission', { sessionId: absentSession, permission: 'auto-edit' })
  assert.equal(explicit.status, 503)
  assert.equal(explicit.body.error.code, 'not-ready')
})

test('session/send applies live permission before prompt or command and rejects invalid or unavailable presets', async () => {
  const { state, call } = setup({ withPermissions: true })
  const { sessionId } = (await call('session/create')).body

  const sent = await call('session/send', { sessionId, text: 'hello', permission: 'auto-edit' })
  assert.equal(sent.status, 200)
  assert.equal(sent.body.status, 'done')
  assert.deepEqual(state.permissionCalls, [{ method: 'apply', sessionId, preset: 'auto-edit' }])
  assert.deepEqual(state.approvalPolicies, [{ sessionId, policy: { preset: 'auto-edit' } }])
  assert.equal((await call('session/permission', { sessionId })).body.permission, 'auto-edit')

  const invalid = await call('session/send', { sessionId, text: 'should not run', permission: 'invalid' })
  assert.equal(invalid.status, 422)
  assert.equal(invalid.body.error.code, 'permission-unavailable')
  const events = state.sessions.get(sessionId).snapshotEvents()
  assert.equal(events.filter((event) => event.type === 'turn/start').length, 1)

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
        find: (agent, name) => {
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
    const createRes = await call('session/create', { permission })
    assert.equal(createRes.status, 400)
    assert.equal(createRes.body.error.code, 'bad-request')

    const permRes = await call('session/permission', { sessionId, permission })
    assert.equal(permRes.status, 400)
    assert.equal(permRes.body.error.code, 'bad-request')

    const sendRes = await call('session/send', { sessionId, text: 'hi', permission })
    assert.equal(sendRes.status, 400)
    assert.equal(sendRes.body.error.code, 'bad-request')
  }
  assert.equal(state.sessions.size, 1)
  assert.deepEqual(state.permissionCalls, [])
})
