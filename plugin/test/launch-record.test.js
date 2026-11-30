import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { describeLaunch, launchRecordPath, readLaunchRecord, readNewestLaunchRecord, removeDeadLaunchRecords, writeLaunchRecord } from '../src/launch-record.js'

const NO_POSIX_MODES = process.platform === 'win32' && 'Windows has no POSIX mode bits'
const PORT = 3721

let home

beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'bridge-launch-')) })
afterEach(() => rmSync(home, { recursive: true, force: true }))

test('a written launch reads back unchanged, empty and spaced arguments included', () => {
  const launch = { ...describeLaunch(PORT), args: ['web', '--port', '3721', '', 'with space'] }
  writeLaunchRecord(home, launch)
  assert.deepEqual(readLaunchRecord(home, launch.pid), launch)
  assert.deepEqual(readdirSync(home), [`bridge.launch.${launch.pid}.json`])
})

test('the launch describes this process and the port it listens on', () => {
  const launch = describeLaunch(PORT)
  assert.equal(launch.pid, process.pid)
  assert.equal(launch.port, PORT)
  assert.equal(launch.entry, process.argv[1])
  assert.deepEqual(launch.args, process.argv.slice(2))
  assert.equal(launch.cwd, process.cwd())
  assert.equal('env' in launch, false)
})

test('the launch record is owner-only', { skip: NO_POSIX_MODES }, () => {
  writeLaunchRecord(home, describeLaunch(PORT))
  assert.equal(statSync(launchRecordPath(home, process.pid)).mode & 0o777, 0o600)
})

test('reading a pid without a record fails as missing', () => {
  assert.throws(() => readLaunchRecord(home, 4242), { code: 'launch-record-missing', message: /no launch record for pid 4242/ })
})

test('reading a broken or foreign record fails as malformed and names the file', () => {
  const path = launchRecordPath(home, 4242)
  for (const [content, reason] of [['{not json', /is not JSON/], [JSON.stringify({ ...describeLaunch(PORT), pid: 1 }), /names pid 1, expected 4242/], [JSON.stringify({ ...describeLaunch(PORT), pid: 4242, args: [1] }), /has no args list/]]) {
    writeFileSync(path, content)
    assert.throws(() => readLaunchRecord(home, 4242), (error) => error.code === 'launch-record-malformed' && error.message.includes(path) && reason.test(error.message))
  }
})

test('removing dead records keeps live ones and files that are not records', () => {
  for (const name of ['bridge.launch.100.json', 'bridge.launch.200.json', 'bridge.launch.300.json.0a1b.tmp', 'bridge.token', 'web.log']) writeFileSync(join(home, name), '')
  removeDeadLaunchRecords(home, (pid) => pid === 200)
  assert.deepEqual(readdirSync(home).sort(), ['bridge.launch.200.json', 'bridge.token', 'web.log'])
})

test('the newest launch is the one started last', () => {
  for (const [pid, startedAt] of [[100, '2026-11-30T08:00:00.000Z'], [300, '2026-11-30T10:00:00.000Z'], [200, '2026-11-30T09:00:00.000Z']]) writeLaunchRecord(home, { ...describeLaunch(PORT), pid, startedAt })
  writeFileSync(join(home, 'bridge.launch.400.json.0a1b.tmp'), '{not json')
  assert.equal(readNewestLaunchRecord(home).pid, 300)
})

test('a home without launches, or without the directory itself, has no newest launch', () => {
  assert.throws(() => readNewestLaunchRecord(home), { code: 'launch-record-missing' })
  assert.throws(() => readNewestLaunchRecord(join(home, 'absent')), { code: 'launch-record-missing' })
})
