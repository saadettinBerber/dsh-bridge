import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createServer } from 'node:http'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

const exec = promisify(execFile)
const CLI = fileURLToPath(new URL('../dshctl.js', import.meta.url))

const MODELS = {
  default: { provider: 'deepseek', model: 'deep', reasoningEffort: 'high' },
  providers: [
    { id: 'deepseek', name: 'DeepSeek', available: true, models: [{ id: 'deep', name: 'Deep', efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }], defaultEffort: 'high' }] },
    { id: 'broken', name: 'Broken', available: false, models: [] },
  ],
}
const SOURCES = { installed: true, sources: [{ name: 'clean-code', technology: 'WeKnora' }] }
const PERMISSIONS = {
  available: true,
  defaultPreset: 'default',
  options: [
    { value: 'default', name: 'Default', description: 'Ask before running tools' },
    { value: 'full-access', name: 'Full Access' },
  ],
}

/** Fake bridge: records each request and answers the catalog routes; nothing else exists here. */
async function fakeBridge(t, answers) {
  const requests = []
  const server = createServer(async (request, response) => {
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    requests.push({ path: request.url, body: JSON.parse(Buffer.concat(chunks)) })
    response.end(JSON.stringify(answers[request.url]))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const env = { ...process.env, DSH_BRIDGE_URL: `http://127.0.0.1:${server.address().port}`, DSH_BRIDGE_TOKEN: 'test-only' }
  const run = async (...args) => (await exec(process.execPath, [CLI, ...args], { env })).stdout
  return { requests, run }
}

const ANSWERS = { '/bridge/models': MODELS, '/bridge/knowledge/sources': SOURCES, '/bridge/permissions': PERMISSIONS }

test('models asks the models route and prints the default, providers, models and efforts', async (t) => {
  const { requests, run } = await fakeBridge(t, ANSWERS)
  const text = await run('models')
  assert.deepEqual(requests, [{ path: '/bridge/models', body: {} }])
  assert.match(text, /default: deepseek\/deep \(effort high\)/)
  assert.match(text, /deepseek {2}DeepSeek/)
  assert.match(text, /deep {2}Deep {2}efforts: low, high \(default high\)/)
  assert.match(text, /broken {2}Broken {2}\[unavailable\]/)
})

test('models --json prints the bridge answer unchanged', async (t) => {
  const { run } = await fakeBridge(t, ANSWERS)
  assert.deepEqual(JSON.parse(await run('models', '--json')), MODELS)
})

test('models says so when the profile has no provider and no default', async (t) => {
  const { run } = await fakeBridge(t, { '/bridge/models': { default: null, providers: [] } })
  const text = await run('models')
  assert.match(text, /default: none/)
  assert.match(text, /\(no providers\)/)
})

test('knowledge-sources asks the sources route and prints name and technology', async (t) => {
  const { requests, run } = await fakeBridge(t, ANSWERS)
  const text = await run('knowledge-sources')
  assert.deepEqual(requests, [{ path: '/bridge/knowledge/sources', body: {} }])
  assert.match(text, /clean-code {2}WeKnora/)
})

test('knowledge-sources --json prints the bridge answer unchanged', async (t) => {
  const { run } = await fakeBridge(t, ANSWERS)
  assert.deepEqual(JSON.parse(await run('knowledge-sources', '--json')), SOURCES)
})

test('knowledge-sources tells a profile without dsh-rag from one with no source', async (t) => {
  const absent = await fakeBridge(t, { '/bridge/knowledge/sources': { installed: false, sources: [] } })
  assert.match(await absent.run('knowledge-sources'), /dsh-rag is not installed/)
  const empty = await fakeBridge(t, { '/bridge/knowledge/sources': { installed: true, sources: [] } })
  assert.match(await empty.run('knowledge-sources'), /dsh-rag has no source/)
})

test('permissions asks the permissions route and prints default preset and options', async (t) => {
  const { requests, run } = await fakeBridge(t, ANSWERS)
  const text = await run('permissions')
  assert.deepEqual(requests, [{ path: '/bridge/permissions', body: {} }])
  assert.match(text, /default: default/)
  assert.match(text, /default {2}Default — Ask before running tools/)
  assert.match(text, /full-access {2}Full Access/)
})

test('permissions --json prints the bridge answer unchanged', async (t) => {
  const { run } = await fakeBridge(t, ANSWERS)
  assert.deepEqual(JSON.parse(await run('permissions', '--json')), PERMISSIONS)
})

test('permissions reports when permission presets are unavailable', async (t) => {
  const { run } = await fakeBridge(t, { '/bridge/permissions': { available: false, defaultPreset: null, options: [] } })
  assert.match(await run('permissions'), /unavailable/i)
})
