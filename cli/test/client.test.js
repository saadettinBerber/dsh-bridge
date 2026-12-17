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

test('CLI exits 4 on waiting_approval and renders pending approvals and [issues] on outcomes', async (t) => {
  const issues = [
    { kind: 'tool_error', seq: 2, toolName: 'read', target: 'secret.txt', code: 'EACCES', message: 'sandbox denied' },
    { kind: 'approval', seq: 4, requestId: 'req-0', toolName: 'write', outcome: 'rejected', reason: 'no writes' },
  ]
  const server = createServer(async (request, response) => {
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks))
    if (request.url === '/bridge/session/send' && body.text === 'wait-approval') {
      return response.end(JSON.stringify({
        status: 'waiting_approval',
        sessionId: 's-1',
        rpcId: 'rpc-1',
        afterSeq: 1,
        pendingApprovals: [{ requestId: 'req-1', toolName: 'bash', reason: 'run tests' }],
        issues,
      }))
    }
    if (request.url === '/bridge/session/send' && body.text === 'done-with-issues') {
      return response.end(JSON.stringify({
        status: 'done',
        sessionId: 's-1',
        turn: 1,
        reason: { kind: 'completed' },
        answer: 'finished with warnings',
        fromSeq: 1,
        endSeq: 6,
        issues,
      }))
    }
    if (request.url === '/bridge/session/wait') {
      return response.end(JSON.stringify({
        status: 'running',
        sessionId: 's-1',
        rpcId: 'rpc-1',
        afterSeq: 1,
        issues: [issues[0]],
      }))
    }
    response.end(JSON.stringify({}))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const env = { ...process.env, DSH_BRIDGE_URL: `http://127.0.0.1:${server.address().port}`, DSH_BRIDGE_TOKEN: 'test-only' }
  const cli = fileURLToPath(new URL('../dshctl.js', import.meta.url))

  await assert.rejects(
    exec(process.execPath, [cli, 'send', 's-1', 'wait-approval'], { env }),
    (err) => {
      assert.equal(err.code, 4)
      assert.match(err.stdout, /\[waiting_approval\] session s-1/)
      assert.match(err.stdout, /req-1\s+bash — run tests/)
      assert.match(err.stdout, /approve: dshctl approve s-1 req-1/)
      assert.match(err.stdout, /reject: dshctl reject s-1 req-1/)
      assert.match(err.stdout, /resume: dshctl wait s-1 --rpc rpc-1/)
      assert.match(err.stdout, /\[issues\]/)
      assert.match(err.stdout, /read \(secret\.txt\) \[EACCES\]: sandbox denied/)
      assert.match(err.stdout, /approval write -> rejected: no writes/)
      return true
    },
  )

  const doneOut = (await exec(process.execPath, [cli, 'send', 's-1', 'done-with-issues'], { env })).stdout
  assert.match(doneOut, /finished with warnings/)
  assert.match(doneOut, /\[issues\]/)
  assert.match(doneOut, /read \(secret\.txt\) \[EACCES\]: sandbox denied/)

  await assert.rejects(
    exec(process.execPath, [cli, 'wait', 's-1', '--rpc', 'rpc-1', '--timeout', '0'], { env }),
    (err) => err.code === 3 && /\[issues\]/.test(err.stdout) && /sandbox denied/.test(err.stdout),
  )
})

