import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fromRemoteError } from '../src/errors.js'

function remoteError(code) {
  return Object.assign(new Error(code), { isDSHRemoteError: true, code, details: {} })
}

test('a session whose writer is held by another process is a conflict, not a bad request', () => {
  assert.equal(fromRemoteError(remoteError('session/writer-held')).status, 409)
})

test('archiving a session with running work is a conflict', () => {
  assert.equal(fromRemoteError(remoteError('workspace/session-active')).status, 409)
})

test('remote codes map to not-found, conflict or bad-request by their ending', () => {
  const statuses = ['session/not-found', 'session/conflict', 'session/agent-busy', 'agent-preset/not-found', 'session/model-unavailable'].map((code) => fromRemoteError(remoteError(code)).status)
  assert.deepEqual(statuses, [404, 409, 409, 404, 422])
})
