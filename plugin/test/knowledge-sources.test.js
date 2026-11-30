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

/** dsh-rag's `knowledge` service as the bridge sees it; the address and key live in the profile, never here. */
function fakeKnowledge(technologies) {
  return {
    apiKey: SECRET,
    baseURL: 'http://internal.example',
    sourceNames: () => Object.keys(technologies),
    technologyOf: (name) => technologies[name],
  }
}

/** `ctx.get` is cordis's untracked service read: undefined while the service is not provided. */
const contextWith = (knowledge) => ({ get: (name) => (name === 'knowledge' ? knowledge : undefined) })

const sources = (knowledge) => createHandlers(contextWith(knowledge), OPTIONS)['knowledge/sources']({})

test('knowledge/sources lists each source by name and technology', async () => {
  assert.deepEqual(await sources(fakeKnowledge({ 'clean-code': 'WeKnora', manuals: 'LightRAG' })), {
    installed: true,
    sources: [{ name: 'clean-code', technology: 'WeKnora' }, { name: 'manuals', technology: 'LightRAG' }],
  })
})

test('knowledge/sources returns neither an address nor a key', async () => {
  const answer = await sources(fakeKnowledge({ manuals: 'LightRAG' }))
  assert.equal(JSON.stringify(answer).includes(SECRET), false)
  assert.equal(JSON.stringify(answer).includes('internal.example'), false)
})

test('without dsh-rag the list is empty and installed says false', async () => {
  assert.deepEqual(await sources(undefined), { installed: false, sources: [] })
})

test('dsh-rag with no source is installed and empty', async () => {
  assert.deepEqual(await sources(fakeKnowledge({})), { installed: true, sources: [] })
})

test('knowledge/sources needs the token, the POST method and the open gate like every other route', async () => {
  const handlers = createHandlers(contextWith(fakeKnowledge({ manuals: 'LightRAG' })), OPTIONS)
  const call = bridgeCaller(handlers)
  const answer = await call('knowledge/sources')
  assert.deepEqual([answer.status, answer.body.sources.length], [HTTP_OK, 1])
  assert.equal((await call('knowledge/sources', { token: null })).status, HTTP_UNAUTHORIZED)
  assert.equal((await call('knowledge/sources', { token: 'wrong' })).status, HTTP_UNAUTHORIZED)
  assert.equal((await call('knowledge/sources', { method: 'GET' })).status, HTTP_METHOD_NOT_ALLOWED)
  const closed = await bridgeCaller(handlers, { attached: false })('knowledge/sources')
  assert.deepEqual([closed.status, closed.body.error.code], [HTTP_UNAVAILABLE, 'not-ready'])
})