test('CLI supports approvals, approve [--wait], reject [--wait], status and transcript rendering', async (t) => {
  const requests = []
  let pendingItems = [{ requestId: 'req-1', toolName: 'bash', reason: 'run tests' }]
  const server = createServer(async (request, response) => {
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks))
    requests.push({ path: request.url, body })
    if (request.url === '/bridge/session/approvals') {
      return response.end(JSON.stringify({ sessionId: body.sessionId, items: pendingItems }))
    }
    if (request.url === '/bridge/session/approval/decide') {
      return response.end(JSON.stringify({
        sessionId: body.sessionId,
        requestId: body.requestId ?? 'req-auto',
        outcome: body.decision,
      }))
    }
    if (request.url === '/bridge/session/wait') {
      return response.end(JSON.stringify({
        status: 'done',
        sessionId: body.sessionId,
        turn: 1,
        reason: { kind: 'completed' },
        answer: 'resumed ok',
        fromSeq: 1,
        endSeq: 4,
      }))
    }
    if (request.url === '/bridge/session/status') {
      return response.end(JSON.stringify({
        sessionId: body.sessionId,
        live: true,
        running: true,
        seq: 4,
        lastTurn: 1,
        pendingApprovals: [{ requestId: 'req-1', toolName: 'bash' }],
      }))
    }
    if (request.url === '/bridge/session/read') {
      return response.end(JSON.stringify({
        sessionId: body.sessionId,
        hasMore: false,
        title: 'Test',
        items: [
          { seq: 1, time: 0, role: 'tool_result', turn: 1, toolName: 'bash', isError: true, text: 'denied' },
          { seq: 2, time: 0, role: 'approval', phase: 'asked', requestId: 'req-1', toolName: 'bash', reason: 'run' },
          { seq: 3, time: 0, role: 'approval', phase: 'decided', requestId: 'req-1', outcome: 'allowed-once' },
        ],
      }))
    }
    response.end(JSON.stringify({}))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const env = { ...process.env, DSH_BRIDGE_URL: `http://127.0.0.1:${server.address().port}`, DSH_BRIDGE_TOKEN: 'test-only' }
  const cli = fileURLToPath(new URL('../dshctl.js', import.meta.url))

  const listed = (await exec(process.execPath, [cli, 'approvals', 's-1'], { env })).stdout
  assert.match(listed, /req-1\s+bash — run tests/)
  pendingItems = []
  const empty = (await exec(process.execPath, [cli, 'approvals', 's-1'], { env })).stdout
  assert.match(empty, /no pending approvals/)

  const approved = (await exec(process.execPath, [cli, 'approve', 's-1', 'req-1'], { env })).stdout
  assert.match(approved, /s-1: allowed-once \(req-1\)/)
  const rejected = (await exec(process.execPath, [cli, 'reject', 's-1'], { env })).stdout
  assert.match(rejected, /s-1: rejected \(req-auto\)/)

  const waitedText = (await exec(process.execPath, [cli, 'approve', 's-1', 'req-1', '--wait', '--timeout', '60'], { env })).stdout
  assert.match(waitedText, /s-1: allowed-once \(req-1\)/)
  assert.match(waitedText, /resumed ok/)

  const waitedJson = JSON.parse((await exec(process.execPath, [cli, 'reject', 's-1', 'req-1', '--wait', '--json'], { env })).stdout)
  assert.equal(waitedJson.status, 'done')
  assert.equal(waitedJson.answer, 'resumed ok')

  const statusText = (await exec(process.execPath, [cli, 'status', 's-1'], { env })).stdout
  assert.match(statusText, /waiting_approval=1/)

  const readText = (await exec(process.execPath, [cli, 'read', 's-1'], { env })).stdout
  assert.match(readText, /bash ERROR denied/)
  assert.match(readText, /\[approval asked #2\] req-1 bash — run/)
  assert.match(readText, /\[approval decided #3\] req-1 -> allowed-once/)

  assert.deepEqual(requests[2], { path: '/bridge/session/approval/decide', body: { sessionId: 's-1', requestId: 'req-1', decision: 'allowed-once' } })
  assert.deepEqual(requests[3], { path: '/bridge/session/approval/decide', body: { sessionId: 's-1', decision: 'rejected' } })
  assert.deepEqual(requests[4], { path: '/bridge/session/approval/decide', body: { sessionId: 's-1', requestId: 'req-1', decision: 'allowed-once' } })
  assert.equal(requests[5].path, '/bridge/session/wait')

  const { stdout: helpText } = await exec(process.execPath, [cli, '--help'])
  assert.match(helpText, /dshctl approvals <id>/)
  assert.match(helpText, /dshctl approve <id>/)
  assert.match(helpText, /dshctl reject <id>/)
  assert.match(helpText, /4 waiting for approval/)
})
