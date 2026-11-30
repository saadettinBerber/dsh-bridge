import { randomBytes, timingSafeEqual } from 'node:crypto'
import { chmodSync, linkSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { dshHome } from './dsh-home.js'

const TOKEN_BYTES = 32
const OWNER_ONLY_FILE = 0o600
const OWNER_ONLY_DIR = 0o700

export function resolveTokenPath(configured) {
  if (configured !== '') return configured
  return join(dshHome(), 'bridge.token')
}

export function ensureToken(tokenPath) {
  mkdirSync(dirname(tokenPath), { recursive: true, mode: OWNER_ONLY_DIR })
  // Publish an already complete file without replacing another process's token.
  // A direct open('wx') would expose an empty file until its first write finishes.
  const temporary = `${tokenPath}.${process.pid}.${randomBytes(8).toString('hex')}`
  writeFileSync(temporary, `${randomBytes(TOKEN_BYTES).toString('hex')}\n`, { mode: OWNER_ONLY_FILE, flag: 'wx' })
  try {
    try { linkSync(temporary, tokenPath) } catch (error) { if (error.code !== 'EEXIST') throw error }
  } finally {
    unlinkSync(temporary)
  }
  const token = readFileSync(tokenPath, 'utf8').trim()
  if (!token) throw new Error('bridge token file is empty')
  chmodSync(tokenPath, OWNER_ONLY_FILE)
  return token
}

export function isAuthorized(request, token) {
  const presented = bearerOf(request.headers.authorization)
  if (presented === undefined) return false
  const expected = Buffer.from(token)
  const given = Buffer.from(presented)
  return expected.length === given.length && timingSafeEqual(expected, given)
}

function bearerOf(header) {
  if (typeof header !== 'string') return undefined
  const [scheme, value] = header.split(' ')
  return scheme?.toLowerCase() === 'bearer' && value !== undefined ? value.trim() : undefined
}
