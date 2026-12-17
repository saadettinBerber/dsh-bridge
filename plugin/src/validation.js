import { badRequest } from './errors.js'

const STRINGS = ['cwd', 'workspaceId', 'agentPreset', 'provider', 'model', 'reasoningEffort', 'sessionId', 'path', 'rpcId', 'messageId', 'permission', 'requestId']
const BOOLEANS = ['includeAll', 'stop', 'removeWorkspace', 'dryRun', 'raw']
const INTEGERS = ['waitMs', 'maxMessages', 'maxChars', 'afterSeq']
const DECISIONS = ['allow', 'allowed-once', 'reject', 'rejected']

export function validateBody(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) throw badRequest('body must be a JSON object')
  for (const key of STRINGS) {
    if (body[key] !== undefined && (typeof body[key] !== 'string' || !body[key].trim())) throw badRequest(`${key} must be a non-empty string`)
  }
  for (const key of BOOLEANS) {
    if (body[key] !== undefined && typeof body[key] !== 'boolean') throw badRequest(`${key} must be a boolean`)
  }
  for (const key of INTEGERS) {
    if (body[key] !== undefined && (!Number.isSafeInteger(body[key]) || body[key] < (key === 'afterSeq' ? -1 : 0))) throw badRequest(`${key} must be a non-negative safe integer (afterSeq also accepts -1)`)
  }
  if (body.mode !== undefined && !['queue', 'steer'].includes(body.mode)) throw badRequest('mode must be queue or steer')
  if (body.decision !== undefined && !DECISIONS.includes(body.decision)) throw badRequest('decision must be allow, allowed-once, reject, or rejected')
}

export function validateCreation(body) {
  if (body.cwd !== undefined && body.workspaceId !== undefined) throw badRequest('use cwd or workspaceId, not both')
  if ((body.provider === undefined) !== (body.model === undefined)) throw badRequest('provider and model must be supplied together')
  if (body.reasoningEffort !== undefined && body.model === undefined) throw badRequest('reasoningEffort requires provider and model')
}
