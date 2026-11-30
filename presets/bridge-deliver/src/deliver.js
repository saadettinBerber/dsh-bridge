/**
 * The deliver tool, as plain `defineTool` options: it knows no task. The agent calls it with finished pieces of its
 * answer, each under the id its task gave; the caller reads the calls from the session log (`session/events`
 * `tool_call` items). The tool only checks the shape and acknowledges, so a malformed call comes back to the model as
 * a tool error it can correct.
 */
export const DELIVER = 'deliver'

const ITEM = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string', required: true, description: 'The id the task gave this piece.' },
    text: { type: 'string', required: true, description: 'The final text of this piece, exactly as it should be read.' },
  },
}

export function deliverTool() {
  return {
    name: DELIVER,
    description:
      'Deliver finished pieces of your answer. Call it as soon as one or more pieces are done, without waiting for ' +
      'the rest. Each item carries the id the task gave that piece and its final text. Delivered text is read exactly ' +
      'as given; deliver an id again only to replace it. Text you write outside this tool is not read.',
    parameters: { items: { type: 'array', required: true, description: 'Finished pieces of the answer.', items: ITEM } },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { received: { type: 'array', required: true, items: { type: 'string' } } },
      },
      render: (_args, value) => [{ type: 'text', text: `Received: ${value.received.join(', ')}.` }],
    },
    execute: async (args) => ({ received: receivedIds(args.items) }),
  }
}

function receivedIds(items) {
  if (!Array.isArray(items) || items.length === 0) throw new Error('deliver: give at least one item')
  return items.map((item, index) => {
    if (typeof item?.id !== 'string' || item.id.trim() === '') throw new Error(`deliver: item ${index} has no id`)
    if (typeof item.text !== 'string' || item.text.trim() === '') throw new Error(`deliver: item ${item.id} has no text`)
    return item.id
  })
}
