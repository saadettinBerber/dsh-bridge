import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHandlers } from '../src/handlers.js'

const OPTIONS = { maxPollMs: 1000 }
const SESSION_ID = 's-root'

function fakeSession() {
  const events = []
  const session = {
    id: SESSION_ID,
    listeners: new Set(),
    get seq() { return events.length },
    snapshotEvents: (fromSeq = 0) => events.slice(fromSeq),
    append: (type, data) => {
      events.push({ type, seq: events.length, time: 0, data })
      for (const listener of session.listeners) listener(session)
    },
  }
  return session
}

/** Stand-in for the agent loop: the claimed prompt, one answer, the turn end. */
function answerTurn(session, requestId) {
  session.append('user/message', { content: [{ type: 'text', text: 'task' }], source: { kind: 'user', rpcId: requestId } })
  session.append('assistant/message', { turn: 1, message: { content: [{ type: 'text', text: 'done it' }] } })
  session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
}

const SNAPSHOT = {
  type: 'snapshot',
  cursor: 1,
  hasMore: false,
  projections: { asOfSeq: 1, values: { title: 'T' } },
  records: [
    { type: 'event', event: { type: 'user/message', seq: 0, time: 0, data: { content: [{ type: 'text', text: 'hi' }], source: { kind: 'user', rpcId: 'r' } } } },
    { type: 'event', event: { type: 'assistant/message', seq: 1, time: 0, data: { turn: 1, message: { content: [{ type: 'text', text: 'hello' }] } } } },
  ],
}

function fakeFollow(calls) {
  return async function* follow(request) {
    calls.push(['sessionController.follow', request])
    try {
      yield SNAPSHOT
      yield { type: 'event', event: { type: 'turn/start', seq: 2, time: 0, data: { turn: 2 } } }
    } finally {
      calls.push(['follow closed'])
    }
  }
}

/** Stand-in for dsh-commands' executor: lifecycle events around the handler, the way the registry appends them. */
function fakeCommands(calls, session) {
  const definitions = {
    'knowledge-use': { input: { hint: '[tools|context|both|off] <source>...' }, handler: () => ({ kind: 'success', text: 'both: manuals' }) },
    goal: { input: { hint: '<objective>' }, handler: () => { queueMessage(session, 'm-goal'); return { kind: 'success' } } },
    compact: { handler: () => ({ kind: 'success', text: 'compacted' }) },
    quiet: { input: { hint: '[off]' }, handler: () => { injectNotice(session); return { kind: 'success', text: 'Plan mode off.' } } },
    broken: { input: { hint: '<x>' }, handler: () => ({ kind: 'error', text: 'choose before the first message' }) },
  }
  return {
    find: (agent, name) => definitions[name],
    list: () => Object.entries(definitions).map(([name, definition]) => ({ name, description: `${name} command`, ...(definition.input ? { input: definition.input } : {}) })),
    execute: async (agent, line, attachments) => {
      calls.push(['commands.execute', agent.id, line, attachments])
      const name = line.slice(1).split(/\s/)[0]
      const commandId = `cmd-${name}`
      session.append('command/run', { commandId, name, args: line.slice(name.length + 1), source: { kind: 'user' } })
      const result = definitions[name].handler()
      session.append('command/done', { commandId, kind: result.kind, text: result.text })
      return { commandId, result }
    },
  }
}

/** What agent.followup does inside a command handler: one inbox splice that wakes the idle agent, later claimed into a turn that ends. */
function queueMessage(session, id) {
  const message = { id, role: 'user', content: [{ type: 'text', text: 'pursue the goal' }], source: { kind: 'goal' } }
  session.append('agent/inbox/spliced', { target: 'next-turn', start: 0, inserted: [message] })
  session.running = true
  setTimeout(() => {
    session.append('user/message', message)
    session.append('assistant/message', { turn: 1, message: { content: [{ type: 'text', text: 'goal reached' }] } })
    session.running = false
    session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
  }, 5)
}

