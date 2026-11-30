import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

const DSH_TOOLS = '@deepseek-ai/dsh-tools'
const DSH_TOOLS_STAND_IN = 'data:text/javascript,export const defineTool = (options) => options'

// The real package resolves only inside a dsh profile, and these tests run without dsh.
registerHooks({
  resolve(specifier, context, nextResolve) {
    return specifier === DSH_TOOLS ? { url: DSH_TOOLS_STAND_IN, shortCircuit: true } : nextResolve(specifier, context)
  },
})
const { apply, inject } = await import('../index.js')

test('the plugin asks Cordis for every service it uses', () => {
  const registered = []
  const services = {
    tools: { schemas: () => [], restrict: () => {}, register: (tool) => registered.push(tool.name) },
    systemPrompt: { getContextOrder: () => 0, context: () => {} },
  }
  apply(Object.fromEntries(inject.map((service) => [service, services[service]])))
  assert.deepEqual(registered, ['deliver'])
})
