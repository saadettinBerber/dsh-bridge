import assert from 'node:assert/strict'
import { test } from 'node:test'
import { failure } from '../src/failure.js'

test('an error is reported with its message', () => {
  assert.equal(failure(new Error('boom')), 'failed: boom')
})

test('a thrown value that is not an error is reported as text', () => {
  assert.equal(failure('nope'), 'failed: nope')
  assert.equal(failure(undefined), 'failed: undefined')
})
