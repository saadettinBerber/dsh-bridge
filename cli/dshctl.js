#!/usr/bin/env node
import { parseArgs } from './src/args.js'
import { runCommand } from './src/commands.js'

const EXIT_FAILURE = 1

try {
  const invocation = parseArgs(process.argv.slice(2))
  process.exitCode = await runCommand(invocation)
} catch (error) {
  console.error(`dshctl: ${error.message}`)
  process.exitCode = EXIT_FAILURE
}
