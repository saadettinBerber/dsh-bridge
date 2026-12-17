import { readFileSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { integerOption } from './args.js'
import { createClient, DEFAULT_BASE_URL } from './client.js'
import { planEmptyWorkspaces, planPurge, planWorkspacePurge, purgePlan, requireNoRunningTurns, sessionIdsOf } from './purge.js'
import { describeServer, locateServer, restartServer, startServer, stopServer } from './server.js'
import { printApprovalDecision, printApprovals, printCommands, printJson, printKnowledgeSources, printModels, printOutcome, printPermissions, printPresets, printPrunedWorkspaces, printPurge, printServer, printSessionPermission, printSessions, printStatus, printTranscript, printWorkspaces } from './render.js'

const EXIT_OK = 0
const EXIT_TURN_ABNORMAL = 2
const EXIT_STILL_RUNNING = 3
const EXIT_WAITING_APPROVAL = 4
const DEFAULT_TOTAL_TIMEOUT_S = 1800
const POLL_CHUNK_MS = 240_000
const SECOND_MS = 1000

export async function runCommand({ command, positionals, options }) {
  if (command === 'help' || options.help === true) return usage()
  if (command === 'server') return serverCommand(options)
  const handler = COMMANDS[command]
  if (handler === undefined) throw new Error(`unknown command "${command}"; run dshctl --help`)
  const client = createClient()
  return handler({ client, positionals, options, json: options.json === true })
}

const COMMANDS = {
  help: () => usage(),
  health: async ({ client }) => emit(await client.call('health'), printJson),
  sessions: async ({ client, options, json }) => emit(await client.call('sessions', { includeAll: options.all === true }), pick(json, printSessions)),
  workspaces: async ({ client, json }) => emit(await client.call('workspaces'), pick(json, printWorkspaces)),
  presets: async ({ client, json }) => emit(await client.call('presets'), pick(json, printPresets)),
  models: async ({ client, json }) => emit(await client.call('models'), pick(json, printModels)),
  permissions: async ({ client, json }) => emit(await client.call('permissions'), pick(json, printPermissions)),
  'knowledge-sources': async ({ client, json }) => emit(await client.call('knowledge/sources'), pick(json, printKnowledgeSources)),
  new: createSession,
  send: sendTask,
  wait: waitTask,
  read: readSession,
  permission: sessionPermission,
  approvals: async ({ client, positionals, json }) => emit(await client.call('session/approvals', { sessionId: requireId(positionals) }), pick(json, printApprovals)),
  approve: (args) => decideApprovalCommand({ ...args, decision: 'allowed-once' }),
  reject: (args) => decideApprovalCommand({ ...args, decision: 'rejected' }),
  status: async ({ client, positionals, json }) => emit(await client.call('session/status', { sessionId: requireId(positionals) }), pick(json, printStatus)),
  cancel: async ({ client, positionals }) => emit(await client.call('session/cancel', { sessionId: requireId(positionals) }), printJson),
  commands: async ({ client, positionals, json }) => emit(await client.call('session/commands', { sessionId: requireId(positionals) }), pick(json, printCommands)),
  archive: async ({ client, positionals, options }) => emit(await client.call('session/archive', { sessionId: requireId(positionals), stop: options.stop === true, removeWorkspace: options['remove-workspace'] === true }), printJson),
  unarchive: async ({ client, positionals }) => emit(await client.call('session/unarchive', { sessionId: requireId(positionals) }), printJson),
  'workspace-delete': deleteWorkspace,
  'workspace-purge': purgeWorkspace,
  purge: purgeArchived,
  'workspace-prune': async ({ client, options, json }) => emit(await client.call('workspace/prune', { dryRun: options['dry-run'] === true }), pick(json, printPrunedWorkspaces)),
}

async function createSession({ client, options, json }) {
  const body = {
    cwd: stringOption(options, 'cwd'), workspaceId: stringOption(options, 'workspace'), agentPreset: stringOption(options, 'preset'),
    provider: stringOption(options, 'provider'), model: stringOption(options, 'model'), reasoningEffort: stringOption(options, 'effort'),
    permission: stringOption(options, 'permission'),
  }
  if (body.cwd === undefined && body.workspaceId === undefined) throw new Error('new needs --cwd <dir> or --workspace <id>')
  const created = await client.call('session/create', body)
  return emit(created, pick(json, (value) => console.log(value.sessionId)))
}

async function sendTask({ client, positionals, options, json }) {
  const sessionId = requireId(positionals)
  const text = readText(positionals[1])
  const deadline = Date.now() + integerOption(options, 'timeout', DEFAULT_TOTAL_TIMEOUT_S) * SECOND_MS
  const mode = options.steer === true ? 'steer' : 'queue'
  const permission = stringOption(options, 'permission')
  const first = await client.call('session/send', { sessionId, text, mode, permission, waitMs: chunkUntil(deadline) }, chunkUntil(deadline))
  return settle(client, first, deadline, json)
}

async function sessionPermission({ client, positionals, json }) {
  const sessionId = requireId(positionals)
  const preset = positionals[1]
  if (preset !== undefined && !preset.trim()) throw new Error('permission preset must be a non-empty string')
  const body = preset === undefined ? { sessionId } : { sessionId, permission: preset }
  const result = await client.call('session/permission', body)
  return emit(result, pick(json, printSessionPermission))
}

async function decideApprovalCommand({ client, positionals, options, json, decision }) {
  const sessionId = requireId(positionals)
  const requestId = positionals[1]
  if (requestId !== undefined && !requestId.trim()) throw new Error('requestId must be a non-empty string')
  const result = await client.call('session/approval/decide', {
    sessionId,
    ...(requestId === undefined ? {} : { requestId }),
    decision,
  })
  if (options.wait !== true) return emit(result, pick(json, printApprovalDecision))
  if (!json) printApprovalDecision(result)
  return waitTask({ client, positionals: [sessionId], options, json })
}

async function waitTask({ client, positionals, options, json }) {
  const sessionId = requireId(positionals)
  const deadline = Date.now() + integerOption(options, 'timeout', DEFAULT_TOTAL_TIMEOUT_S) * SECOND_MS
  const body = { sessionId, rpcId: stringOption(options, 'rpc'), messageId: stringOption(options, 'message'), afterSeq: options.after === undefined ? undefined : integerOption(options, 'after') }
  const first = await client.call('session/wait', { ...body, waitMs: chunkUntil(deadline) }, chunkUntil(deadline))
  return settle(client, first, deadline, json)
}

/** Keep polling in server-sized chunks until the turn ends or the caller's total deadline passes. */
async function settle(client, outcome, deadline, json) {
  let current = outcome
  while (isPending(current) && Date.now() < deadline) {
    const waitMs = chunkUntil(deadline)
    const key = current.rpcId ? { rpcId: current.rpcId } : current.messageId ? { messageId: current.messageId } : { afterSeq: current.afterSeq }
    current = { ...(await client.call('session/wait', { sessionId: current.sessionId, ...key, waitMs }, waitMs)), command: current.command }
  }
  emit(current, pick(json, printOutcome))
  return exitCodeOf(current)
}

function isPending(outcome) {
  return outcome.status === 'queued' || outcome.status === 'running'
}

function exitCodeOf(outcome) {
  if (outcome.status === 'waiting_approval') return EXIT_WAITING_APPROVAL
  if (isPending(outcome)) return EXIT_STILL_RUNNING
  if (outcome.command?.kind === 'error') return EXIT_TURN_ABNORMAL
  if (outcome.status === 'done' && outcome.reason?.kind !== 'completed') return EXIT_TURN_ABNORMAL
  return EXIT_OK
}

/** An absolute path on this OS (`/srv/x`, `C:\x`) is a directory; anything else is a workspace id. */
async function deleteWorkspace({ client, positionals }) {
  const target = requireWorkspaceTarget(positionals, 'workspace-delete')
  return emit(await client.call('workspace/delete', isAbsolute(target) ? { path: target } : { workspaceId: target }), printJson)
}

/** Plan from the running bridge, then delete with dsh web stopped and bring it back the way it ran. */
async function purgeArchived({ client, positionals, options, json }) {
  const allArchived = options['all-archived'] === true
  if (!allArchived && positionals.length === 0) throw new Error('purge needs archived session ids or --all-archived')
  const { items } = await client.call('sessions', { includeAll: true })
  const workspaces = await client.call('workspaces')
  const plan = planPurge(items, { ids: positionals, allArchived })
  const removeEmptyWorkspaces = options['keep-workspaces'] !== true
  const workspacesToRemove = removeEmptyWorkspaces ? planEmptyWorkspaces(workspaces, sessionIdsOf(plan)) : []
  return runPurgePlan({
    items,
    plan,
    workspacesToRemove,
    purgeOptions: { removeEmptyWorkspaces },
    confirmed: options.yes === true && plan.length > 0,
    json,
  })
}

/** Plan purging a single workspace and every archived session in it, then execute with dsh web stopped. */
async function purgeWorkspace({ client, positionals, options, json }) {
  const target = requireWorkspaceTarget(positionals, 'workspace-purge')
  const { items } = await client.call('sessions', { includeAll: true })
  const workspaces = await client.call('workspaces')
  const workspacePlan = planWorkspacePurge(items, workspaces, target)
  return runPurgePlan({
    items,
    plan: workspacePlan.sessions,
    workspacesToRemove: [workspacePlan.workspace],
    purgeOptions: { removeEmptyWorkspaces: true, workspaceIds: [workspacePlan.workspace.workspaceId] },
    confirmed: options.yes === true,
    json,
  })
}

async function runPurgePlan({ items, plan, workspacesToRemove, purgeOptions, confirmed, json }) {
  if (!confirmed) return emit({ dryRun: true, plan, workspacesToRemove }, pick(json, printPurge))
  requireNoRunningTurns(items)
  const { result } = await restartServer(await locateServer(), ({ home }) => purgePlan(home, plan, purgeOptions))
  return emit({ dryRun: false, plan, workspacesToRemove, deleted: result.deletedLogs, removedWorkspaceIds: result.removedWorkspaceIds, server: describeServer(await locateServer()) }, pick(json, printPurge))
}

function requireWorkspaceTarget(positionals, command) {
  if (positionals[0] === undefined) throw new Error(`${command} needs a workspace id or its directory path`)
  return positionals[0]
}

async function readSession({ client, positionals, options, json }) {
  const body = { sessionId: requireId(positionals), maxMessages: integerOption(options, 'max', 40), maxChars: integerOption(options, 'chars', 2000), raw: options.raw === true }
  const transcript = await client.call('session/read', body)
  return emit(transcript, pick(json || body.raw, printTranscript))
}

/** Finds dsh web through the bridge's health, so it also answers when dsh web is down. */
async function serverCommand(options) {
  if (options.start === true) return emit(await startServer(), printJson)
  const server = await locateServer()
  if (options.stop === true) return emit(await stopServer(server), printJson)
  return emit(describeServer(server), pick(options.json === true, printServer))
}

function chunkUntil(deadline) {
  return Math.max(SECOND_MS, Math.min(POLL_CHUNK_MS, deadline - Date.now()))
}

function readText(argument) {
  if (argument === undefined) throw new Error('send needs the task text (or "-" to read stdin)')
  return argument === '-' ? readFileSync(0, 'utf8') : argument
}

function requireId(positionals) {
  if (positionals[0] === undefined) throw new Error('a session id is required')
  return positionals[0]
}

function stringOption(options, key) {
  if (options[key] === undefined) return undefined
  if (typeof options[key] !== 'string' || !options[key].trim()) throw new Error(`--${key} needs a value`)
  return options[key]
}

function emit(value, render) {
  render(value)
  return EXIT_OK
}

function pick(json, render) {
  return json ? printJson : render
}

function usage() {
  console.log(`dshctl — drive DeepSeek Harness (dsh web) sessions from the command line

  dshctl server [--stop | --start]       which dsh web serves the bridge (pid, cwd, command); stop it; start it again detached
  dshctl health                          bridge + dsh version check
  dshctl sessions [--all]                list sessions shown in the web UI (--all adds blank, subagent and archived ones)
  dshctl workspaces                      list workspaces
  dshctl workspace-delete <id | path>    unregister a workspace by id or absolute path; its directory and sessions stay
  dshctl workspace-prune [--dry-run]     unregister every workspace with no session at all; directories stay
  dshctl workspace-purge <id | path> [--yes]
                                         permanently delete a workspace and all its archived sessions; directory stays
  dshctl presets                         list agent presets usable with new --preset
  dshctl models                          providers, models, efforts and the default a new session inherits (no keys)
  dshctl permissions                     permission presets usable with new --permission, send --permission and permission
  dshctl knowledge-sources               dsh-rag sources by name and technology; says when dsh-rag is not installed
  dshctl new --cwd <dir> [--preset <id>] create a session (visible in the sidebar), prints its id
              [--provider <id> --model <id>] [--effort <id>] [--permission <preset>]
                                         select this session's model and permission without changing profile defaults
  dshctl send <id> "<task>" [--steer] [--permission <preset>] [--timeout <s>]
                                         send a task and block until the turn ends ("-" reads stdin);
                                         "/name args" runs a host command when the session has one, as the web UI does
  dshctl wait <id> [--rpc <rpcId> | --message <messageId>] [--after <seq>] [--timeout <s>]
                                         resume waiting for a turn that outlived a previous timeout
  dshctl permission <id> [preset]        show or change a session's permission preset
  dshctl approvals <id>                  list pending approval requests for a session
  dshctl approve <id> [requestId] [--wait] [--timeout <s>]
                                         approve a pending tool request (and optionally wait for the turn)
  dshctl reject <id> [requestId] [--wait] [--timeout <s>]
                                         reject a pending tool request (and optionally wait for the turn)
  dshctl commands <id>                   slash commands and user-invocable skills this session offers
  dshctl read <id> [--max <n>] [--chars <n>] [--raw]
                                         print the conversation transcript
  dshctl status <id>                     live / running / idle
  dshctl cancel <id>                     stop the active turn
  dshctl archive <id> [--stop] [--remove-workspace]
                                         archive; optionally stop work and unregister a workspace
                                         only when no other session belongs to it
  dshctl unarchive <id>                  bring an archived session back
  dshctl purge <id...> | --all-archived [--yes] [--keep-workspaces]
                                         permanently delete archived sessions and their subagents; empty
                                         workspaces are unregistered unless --keep-workspaces; without --yes
                                         only shows what would go; with it dsh web restarts once, so it
                                         refuses while any turn runs

  Examples:
    dshctl health                              check first: "ready" must be true
    id=$(dshctl new --cwd "$PWD")              open a session in this folder
    dshctl send "$id" "add tests for parser.js" --timeout 1800
    dshctl send "$id" - < task.md              long task from a file
    dshctl read "$id" --max 20                 what the agent did, tool calls included
    dshctl wait "$id" --rpc <rpcId>            after exit 3; send prints the exact line
    dshctl archive "$id" --stop                done with the session
    PowerShell: $id = dshctl new --cwd $PWD   then pass $id the same way

  Add --json to any command for machine-readable output.
  Exit codes: 0 ok · 1 error · 2 turn ended abnormally or command failed · 3 still running (use wait) · 4 waiting for approval (use approve/reject)
  Env: DSH_BRIDGE_URL (default ${DEFAULT_BASE_URL}), DSH_BRIDGE_TOKEN_FILE, DSH_BRIDGE_TOKEN`)
  return EXIT_OK
}
