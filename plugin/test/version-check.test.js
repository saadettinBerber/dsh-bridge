import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { BUILT_AGAINST_DSH, reportDshVersion } from '../src/version-check.js'

const OLDER_RELEASE = '0.2.0-rc.2'
const NEWER_RELEASE = '99.0.0'
const MISSING_ENTRY_POINT = '/nonexistent/dsh/lib/bin.js'

/** Runs the report against a dsh `version` installed in a directory of its own. */
async function reportWithDsh(version) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-bridge-version-'))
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

test('the gate accepts exactly the dsh release the bridge was built against', async () => {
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

test('every package that names the dsh release names the one the gate checks', async () => {
  const packageOf = async (path) => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'))
  const deliverPreset = await packageOf('../../presets/bridge-deliver/package.json')
  assert.equal((await packageOf('../package.json')).dshTarget, BUILT_AGAINST_DSH)
  assert.equal(deliverPreset.peerDependencies['@deepseek-ai/dsh-tools'], BUILT_AGAINST_DSH)
})

function closedGateFor(installed) {
  return { builtAgainst: BUILT_AGAINST_DSH, installed, compatible: false }
}
