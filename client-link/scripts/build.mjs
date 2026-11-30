#!/usr/bin/env node
/** Writes lib/client.js, the file DSH serves to the browser. It is committed, so installing needs no build. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { bundleClient } from './bundle.mjs'

const out = join(dirname(dirname(fileURLToPath(import.meta.url))), 'lib', 'client.js')
mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, bundleClient())
console.log(`wrote ${out}`)
