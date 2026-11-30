import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DELIVER, deliverTool } from '../src/deliver.js'

const run = (items) => deliverTool().execute({ items })

test('the tool is named deliver and takes a list of id/text items', () => {
  const tool = deliverTool()
  assert.equal(tool.name, DELIVER)
  assert.deepEqual(Object.keys(tool.parameters.items.items.properties), ['id', 'text'])
})

test('a delivery is acknowledged by the ids it carried, in order', async () => {
  assert.deepEqual(await run([{ id: 'u2', text: 'İki' }, { id: 'u1', text: 'Bir' }]), { received: ['u2', 'u1'] })
})

test('the acknowledgement tells the model which ids arrived', () => {
  const [block] = deliverTool().output.render({ items: [] }, { received: ['u1', 'u2'] })
  assert.deepEqual(block, { type: 'text', text: 'Received: u1, u2.' })
})

test('an empty delivery, a blank id or a blank text is refused so the model can fix it', async () => {
  for (const items of [[], [{ id: ' ', text: 'Bir' }], [{ id: 'u1', text: '  ' }]]) {
    await assert.rejects(run(items), /deliver/)
  }
})
