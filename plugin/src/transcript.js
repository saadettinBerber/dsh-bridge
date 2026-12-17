import { turnReason } from './contract.js'

const DEFAULT_MAX_CHARS = 2000
const CONTEXT_PREVIEW_CHARS = 160
const ISSUE_MAX_CHARS = 400
const ARG_TARGET_MAX_CHARS = 120
const TARGET_KEYS = ['path', 'file_path', 'filePath', 'command', 'cmd', 'url', 'pattern', 'query']

export function summarizeTurn(events, fromSeq, endSeq) {
  const window = events.filter((event) => event.seq > fromSeq && event.seq <= endSeq)
  const end = window.find((event) => event.type === 'turn/end')
  const turn = end?.data.turn
  const toolCalls = window.filter((event) => event.type === 'tool/call').map((event) => event.data.name)
  const issues = summarizeTurnIssues(events, fromSeq, endSeq)
  return {
    turn,
    reason: turnReason(end?.data.reason),
    answer: lastAssistantText(window),
    ...optionalField('usage', summarizeUsage(window, turn)),
    toolCalls: countBy(toolCalls),
    ...optionalField('issues', issues.length === 0 ? undefined : issues),
    fromSeq,
    endSeq,
  }
}

/** Collect tool failures and non-approved permission decisions from a turn window. */
export function summarizeTurnIssues(events, fromSeq, endSeq) {
  const window = events.filter((event) => event.seq > fromSeq && (endSeq === undefined || event.seq <= endSeq))
  const callsById = new Map()
  const askedById = new Map()
  const issues = []

  for (const event of window) {
    if (event.type === 'tool/call') {
      const callId = event.data?.callId
      if (typeof callId === 'string' && callId !== '') {
        callsById.set(callId, { name: event.data.name ?? null, target: summarizeArguments(event.data.arguments) })
      }
      continue
    }
    if (event.type === 'tool/result') {
      const issue = toolErrorIssue(event, callsById)
      if (issue !== undefined) issues.push(issue)
      continue
    }
    if (event.type === 'approval/asked' && typeof event.data?.id === 'string' && event.data.id !== '') {
      askedById.set(event.data.id, event.data)
      continue
    }
    if (event.type === 'approval/decided' && event.data?.outcome !== 'allowed-once') {
      issues.push(approvalIssue(event, askedById.get(event.data?.id)))
    }
  }

  return issues
}

function toolErrorIssue(event, callsById) {
  const data = event.data
  if (!isToolResultError(data)) return undefined
  const callId = toolResultCallId(data)
  const call = callId === undefined ? undefined : callsById.get(callId)
  const blockToolName = toolResultBlockToolName(data)
  const rawMessage = data.error?.reason ?? (textOf(data.message?.content) || data.error?.message || '')
  return {
    kind: 'tool_error',
    seq: event.seq,
    toolName: call?.name ?? blockToolName ?? null,
    callId: callId ?? null,
    ...optionalField('target', call?.target),
    ...optionalField('code', data.error?.code),
    ...optionalField('errorName', data.error?.name),
    message: clip(rawMessage, ISSUE_MAX_CHARS),
  }
}

function approvalIssue(event, asked) {
  const data = event.data
  return {
    kind: 'approval',
    seq: event.seq,
    requestId: data?.id,
    toolName: asked?.toolName ?? null,
    callId: asked?.callId ?? null,
    outcome: data?.outcome,
    ...optionalField('reason', asked?.reason ? clip(asked.reason, ISSUE_MAX_CHARS) : undefined),
  }
}

function summarizeArguments(args) {
  if (typeof args !== 'string') return undefined
  const trimmed = args.trim()
  if (trimmed === '') return undefined
  try {
    const parsed = JSON.parse(trimmed)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (const key of TARGET_KEYS) {
        if (typeof parsed[key] === 'string' && parsed[key].trim() !== '') {
          return clipExact(parsed[key], ARG_TARGET_MAX_CHARS)
        }
      }
    }
  } catch {
    // Non-JSON tool arguments fall back to a bounded raw preview.
  }
  return clipExact(trimmed, ARG_TARGET_MAX_CHARS)
}

function clipExact(text, maxChars) {
  return text.length <= maxChars ? text : `${text.slice(0, maxChars - 1)}…`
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
  const callsById = new Map()
  return entries
    .map((entry) => entry.event)
    .map((event) => transcriptItem(event, maxChars, callsById))
    .filter(Boolean)
}

