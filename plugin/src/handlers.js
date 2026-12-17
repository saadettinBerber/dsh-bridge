import { realpath } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createApprovalBroker } from './approval-broker.js'
import { badRequest, BridgeError, notFound, sessionBusy } from './errors.js'
import { createDshApi } from './dsh-api.js'
import { describeKnowledgeSources } from './knowledge-sources.js'
import { describeModels } from './model-catalog.js'
import { describePermissions } from './permission-catalog.js'
import { listCommands, runIfCommand } from './slash-command.js'
import { toLiveItems, toTranscript } from './transcript.js'
import { awaitEventsAfter, awaitPromptOutcome, awaitTurnEndAfter, liveStatus, openTurnStartSeq } from './turn-waiter.js'
import { validateBody, validateCreation } from './validation.js'

const DEFAULT_WAIT_MS = 60_000

/** Session routes only; `health` belongs to the route so it answers before these are attached. */
export function createHandlers(ctx, options) {
  const api = createDshApi(ctx)
  const approvals = createApprovalBroker(ctx)
  const pollMs = (requested) => Math.min(requested ?? DEFAULT_WAIT_MS, options.maxPollMs)
  const metadata = serialQueue()
  const writers = new Set()
  const handlers = {
    sessions: (body) => listSessions(api, body),
    workspaces: () => api.listWorkspaces(),
    'workspace/create': (body) => metadata(() => createWorkspace(api, requirePath(body))),
    'workspace/delete': (body) => metadata(() => deleteWorkspace(api, body)),
    'workspace/prune': (body) => metadata(() => pruneEmptyWorkspaces(api, body)),
    presets: () => api.presetRoster(),
    models: () => describeModels(api),
    permissions: () => describePermissions(api),
    'knowledge/sources': () => describeKnowledgeSources(api),
    'session/create': (body) => metadata(() => createSession(api, body)),
    'session/permission': (body) => metadata(() => handleSessionPermission(api, body)),
    'session/send': async (body) => {
      const id = requireSessionId(body)
      if (writers.has(id) || (body.mode !== 'steer' && liveStatus(ctx, id, approvals).running)) throw sessionBusy()
      writers.add(id)
      try { return await sendPrompt(ctx, api, body, pollMs(body.waitMs), approvals, metadata) } finally { writers.delete(id) }
    },
    'session/wait': (body) => waitPrompt(ctx, body, pollMs(body.waitMs), approvals),
    'session/read': (body) => readSession(api, body),
    'session/events': (body) => readEvents(ctx, body, Math.min(body.waitMs ?? 0, options.maxPollMs)),
    'session/status': (body) => liveStatus(ctx, requireSessionId(body), approvals),
    'session/approvals': (body) => {
      const sessionId = requireSessionId(body)
      return { sessionId, items: approvals.list(sessionId) }
    },
    'session/approval/decide': (body) => decideApproval(approvals, body),
    'session/cancel': (body) => api.cancel(requireSessionId(body)),
    'session/commands': (body) => listCommands(api, requireSessionId(body)),
    'session/archive': (body) => metadata(() => archiveSession(api, body)),
    'session/unarchive': (body) => metadata(() => api.unarchiveSession(requireSessionId(body))),
  }
  return Object.fromEntries(Object.entries(handlers).map(([name, handler]) => [name, async (body) => {
    validateBody(body)
    if (name.startsWith('session/') && name !== 'session/create') {
      const id = requireSessionId(body)
      if (ctx.sessions.get(id) === undefined && !(await api.listSessions()).some((session) => session.sessionId === id)) {
        throw new BridgeError('session not found', { status: 404, code: 'session-not-found' })
      }
    }
    return handler(body)
  }]))
}

function serialQueue() {
  let pending = Promise.resolve()
  return (operation) => {
    const result = pending.then(operation)
    pending = result.catch(() => {})
    return result
  }
}

async function listSessions(api, body) {
  const items = await api.listSessions()
  const archived = api.archivedSessionIds()
  const rows = items.map((item) => sessionRow(item, archived.has(item.sessionId)))
  return { items: rows.filter((row) => body.includeAll === true || isTopLevelConversation(row)) }
}

/** The sidebar hides blank and archived sessions and nests subagent runs under their parent; mirror that by default. */
function isTopLevelConversation(row) {
  return !row.blank && !row.archived && row.origin !== 'subagent'
}

