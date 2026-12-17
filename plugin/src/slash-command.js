import { awaitPromptOutcome } from './turn-waiter.js'

/**
 * Host slash commands (`ctx.commands`, e.g. dsh-rag's `/knowledge-use`, `/plan`, `/goal`) are not
 * prompts: the web composer claims such a line and runs it through `commands.execute`, and the
 * model never sees it. Skills are different: `/skill-name` stays literal prompt text and the host
 * loads the skill from the user message. This module mirrors the composer's decision so a line
 * sent through the bridge lands where it would from the browser.
 */

/** Same token rule as the web composer: the trimmed line starts with `/name`, the name runs to the first whitespace. */
export function parseCommandLine(text) {
  const line = text.trim()
  if (!line.startsWith('/')) return undefined
  const space = line.search(/\s/)
  const name = (space === -1 ? line : line.slice(0, space)).slice(1)
  return name === '' ? undefined : { name, line, bare: space === -1 }
}

/**
 * Run `text` as a host command when the composer would: its name resolves for this session's
 * agent, and it either takes input or was sent bare. Returns undefined when the line must be
 * sent as a prompt instead (no slash, a skill, an unknown name, arguments to an input-less command).
 */
export async function runIfCommand(ctx, api, { sessionId, text, timeoutMs, approvals }) {
  const parsed = parseCommandLine(text)
  if (parsed === undefined) return undefined
  const deadline = Date.now() + timeoutMs
  const agent = await api.liveAgent(sessionId)
  const definition = api.findCommand(agent, parsed.name)
  if (definition === undefined || (definition.input === undefined && !parsed.bare)) return undefined
  const execution = await api.executeCommand(agent, parsed.line, timeoutMs)
  if (execution === undefined) return undefined
  const command = { name: parsed.name, commandId: execution.commandId, ...execution.result }
  const handedWork = execution.result.kind === 'success' && agent.status === 'running'
  const messageId = handedWork ? queuedMessageId(agent.session, execution.commandId) : undefined
  if (messageId === undefined) return { status: 'command', sessionId, command }
  return { ...(await awaitPromptOutcome(ctx, { sessionId, messageId, timeoutMs: Math.max(0, deadline - Date.now()), approvals })), command }
}

/** Commands and user-invocable skills, each the way the composer's `/` menu offers them. */
export async function listCommands(api, sessionId) {
  const agent = await api.liveAgent(sessionId)
  const skills = await api.listSkills(sessionId)
  return {
    sessionId,
    commands: api.listCommands(agent).map(({ name, description, input }) => ({ name, description, hint: input?.hint ?? null })),
    skills: skills.map(({ name, description, modelInvocable }) => ({ name, description, userOnly: !modelInvocable })),
  }
}

/**
 * `/plan <message>` and `/goal` hand work to the model by putting a user message in the agent's
 * inbox from inside the handler. The registry appends `command/run` before the handler and
 * `command/done` after it, and an inbox splice is appended synchronously, so the message the
 * command queued is the last one inserted between those two events. Only a waking send
 * (`followup`, `steer`) starts a turn, and on an idle agent it does so before the handler
 * returns; `inject` (the notice `/plan off` leaves) waits for some later turn, which is why the
 * caller only looks here while the agent is running.
 */
function queuedMessageId(session, commandId) {
  const events = session.snapshotEvents()
  const run = events.findIndex((event) => event.type === 'command/run' && event.data?.commandId === commandId)
  if (run === -1) return undefined
  const done = events.findIndex((event, index) => index > run && event.type === 'command/done' && event.data?.commandId === commandId)
  const window = events.slice(run + 1, done === -1 ? undefined : done)
  const inserted = window.filter((event) => event.type === 'agent/inbox/spliced').flatMap((event) => event.data?.inserted ?? [])
  return inserted.filter((message) => message.role === 'user').at(-1)?.id
}
