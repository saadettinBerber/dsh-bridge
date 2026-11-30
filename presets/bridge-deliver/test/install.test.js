import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DELIVER } from '../src/deliver.js'
import { install } from '../src/install.js'

const WORKING_DIRECTORY_ORDER = 100

/** ctx.tools sahtesi: profil genelindeki araçları verir, kısıtları ve kayıtları sırayla tutar. */
function fakeTools(profileWide) {
  const calls = []
  return { calls, schemas: () => profileWide.map((name) => ({ name, description: '', parameters: {} })),
    restrict: (filter) => { calls.push(['restrict', filter]); return () => {} },
    register: (tool) => { calls.push(['register', tool.name]); return () => {} } }
}

/** ctx.systemPrompt sahtesi: kaydedilen bağlamları tutar. */
function fakeSystemPrompt() {
  const contexts = []
  return { contexts, getContextOrder: (name) => (name === 'WORKING_DIRECTORY' ? WORKING_DIRECTORY_ORDER : undefined),
    context: (entry) => { contexts.push(entry); return () => {} } }
}

test('the preset denies every profile-wide tool and offers deliver in its own scope', () => {
  const tools = fakeTools(['weknora_ask', 'weknora_search'])
  install({ tools, systemPrompt: fakeSystemPrompt() }, (options) => options)
  assert.deepEqual(tools.calls, [['restrict', { deny: ['weknora_ask', 'weknora_search'] }], ['register', DELIVER]])
})

test('the reserved run_code transport is not named, since dsh refuses to restrict it', () => {
  const tools = fakeTools(['run_code', 'bash'])
  install({ tools, systemPrompt: fakeSystemPrompt() }, (options) => options)
  assert.deepEqual(tools.calls[0], ['restrict', { deny: ['bash'] }])
})

test('with no profile-wide tool nothing is restricted', () => {
  const tools = fakeTools([])
  install({ tools, systemPrompt: fakeSystemPrompt() }, (options) => options)
  assert.deepEqual(tools.calls, [['register', DELIVER]])
})

test('the required working directory context is shadowed by an empty entry that is not required', () => {
  const systemPrompt = fakeSystemPrompt()
  install({ tools: fakeTools([]), systemPrompt }, (options) => options)
  const emptyEntry = { name: 'working-directory:current', order: WORKING_DIRECTORY_ORDER, text: '' }
  assert.deepEqual(systemPrompt.contexts, [emptyEntry])
})
