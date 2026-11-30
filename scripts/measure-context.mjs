#!/usr/bin/env node
// Measure real DSH preset requests against a local fake OpenAI endpoint. No model/GPU access.
// Run from the checkout with: node scripts/measure-context.mjs
// The record goes to knowledge/dsh-bridge/references, under today's date.
// Another destination: DSH_CONTEXT_REPORT=/path/to/context.json node scripts/measure-context.mjs
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '../cli/src/client.js'

const script = fileURLToPath(import.meta.url)
const REPO = dirname(dirname(script))
const PROMPT = 'Reply with exactly: CONTEXT_MEASURED'
const REPO_PRESETS = ['bridge-isolated', 'bridge-deliver']
const PRESETS = ['minimal', 'standard', ...REPO_PRESETS]

if (process.argv.includes('--inside')) {
  await runSessions()
} else {
  await runMeasurement()
}

async function runSessions() {
  const client = createClient()
  const health = await client.call('health')
  assert.equal(health.ready, true)
  assert.equal(health.contractVersion, 1)
  const sessions = []
  const workspaces = []
  const removedWorkspaceIds = new Set()
  try {
    for (const preset of PRESETS) {
      const cwd = join(process.env.DSH_HOME, `measure-context-${preset}`)
      workspaces.push(cwd)
      await mkdir(cwd)
      const model = `context-${preset}`
      const session = await client.call('session/create', { cwd, agentPreset: preset, provider: 'context-fake', model })
      sessions.push(session)
      let outcome = await client.call('session/send', { sessionId: session.sessionId, text: PROMPT, waitMs: 30_000 }, 30_000)
      const deadline = Date.now() + 45_000
      while (['queued', 'running'].includes(outcome.status) && Date.now() < deadline) {
        outcome = await client.call('session/wait', { sessionId: session.sessionId, rpcId: outcome.rpcId, waitMs: 10_000 }, 10_000)
      }
      assert.equal(outcome.status, 'done', `${preset}: ${JSON.stringify(outcome.reason)}`)
      assert.equal(outcome.reason?.kind, 'completed', `${preset}: ${JSON.stringify(outcome.reason)}`)
      const archived = await client.call('session/archive', { sessionId: session.sessionId, stop: true, removeWorkspace: true })
      assert.ok(archived.removedWorkspaceIds?.includes(session.workspaceId), `${preset}: workspace was not removed: ${JSON.stringify(archived)}`)
      for (const id of archived.removedWorkspaceIds) removedWorkspaceIds.add(id)
    }
  } finally {
    for (const session of sessions) {
      const current = await client.call('sessions', { includeAll: true })
      if (current.items.some((item) => item.sessionId === session.sessionId && !item.archived)) {
        const archived = await client.call('session/archive', { sessionId: session.sessionId, stop: true, removeWorkspace: true })
        assert.ok(archived.removedWorkspaceIds?.includes(session.workspaceId), `cleanup failed to remove workspace: ${JSON.stringify(archived)}`)
        for (const id of archived.removedWorkspaceIds) removedWorkspaceIds.add(id)
      }
    }
  }
  const remaining = await client.call('workspaces')
  const leftovers = remaining.items.filter((workspace) => workspaces.includes(workspace.path))
  assert.deepEqual(leftovers, [], `measurement workspaces remain: ${JSON.stringify(leftovers)}`)
  await writeFile(process.env.DSH_CONTEXT_META, JSON.stringify({
    dshVersion: health.dshVersion,
    bridgeVersion: health.bridgeVersion,
    contractVersion: health.contractVersion,
    cleanup: { archivedSessions: sessions.length, removedMeasurementWorkspaces: removedWorkspaceIds.size, measurementWorkspacesRemaining: leftovers.length, verified: true },
  }, null, 2))
}

