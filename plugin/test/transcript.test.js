import assert from 'node:assert/strict'
import { test } from 'node:test'
import { summarizeTurn, textOf, toTranscript } from '../src/transcript.js'

test('textOf unwraps nested tool-result blocks', () => {
  const content = [{ type: 'tool-result', toolCallId: 'c', content: [{ type: 'text', text: 'inner' }] }]
  assert.equal(textOf(content), 'inner')
})

test('plugin-injected user messages become context items, real ones stay user', () => {
  const entries = [
    { event: { type: 'user/message', seq: 1, time: 0, data: { content: [{ type: 'text', text: 'hi' }], source: { kind: 'user', rpcId: 'r' } } } },
    { event: { type: 'user/message', seq: 2, time: 0, data: { content: [{ type: 'text', text: 'ctx'.repeat(100) }], source: { kind: 'plugin', plugin: 'p' } } } },
    { event: { type: 'session/title', seq: 3, time: 0, data: { title: 'x' } } },
  ]
  const items = toTranscript(entries)
  assert.deepEqual(items.map((item) => item.role), ['user', 'context'])
  assert.equal(items[0].rpcId, 'r')
  assert.ok(items[1].text.length < 200)
})

test('developer session changes become developer items naming the tools, not silence', () => {
  const content = [{ type: 'tool-addition', toolName: 'snapshot_ping' }, { type: 'tool-removal', toolName: 'old_tool' }]
  const entries = [{ event: { type: 'developer/message', seq: 4, time: 0, data: { turn: 2, step: 1, headerSeq: 3, message: { role: 'developer', content, source: { kind: 'tool-registry' } } } } }]
  assert.deepEqual(toTranscript(entries), [{ seq: 4, time: 0, role: 'developer', turn: 2, via: 'tool-registry', text: 'tool-addition snapshot_ping, tool-removal old_tool' }])
})

test('tool-role results keep their text and failure identity', () => {
  const message = { role: 'tool', toolCallId: 'c', isError: true, content: [{ type: 'text', text: 'boom' }], source: { kind: 'tool' } }
  const error = { name: 'ToolError', code: 'FAILED' }
  const entries = [{ event: { type: 'tool/result', seq: 6, time: 0, data: { turn: 1, step: 1, message, error } } }]
  assert.deepEqual(toTranscript(entries), [{ seq: 6, time: 0, role: 'tool_result', turn: 1, text: 'boom', error }])
})

test('summarizeTurn reports the last assistant text, reason and tool counts inside the window', () => {
  const events = [
    { type: 'user/message', seq: 5, data: {} },
    { type: 'assistant/message', seq: 6, data: { message: { content: [{ type: 'text', text: 'thinking' }] } } },
    { type: 'tool/call', seq: 7, data: { name: 'read' } },
    { type: 'tool/call', seq: 8, data: { name: 'read' } },
    { type: 'assistant/message', seq: 9, data: { message: { content: [{ type: 'text', text: 'final' }] } } },
    { type: 'turn/end', seq: 10, data: { turn: 3, reason: { kind: 'completed' } } },
    { type: 'assistant/message', seq: 11, data: { message: { content: [{ type: 'text', text: 'next turn' }] } } },
  ]
  const summary = summarizeTurn(events, 5, 10)
  assert.equal(summary.answer, 'final')
  assert.equal(summary.turn, 3)
  assert.deepEqual(summary.toolCalls, { read: 2 })
})

test('summarizeTurn adds assistant-step usage, keeps the last step finish, and excludes other turns and titles', () => {
  const events = [
    { type: 'assistant/message', seq: 1, data: { turn: 1, message: { content: [] }, usage: { inputTokens: 800, outputTokens: 80, totalTokens: 890, cacheReadTokens: 8, cacheWriteTokens: 2, reasoningTokens: 10 }, stream: [{ type: 'chunk', chunk: { type: 'finish', reason: { kind: 'max-tokens' } } }] } },
    { type: 'session/title', seq: 2, data: { title: 'title tokens 999/999' } },
    { type: 'assistant/message', seq: 3, data: { turn: 2, message: { content: [] }, usage: { inputTokens: 999, outputTokens: 999 }, stream: [{ type: 'chunk', chunk: { type: 'finish', reason: { kind: 'stop' } } }] } },
    { type: 'assistant/message', seq: 4, data: { turn: 1, message: { content: [] }, usage: { inputTokens: 200, outputTokens: 20, totalTokens: 220, cacheReadTokens: 3, cacheWriteTokens: 1, reasoningTokens: 5 }, stream: [{ type: 'chunk', chunk: { type: 'finish', reason: { kind: 'tool-calls' } } }] } },
    { type: 'turn/end', seq: 5, data: { turn: 1, reason: { kind: 'completed' } } },
  ]
  const summary = summarizeTurn(events, 0, 5)
  assert.deepEqual(summary.usage, { inputTokens: 1000, outputTokens: 100, totalTokens: 1110, cacheReadTokens: 11, cacheWriteTokens: 3, reasoningTokens: 15, finish: 'tool-calls' })
})

test('summarizeTurn omits unknown or incomplete usage rather than inventing totals or finish reasons', () => {
  const events = [
    { type: 'assistant/message', seq: 1, data: { turn: 1, message: { content: [] }, usage: { inputTokens: 3 }, stream: [{ type: 'chunk', chunk: { type: 'finish', reason: { kind: 'provider-specific' } } }] } },
    { type: 'assistant/message', seq: 2, data: { turn: 1, message: { content: [] }, usage: { outputTokens: 4 } } },
    { type: 'turn/end', seq: 3, data: { turn: 1, reason: { kind: 'completed' } } },
  ]
  assert.equal(Object.hasOwn(summarizeTurn(events, 0, 3), 'usage'), false)
  assert.equal(Object.hasOwn(summarizeTurn([{ type: 'turn/end', seq: 1, data: { turn: 1 } }], 0, 1), 'usage'), false)
})

test('summarizeTurn omits negative, non-finite, unsafe and overflowing token totals', () => {
  for (const inputTokens of [-1, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1]) {
    const events = [
      { type: 'assistant/message', seq: 1, data: { turn: 1, message: { content: [] }, usage: { inputTokens, outputTokens: 2 } } },
      { type: 'turn/end', seq: 2, data: { turn: 1 } },
    ]
    assert.deepEqual(summarizeTurn(events, 0, 2).usage, { outputTokens: 2 }, String(inputTokens))
  }
  const overflowing = [
    { type: 'assistant/message', seq: 1, data: { turn: 1, message: { content: [] }, usage: { inputTokens: Number.MAX_SAFE_INTEGER, outputTokens: 1 } } },
    { type: 'assistant/message', seq: 2, data: { turn: 1, message: { content: [] }, usage: { inputTokens: 1, outputTokens: 1 } } },
    { type: 'turn/end', seq: 3, data: { turn: 1 } },
  ]
  assert.deepEqual(summarizeTurn(overflowing, 0, 3).usage, { outputTokens: 2 })
})
