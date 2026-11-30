import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isolate } from '../src/isolate.js'

const WORKING_DIRECTORY_ORDER = 100

function fakeTools() {
  const restrictions = []
  return { restrictions, restrict: (filter) => { restrictions.push(filter); return () => {} } }
}

function fakeSystemPrompt() {
  const contexts = []
  return { contexts, getContextOrder: (name) => (name === 'WORKING_DIRECTORY' ? WORKING_DIRECTORY_ORDER : undefined),
    context: (entry) => { contexts.push(entry); return () => {} } }
}

test('the working_directory tool of dsh-base is denied, other profile-wide tools stay', () => {
  const tools = fakeTools()
  isolate({ tools, systemPrompt: fakeSystemPrompt() })
  assert.deepEqual(tools.restrictions, [{ deny: ['working_directory'] }])
})

test('the required working directory context is shadowed by an empty entry that is not required', () => {
  const systemPrompt = fakeSystemPrompt()
  isolate({ tools: fakeTools(), systemPrompt })
  const emptyEntry = { name: 'working-directory:current', order: WORKING_DIRECTORY_ORDER, text: '' }
  assert.deepEqual(systemPrompt.contexts, [emptyEntry])
})
