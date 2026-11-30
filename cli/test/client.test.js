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