function sessionRow(item, archived) {
  return {
    sessionId: item.sessionId,
    title: item.projections?.values?.title ?? null,
    cwd: item.cwd ?? null,
    updatedAt: new Date(item.updatedAt).toISOString(),
    running: item.running,
    blank: item.blank,
    archived,
    parentSessionId: item.parentSessionId ?? null,
    origin: item.origin ?? 'root',
  }
}

async function createSession(api, body) {
  validateCreation(body)
  const workspace = body.cwd === undefined ? undefined : await createWorkspace(api, body.cwd)
  const workspaceId = body.workspaceId ?? workspace?.workspace.workspaceId
  const request = { ...(workspaceId === undefined ? {} : { workspaceId }), ...(body.agentPreset === undefined ? {} : { agentPreset: body.agentPreset }) }
  let created
  try {
    created = await api.createSession(request)
    const requested = body.model === undefined ? undefined : {
      provider: body.provider, model: body.model,
      ...(body.reasoningEffort === undefined ? {} : { reasoningEffort: body.reasoningEffort }),
    }
    const selected = await api.selectSessionModel(created.sessionId, requested)
    if (body.permission !== undefined) await api.selectSessionPermission(created.sessionId, body.permission, { live: false })
    const permission = await api.currentSessionPermission(created.sessionId)
    return {
      ...created, agentPreset: created.agentPreset ?? null, workspaceId: workspaceId ?? null,
      ...selected, ...(permission === null ? {} : { permission }),
    }
  } catch (error) {
    // DSH has no hard delete; failed creations become archived, never active or selectable.
    const sessionId = created?.sessionId ?? error.details?.sessionId
    if (sessionId !== undefined) await api.archiveSession(sessionId, true)
    if (workspace?.created) await removeWorkspaceIfUnused(api, workspaceId, sessionId)
    throw error
  }
}

/** session.create attaches to a workspace only by workspaceId; a bare cwd would land under "Ungrouped". */
async function createWorkspace(api, cwd) {
  const path = await canonicalPath(cwd)
  const workspace = await workspaceAtPath(api, path)
  if (workspace) return { workspace, created: false }
  return api.createWorkspace(path)
}

async function workspaceAtPath(api, path) {
  for (const workspace of api.listWorkspaces().items) {
    if (await canonicalPath(workspace.path) === path) return workspace
  }
}

async function canonicalPath(path) {
  return realpath(resolve(path)).catch(() => resolve(path))
}

async function archiveSession(api, body) {
  const sessionId = requireSessionId(body)
  const result = await api.archiveSession(sessionId, body.stop === true)
  if (body.removeWorkspace !== true) return result
  const removedWorkspaceIds = []
  for (const workspace of api.listWorkspaces().items.filter((item) => item.sessionIds.includes(sessionId))) {
    if (await removeWorkspaceIfUnused(api, workspace.workspaceId, sessionId)) removedWorkspaceIds.push(workspace.workspaceId)
  }
  return { ...result, removedWorkspaceIds }
}

async function removeWorkspaceIfUnused(api, workspaceId, sessionId) {
  const workspace = api.listWorkspaces().items.find((item) => item.workspaceId === workspaceId)
  // Other archived sessions also retain their workspace association.
  if (!workspace || workspace.sessionIds.some((id) => id !== sessionId)) return false
  await api.deleteWorkspace(workspaceId)
  return true
}

async function handleSessionPermission(api, body) {
  const sessionId = requireSessionId(body)
  if (body.permission === undefined) {
    const permission = await api.currentSessionPermission(sessionId)
    return { sessionId, ...describePermissions(api), permission }
  }
  const permission = await api.selectSessionPermission(sessionId, body.permission, { live: true })
  return { sessionId, permission }
}

/** A line the web composer would run as a host command runs as one here too; everything else, skills included, is a prompt. */
async function sendPrompt(ctx, api, body, waitMs, approvals, metadata) {
  const sessionId = requireSessionId(body)
  if (typeof body.text !== 'string' || body.text.trim() === '') throw badRequest('text is required')
  if (body.permission !== undefined) {
    await metadata(() => api.selectSessionPermission(sessionId, body.permission, { live: true }))
  }
  const command = await runIfCommand(ctx, api, { sessionId, text: body.text, timeoutMs: waitMs, approvals })
  if (command !== undefined) return command
  const mode = body.mode === 'steer' ? 'steer' : 'queue'
  const rpcId = await api.prompt({ sessionId, mode, text: body.text })
  return awaitPromptOutcome(ctx, { sessionId, rpcId, timeoutMs: waitMs, approvals })
}

