/** Minimal argv parser: positionals plus --key value / --flag options. */
export function parseArgs(argv) {
  const positionals = []
  const options = {}
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (!token.startsWith('--')) {
      positionals.push(token)
      continue
    }
    index += consumeOption(options, token.slice(2), argv[index + 1])
  }
  const [command = 'help', ...rest] = positionals
  return { command, positionals: rest, options }
}

export function integerOption(options, key, fallback) {
  const raw = options[key]
  if (raw === undefined || raw === true) return fallback
  const value = Number.parseInt(raw, 10)
  if (!Number.isInteger(value) || value < 0) throw new Error(`--${key} expects a non-negative integer`)
  return value
}

/** Store one option; returns how many extra argv tokens it consumed (0 for a bare flag, 1 for a value). */
function consumeOption(options, key, next) {
  const isBareFlag = next === undefined || next.startsWith('--')
  options[key] = isBareFlag ? true : next
  return isBareFlag ? 0 : 1
}
