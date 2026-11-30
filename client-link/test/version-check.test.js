import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { BUILT_AGAINST_DSH } from '../src/target.js'
import { reportDshVersion, requireCompatible } from '../src/version-check.js'

const OLDER_RELEASE = '0.2.0-rc.2'
const NEWER_RELEASE = '99.0.0'
const MISSING_ENTRY_POINT = '/nonexistent/dsh/lib/bin.js'

/** Runs the report against a dsh `version` installed in a directory of its own. */
async function reportWithDsh(version) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-client-link-version-'))
  const entryPoint = join(root, 'lib', 'bin.js')
  try {
    await mkdir(join(root, 'lib'))
    await writeFile(entryPoint, '')
    await writeFile(join(root, 'package.json'), JSON.stringify({ version }))
    return reportDshVersion(entryPoint)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

function closedGateFor(installed) {
  return { builtAgainst: BUILT_AGAINST_DSH, installed, compatible: false }
}

test('the gate accepts exactly the dsh release the plugin was verified against', async () => {
  const report = await reportWithDsh(BUILT_AGAINST_DSH)
  assert.deepEqual(report, { builtAgainst: BUILT_AGAINST_DSH, installed: BUILT_AGAINST_DSH, compatible: true })
})

test('an older dsh release closes the gate', async () => {
  assert.deepEqual(await reportWithDsh(OLDER_RELEASE), closedGateFor(OLDER_RELEASE))
})

test('a newer dsh release closes the gate', async () => {
  assert.deepEqual(await reportWithDsh(NEWER_RELEASE), closedGateFor(NEWER_RELEASE))
})

test('a release that only starts with the target closes the gate', async () => {
  const lookalike = `${BUILT_AGAINST_DSH}-other`
  assert.deepEqual(await reportWithDsh(lookalike), closedGateFor(lookalike))
})

test('a dsh whose version cannot be read closes the gate', (t) => {
  t.mock.method(console, 'warn', () => {})
  assert.deepEqual(reportDshVersion(MISSING_ENTRY_POINT), closedGateFor('unknown'))
})

test('a compatible report passes the check', () => {
  assert.doesNotThrow(() => requireCompatible({ builtAgainst: '1', installed: '1', compatible: true }))
})

test('an incompatible report stops the plugin and names both releases', () => {
  const closed = closedGateFor(NEWER_RELEASE)
  assert.throws(() => requireCompatible(closed), new RegExp(`${BUILT_AGAINST_DSH}.*${NEWER_RELEASE}`))
})

test('the package names the dsh release the gate checks', async () => {
  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(manifest.dshTarget, BUILT_AGAINST_DSH)
})

test('the package declares its client half and the services the client half needs', async () => {
  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(manifest.exports['./client'], './lib/client.js')
  assert.equal(manifest.dsh.client.platform, 'web')
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml')
})
