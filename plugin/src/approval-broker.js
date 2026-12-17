import { randomUUID } from 'node:crypto'
import { badRequest, notFound } from './errors.js'

export const APPROVAL_DECISION_ERROR = 'decision must be allow, allowed-once, reject, or rejected'

const BROWSER_OUTCOMES = new Set(['allowed-once', 'rejected', 'cancelled'])
const DECISIONS = new Map([
  ['allow', 'allowed-once'],
  ['allowed-once', 'allowed-once'],
  ['reject', 'rejected'],
  ['rejected', 'rejected'],
])

export function normalizeApprovalDecision(decision) {
  return typeof decision === 'string' ? DECISIONS.get(decision) : undefined
}

/**
 * Intercepts DSH `approval/request` events before the browser gateway so headless
 * CLI/bridge callers can inspect and settle pending tool approvals alongside any
 * connected browser UI.
 */
export function createApprovalBroker(ctx) {
  const pending = new Map()
  const listeners = new Set()
  let disposed = false

  const unlisten = ctx.on?.('approval/request', handleRequest, { global: true, prepend: true })
  const release = ctx.effect?.(() => () => disposeAll(), 'dsh-bridge: approval broker')

  function handleRequest(req, next) {
    const sessionId = req?.agent?.session?.id ?? req?.agent?.id
    // Pass through unrelated payloads that do not carry a session id and tool name.
    if (!sessionId || typeof req?.toolName !== 'string') {
      return typeof next === 'function' ? next() : 'unavailable'
    }
    if (disposed || req.signal?.aborted) return 'cancelled'
    const record = Object.freeze({
      requestId: resolveRequestId(req, pending),
      sessionId,
      toolName: req.toolName,
      callId: req.callId ?? null,
      reason: req.reason ?? null,
      createdAt: new Date().toISOString(),
    })
    return raceApproval(pending, listeners, req, next, record)
  }

  function list(sessionId) {
    return [...pending.values()]
      .map((entry) => entry.record)
      .filter((record) => sessionId === undefined || record.sessionId === sessionId)
      .map((record) => ({ ...record }))
  }

  function decide({ sessionId, requestId, decision }) {
    const outcome = normalizeApprovalDecision(decision)
    if (outcome === undefined) throw badRequest(APPROVAL_DECISION_ERROR, { decision })
    const entry = selectPending(pending, sessionId, requestId)
    entry.decide(outcome)
    return { sessionId, requestId: entry.record.requestId, outcome }
  }

  function onChange(listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }

  function disposeAll() {
    if (disposed) return
    disposed = true
    unlisten?.()
    for (const entry of [...pending.values()]) entry.decide('cancelled')
  }

  function dispose() {
    disposeAll()
    void release?.()
  }

  return { list, decide, onChange, dispose }
}

function raceApproval(pending, listeners, req, next, record) {
  return new Promise((resolve) => {
    let settled = false
    const onAbort = () => settle('cancelled')
    const settle = (outcome) => {
      if (settled) return
      settled = true
      pending.delete(record.requestId)
      req.signal?.removeEventListener('abort', onAbort)
      notify(listeners, record)
      resolve(outcome)
    }

    pending.set(record.requestId, { record, decide: settle })
    req.signal?.addEventListener('abort', onAbort, { once: true })
    notify(listeners, record)
    if (req.signal?.aborted) settle('cancelled')

    if (!settled && typeof next === 'function') {
      // Ignore 'unavailable' and errors from next() so headless sessions wait for the bridge decision.
      Promise.resolve()
        .then(() => (settled ? undefined : next()))
        .then((outcome) => {
          if (BROWSER_OUTCOMES.has(outcome)) settle(outcome)
        }, () => {})
    }
  })
}

function resolveRequestId(req, pending) {
  const events = req.agent?.session?.snapshotEvents?.()
  if (!Array.isArray(events)) return randomUUID()
  const decidedIds = new Set(
    events.filter((event) => event?.type === 'approval/decided').map((event) => event.data?.id).filter(Boolean),
  )
  const hit = events.findLast((event) => {
    if (event?.type !== 'approval/asked') return false
    const data = event.data
    if (typeof data?.id !== 'string' || data.id === '' || pending.has(data.id) || decidedIds.has(data.id)) return false
    if (req.callId != null && data.callId != null) return data.callId === req.callId && data.toolName === req.toolName
    return data.toolName === req.toolName
  })
  return hit?.data?.id ?? randomUUID()
}

function selectPending(pending, sessionId, requestId) {
  if (requestId !== undefined) {
    const entry = pending.get(requestId)
    if (entry === undefined || entry.record.sessionId !== sessionId) {
      throw notFound('pending approval not found', { sessionId, requestId })
    }
    return entry
  }
  const matches = [...pending.values()].filter((entry) => entry.record.sessionId === sessionId)
  if (matches.length === 0) throw notFound('no pending approval for this session', { sessionId })
  if (matches.length > 1) {
    throw badRequest('multiple pending approvals exist; specify requestId', {
      sessionId,
      requestIds: matches.map((entry) => entry.record.requestId),
    })
  }
  return matches[0]
}

function notify(listeners, record) {
  for (const listener of [...listeners]) {
    try {
      listener(record)
    } catch {
      // Listener errors must never prevent approval settlement.
    }
  }
}