function waitPrompt(ctx, body, waitMs, approvals) {
  const sessionId = requireSessionId(body)
  if (['rpcId', 'messageId', 'afterSeq'].filter((key) => body[key] !== undefined).length > 1) throw badRequest('use only one of rpcId, messageId or afterSeq')
  const deadline = Date.now() + waitMs
  if (typeof body.rpcId === 'string') return awaitPromptOutcome(ctx, { sessionId, rpcId: body.rpcId, timeoutMs: waitMs, approvals })
  if (typeof body.messageId === 'string') return awaitPromptOutcome(ctx, { sessionId, messageId: body.messageId, timeoutMs: waitMs, approvals })
  if (Number.isInteger(body.afterSeq)) return awaitTurnEndAfter(ctx, { sessionId, afterSeq: body.afterSeq, deadline, approvals })
  return waitCurrentTurn(ctx, sessionId, deadline, approvals)
}

function waitCurrentTurn(ctx, sessionId, deadline, approvals) {
  const status = liveStatus(ctx, sessionId, approvals)
  if (!status.running) return { status: 'idle', ...status }
  return awaitTurnEndAfter(ctx, { sessionId, afterSeq: openTurnStartSeq(ctx, sessionId) ?? status.seq, deadline, approvals })
}

function decideApproval(approvals, body) {
  const sessionId = requireSessionId(body)
  if (typeof body.decision !== 'string') throw badRequest('decision is required')
  return approvals.decide({ sessionId, requestId: body.requestId, decision: body.decision })
}

async function readSession(api, body) {
  const sessionId = requireSessionId(body)
  const history = await api.latestHistory({ sessionId, maxMessages: Number.isInteger(body.maxMessages) ? body.maxMessages : undefined })
  if (body.raw === true) return { sessionId, events: history.records.map((record) => record.event), hasMore: history.hasMore }
  return { sessionId, items: toTranscript(history.records, body.maxChars), hasMore: history.hasMore, title: history.title }
}

/** Cursor read of the live log: the caller passes the returned nextSeq back as afterSeq; with nothing new, waits up to waitMs (default none). */
async function readEvents(ctx, body, waitMs) {
  const sessionId = requireSessionId(body)
  const afterSeq = body.afterSeq ?? -1
  const events = await awaitEventsAfter(ctx, { sessionId, afterSeq, deadline: Date.now() + waitMs })
  return { sessionId, items: toLiveItems(events, body.maxChars), nextSeq: events.at(-1)?.seq ?? afterSeq, running: liveStatus(ctx, sessionId).running }
}

/** Removes the registration only, as the web UI does: the directory and its sessions stay. A path is matched against registered workspaces. */
async function deleteWorkspace(api, body) {
  if (typeof body.workspaceId === 'string' && body.workspaceId !== '') return api.deleteWorkspace(body.workspaceId)
  const path = requirePath(body)
  const canonical = await canonicalPath(path)
  const workspace = await workspaceAtPath(api, canonical)
  if (workspace === undefined) throw notFound(`no workspace is registered at ${path}`, { path })
  return api.deleteWorkspace(workspace.workspaceId)
}

/**
 * Unregisters every workspace that holds no session at all (blank, archived and subagent sessions
 * count), re-checking each one right before its delete; the directories stay.
 */
async function pruneEmptyWorkspaces(api, body) {
  const empty = api.listWorkspaces().items.filter(isEmptyWorkspace)
  if (body.dryRun === true) return { dryRun: true, workspaces: empty }
  const deleted = []
  for (const workspace of empty) {
    const current = api.listWorkspaces().items.find((item) => item.workspaceId === workspace.workspaceId)
    if (current === undefined || !isEmptyWorkspace(current)) continue
    await api.deleteWorkspace(workspace.workspaceId)
    deleted.push(workspace)
  }
  return { dryRun: false, workspaces: deleted }
}

function isEmptyWorkspace(workspace) {
  return workspace.sessionIds.length === 0
}

function requirePath(body) {
  if (typeof body.path !== 'string' || body.path === '') throw badRequest('path is required')
  return body.path
}

function requireSessionId(body) {
  if (typeof body.sessionId !== 'string' || body.sessionId === '') throw badRequest('sessionId is required')
  return body.sessionId
}