async function runMeasurement() {
  const root = await mkdtemp(join(tmpdir(), 'dsh-context-measure-'))
  const privateHome = join(root, 'isolated-home')
  const requests = []
  const sockets = new Set()
  const server = createServer(async (request, response) => {
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    let body
    try { body = JSON.parse(Buffer.concat(chunks).toString() || '{}') } catch {
      response.writeHead(400).end('invalid JSON')
      return
    }
    requests.push(body)
    response.writeHead(200, { 'content-type': 'text/event-stream' })
    const model = body.model ?? 'fake-context-model'
    response.write(`data: ${JSON.stringify({ id: 'context-measure', object: 'chat.completion.chunk', created: 0, model, choices: [{ index: 0, delta: { role: 'assistant', content: 'CONTEXT_MEASURED' }, finish_reason: null }] })}\n\n`)
    response.write(`data: ${JSON.stringify({ id: 'context-measure', object: 'chat.completion.chunk', created: 0, model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`)
    response.end('data: [DONE]\n\n')
  })
  server.on('connection', (socket) => { sockets.add(socket); socket.once('close', () => sockets.delete(socket)) })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const base = `http://127.0.0.1:${server.address().port}/v1`
    const patch = join(root, 'models.json')
    await writeFile(patch, JSON.stringify([
      { id: 'llm-pi-ai', name: '@deepseek-ai/dsh-llm-pi-ai', config: { providers: { 'context-fake': {
        api: 'openai-completions', baseURL: base,
        headers: { Authorization: 'Bearer fake-context-placeholder' }, retryPolicy: { mode: 'normal', maxRetries: 0 },
        models: [{ id: 'fake-context-model' }, ...PRESETS.map((preset) => ({ id: `context-${preset}` }))],
      } } } },
      { id: 'agent-default-model', name: '@deepseek-ai/dsh-agent-default-model', config: { provider: 'context-fake', model: 'fake-context-model' } },
    ]))
    const exitCode = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [fileURLToPath(new URL('./sandbox.mjs', import.meta.url)), '--', process.execPath, script, '--inside'], {
        env: {
          ...process.env,
          HOME: privateHome,
          USERPROFILE: privateHome, // homedir() reads it on Windows; without it the real keys would be read
          DSH_SANDBOX_MODEL_PATCH: patch,
          DSH_SANDBOX_PRESET_BUNDLE: REPO_PRESETS.map((preset) => join(REPO, 'presets', preset)).join(delimiter),
          DSH_CONTEXT_META: join(root, 'metadata.json'),
        }, stdio: 'inherit',
      })
      child.once('error', reject)
      child.once('exit', (code) => resolve(code))
    })
    assert.equal(exitCode, 0, 'isolated DSH sandbox measurement failed')
    const captured = requests
    const metadata = JSON.parse(await readFile(join(root, 'metadata.json'), 'utf8'))
    const requestMetadata = captured.map((body) => summarizeRequest(body))
    const rows = PRESETS.map((preset) => {
      const model = `context-${preset}`
      const matches = captured.filter((body) => body.model === model && body.messages?.some((message) => message.role === 'user' && contentText(message.content).trim() === PROMPT))
      assert.equal(matches.length, 1, `expected exactly one main prompted request for ${preset}, found ${matches.length}`)
      const body = matches[0]
      const systemText = body.messages.filter((message) => ['system', 'developer'].includes(message.role)).map((message) => contentText(message.content)).join('\n')
      const userMessages = body.messages.filter((message) => message.role === 'user').map((message) => contentText(message.content)).join('\n')
      const tools = body.tools ?? body.functions ?? []
      const toolJson = tools.length === 0 ? '' : JSON.stringify(tools)
      const userOverhead = userMessages.replace(PROMPT, '').trim()
      return {
        preset,
        model,
        system: measure(systemText),
        toolDefinitions: { count: tools.length, names: tools.map(toolName), ...measure(toolJson) },
        userOverhead: measure(userOverhead),
        outboundMessageCount: body.messages.length,
        systemMessageCount: body.messages.filter((message) => ['system', 'developer'].includes(message.role)).length,
      }
    })
    const rowOf = (preset) => rows.find((row) => row.preset === preset)
    assertOnlyTheTaskIsSent(rowOf('bridge-isolated'), [])
    assertOnlyTheTaskIsSent(rowOf('bridge-deliver'), ['deliver'])
    const isolatedRequest = requestMetadata.find((request) => request.mainPreset === 'bridge-isolated')
    assert.ok(isolatedRequest, 'bridge-isolated main request metadata missing')
    assert.equal(isolatedRequest.system.characters, 0)
    assert.equal(isolatedRequest.toolDefinitions.count, 0)
    const report = {
      method: {
        source: `Outbound OpenAI-compatible JSON requests captured from pinned DSH ${metadata.dshVersion} running this checkout’s bridge plugin.`,
        isolation: 'Loopback fake provider; temporary HOME and DSH_HOME; temporary workspace/profile; no configured real credentials read; no GPU or model inference. HOME has no user profile/default-model settings, and each preset uses an explicit per-session fake model.',
        tokenEstimate: 'Approximate only: ceil(Unicode code-point count / 4), a coarse English-oriented heuristic. It is not a tokenizer result and may differ substantially for Chinese, code, and structured/tool content.',
        scope: 'Measures the system/developer messages and tool definitions present in the first prompted request from this temporary workspace cwd. User conversation/context overhead is reported separately. User profile configuration, cwd, the DSH install path, the web port, installed skills/tools, and DSH versions can change the payload.',
      },
      capturedAt: new Date().toISOString(),
      dsh: metadata.dshVersion,
      bridgeVersion: metadata.bridgeVersion,
      contractVersion: metadata.contractVersion,
      cleanup: metadata.cleanup,
      requestCount: captured.length,
      requests: requestMetadata.map((request) => ({ ...request, kind: request.mainPreset === undefined ? 'auxiliary' : 'main' })),
      results: rows,
    }
    const recordName = `context-measurement-${report.capturedAt.slice(0, 10)}.json`
    const output = process.env.DSH_CONTEXT_REPORT ?? join(REPO, 'knowledge', 'dsh-bridge', 'references', recordName)
    mkdirSync(dirname(output), { recursive: true })
    await writeFile(output, `${JSON.stringify(report, null, 2)}\n`)
    console.log(JSON.stringify({ output, results: rows }, null, 2))
  } finally {
    for (const socket of sockets) socket.destroy()
    await new Promise((resolve) => server.close(resolve))
    await rm(root, { recursive: true, force: true })
  }
}

