import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BUILT_AGAINST_DSH, isTargetRelease, pageRelease } from '../src/target.js'

test('only the verified release is the target', () => {
  assert.equal(isTargetRelease(BUILT_AGAINST_DSH), true)
  for (const other of ['0.2.0-rc.2', '99.0.0', `${BUILT_AGAINST_DSH}-other`, '', undefined, null]) {
    assert.equal(isTargetRelease(other), false, String(other))
  }
})

test('the release is read from the boot data of the page', () => {
  assert.equal(pageRelease({ __DSH_BOOT__: { release: { version: '0.2.1-rc.5', commit: 'd4db512' } } }), '0.2.1-rc.5')
})

test('a page without usable boot data has no release', () => {
  for (const boot of [undefined, null, {}, { release: null }, { release: {} }, { release: { version: 5 } }]) {
    assert.equal(pageRelease({ __DSH_BOOT__: boot }), undefined, JSON.stringify(boot))
  }
  assert.equal(pageRelease({}), undefined)
})
