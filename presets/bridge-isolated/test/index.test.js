import assert from 'node:assert/strict'
import { test } from 'node:test'
import { apply, inject } from '../index.js'

test('the plugin asks Cordis for every service it uses', () => {
  const calls = []
  const services = {
    tools: { restrict: () => calls.push('restrict') },
    systemPrompt: { getContextOrder: () => 0, context: () => calls.push('context') },
  }
  apply(Object.fromEntries(inject.map((service) => [service, services[service]])))
  assert.deepEqual(calls, ['restrict', 'context'])
})