/** What agent.inject does (`/plan off`): a notice for some later turn; the idle agent stays idle. */
function injectNotice(session) {
  const notice = { id: 'm-notice', role: 'user', content: [{ type: 'text', text: 'back to default mode' }], source: { kind: 'plan-mode', form: 'notice' } }
  session.append('agent/inbox/spliced', { target: 'next-step', start: 0, inserted: [notice] })
}

function fakeSessionController(calls, session) {
  return {
    resolveAgent: async (sessionId) => {
      calls.push(['sessionController.resolveAgent', sessionId])
      return [SESSION_ID, 's-new'].includes(sessionId) ? { agent: { id: SESSION_ID, session, model: { current: () => ({ provider: 'default', model: 'default-model' }), select: () => {} }, get status() { return session.running ? 'running' : 'idle' } } } : { error: Object.assign(new Error('gone'), { isDSHRemoteError: true, code: 'session/not-found', details: {} }) }
    },
    list: async () => ({ items: [
      { sessionId: 's-blank', blank: true, updatedAt: 0, running: false },
      { sessionId: 's-sub', blank: false, origin: 'subagent', updatedAt: 0, running: false },
      { sessionId: SESSION_ID, blank: false, updatedAt: 0, running: false, projections: { values: { title: 'T' } } },
      { sessionId: 's-archived', blank: false, updatedAt: 0, running: false },
    ] }),
    create: async (request) => { calls.push(['sessionController.create', request]); return { sessionId: 's-new', agentPreset: 'standard' } },
    prompt: async (request) => { calls.push(['sessionController.prompt', request]); answerTurn(session, request.requestId); return { accepted: true } },
    cancel: () => { throw Object.assign(new Error('no live agent'), { isDSHRemoteError: true, code: 'session/agent-busy', details: {} }) },
    follow: fakeFollow(calls),
  }
}

function fakeContext(calls, session = fakeSession()) {
  return {
    sessionController: {
      ...fakeSessionController(calls, session),
      agents: {
        serializeImageAdmission: (agent, operation) => operation(),
      },
      commands: { requireModel: async () => {} },
    },
    llm: { resolveCallConfig: async (selection) => selection },
    workspaceController: {
      create: async (request) => { calls.push(['workspaceController.create', request]); return { workspace: { workspaceId: 'ws-1', path: request.path }, created: true } },
      delete: async (request) => { calls.push(['workspaceController.delete', request]); return { deleted: true } },
      archiveSession: async (request) => { calls.push(['workspaceController.archiveSession', request]); return { archivedSessionIds: ['s-archived', request.sessionId] } },
      unarchiveSession: async (request) => { calls.push(['workspaceController.unarchiveSession', request]); return { archivedSessionIds: [] } },
    },
    workspaceRegistry: { list: () => [{ id: 'ws-1', path: '/tmp/proj', title: 'proj', sessionIds: new Set([SESSION_ID]), createdAt: 'c', updatedAt: 'u' }], archivedSessionIds: new Set(['s-archived']) },
    sessionSkillCatalog: { list: async () => ({ skills: [{ name: 'hyperframes', description: 'videos', modelInvocable: true }, { name: 'kitap-cevir', description: 'translate', modelInvocable: false }] }) },
    commands: fakeCommands(calls, session),
    agentPresets: { remoteExportList: async () => ({ presets: [{ id: 'standard', isDefault: true }, { id: 'ptc', isDefault: false }] }) },
    agents: { get: () => undefined },
    sessions: { get: (id) => (id === SESSION_ID ? session : undefined), flush: async () => true },
    on: (name, listener) => { session.listeners.add(listener); return () => session.listeners.delete(listener) },
    effect: (execute) => { const dispose = execute(); return async () => dispose() },
  }
}

test('create with cwd promotes the directory to a workspace and attaches the session by workspaceId', async () => {
  const calls = []
  const result = await createHandlers(fakeContext(calls), OPTIONS)['session/create']({ cwd: '/tmp/proj' })
  assert.deepEqual(calls, [['sessionController.create', { workspaceId: 'ws-1' }], ['sessionController.resolveAgent', 's-new']])
  assert.equal(result.model, 'default-model')
  assert.equal(result.workspaceId, 'ws-1')
  assert.equal(result.sessionId, 's-new')
})

