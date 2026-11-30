import { turnReason } from './contract.js'

const DEFAULT_MAX_CHARS = 2000
const CONTEXT_PREVIEW_CHARS = 160

export function summarizeTurn(events, fromSeq, endSeq) {
  const window = events.filter((event) => event.seq > fromSeq && event.seq <= endSeq)
  const end = window.find((event) => event.type === 'turn/end')
  const turn = end?.data.turn
  const toolCalls = window.filter((event) => event.type === 'tool/call').map((event) => event.data.name)
  return {
    turn,
    reason: turnReason(end?.data.reason),
    answer: lastAssistantText(window),
    ...optionalField('usage', summarizeUsage(window, turn)),
    toolCalls: countBy(toolCalls),
    fromSeq,
    endSeq,
  }
}

/** Sum model-call usage for this completed turn; title projections live outside this event log. */
function summarizeUsage(events, turn) {
  const messages = events.filter((event) => event.type === 'assistant/message' && (turn === undefined || event.data.turn === turn))
  if (messages.length === 0) return undefined

  const usage = {}
  for (const key of ['inputTokens', 'outputTokens', 'totalTokens', 'cacheReadTokens', 'cacheWriteTokens', 'reasoningTokens']) {
    // A missing step count makes the total unknown, so do not report a partial sum as the turn total.
    const counts = messages.map((event) => event.data.usage?.[key])
    if (counts.every((count) => Number.isSafeInteger(count) && count >= 0)) {
      const total = counts.reduce((sum, count) => sum + count, 0)
      if (Number.isSafeInteger(total)) usage[key] = total
    }
  }

  const finish = finishOf(messages.at(-1)?.data.stream)
  if (finish !== undefined) usage.finish = finish
  return Object.keys(usage).length === 0 ? undefined : usage
}

function finishOf(stream) {
  if (!Array.isArray(stream)) return undefined
  const chunk = stream.findLast((record) => record?.type === 'chunk' && record.chunk?.type === 'finish')?.chunk
  switch (chunk?.reason?.kind) {
    case 'stop': return 'stop'
    case 'tool-calls': return 'tool-calls'
    case 'max-tokens': return 'length'
    default: return undefined
  }
}

function optionalField(key, value) {
  return value === undefined ? {} : { [key]: value }
}

export function toTranscript(entries, maxChars = DEFAULT_MAX_CHARS) {
  return entries.map((entry) => entry.event).map((event) => transcriptItem(event, maxChars)).filter(Boolean)
}

/** A running turn as the agent's observer sees it: the transcript plus each step's reasoning; a step without text adds no assistant item. */
export function toLiveItems(events, maxChars = DEFAULT_MAX_CHARS) {
  return events.flatMap((event) => (event.type === 'assistant/message' ? stepItems(event) : [transcriptItem(event, maxChars)].filter(Boolean)))
}

function stepItems(event) {
  const base = { seq: event.seq, time: event.time, turn: event.data.turn }
  const content = Array.isArray(event.data.message.content) ? event.data.message.content : []
  const reasoning = content.filter((block) => block?.type === 'reasoning' && typeof block.text === 'string' && block.text !== '')
    .map((block) => ({ ...base, role: 'reasoning', text: block.text }))
  const text = textOf(event.data.message.content)
  return text === '' ? reasoning : [...reasoning, { ...base, role: 'assistant', text }]
}

function transcriptItem(event, maxChars) {
  const base = { seq: event.seq, time: event.time }
  switch (event.type) {
    case 'user/message': return userItem(base, event.data)
    case 'developer/message': return developerItem(base, event.data)
    case 'assistant/message': return { ...base, role: 'assistant', turn: event.data.turn, text: textOf(event.data.message.content) }
    case 'tool/call': return { ...base, role: 'tool_call', turn: event.data.turn, name: event.data.name, arguments: clip(event.data.arguments, maxChars) }
    case 'tool/result': return { ...base, role: 'tool_result', turn: event.data.turn, text: clip(textOf(event.data.message.content), maxChars), error: event.data.error }
    case 'turn/start': return { ...base, role: 'turn', phase: 'start', turn: event.data.turn }
    case 'turn/end': return { ...base, role: 'turn', phase: 'end', turn: event.data.turn, reason: event.data.reason }
    default: return undefined
  }
}

/** Runtime-context snapshots and other plugin-injected messages share the user role but are not the person talking. */
function userItem(base, message) {
  const kind = message.source?.kind ?? 'user'
  if (kind === 'user') return { ...base, role: 'user', text: textOf(message.content), rpcId: message.source?.rpcId }
  return { ...base, role: 'context', via: message.source?.plugin ?? kind, text: clip(textOf(message.content), CONTEXT_PREVIEW_CHARS) }
}

/** Session changes (tool additions and removals) are the harness informing the model, not anyone talking. */
function developerItem(base, { turn, message }) {
  return { ...base, role: 'developer', turn, via: message.source?.kind ?? 'developer', text: clip(describeChanges(message.content), CONTEXT_PREVIEW_CHARS) }
}

function describeChanges(content) {
  if (!Array.isArray(content)) return textOf(content)
  return content.map(describeChange).filter((text) => text !== '').join(', ')
}

function describeChange(block) {
  return typeof block?.toolName === 'string' ? `${block.type} ${block.toolName}` : blockText(block)
}

function lastAssistantText(events) {
  const texts = events.filter((event) => event.type === 'assistant/message').map((event) => textOf(event.data.message.content)).filter((text) => text !== '')
  return texts.at(-1) ?? ''
}

export function textOf(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.map(blockText).filter((text) => text !== '').join('\n')
}

function blockText(block) {
  if (block?.type === 'text') return block.text
  if (block?.type === 'tool-result') return textOf(block.content)
  return ''
}

function clip(text, maxChars) {
  if (typeof text !== 'string') return text
  return text.length <= maxChars ? text : `${text.slice(0, maxChars)}… [+${text.length - maxChars} chars]`
}

function countBy(names) {
  const counts = {}
  for (const name of names) counts[name] = (counts[name] ?? 0) + 1
  return counts
}
