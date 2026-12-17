import { setTimeout as delay } from 'node:timers/promises'

const PERMISSION_OPTIONS = [
  { value: 'default', name: 'Default', description: 'Ask before running tools', internalSecret: 'host-only' },
  { value: 'auto-edit', name: 'Auto Edit', description: 'Allow workspace edits' },
  { value: 'full-access', name: 'Full Access' },
]

export function runtime({ withPermissions = false } = {}) {
  const sessions = new Map()
  const agents = new Map()
  const workspaces = []
  const archived = new Set()
  const listenersByEvent = new Map()
  const disposers = new Set()
  const defaultSelection = { provider: 'original', model: 'default-model' }
  const state = {
    sessions, workspaces, archived, defaultSelection,
    saves: 0, workspaceCreates: 0, promptDelay: 5, failure: undefined, flushes: 0, assistantMessages: undefined,
    permissionCalls: [], approvalPolicies: [], browserApproval: undefined,
  }
  const optionalServices = new Map()
  if (withPermissions) {
    optionalServices.set('permissionPresets', {
      names: PERMISSION_OPTIONS.map((option) => option.value),
      catalog: () => ({ defaultPreset: 'default', options: PERMISSION_OPTIONS }),
      current: (session) => session.permissionPreset ?? 'default',
      set: (session, preset) => {
        session.permissionPreset = preset
        state.permissionCalls.push({ method: 'set', sessionId: session.id, preset })
      },
      apply: (session, preset, setApproval) => {
        session.permissionPreset = preset
        state.permissionCalls.push({ method: 'apply', sessionId: session.id, preset })
        return setApproval({ preset })
      },
    })
    optionalServices.set('approval', {
      setPolicy: (agent, policy) => {
        agent.approvalPolicy = policy
        state.approvalPolicies.push({ sessionId: agent.id, policy })
      },
    })
  }
  const remote = (code) => Object.assign(new Error(code), { code, isDSHRemoteError: true })
  const ctx = {
    sessionController: {
      create: async ({ workspaceId, agentPreset = 'standard' }) => {
        await delay(2)
        const id = `session-${sessions.size}`
        const events = []
        const session = {
          id, get seq() { return events.length - 1 }, snapshotEvents: (from = 0) => events.slice(from),
          append(type, data) {
            events.push({ seq: events.length, time: 0, type, data })
            for (const listener of [...(listenersByEvent.get('session/event') ?? [])]) listener(session)
          },
        }
        sessions.set(id, session)
        const agent = { id, session, status: 'idle', selection: { current: { ...defaultSelection } } }
        agent.model = {
          current: () => ({ ...agent.selection.current }),
          select: (selection) => { agent.selection.current = selection; session.append('model/selection', selection) },
        }
        agents.set(id, agent)
        workspaces.find((ws) => ws.id === workspaceId)?.sessionIds.add(id)
        return { sessionId: id, agentPreset }
      },
      resolveAgent: async (id) => agents.has(id) ? { agent: agents.get(id) } : { error: remote('session/not-found') },
      list: async () => ({ items: [...sessions.keys()].map((sessionId) => ({ sessionId, updatedAt: 0, blank: false, running: agents.get(sessionId).status === 'running' })) }),
      agents: {
        serializeImageAdmission: (agent, operation) => operation(),
      },
      commands: { requireModel: async ({ model }) => { if (model === 'missing') throw remote('session/model-unavailable') } },
      // Calling this Remote would reproduce the bug: a background global default save.
      selectModel: async (request) => { state.saves++; Object.assign(defaultSelection, request); throw new Error('must not save the global default') },
      prompt: async ({ sessionId, requestId }) => {
        const agent = agents.get(sessionId)
        agent.status = 'running'
        agent.session.append('turn/start', { turn: 1 })
        agent.session.append('user/message', { source: { rpcId: requestId }, content: [] })
        if (state.promptDelay !== null) agent.timer = setTimeout(() => finish(agent, state.failure ? { kind: 'error', error: state.failure } : { kind: 'completed' }), state.promptDelay)
        return { accepted: true }
      },
      cancel: async ({ sessionId }) => { const agent = agents.get(sessionId); clearTimeout(agent.timer); finish(agent, { kind: 'aborted', reason: { kind: 'user' } }); return { accepted: true } },
    },
    llm: { resolveCallConfig: async (selection) => ({ ...selection }) },
    agentDefaultModel: { saveSelection: async () => { state.saves++ } },
    workspaceRegistry: { list: () => workspaces, archivedSessionIds: archived },
    workspaceController: {
      create: async ({ path }) => {
        await delay(2)
        state.workspaceCreates++
        const workspace = { id: `ws-${state.workspaceCreates}`, path, sessionIds: new Set() }
        workspaces.push(workspace)
        return { created: true, workspace: { workspaceId: workspace.id, path } }
      },
      delete: async ({ workspaceId }) => { const index = workspaces.findIndex((ws) => ws.id === workspaceId); if (index !== -1) workspaces.splice(index, 1); return { deleted: true } },
      archiveSession: async ({ sessionId, stopActivity }) => {
        const agent = agents.get(sessionId)
        if (agent?.status === 'running') {
          if (!stopActivity) throw remote('workspace/session-active')
          await ctx.sessionController.cancel({ sessionId })
        }
        archived.add(sessionId)
        return { archivedSessionIds: [...archived] }
      },
      unarchiveSession: async ({ sessionId }) => { archived.delete(sessionId); return { archivedSessionIds: [...archived] } },
    },
    agents: { get: (id) => agents.get(id) },
    sessions: { get: (id) => sessions.get(id), flush: async () => { state.flushes++ } },
    commands: { find: () => undefined },
    get: (name) => optionalServices.get(name),
    on: (name, listener, options) => {
      if (!listenersByEvent.has(name)) listenersByEvent.set(name, [])
      const list = listenersByEvent.get(name)
      if (options?.prepend === true) list.unshift(listener)
      else list.push(listener)
      return () => {
        const index = list.indexOf(listener)
        if (index !== -1) list.splice(index, 1)
      }
    },
    effect: (execute) => {
      const dispose = execute()
      disposers.add(dispose)
      return async () => { if (disposers.delete(dispose)) dispose() }
    },
  }
  function requestApproval(sessionId, req = {}) {
    const agent = agents.get(sessionId)
    if (!agent) throw new Error(`unknown session ${sessionId}`)
    const fullReq = { toolName: 'bash', ...req, agent }
    const chain = [...(listenersByEvent.get('approval/request') ?? [])]
    const dispatch = (index) => {
      if (index >= chain.length) {
        return state.browserApproval ? Promise.resolve(state.browserApproval(fullReq)) : Promise.resolve('unavailable')
      }
      const listener = chain[index]
      return Promise.resolve(listener(fullReq, () => dispatch(index + 1)))
    }
    return dispatch(0)
  }
  function finishTurn(sessionId, reason = { kind: 'completed' }) {
    const agent = agents.get(sessionId)
    if (!agent) throw new Error(`unknown session ${sessionId}`)
    clearTimeout(agent.timer)
    finish(agent, reason)
  }
  function finish(agent, reason) {
    const messages = state.assistantMessages ?? [{ text: agent.selection.current.model }]
    messages.forEach((item, index) => {
      const stream = item.finishReason === undefined ? [] : [{ type: 'chunk', time: 0, chunk: { type: 'finish', reason: { kind: item.finishReason } } }]
      agent.session.append('assistant/message', {
        turn: item.turn ?? 1,
        step: index + 1,
        message: { content: [{ type: 'text', text: item.text ?? '' }] },
        ...(item.usage === undefined ? {} : { usage: item.usage }),
        stream,
      })
    })
    agent.status = 'idle'
    agent.session.append('turn/end', { turn: 1, reason })
  }
  return {
    ctx,
    state,
    requestApproval,
    finishTurn,
    unload: () => { for (const dispose of [...disposers]) { disposers.delete(dispose); dispose() } },
    liveEffects: () => disposers.size,
  }
}
