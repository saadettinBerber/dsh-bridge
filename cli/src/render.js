const SESSION_ID_WIDTH = 44
const DESCRIPTION_WIDTH = 100
const REASON_LABELS = { completed: 'completed', aborted: 'aborted', blocked: 'blocked', error: 'error', 'max-tokens': 'max-tokens', interrupted: 'interrupted' }

export function printJson(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`)
}

export function printSessions({ items }) {
  if (items.length === 0) return console.log('(no sessions)')
  for (const item of items) {
    const state = item.archived ? 'ARCHIVED' : item.running ? 'RUNNING' : 'idle'
    console.log(`${item.sessionId.padEnd(SESSION_ID_WIDTH)} ${state.padEnd(8)} ${item.updatedAt}  ${item.title ?? '(untitled)'}`)
    console.log(`${''.padEnd(SESSION_ID_WIDTH)} cwd=${item.cwd ?? '-'}`)
  }
}

export function printWorkspaces({ items }) {
  if (items.length === 0) return console.log('(no workspaces)')
  for (const workspace of items) console.log(`${workspace.workspaceId}  ${workspace.title}  ${workspace.path}  (${workspace.sessionIds.length} sessions)`)
}

export function printModels({ default: selection, providers }) {
  console.log(selection === null ? 'default: none' : `default: ${selection.provider}/${selection.model}${selection.reasoningEffort === null ? '' : ` (effort ${selection.reasoningEffort})`}`)
  if (providers.length === 0) return console.log('(no providers)')
  for (const provider of providers) printProvider(provider)
}

function printProvider({ id, name, available, models }) {
  console.log(`${id}  ${name}${available ? '' : '  [unavailable]'}`)
  for (const model of models) console.log(`  ${model.id}  ${model.name}${describeEfforts(model)}`)
}

function describeEfforts({ efforts, defaultEffort }) {
  if (efforts.length === 0) return ''
  return `  efforts: ${efforts.map((effort) => effort.id).join(', ')}${defaultEffort === null ? '' : ` (default ${defaultEffort})`}`
}

export function printKnowledgeSources({ installed, sources }) {
  if (!installed) return console.log('dsh-rag is not installed in this profile')
  if (sources.length === 0) return console.log('dsh-rag has no source')
  for (const source of sources) console.log(`${source.name}  ${source.technology}`)
}

export function printPermissions({ available, defaultPreset, options }) {
  if (!available) return console.log('permission presets are unavailable in this dsh profile')
  console.log(`default: ${defaultPreset ?? 'none'}`)
  if (options.length === 0) return console.log('(no permission presets)')
  for (const option of options) {
    console.log(`  ${option.value}  ${option.name}${option.description ? ` — ${option.description}` : ''}`)
  }
}

export function printSessionPermission({ sessionId, available, permission }) {
  if (available === false) return console.log(`${sessionId}: permission presets are unavailable`)
  console.log(`${sessionId}: ${permission}`)
}

export function printApprovals({ items }) {
  if (items.length === 0) return console.log('(no pending approvals)')
  for (const item of items) console.log(formatPendingApproval(item))
}

function formatPendingApproval(item) {
  return `${item.requestId}  ${item.toolName}${item.reason ? ` — ${item.reason}` : ''}`
}

export function printApprovalDecision({ sessionId, requestId, outcome }) {
  console.log(`${sessionId}: ${outcome} (${requestId})`)
}

export function printPurge({ dryRun, plan, workspacesToRemove = [], deleted = [], removedWorkspaceIds, server }) {
  if (plan.length === 0 && workspacesToRemove.length === 0) return console.log('nothing to purge: no matching archived session')
  if (plan.length > 0) printPurgedSessions(dryRun, plan)
  const workspaces = dryRun ? workspacesToRemove : resolveRemovedWorkspaces(workspacesToRemove, removedWorkspaceIds)
  if (workspaces.length > 0) printPurgedWorkspaces(dryRun, workspaces)
  if (dryRun) return console.log('add --yes to delete them; dsh web restarts once to do it')
  console.log(`${deleted.length} log director${deleted.length === 1 ? 'y' : 'ies'} deleted; dsh web is back as pid ${server.pid}`)
}

function printPurgedSessions(dryRun, plan) {
  const subagents = plan.reduce((count, entry) => count + entry.subagents.length, 0)
  console.log(`${dryRun ? 'would purge permanently' : 'purged permanently'}: ${plan.length} archived session${plan.length === 1 ? '' : 's'}, ${subagents} subagent session${subagents === 1 ? '' : 's'}`)
  for (const { root, subagents: children } of plan) console.log(`  ${root.sessionId}  ${root.updatedAt.slice(0, 10)}  ${root.title ?? '(untitled)'}${children.length > 0 ? `  (+${children.length} subagent)` : ''}`)
}

function printPurgedWorkspaces(dryRun, workspaces) {
  console.log(`${dryRun ? 'would unregister' : 'unregistered'} ${workspaces.length} workspace${workspaces.length === 1 ? '' : 's'} (directories on disk are kept):`)
  for (const workspace of workspaces) console.log(`  ${workspace.workspaceId}${workspace.path ? `  ${workspace.path}` : ''}`)
}

function resolveRemovedWorkspaces(workspacesToRemove, removedWorkspaceIds) {
  if (removedWorkspaceIds === undefined) return workspacesToRemove
  return removedWorkspaceIds.map((id) => workspacesToRemove.find((workspace) => workspace.workspaceId === id) ?? { workspaceId: id, path: '' })
}

export function printPrunedWorkspaces({ dryRun, workspaces }) {
  console.log(`${dryRun ? 'would unregister' : 'unregistered'} ${workspaces.length} empty workspace${workspaces.length === 1 ? '' : 's'}${dryRun ? ' (--dry-run)' : ''}; directories are kept`)
  for (const workspace of workspaces) console.log(`  ${workspace.workspaceId}  ${workspace.path}`)
}

/** The shipped presets publish Chinese names; the web UI shows these English labels instead. */
const SHIPPED_PRESET_LABELS = { standard: 'Standard mode', ptc: 'PTC mode', minimal: 'Minimal mode', cordis: 'Creator mode' }

export function printPresets({ presets }) {
  for (const preset of presets) {
    const marks = [preset.isDefault ? 'default' : '', preset.broken ? `BROKEN: ${preset.broken}` : ''].filter(Boolean).join(', ')
    const label = SHIPPED_PRESET_LABELS[preset.id] ?? preset.name ?? ''
    console.log(`${preset.id.padEnd(12)} ${label.padEnd(16)} ${marks === '' ? '' : `[${marks}]  `}${preset.description ?? ''}`)
  }
}

export function printOutcome(outcome) {
  if (outcome.command) printCommandResult(outcome.command)
  if (outcome.status === 'command') return
  if (outcome.status === 'done') return printDone(outcome)
  if (outcome.status === 'waiting_approval') return printWaitingApproval(outcome)
  console.log(`[${outcome.status}] session ${outcome.sessionId}`)
  if (outcome.rpcId) console.log(`resume with: dshctl wait ${outcome.sessionId} --rpc ${outcome.rpcId}`)
  if (outcome.messageId) console.log(`resume with: dshctl wait ${outcome.sessionId} --message ${outcome.messageId}`)
  printIssues(outcome.issues)
}

function printWaitingApproval(outcome) {
  console.log(`[waiting_approval] session ${outcome.sessionId}`)
  for (const item of outcome.pendingApprovals ?? []) {
    console.log(`  ${formatPendingApproval(item)}`)
    console.log(`  approve: dshctl approve ${outcome.sessionId} ${item.requestId}`)
    console.log(`  reject: dshctl reject ${outcome.sessionId} ${item.requestId}`)
  }
  if (outcome.rpcId) console.log(`resume: dshctl wait ${outcome.sessionId} --rpc ${outcome.rpcId}`)
  else if (outcome.messageId) console.log(`resume: dshctl wait ${outcome.sessionId} --message ${outcome.messageId}`)
  else if (outcome.afterSeq !== undefined) console.log(`resume: dshctl wait ${outcome.sessionId} --after ${outcome.afterSeq}`)
  printIssues(outcome.issues)
}

/** A host command's result never enters the conversation; it is printed here or nowhere. */
function printCommandResult(command) {
  console.log(`[/${command.name} ${command.kind}]${command.text ? ` ${command.text}` : ''}`)
}

function printDone(outcome) {
  const reason = REASON_LABELS[outcome.reason?.kind] ?? outcome.reason?.kind ?? 'unknown'
  const tools = Object.entries(outcome.toolCalls ?? {}).map(([name, count]) => `${name}×${count}`).join(', ')
  console.log(outcome.answer === '' ? '(no assistant text in this turn)' : outcome.answer)
  console.log(`\n--- turn ${outcome.turn ?? '?'} ${reason}${tools ? ` | tools: ${tools}` : ''} | seq ${outcome.fromSeq}..${outcome.endSeq} ---`)
  if (outcome.reason?.kind === 'error') console.log(`error: ${JSON.stringify(outcome.reason.error)}`)
  printIssues(outcome.issues)
}

function printIssues(issues) {
  if (!Array.isArray(issues) || issues.length === 0) return
  console.log('[issues]')
  for (const issue of issues) {
    const line = formatIssue(issue)
    if (line !== undefined) console.log(`  - ${line}`)
  }
}

function formatIssue(issue) {
  if (issue.kind === 'tool_error') {
    const tool = issue.toolName ?? 'tool'
    const target = issue.target ? ` (${issue.target})` : ''
    const code = issue.code ?? issue.errorName
    const label = code ? ` [${code}]` : ''
    return `tool_error ${tool}${target}${label}: ${issue.message}`
  }
  if (issue.kind === 'approval') {
    const tool = issue.toolName ?? 'tool'
    const reason = issue.reason ? `: ${issue.reason}` : ''
    return `approval ${tool} -> ${issue.outcome}${reason}`
  }
  return undefined
}

export function printCommands({ commands, skills }) {
  console.log('commands (run by the host, never sent to the model):')
  for (const command of commands) console.log(`  /${command.name}${command.hint ? ` ${command.hint}` : ''}  — ${summary(command.description)}`)
  console.log('skills (sent as prompt text; the host loads the skill):')
  for (const skill of skills) console.log(`  /${skill.name}${skill.userOnly ? ' [user-only]' : ''}  — ${summary(skill.description)}`)
}

/** Skill descriptions run to paragraphs; the full text is in --json. */
function summary(description) {
  const firstLine = description.trim().split('\n')[0]
  return firstLine.length <= DESCRIPTION_WIDTH ? firstLine : `${firstLine.slice(0, DESCRIPTION_WIDTH - 1)}…`
}

export function printTranscript({ items, hasMore, title }) {
  if (title) console.log(`# ${title}\n`)
  if (hasMore) console.log('(older messages omitted; raise --max)\n')
  for (const item of items) console.log(formatItem(item))
}

