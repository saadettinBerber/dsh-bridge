import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { test } from 'node:test'
import { ensureToken } from '../src/token.js'

const exec = promisify(execFile)
const NO_POSIX_MODES = process.platform === 'win32' && 'Windows has no POSIX mode bits'

test('concurrent processes publish one complete token with no temporary leftovers', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'bridge-token-test-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const path = join(directory, 'bridge.token')
  const module = new URL('../src/token.js', import.meta.url).href
  const code = `import { ensureToken } from ${JSON.stringify(module)}; import { createHash } from 'node:crypto'; const value = ensureToken(process.argv[1]); if (!/^[a-f0-9]{64}$/.test(value)) process.exit(1); process.stdout.write(createHash('sha256').update(value).digest('hex'));`
  const results = await Promise.all(Array.from({ length: 8 }, () => exec(process.execPath, ['--input-type=module', '-e', code, path])))
  assert.equal(new Set(results.map((result) => result.stdout)).size, 1)
  assert.deepEqual(await readdir(directory), ['bridge.token'])
})

test('the token file is owner-only', { skip: NO_POSIX_MODES }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'bridge-token-test-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const path = join(directory, 'bridge.token')
  ensureToken(path)
  assert.equal((await stat(path)).mode & 0o777, 0o600)
})