/** A running turn as the agent's observer sees it: the transcript plus each step's reasoning; a step without text adds no assistant item. */
export function toLiveItems(events, maxChars = DEFAULT_MAX_CHARS) {
  const callsById = new Map()
  return events.flatMap((event) => (
    event.type === 'assistant/message'
      ? stepItems(event)
      : [transcriptItem(event, maxChars, callsById)].filter(Boolean)
  ))
}

function stepItems(event) {
  const base = { seq: event.seq, time: event.time, turn: event.data.turn }
  const content = Array.isArray(event.data.message.content) ? event.data.message.content : []
  const reasoning = content.filter((block) => block?.type === 'reasoning' && typeof block.text === 'string' && block.text !== '')
    .map((block) => ({ ...base, role: 'reasoning', text: block.text }))
  const text = textOf(event.data.message.content)
  return text === '' ? reasoning : [...reasoning, { ...base, role: 'assistant', text }]
}

function transcriptItem(event, maxChars, callsById) {
  const base = { seq: event.seq, time: event.time }
  switch (event.type) {
    case 'user/message': return userItem(base, event.data)
    case 'developer/message': return developerItem(base, event.data)
    case 'assistant/message': return { ...base, role: 'assistant', turn: event.data.turn, text: textOf(event.data.message.content) }
    case 'tool/call': {
      if (typeof event.data?.callId === 'string' && event.data.callId !== '' && typeof event.data?.name === 'string') {
        callsById?.set(event.data.callId, event.data.name)
      }
      return { ...base, role: 'tool_call', turn: event.data.turn, name: event.data.name, arguments: clip(event.data.arguments, maxChars) }
    }
    case 'tool/result': return toolResultItem(base, event.data, maxChars, callsById)
    case 'approval/asked': return {
      ...base,
      role: 'approval',
      phase: 'asked',
      requestId: event.data.id,
      toolName: event.data.toolName,
      ...(event.data.callId ? { callId: event.data.callId } : {}),
      ...(event.data.reason ? { reason: clip(event.data.reason, maxChars) } : {}),
    }
    case 'approval/decided': return { ...base, role: 'approval', phase: 'decided', requestId: event.data.id, outcome: event.data.outcome }
    case 'turn/start': return { ...base, role: 'turn', phase: 'start', turn: event.data.turn }
    case 'turn/end': return { ...base, role: 'turn', phase: 'end', turn: event.data.turn, reason: event.data.reason }
    default: return undefined
  }
}

function toolResultItem(base, data, maxChars, callsById) {
  const callId = toolResultCallId(data)
  const toolName = callId === undefined ? undefined : callsById?.get(callId)
  const isError = isToolResultError(data) && data.error === undefined ? true : undefined
  return {
    ...base,
    role: 'tool_result',
    turn: data.turn,
    text: clip(textOf(data.message.content), maxChars),
    error: data.error,
    ...optionalField('toolName', toolName),
    ...optionalField('isError', isError),
  }
}

function isToolResultError(data) {
  return data?.error !== undefined || data?.message?.isError === true || hasErrorBlock(data?.message?.content)
}

function hasErrorBlock(content) {
  return Array.isArray(content) && content.some((block) => block?.type === 'tool-result' && block.isError === true)
}

function toolResultCallId(data) {
  if (typeof data?.callId === 'string' && data.callId !== '') return data.callId
  if (typeof data?.message?.toolCallId === 'string' && data.message.toolCallId !== '') return data.message.toolCallId
  const block = Array.isArray(data?.message?.content)
    ? data.message.content.find((item) => item?.type === 'tool-result' && typeof item.toolCallId === 'string' && item.toolCallId !== '')
    : undefined
  return block?.toolCallId
}

function toolResultBlockToolName(data) {
  if (typeof data?.toolName === 'string' && data.toolName !== '') return data.toolName
  if (typeof data?.message?.toolName === 'string' && data.message.toolName !== '') return data.message.toolName
  const block = Array.isArray(data?.message?.content)
    ? data.message.content.find((item) => item?.type === 'tool-result' && typeof item.toolName === 'string' && item.toolName !== '')
    : undefined
  return block?.toolName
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