function formatItem(item) {
  switch (item.role) {
    case 'user': return `\n[user #${item.seq}]\n${item.text}`
    case 'assistant': return `\n[assistant #${item.seq} turn ${item.turn}]\n${item.text}`
    case 'tool_call': return `  → ${item.name}(${item.arguments})`
    case 'tool_result': return formatToolResult(item)
    case 'approval': return formatApproval(item)
    case 'context': return `[context via ${item.via} #${item.seq}] ${item.text}`
    case 'developer': return `[developer via ${item.via} #${item.seq}] ${item.text}`
    case 'turn': return item.phase === 'end' ? `-- turn ${item.turn} ${item.reason?.kind ?? ''} --` : `-- turn ${item.turn} start --`
    default: return ''
  }
}

function formatToolResult(item) {
  const tool = item.toolName ? `${item.toolName} ` : ''
  const failed = item.error !== undefined || item.isError === true
  const code = item.error?.code ? `[${item.error.code}] ` : ''
  const status = failed ? `ERROR ${code}` : ''
  const body = item.text || item.error?.reason || ''
  const detail = item.error?.reason && item.text && item.error.reason !== item.text ? ` (${item.error.reason})` : ''
  return `  ← ${tool}${status}${body}${detail}`
}

function formatApproval(item) {
  if (item.phase === 'asked') {
    const reason = item.reason ? ` — ${item.reason}` : ''
    return `[approval asked #${item.seq}] ${item.requestId} ${item.toolName}${reason}`
  }
  return `[approval decided #${item.seq}] ${item.requestId} -> ${item.outcome}`
}

export function printServer(server) {
  if (!server.running) return console.log(`nothing listens on :${server.port} — start with "dsh web" (foreground) or "dshctl server --start" (detached)`)
  if (server.state !== 'ours') return console.log(server.problem)
  console.log(`dsh web is running: pid ${server.pid}${server.startedAt === undefined ? '' : `, started ${server.startedAt}`}${server.ready ? '' : ' (bridge not ready)'}`)
  if (server.problem !== undefined) return console.log(`  ${server.problem}`)
  console.log(`  ${server.outputIsTerminal ? 'output goes to a terminal' : `no terminal; when dshctl started it, output is in ${server.log}`}`)
  console.log(`  cwd ${server.cwd}  |  ${server.command}`)
  console.log('  stop: dshctl server --stop')
}

export function printStatus(status) {
  const waiting = status.pendingApprovals?.length > 0 ? ` waiting_approval=${status.pendingApprovals.length}` : ''
  console.log(`${status.sessionId}: ${status.live ? (status.running ? 'running' : 'idle') : 'cold'} seq=${status.seq} lastTurn=${status.lastTurn ?? '-'}${waiting}`)
}
