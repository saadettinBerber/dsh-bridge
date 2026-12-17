import { randomUUID } from 'node:crypto'
import { BridgeError, fromRemoteError, modelUnavailable, notReady, permissionUnavailable } from './errors.js'

/**
 * The only module that speaks the dsh 0.2 Host API. `ctx.sessionController`,
 * `ctx.workspaceController` and `ctx.commands` are Typert services called in-process: values
 * come back bare, failures are thrown as RemoteError. The next dsh port rewrites this file.
 */
export const SESSION_SERVICES = ['sessionController', 'sessionSkillCatalog', 'workspaceController', 'workspaceRegistry', 'agentPresets', 'agents', 'sessions', 'commands', 'llm']

const HOST_CALL_TIMEOUT_MS = 60_000

export function createDshApi(ctx) {
  return {
    listSessions: () => remote(() => ctx.sessionController.list({}, callSignal())).then((value) => value.items),
    createSession: (request) => remote(() => ctx.sessionController.create(request)),
    selectSessionModel: (sessionId, selection) => selectSessionModel(ctx, sessionId, selection),
    prompt: (request) => sendPrompt(ctx.sessionController, request),
    cancel: (sessionId) => remote(() => ctx.sessionController.cancel({ sessionId })),
    latestHistory: (request) => remote(() => openingSnapshot(ctx.sessionController, request)),
    listWorkspaces: () => ({ items: ctx.workspaceRegistry.list().map(workspaceView), archivedSessionIds: [...ctx.workspaceRegistry.archivedSessionIds] }),
    archivedSessionIds: () => new Set(ctx.workspaceRegistry.archivedSessionIds),
    createWorkspace: (path) => remote(() => ctx.workspaceController.create({ path })),
    deleteWorkspace: (workspaceId) => remote(() => ctx.workspaceController.delete({ workspaceId })),
    archiveSession: (sessionId, stopActivity) => remote(() => ctx.workspaceController.archiveSession({ sessionId, stopActivity })),
    unarchiveSession: (sessionId) => remote(() => ctx.workspaceController.unarchiveSession({ sessionId })),
    presetRoster: () => remote(() => ctx.agentPresets.remoteExportList()),
    liveAgent: (sessionId) => resolveAgent(ctx.sessionController, sessionId),
    findCommand: (agent, name) => ctx.commands.find(agent, name),
    listCommands: (agent) => ctx.commands.list(agent),
    executeCommand: (agent, line, timeoutMs) => remote(() => ctx.commands.execute(agent, line, [], callSignal(timeoutMs))),
    modelCatalog: () => remote(() => requireModelCatalog(ctx.sessionController).modelCatalog()),
    permissionCatalog: () => ctx.get?.('permissionPresets')?.catalog?.(),
    currentSessionPermission: (sessionId) => currentSessionPermission(ctx, sessionId),
    selectSessionPermission: (sessionId, preset, options) => selectSessionPermission(ctx, sessionId, preset, options),
    knowledge: () => ctx.get('knowledge'),
    listSkills: (sessionId) => remote(() => ctx.sessionSkillCatalog.list({ sessionId }, callSignal())).then((value) => value.skills),
  }
}

export function supportsSessionModels(ctx) {
  const controller = ctx.sessionController
  return typeof controller?.agents?.serializeImageAdmission === 'function'
    && typeof controller?.commands?.requireModel === 'function'
    && typeof ctx.llm?.resolveCallConfig === 'function'
}

function requireModelCatalog(controller) {
  if (typeof controller?.modelCatalog !== 'function') throw notReady('the model catalog is unavailable')
  return controller
}

/**
 * The pinned controller exposes these local primitives. Mirror selectModel's
 * admission + normalization + durable model/selection write, deliberately omitting
 * agentDefaultModel.saveSelection. Never call the background-saving Remote and restore
 * the default later: that races the UI and other sessions even under a bridge lock.
 */
