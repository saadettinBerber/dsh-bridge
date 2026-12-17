import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { createClient, DEFAULT_BASE_URL } from '../src/client.js'

const exec = promisify(execFile)
test('CLI forwards model and workspace cleanup options, and reads structured HTTP errors', async (t) => {
  const requests = []
  const server = createServer(async (request, response) => {
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    requests.push({ path: request.url, body: JSON.parse(Buffer.concat(chunks)) })
    if (request.url.endsWith('/failed')) {
      response.writeHead(422)
      response.end(JSON.stringify({ error: { code: 'model-unavailable', message: 'unknown choice' } }))
    } else response.end(JSON.stringify({ sessionId: 's-created', archivedSessionIds: ['s-created'] }))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const env = { ...process.env, DSH_BRIDGE_URL: `http://127.0.0.1:${server.address().port}`, DSH_BRIDGE_TOKEN: 'test-only' }
  const cli = fileURLToPath(new URL('../dshctl.js', import.meta.url))
  await exec(process.execPath, [cli, 'new', '--cwd', '/tmp/with spaces', '--provider', 'local', '--model', 'qwen3.5:0.8b', '--effort', 'low', '--json'], { env })
  assert.deepEqual(requests[0], { path: '/bridge/session/create', body: { cwd: '/tmp/with spaces', provider: 'local', model: 'qwen3.5:0.8b', reasoningEffort: 'low' } })
  await exec(process.execPath, [cli, 'archive', 's-created', '--stop', '--remove-workspace'], { env })
  assert.deepEqual(requests[1].body, { sessionId: 's-created', stop: true, removeWorkspace: true })
  await assert.rejects(createClient(env).call('failed'), { code: 'model-unavailable', status: 422, message: 'model-unavailable: unknown choice' })
  assert.equal(DEFAULT_BASE_URL, 'http://127.0.0.1:3721')
})

test('CLI rejects an unknown command and shows help for --help on any command', async () => {
  const cli = fileURLToPath(new URL('../dshctl.js', import.meta.url))
  await assert.rejects(exec(process.execPath, [cli, 'sesions']), { code: 1, stderr: 'dshctl: unknown command "sesions"; run dshctl --help\n' })
  const { stdout } = await exec(process.execPath, [cli, 'send', '--help'])
  assert.match(stdout, /Exit codes:/)
})

test('workspace-delete takes this OS absolute path as a path and anything else as a workspace id', async (t) => {
  const bodies = []
  const server = createServer(async (request, response) => {
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    bodies.push(JSON.parse(Buffer.concat(chunks)))
    response.end(JSON.stringify({ deleted: true }))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const env = { ...process.env, DSH_BRIDGE_URL: `http://127.0.0.1:${server.address().port}`, DSH_BRIDGE_TOKEN: 'test-only' }
  const cli = fileURLToPath(new URL('../dshctl.js', import.meta.url))
  const project = join(tmpdir(), 'project')
  await exec(process.execPath, [cli, 'workspace-delete', project], { env })
  await exec(process.execPath, [cli, 'workspace-delete', 'ws-1'], { env })
  assert.deepEqual(bodies, [{ path: project }, { workspaceId: 'ws-1' }])
})

test('purge dry-run plans removing emptied workspaces by default and preserves them with --keep-workspaces', async (t) => {
  const sessions = [
    { sessionId: 's-arch', title: 'arch', updatedAt: '2026-09-13T21:02:13Z', archived: true, origin: 'root', parentSessionId: null },
    { sessionId: 's-live', title: 'live', updatedAt: '2026-10-01T10:00:00Z', archived: false, origin: 'root', parentSessionId: null },
  ]
  const workspaces = [
    { workspaceId: 'ws-arch', title: 'arch', path: '/tmp/ws-arch', sessionIds: ['s-arch'] },
    { workspaceId: 'ws-mixed', title: 'mixed', path: '/tmp/ws-mixed', sessionIds: ['s-arch', 's-live'] },
    { workspaceId: 'ws-empty', title: 'empty', path: '/tmp/ws-empty', sessionIds: [] },
  ]
  const { cli, env } = await startPurgeBridge(t, { sessions, workspaces })

  const defaultPurge = JSON.parse((await exec(process.execPath, [cli, 'purge', '--all-archived', '--json'], { env })).stdout)
  assert.equal(defaultPurge.dryRun, true)
  assert.deepEqual(defaultPurge.workspacesToRemove.map((workspace) => workspace.workspaceId), ['ws-arch'])

  const keptPurge = JSON.parse((await exec(process.execPath, [cli, 'purge', '--all-archived', '--keep-workspaces', '--json'], { env })).stdout)
  assert.equal(keptPurge.dryRun, true)
  assert.deepEqual(keptPurge.workspacesToRemove, [])
})

test('workspace-purge dry-run plans removing a targeted or already-empty workspace', async (t) => {
  const sessions = [
    { sessionId: 's-arch', title: 'arch', updatedAt: '2026-09-13T21:02:13Z', archived: true, origin: 'root', parentSessionId: null },
  ]
  const workspaces = [
    { workspaceId: 'ws-arch', title: 'arch', path: '/tmp/ws-arch', sessionIds: ['s-arch'] },
    { workspaceId: 'ws-empty', title: 'empty', path: '/tmp/ws-empty', sessionIds: [] },
  ]
  const { cli, env } = await startPurgeBridge(t, { sessions, workspaces })

  const workspacePurgeJson = JSON.parse((await exec(process.execPath, [cli, 'workspace-purge', 'ws-arch', '--json'], { env })).stdout)
  assert.equal(workspacePurgeJson.dryRun, true)
  assert.deepEqual(workspacePurgeJson.plan.map(({ root }) => root.sessionId), ['s-arch'])
  assert.deepEqual(workspacePurgeJson.workspacesToRemove.map((workspace) => workspace.workspaceId), ['ws-arch'])

  const emptyWorkspaceText = (await exec(process.execPath, [cli, 'workspace-purge', '/tmp/ws-empty'], { env })).stdout
  assert.match(emptyWorkspaceText, /ws-empty/)
  assert.match(emptyWorkspaceText, /directories on disk are kept|kept/)
})

test('workspace-purge rejects an unarchived workspace and a missing target', async (t) => {
  const sessions = [
    { sessionId: 's-arch', title: 'arch', updatedAt: '2026-09-13T21:02:13Z', archived: true, origin: 'root', parentSessionId: null },
    { sessionId: 's-live', title: 'live', updatedAt: '2026-10-01T10:00:00Z', archived: false, origin: 'root', parentSessionId: null },
  ]
  const workspaces = [
    { workspaceId: 'ws-mixed', title: 'mixed', path: '/tmp/ws-mixed', sessionIds: ['s-arch', 's-live'] },
  ]
  const { cli, env } = await startPurgeBridge(t, { sessions, workspaces })

  await assert.rejects(exec(process.execPath, [cli, 'workspace-purge', 'ws-mixed'], { env }), { code: 1, stderr: /s-live.*dshctl archive s-live/ })
  await assert.rejects(exec(process.execPath, [cli, 'workspace-purge'], { env }), { code: 1 })
})

test('CLI help documents workspace-purge and --keep-workspaces', async () => {
  const cli = fileURLToPath(new URL('../dshctl.js', import.meta.url))
  const helpOut = (await exec(process.execPath, [cli, '--help'])).stdout
  assert.match(helpOut, /--keep-workspaces/)
  assert.match(helpOut, /workspace-purge/)
})

async function startPurgeBridge(t, { sessions, workspaces }) {
  const server = createServer(async (request, response) => {
    request.resume()
    if (request.url === '/bridge/sessions') return response.end(JSON.stringify({ items: sessions }))
    if (request.url === '/bridge/workspaces') return response.end(JSON.stringify({ items: workspaces }))
    response.writeHead(404).end()
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  return {
    cli: fileURLToPath(new URL('../dshctl.js', import.meta.url)),
    env: { ...process.env, DSH_BRIDGE_URL: `http://127.0.0.1:${server.address().port}`, DSH_BRIDGE_TOKEN: 'test-only' },
  }
}

test('CLI forwards --permission on new and send and handles permission query/set', async (t) => {
  const requests = []
  const server = createServer(async (request, response) => {
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks))
    requests.push({ path: request.url, body })
    if (request.url === '/bridge/session/create') return response.end(JSON.stringify({ sessionId: 's-1', permission: 'auto-edit' }))
    if (request.url === '/bridge/session/send') return response.end(JSON.stringify({ status: 'done', sessionId: 's-1', turn: 1, reason: { kind: 'completed' }, answer: 'ok', fromSeq: 0, endSeq: 1 }))
    if (request.url === '/bridge/session/permission') {
      if (body.permission !== undefined) return response.end(JSON.stringify({ sessionId: body.sessionId, permission: body.permission }))
      return response.end(JSON.stringify({ sessionId: body.sessionId, available: true, permission: 'default', defaultPreset: 'default', options: [] }))
    }
    response.end(JSON.stringify({}))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const env = { ...process.env, DSH_BRIDGE_URL: `http://127.0.0.1:${server.address().port}`, DSH_BRIDGE_TOKEN: 'test-only' }
  const cli = fileURLToPath(new URL('../dshctl.js', import.meta.url))

  await exec(process.execPath, [cli, 'new', '--cwd', '/tmp/p', '--permission', 'auto-edit'], { env })
  await exec(process.execPath, [cli, 'send', 's-1', 'hello', '--permission', 'full-access'], { env })
  const queried = (await exec(process.execPath, [cli, 'permission', 's-1'], { env })).stdout
  const updated = (await exec(process.execPath, [cli, 'permission', 's-1', 'auto-edit'], { env })).stdout
  const queriedJson = JSON.parse((await exec(process.execPath, [cli, 'permission', 's-1', '--json'], { env })).stdout)

  assert.equal(requests[0].path, '/bridge/session/create')
  assert.equal(requests[0].body.permission, 'auto-edit')
  assert.equal(requests[1].path, '/bridge/session/send')
  assert.equal(requests[1].body.permission, 'full-access')
  assert.deepEqual(requests[2], { path: '/bridge/session/permission', body: { sessionId: 's-1' } })
  assert.deepEqual(requests[3], { path: '/bridge/session/permission', body: { sessionId: 's-1', permission: 'auto-edit' } })
  assert.match(queried, /s-1: default/)
  assert.match(updated, /s-1: auto-edit/)
  assert.equal(queriedJson.permission, 'default')

  const { stdout: helpText } = await exec(process.execPath, [cli, '--help'])
  assert.match(helpText, /dshctl permissions/)
  assert.match(helpText, /dshctl permission <id> \[preset\]/)
  assert.match(helpText, /--permission <preset>/)
})