function assertOnlyTheTaskIsSent(row, expectedTools) {
  assert.equal(row.system.characters, 0, `${row.preset} must send no system prompt text`)
  assert.deepEqual(row.toolDefinitions.names, expectedTools, `${row.preset} must offer only these tools`)
  assert.equal(row.userOverhead.characters, 0, `${row.preset} must send no user text beyond the task`)
}

function toolName(tool) {
  return tool.function?.name ?? tool.name
}

function contentText(content) {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) return content.map((part) => typeof part?.text === 'string' ? part.text : '').join('\n')
  return ''
}

function estimateTokens(characters) {
  return Math.ceil(characters / 4)
}

function measure(text) {
  const characters = [...text].length
  return { characters, utf8Bytes: Buffer.byteLength(text, 'utf8'), approxTokens: estimateTokens(characters) }
}

function summarizeRequest(body) {
  const systemText = (body.messages ?? []).filter((message) => ['system', 'developer'].includes(message.role)).map((message) => contentText(message.content)).join('\n')
  const userText = (body.messages ?? []).filter((message) => message.role === 'user').map((message) => contentText(message.content)).join('\n')
  const tools = body.tools ?? body.functions ?? []
  const toolText = tools.length === 0 ? '' : JSON.stringify(tools)
  const mainPreset = PRESETS.find((preset) => body.model === `context-${preset}` && (body.messages ?? []).some((message) => message.role === 'user' && contentText(message.content).trim() === PROMPT))
  return {
    model: body.model,
    mainPreset,
    messageCount: body.messages?.length ?? 0,
    system: { ...measure(systemText), sha256: digest(systemText) },
    toolDefinitions: { count: tools.length, ...measure(toolText), sha256: digest(toolText) },
    user: measure(userText),
  }
}

function digest(value) {
  return createHash('sha256').update(value).digest('hex')
}
