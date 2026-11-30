import assert from 'node:assert/strict'
import { test } from 'node:test'
import { withoutLinkKeys } from '../src/query.js'

test('a query holding only link keys becomes empty', () => {
  assert.equal(withoutLinkKeys('?dsh-session=s-1'), '')
  assert.equal(withoutLinkKeys('?dsh-view=settings&dsh-session=s-1'), '')
})

test('the other pairs stay in their order', () => {
  assert.equal(withoutLinkKeys('?a=1&dsh-session=s-1&b=2'), '?a=1&b=2')
})

test('the other pairs are not re-encoded', () => {
  assert.equal(withoutLinkKeys('?a=a%2Bb+c%3D&dsh-view=settings'), '?a=a%2Bb+c%3D')
})

test('a query without link keys comes back as the same string', () => {
  for (const search of ['', '?', '?a=abc', '?a=1&b=2', '?&a=1']) assert.equal(withoutLinkKeys(search), search)
})

test('a link key is found when it is percent-encoded', () => {
  assert.equal(withoutLinkKeys('?dsh%2Dsession=s-1&a=1'), '?a=1')
})

test('a malformed or valueless link pair is dropped as well', () => {
  assert.equal(withoutLinkKeys('?dsh-session=%E0%A4%A&a=1'), '?a=1')
  assert.equal(withoutLinkKeys('?dsh-view&a=1'), '?a=1')
})

test('every repetition of a link key is dropped', () => {
  assert.equal(withoutLinkKeys('?dsh-session=a&x=1&dsh-session=b'), '?x=1')
})

test('a key that only contains a link key name is kept', () => {
  assert.equal(withoutLinkKeys('?xdsh-session=1&dsh-session-2=1'), '?xdsh-session=1&dsh-session-2=1')
})

test('a malformed escape in another key does not throw', () => {
  assert.equal(withoutLinkKeys('?%E0%A4%A=1&dsh-view=settings'), '?%E0%A4%A=1')
})

test('a value that contains a link key is kept', () => {
  assert.equal(withoutLinkKeys('?next=dsh-session%3Dx'), '?next=dsh-session%3Dx')
})
