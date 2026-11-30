import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { dshCommand, findDsh } from '../src/dsh-install.js'

const NO_FILE_SYMLINKS = process.platform === 'win32' && 'file symlinks need admin rights on Windows'

let root

// The real path: a followed link resolves to it, and macOS's temp directory is itself a link.
beforeEach(() => { root = realpathSync(mkdtempSync(join(tmpdir(), 'bridge-dsh-install-'))) })
afterEach(() => rmSync(root, { recursive: true, force: true }))

test('dsh is found beside the shim npm puts on PATH on Windows', () => {
  const prefix = join(root, 'npm')
  const packageDir = fakeDshPackage(join(prefix, 'node_modules', '@deepseek-ai', 'dsh'))
  writeFileSync(join(prefix, 'dsh.cmd'), '')
  assert.deepEqual(findDsh({ PATH: [join(root, 'empty'), prefix].join(delimiter) }), { packageDir, entry: join(packageDir, 'lib', 'bin.js') })
})

test('dsh is found through the bin link npm puts on PATH on Linux and macOS', { skip: NO_FILE_SYMLINKS }, () => {
  const packageDir = fakeDshPackage(join(root, 'lib', 'node_modules', '@deepseek-ai', 'dsh'))
  const bin = join(root, 'bin')
  mkdirSync(bin)
  symlinkSync(join(packageDir, 'lib', 'bin.js'), join(bin, 'dsh'))
  assert.equal(findDsh({ PATH: bin }).entry, join(packageDir, 'lib', 'bin.js'))
})

test('dsh runs as this Node with its bin script, so no shell or shim is involved', () => {
  const prefix = join(root, 'npm')
  const packageDir = fakeDshPackage(join(prefix, 'node_modules', '@deepseek-ai', 'dsh'))
  assert.deepEqual(dshCommand(['web', '--port', '0'], { Path: prefix }), { command: process.execPath, args: [join(packageDir, 'lib', 'bin.js'), 'web', '--port', '0'] })
})

test('a PATH without dsh says how to install it', () => {
  assert.throws(() => findDsh({ PATH: root }), /dsh is not on PATH; install it with npm install -g @deepseek-ai\/dsh/)
})

function fakeDshPackage(dir) {
  mkdirSync(join(dir, 'lib'), { recursive: true })
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh', bin: { dsh: 'lib/bin.js' } }))
  writeFileSync(join(dir, 'lib', 'bin.js'), '')
  return dir
}