test('sessions hides blank, subagent and archived rows unless includeAll', async () => {
  const handlers = createHandlers(fakeContext([]), OPTIONS)
  const shown = await handlers.sessions({})
  assert.deepEqual(shown.items.map((item) => item.sessionId), [SESSION_ID])
  assert.equal(shown.items[0].title, 'T')
  const all = await handlers.sessions({ includeAll: true })
  assert.equal(all.items.length, 4)
  assert.deepEqual(all.items.filter((item) => item.archived).map((item) => item.sessionId), ['s-archived'])
})

test('presets passes the agentPresets roster through', async () => {
  const roster = await createHandlers(fakeContext([]), OPTIONS).presets({})
  assert.deepEqual(roster.presets.map((preset) => [preset.id, preset.isDefault]), [['standard', true], ['ptc', false]])
})

test('workspaces projects registry entities the way workspace-controller does', async () => {
  const { items } = await createHandlers(fakeContext([]), OPTIONS).workspaces({})
  assert.deepEqual(items, [{ workspaceId: 'ws-1', path: '/tmp/proj', title: 'proj', sessionIds: [SESSION_ID], createdAt: 'c', updatedAt: 'u' }])
})

test('send finds its turn by the requestId dsh echoes as source.rpcId', async () => {
  const calls = []
  const outcome = await createHandlers(fakeContext(calls), OPTIONS)['session/send']({ sessionId: SESSION_ID, text: 'task' })
  const [, prompt] = calls.find(([name]) => name === 'sessionController.prompt')
  assert.deepEqual({ mode: prompt.mode, content: prompt.content }, { mode: 'queue', content: [{ type: 'text', text: 'task' }] })
  assert.equal(outcome.rpcId, prompt.requestId)
  assert.equal(outcome.status, 'done')
  assert.equal(outcome.answer, 'done it')
  assert.equal(outcome.reason.kind, 'completed')
})

test('read takes the opening follow snapshot and closes the stream', async () => {
  const calls = []
  const transcript = await createHandlers(fakeContext(calls), OPTIONS)['session/read']({ sessionId: SESSION_ID, maxMessages: 10 })
  assert.deepEqual(calls, [['sessionController.follow', { address: { kind: 'session', sessionId: SESSION_ID }, maxMessages: 10 }], ['follow closed']])
  assert.deepEqual(transcript.items.map((item) => item.role), ['user', 'assistant'])
  assert.equal(transcript.title, 'T')
})

/** One model step as dsh logs it: the whole message when the step ends, then the tool call it made. */
function thinkingStep(session) {
  session.append('turn/start', { turn: 1 })
  session.append('assistant/message', { turn: 1, step: 1, message: { content: [
    { type: 'reasoning', text: 'translate the units in order' },
    { type: 'tool-call', toolCallId: 'c1', toolName: 'deliver', input: {} },
  ] } })
  session.append('tool/call', { turn: 1, step: 1, callId: 'c1', name: 'deliver', arguments: '{"id":"u1"}' })
}

test('events lists what the agent did after the cursor, its reasoning included', async () => {
  const session = fakeSession()
  thinkingStep(session)
  const live = await createHandlers(fakeContext([], session), OPTIONS)['session/events']({ sessionId: SESSION_ID })
  assert.deepEqual(live.items.map(({ seq, role, text, name }) => ({ seq, role, text, name })), [
    { seq: 0, role: 'turn', text: undefined, name: undefined },
    { seq: 1, role: 'reasoning', text: 'translate the units in order', name: undefined },
    { seq: 2, role: 'tool_call', text: undefined, name: 'deliver' },
  ])
  assert.equal(live.nextSeq, 2)
})

test('events resumes after nextSeq and waits for the next event', async () => {
  const session = fakeSession()
  thinkingStep(session)
  setTimeout(() => session.append('tool/result', { turn: 1, step: 1, message: { content: [{ type: 'text', text: 'received' }] } }), 5)
  const live = await createHandlers(fakeContext([], session), OPTIONS)['session/events']({ sessionId: SESSION_ID, afterSeq: 2, waitMs: 500 })
  assert.deepEqual(live.items.map(({ seq, role, text }) => ({ seq, role, text })), [{ seq: 3, role: 'tool_result', text: 'received' }])
  assert.equal(live.nextSeq, 3)
})