async function selectSessionModel(ctx, sessionId, requested) {
  if (!supportsSessionModels(ctx)) throw notReady('session-local model selection is unavailable')
  const controller = ctx.sessionController
  const agent = await resolveAgent(controller, sessionId)
  // dsh 0.2.2 moved the Session selection from controller.agents onto the Agent itself.
  if (typeof agent.model?.current !== 'function' || typeof agent.model?.select !== 'function') {
    throw notReady('session-local model selection is unavailable')
  }
  return controller.agents.serializeImageAdmission(agent, async () => {
    let selection = agent.model.current()
    if (requested !== undefined) {
      try {
        await remote(() => controller.commands.requireModel(requested))
        selection = await ctx.llm.resolveCallConfig(requested)
      } catch (error) {
        throw modelUnavailable(error.message ?? 'requested model is unavailable')
      }
    }
    const selected = {
      provider: selection.provider, model: selection.model,
      ...(selection.reasoningEffort === undefined ? {} : { reasoningEffort: selection.reasoningEffort }),
    }
    // Freeze even the inherited default at creation; the response describes the first turn.
    agent.model.select(selected)
    await ctx.sessions.flush(agent.session)
    return selected
  })
}

async function currentSessionPermission(ctx, sessionId) {
  const svc = ctx.get?.('permissionPresets')
  if (typeof svc?.current !== 'function') return null
  const agent = await resolveAgent(ctx.sessionController, sessionId)
  return svc.current(agent.session)
}

async function selectSessionPermission(ctx, sessionId, preset, { live = false } = {}) {
  const svc = requirePermissionPresets(ctx)
  if (!svc.names.includes(preset)) {
    throw permissionUnavailable(`unknown permission preset "${preset}" (available: ${svc.names.join(', ')})`)
  }
  const agent = await resolveAgent(ctx.sessionController, sessionId)
  if (live) await applyLivePermission(ctx, svc, agent, preset)
  else await svc.set(agent.session, preset)
  await ctx.sessions.flush(agent.session)
  return typeof svc.current === 'function' ? svc.current(agent.session) : preset
}

function requirePermissionPresets(ctx) {
  const svc = ctx.get?.('permissionPresets')
  if (typeof svc?.set !== 'function' || !Array.isArray(svc?.names)) {
    throw notReady('session permission presets are unavailable')
  }
  return svc
}

function applyLivePermission(ctx, svc, agent, preset) {
  const approval = ctx.get?.('approval')
  if (typeof svc.apply === 'function' && typeof approval?.setPolicy === 'function') {
    return svc.apply(agent.session, preset, (policy) => approval.setPolicy(agent, policy))
  }
  return svc.set(agent.session, preset)
}

/** The same resolve-or-resume the web gateway does before a Remote that takes an Agent; failures come back as a value, not thrown. */
async function resolveAgent(controller, sessionId) {
  const resolved = await remote(() => controller.resolveAgent(sessionId))
  if ('error' in resolved) throw fromRemoteError(resolved.error)
  return resolved.agent
}

/** dsh echoes the requestId into `user/message.source.rpcId`; the turn waiter finds the turn by it. */
async function sendPrompt(controller, { sessionId, mode, text }) {
  const requestId = `bridge-${randomUUID()}`
  await remote(() => controller.prompt({ requestId, sessionId, mode, content: [{ type: 'text', text }] }, callSignal()))
  return requestId
}

/**
 * `page()` needs an exact log cursor the caller already holds. The opening frame of
 * `follow()` carries that newest window with `hasMore` and projections, so reading it and
 * closing the stream is the one-call history read; it does not activate the Agent.
 */
async function openingSnapshot(controller, { sessionId, maxMessages }) {
  const abort = new AbortController()
  const request = { address: { kind: 'session', sessionId }, ...(maxMessages === undefined ? {} : { maxMessages }) }
  try {
    for await (const frame of controller.follow(request, abort.signal)) {
      if (frame.type === 'snapshot') return { records: frame.records, hasMore: frame.hasMore, title: frame.projections.values.title ?? null }
    }
    throw new BridgeError('session follow closed before its opening snapshot', { details: { sessionId } })
  } finally {
    abort.abort()
  }
}

async function remote(call) {
  try {
    return await call()
  } catch (error) {
    throw fromRemoteError(error)
  }
}

/** A command handler may itself call the model (`/compact`), so it gets the caller's wait budget when that is longer. */
function callSignal(budgetMs = 0) {
  return AbortSignal.timeout(Math.max(budgetMs, HOST_CALL_TIMEOUT_MS))
}

/** Same projection as workspace-controller's own workspaceView, so /bridge/workspaces matches what the browser sees. */
function workspaceView(workspace) {
  return {
    workspaceId: workspace.id,
    path: workspace.path,
    title: workspace.title,
    sessionIds: [...workspace.sessionIds],
    createdAt: workspace.createdAt,
    updatedAt: workspace.updatedAt,
  }
}
