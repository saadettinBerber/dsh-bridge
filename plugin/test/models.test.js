import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHandlers } from '../src/handlers.js'
import { bridgeCaller } from './helpers/bridge-caller.js'

const OPTIONS = { maxPollMs: 1000 }
const SECRET = 'sk-test-0123456789abcdef'
const HTTP_OK = 200
const HTTP_UNAUTHORIZED = 401
const HTTP_METHOD_NOT_ALLOWED = 405
const HTTP_UNAVAILABLE = 503

const LOW = { id: 'low', name: 'Low', description: 'quick' }
const HIGH = { id: 'high', name: 'High' }

/** The shape sessionController.modelCatalog() returns; the secret rides in fields the route has no business forwarding. */
function fakeModelContext(catalog) {
  return { sessionController: { modelCatalog: async () => ({ routableProviders: [], groups: [], failures: [], ...catalog }) } }
}

const group = (id, name, models) => ({ id, name, models, apiKey: SECRET })

const ready = () => fakeModelContext({
  default: { provider: 'deepseek', model: 'deep', reasoningEffort: 'high', apiKey: SECRET },
  groups: [
    group('deepseek', 'DeepSeek', [
      { id: 'fast', name: 'Fast', description: 'cheap', reasoning: { efforts: [LOW] } },
      { id: 'deep', name: 'Deep', reasoning: { efforts: [LOW, HIGH], defaultEffort: 'high' }, apiKey: SECRET },
    ]),
    group('local', 'Local', [{ id: 'tiny', name: 'Tiny' }]),
  ],
  failures: [{ id: 'broken', name: 'Broken', message: `401 for key ${SECRET}` }],
})

const models = (ctx) => createHandlers(ctx, OPTIONS).models({})

test('models lists the providers the catalog routes, their models, each model\'s efforts and the default', async () => {
  assert.deepEqual(await models(ready()), {
    default: { provider: 'deepseek', model: 'deep', reasoningEffort: 'high' },
    providers: [
      { id: 'deepseek', name: 'DeepSeek', available: true, models: [
        { id: 'fast', name: 'Fast', efforts: [{ id: 'low', name: 'Low' }], defaultEffort: null },
        { id: 'deep', name: 'Deep', efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }], defaultEffort: 'high' },
      ] },
      { id: 'local', name: 'Local', available: true, models: [{ id: 'tiny', name: 'Tiny', efforts: [], defaultEffort: null }] },
      { id: 'broken', name: 'Broken', available: false, models: [] },
    ],
  })
})

test('models never returns an API key, however deep the host objects carry one', async () => {
  assert.equal(JSON.stringify(await models(ready())).includes(SECRET), false)
})

test('a bridge answer to models never contains the key either', async () => {
  const call = bridgeCaller(createHandlers(ready(), OPTIONS))
  const answer = await call('models')
  assert.equal(answer.status, HTTP_OK)
  assert.equal(JSON.stringify(answer.body).includes(SECRET), false)
})

test('models with no provider answers an empty list', async () => {
  assert.deepEqual(await models(fakeModelContext({ default: { provider: 'p', model: 'm' } })), { default: { provider: 'p', model: 'm', reasoningEffort: null }, providers: [] })
})

test('a failed provider is unavailable and its error text, which may quote a key, is dropped', async () => {
  const answer = await models(ready())
  assert.deepEqual(answer.providers.at(-1), { id: 'broken', name: 'Broken', available: false, models: [] })
  assert.equal(JSON.stringify(answer).includes(SECRET), false)
})

test('models without a default selection says null', async () => {
  assert.equal((await models(fakeModelContext({}))).default, null)
})

test('a default selection without an effort says null for it', async () => {
  const ctx = fakeModelContext({ default: { provider: 'local', model: 'tiny' } })
  assert.deepEqual((await models(ctx)).default, { provider: 'local', model: 'tiny', reasoningEffort: null })
})

test('models is not ready when the controller has no model catalog', async () => {
  await assert.rejects(models({ sessionController: {} }), { status: 503, code: 'not-ready' })
})

test('models needs the token, the POST method and the open gate like every other route', async () => {
  const handlers = createHandlers(ready(), OPTIONS)
  const call = bridgeCaller(handlers)
  assert.equal((await call('models', { token: null })).status, HTTP_UNAUTHORIZED)
  assert.equal((await call('models', { token: 'wrong' })).status, HTTP_UNAUTHORIZED)
  assert.equal((await call('models', { method: 'GET' })).status, HTTP_METHOD_NOT_ALLOWED)
  const closed = await bridgeCaller(handlers, { attached: false })('models')
  assert.deepEqual([closed.status, closed.body.error.code], [HTTP_UNAVAILABLE, 'not-ready'])
  const incompatible = await bridgeCaller(handlers, { compatible: false })('models')
  assert.equal(incompatible.status, HTTP_UNAVAILABLE)
})

test('the contract version stays 1 with the model route present', async () => {
  const health = await bridgeCaller(createHandlers(ready(), OPTIONS))('health')
  assert.equal(health.body.contractVersion, 1)
})