test('events with nothing new returns the same cursor once the wait passes', async () => {
  const session = fakeSession()
  thinkingStep(session)
  const live = await createHandlers(fakeContext([], session), OPTIONS)['session/events']({ sessionId: SESSION_ID, afterSeq: 2, waitMs: 5 })
  assert.deepEqual({ items: live.items, nextSeq: live.nextSeq }, { items: [], nextSeq: 2 })
})

test('a Typert RemoteError keeps its code and maps to an HTTP status', async () => {
  const handlers = createHandlers(fakeContext([]), OPTIONS)
  await assert.rejects(handlers['session/cancel']({ sessionId: SESSION_ID }), { name: 'BridgeError', status: 409, code: 'session-busy' })
})

test('a host command line runs through commands.execute and never reaches the model', async () => {
  const calls = []
  const outcome = await createHandlers(fakeContext(calls), OPTIONS)['session/send']({ sessionId: SESSION_ID, text: '  /knowledge-use both manuals \n' })
  assert.deepEqual(calls.find(([name]) => name === 'commands.execute'), ['commands.execute', SESSION_ID, '/knowledge-use both manuals', []])
  assert.equal(calls.some(([name]) => name === 'sessionController.prompt'), false)
  assert.deepEqual(outcome, { status: 'command', sessionId: SESSION_ID, command: { name: 'knowledge-use', commandId: 'cmd-knowledge-use', kind: 'success', text: 'both: manuals' } })
})

test('a skill, an unknown name, or arguments to an input-less command stay a prompt', async () => {
  for (const text of ['/hyperframes make a video', '/no-such-thing', '/compact now', 'plain /goal in the middle']) {
    const calls = []
    const outcome = await createHandlers(fakeContext(calls), OPTIONS)['session/send']({ sessionId: SESSION_ID, text })
    assert.equal(calls.some(([name]) => name === 'commands.execute'), false, text)
    assert.equal(calls.find(([name]) => name === 'sessionController.prompt')[1].content[0].text, text)
    assert.equal(outcome.status, 'done', text)
  }
})

test('a bare input-less command runs as a command', async () => {
  const calls = []
  const outcome = await createHandlers(fakeContext(calls), OPTIONS)['session/send']({ sessionId: SESSION_ID, text: '/compact' })
  assert.equal(outcome.status, 'command')
  assert.equal(outcome.command.text, 'compacted')
})

test('a command that queues work for the model waits for that message to be claimed and its turn to end', async () => {
  const outcome = await createHandlers(fakeContext([]), OPTIONS)['session/send']({ sessionId: SESSION_ID, text: '/goal ship it' })
  assert.equal(outcome.status, 'done')
  assert.equal(outcome.messageId, 'm-goal')
  assert.equal(outcome.answer, 'goal reached')
  assert.equal(outcome.command.name, 'goal')
})

test('a command that only leaves a notice for a later turn returns at once', async () => {
  const outcome = await createHandlers(fakeContext([]), OPTIONS)['session/send']({ sessionId: SESSION_ID, text: '/quiet off' })
  assert.deepEqual(outcome, { status: 'command', sessionId: SESSION_ID, command: { name: 'quiet', commandId: 'cmd-quiet', kind: 'success', text: 'Plan mode off.' } })
})

test('a command that answers with an error is reported, not waited on', async () => {
  const outcome = await createHandlers(fakeContext([]), OPTIONS)['session/send']({ sessionId: SESSION_ID, text: '/broken x' })
  assert.deepEqual(outcome.command, { name: 'broken', commandId: 'cmd-broken', kind: 'error', text: 'choose before the first message' })
  assert.equal(outcome.status, 'command')
})

test('a slash line to a session that cannot be resolved fails with its remote code', async () => {
  await assert.rejects(createHandlers(fakeContext([]), OPTIONS)['session/send']({ sessionId: 's-missing', text: '/goal x' }), { status: 404, code: 'session-not-found' })
})

