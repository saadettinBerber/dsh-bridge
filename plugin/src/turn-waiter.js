import { notFound } from './errors.js'
import { summarizeTurn, summarizeTurnIssues } from './transcript.js'

/**
 * Resolve the outcome of one user message: first it must be claimed into a
 * turn (queued messages wait behind the running turn), then that turn must
 * end. A bridge prompt is found by the rpcId dsh echoes into its source; a
 * message a slash command queued has no rpcId and is found by its message id.
 * Every phase is re-probed from the live session log, so a caller that timed
 * out can resume the wait with the same key.
 */
export async function awaitPromptOutcome(ctx, { sessionId, rpcId, messageId, timeoutMs, approvals }) {
  const deadline = Date.now() + timeoutMs
  const key = { rpcId, messageId }
  const claimed = await waitUntil(ctx, sessionId, deadline, (session) => userMessageSeq(session, key))
  if (claimed === undefined) return { status: 'queued', sessionId, ...key }
  return awaitTurnEndAfter(ctx, { sessionId, ...key, afterSeq: claimed, deadline, approvals })
}

export async function awaitTurnEndAfter(ctx, { sessionId, rpcId, messageId, afterSeq, deadline, approvals }) {
  const result = await waitUntil(ctx, sessionId, deadline, (session) => probeTurnOrApproval(session, sessionId, afterSeq, approvals), approvals)
  const session = ctx.sessions.get(sessionId)
  const base = { sessionId, rpcId, messageId, afterSeq }
  if (result?.type === 'approval') return pendingOutcome('waiting_approval', session, base, { pendingApprovals: result.pendingApprovals })
  if (result === undefined) return pendingOutcome('running', session, base)
  if (session === undefined) throw notFound('session left the live store before its turn could be read', { sessionId })
  await ctx.sessions.flush(session)
  return { status: 'done', sessionId, rpcId, messageId, ...summarizeTurn(session.snapshotEvents(), afterSeq, result.seq) }
}

function pendingOutcome(status, session, base, extra = {}) {
  const issues = session ? summarizeTurnIssues(session.snapshotEvents(), base.afterSeq) : []
  return { status, ...base, ...extra, ...(issues.length === 0 ? {} : { issues }) }
}

function probeTurnOrApproval(session, sessionId, afterSeq, approvals) {
  const ended = turnEndAfter(session, afterSeq)
  if (ended !== undefined) return { type: 'done', seq: ended }
  const pendingApprovals = approvals?.list(sessionId) ?? []
  if (pendingApprovals.length > 0) return { type: 'approval', pendingApprovals }
  return undefined
}

/** The log after `afterSeq`, waiting until something is appended or the deadline passes (then nothing). */
export async function awaitEventsAfter(ctx, { sessionId, afterSeq, deadline }) {
  const events = await waitUntil(ctx, sessionId, deadline, (session) => {
    const fresh = eventsAfter(session, afterSeq)
    return fresh.length === 0 ? undefined : fresh
  })
  return events ?? []
}

export function liveStatus(ctx, sessionId, approvals) {
  const agent = ctx.agents.get(sessionId)
  const session = ctx.sessions.get(sessionId)
  return {
    sessionId,
    live: agent !== undefined,
    running: agent?.status === 'running',
    seq: session?.seq ?? -1,
    lastTurn: session === undefined ? undefined : lastTurnStart(session)?.data?.turn,
    pendingApprovals: approvals ? approvals.list(sessionId) : [],
  }
}

export function openTurnStartSeq(ctx, sessionId) {
  const session = ctx.sessions.get(sessionId)
  return session === undefined ? undefined : lastTurnStart(session)?.seq
}

/** Log index equals seq (dense, zero-based), so a suffix read starts right after afterSeq. */
function eventsAfter(session, afterSeq) {
  return session.snapshotEvents(Math.max(0, afterSeq + 1))
}

function userMessageSeq(session, { rpcId, messageId }) {
  const matches = rpcId === undefined ? (data) => data?.id === messageId : (data) => data?.source?.rpcId === rpcId
  const hit = session.snapshotEvents().find((event) => event.type === 'user/message' && matches(event.data))
  return hit?.seq
}

function turnEndAfter(session, afterSeq) {
  const hit = eventsAfter(session, afterSeq).find((event) => event.type === 'turn/end')
  return hit?.seq
}

function lastTurnStart(session) {
  return session.snapshotEvents().findLast((event) => event.type === 'turn/start')
}

/** Probe now, then on every event of this session (or approval change), until the probe yields a value or the deadline passes. */
function waitUntil(ctx, sessionId, deadline, probe, approvals) {
  const probeNow = () => {
    const session = ctx.sessions.get(sessionId)
    return session === undefined ? undefined : probe(session)
  }
  const immediate = probeNow()
  if (immediate !== undefined) return Promise.resolve(immediate)
  return new Promise((resolve) => subscribeUntil(ctx, sessionId, deadline, probeNow, resolve, approvals))
}

/** `global` because session events are emitted from Agent scopes; dsh's own follow() listens the same way. */
function subscribeUntil(ctx, sessionId, deadline, probeNow, resolve, approvals) {
  let settled = false
  let release
  let unsubscribe
  let unsubscribeApprovals
  let timer
  const finish = (value) => {
    if (settled) return
    settled = true
    unsubscribe?.()
    unsubscribeApprovals?.()
    clearTimeout(timer)
    void release?.()
    resolve(value)
  }
  const checkProbe = () => {
    try {
      const value = probeNow()
      if (value !== undefined) finish(value)
    } catch (error) {
      console.warn('[dsh-bridge] turn-waiter probe failed; giving up this wait:', error)
      finish(undefined)
    }
  }
  // Ends the wait when the plugin unloads, so a pending timer never holds a stopping dsh web open.
  release = ctx.effect(() => () => finish(undefined), 'dsh-bridge: pending wait')
  if (settled) return
  unsubscribe = ctx.on('session/event', (session) => {
    if (session.id === sessionId) checkProbe()
  }, { global: true })
  if (settled) return void unsubscribe?.()
  unsubscribeApprovals = approvals?.onChange((record) => {
    if (record.sessionId === sessionId) checkProbe()
  })
  if (settled) return void unsubscribeApprovals?.()
  if (!settled) timer = setTimeout(() => finish(undefined), Math.max(0, deadline - Date.now()))
}
