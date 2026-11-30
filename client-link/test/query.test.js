import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseLinkQuery } from '../src/query.js'

const UUID = '5f0c1c1e-3b0e-4d57-9d8e-2f6f3f7b9a10'

test('a session id is read from the query', () => {
  assert.deepEqual(parseLinkQuery(`?dsh-session=session-${UUID}`), { session: `session-${UUID}` })
})

test('the settings view is read from the query', () => {
  assert.deepEqual(parseLinkQuery('?dsh-view=settings'), { view: 'settings' })
})

test('both keys can be given together', () => {
  assert.deepEqual(parseLinkQuery('?dsh-view=settings&dsh-session=s-1'), { session: 's-1', view: 'settings' })
})

test('the leading question mark is optional', () => {
  assert.deepEqual(parseLinkQuery('dsh-session=s-1'), { session: 's-1' })
})

test('an address without link keys asks for nothing', () => {
  assert.deepEqual(parseLinkQuery(''), {})
  assert.deepEqual(parseLinkQuery('?'), {})
  assert.deepEqual(parseLinkQuery('?a=abc&page=2'), {})
})

test('a query that is not a string asks for nothing', () => {
  assert.deepEqual(parseLinkQuery(undefined), {})
  assert.deepEqual(parseLinkQuery(null), {})
  assert.deepEqual(parseLinkQuery(42), {})
})

test('other parameters do not disturb the link keys', () => {
  assert.deepEqual(parseLinkQuery('?a=abc&dsh-session=s-1&x=1'), { session: 's-1' })
})

test('a percent-encoded session id is decoded', () => {
  assert.deepEqual(parseLinkQuery('?dsh-session=session%2D1'), { session: 'session-1' })
})

test('an empty session id is ignored', () => {
  assert.deepEqual(parseLinkQuery('?dsh-session='), {})
  assert.deepEqual(parseLinkQuery('?dsh-session'), {})
})

test('a session id with characters outside the id alphabet is ignored', () => {
  for (const value of ['a b', 'a/b', '../x', 'a%2Fb', '<script>', 'a;b', 'é', 'a\nb', ' s-1']) {
    assert.deepEqual(parseLinkQuery(`?dsh-session=${encodeURIComponent(value)}`), {}, JSON.stringify(value))
  }
})

test('a session id that starts with a separator is ignored', () => {
  for (const value of ['-s', '.s', '_s']) assert.deepEqual(parseLinkQuery(`?dsh-session=${value}`), {}, value)
})

test('a broken percent escape is ignored', () => {
  assert.deepEqual(parseLinkQuery('?dsh-session=%E0%A4%A'), {})
  assert.deepEqual(parseLinkQuery('?dsh-session=%'), {})
})

test('a session id of 128 characters is accepted and one of 129 is ignored', () => {
  assert.deepEqual(parseLinkQuery(`?dsh-session=${'a'.repeat(128)}`), { session: 'a'.repeat(128) })
  assert.deepEqual(parseLinkQuery(`?dsh-session=${'a'.repeat(129)}`), {})
})

test('a repeated session key is ambiguous and ignored', () => {
  assert.deepEqual(parseLinkQuery('?dsh-session=s-1&dsh-session=s-2'), {})
})

test('a repeated view key is ambiguous and ignored', () => {
  assert.deepEqual(parseLinkQuery('?dsh-view=settings&dsh-view=settings'), {})
})

test('a view other than settings is ignored', () => {
  for (const value of ['', 'Settings', 'SETTINGS', ' settings', 'settings ', 'models', 'settings/models']) {
    assert.deepEqual(parseLinkQuery(`?dsh-view=${encodeURIComponent(value)}`), {}, JSON.stringify(value))
  }
})

test('a bad session id does not cancel a good view', () => {
  assert.deepEqual(parseLinkQuery('?dsh-session=a/b&dsh-view=settings'), { view: 'settings' })
})

test('prototype-looking keys and values do not leak into the result', () => {
  assert.deepEqual(parseLinkQuery('?__proto__=x&dsh-session=constructor'), { session: 'constructor' })
  assert.equal(Object.getPrototypeOf(parseLinkQuery('?__proto__=x')), Object.prototype)
})