test('wait resumes a command-queued message by its id', async () => {
  const session = fakeSession()
  const handlers = createHandlers(fakeContext([], session), OPTIONS)
  queueMessage(session, 'm-later')
  const outcome = await handlers['session/wait']({ sessionId: SESSION_ID, messageId: 'm-later' })
  assert.equal(outcome.status, 'done')
  assert.equal(outcome.answer, 'goal reached')
})

test('commands lists host commands with their hint and user-invocable skills', async () => {
  const listed = await createHandlers(fakeContext([]), OPTIONS)['session/commands']({ sessionId: SESSION_ID })
  assert.deepEqual(listed.commands.find((command) => command.name === 'knowledge-use'), { name: 'knowledge-use', description: 'knowledge-use command', hint: '[tools|context|both|off] <source>...' })
  assert.equal(listed.commands.find((command) => command.name === 'compact').hint, null)
  assert.deepEqual(listed.skills.map((skill) => [skill.name, skill.userOnly]), [['hyperframes', false], ['kitap-cevir', true]])
})

test('archive goes through the workspace registry and passes stop as stopActivity', async () => {
  const calls = []
  const handlers = createHandlers(fakeContext(calls), OPTIONS)
  await handlers['session/archive']({ sessionId: SESSION_ID })
  await handlers['session/archive']({ sessionId: SESSION_ID, stop: true })
  await handlers['session/unarchive']({ sessionId: SESSION_ID })
  assert.deepEqual(calls, [
    ['workspaceController.archiveSession', { sessionId: SESSION_ID, stopActivity: false }],
    ['workspaceController.archiveSession', { sessionId: SESSION_ID, stopActivity: true }],
    ['workspaceController.unarchiveSession', { sessionId: SESSION_ID }],
  ])
})

test('workspace delete takes an id or a registered path', async () => {
  const calls = []
  const handlers = createHandlers(fakeContext(calls), OPTIONS)
  await handlers['workspace/delete']({ workspaceId: 'ws-1' })
  await handlers['workspace/delete']({ path: '/tmp/proj' })
  assert.deepEqual(calls, [['workspaceController.delete', { workspaceId: 'ws-1' }], ['workspaceController.delete', { workspaceId: 'ws-1' }]])
  await assert.rejects(handlers['workspace/delete']({ path: '/tmp/elsewhere' }), { status: 404 })
  await assert.rejects(handlers['workspace/delete']({}), { status: 400 })
})

test('workspace prune unregisters only workspaces without sessions and skips one that gained a session meanwhile', async () => {
  const calls = []
  const ctx = fakeContext(calls)
  const registry = [
    { id: 'ws-used', path: '/tmp/used', title: 'used', sessionIds: new Set([SESSION_ID]), createdAt: 'c', updatedAt: 'u' },
    { id: 'ws-empty', path: '/tmp/empty', title: 'empty', sessionIds: new Set(), createdAt: 'c', updatedAt: 'u' },
    { id: 'ws-filling', path: '/tmp/filling', title: 'filling', sessionIds: new Set(), createdAt: 'c', updatedAt: 'u' },
  ]
  ctx.workspaceRegistry = { list: () => registry, archivedSessionIds: new Set() }
  ctx.workspaceController.delete = async (request) => {
    calls.push(['workspaceController.delete', request])
    registry.find((workspace) => workspace.id === 'ws-filling').sessionIds.add('s-new')
    return { deleted: true }
  }
  const handlers = createHandlers(ctx, OPTIONS)
  const preview = await handlers['workspace/prune']({ dryRun: true })
  assert.deepEqual(preview.workspaces.map((workspace) => workspace.workspaceId), ['ws-empty', 'ws-filling'])
  assert.equal(calls.length, 0)
  const pruned = await handlers['workspace/prune']({})
  assert.deepEqual(pruned, { dryRun: false, workspaces: [preview.workspaces[0]] })
  assert.deepEqual(calls, [['workspaceController.delete', { workspaceId: 'ws-empty' }]])
})
