// Cordis plugin of the bridge-isolated preset: runs in the preset's scope, so what it restricts and shadows applies
// only to agents of this preset. It imports no dsh package: everything it needs arrives through the injected services.
import { isolate } from './src/isolate.js'

export const name = 'bridge-isolated'
export const inject = ['tools', 'systemPrompt']

export function apply(ctx) {
  isolate(ctx)
}
