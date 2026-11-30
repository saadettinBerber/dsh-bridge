// Cordis plugin of the bridge-deliver preset: runs in the preset's scope, so what it restricts and registers applies
// only to agents of this preset. Unlike the bridge plugin it imports a dsh package; it loads only inside the preset, so
// a broken import cannot stop dsh web from starting, it only breaks this preset.
import { defineTool } from '@deepseek-ai/dsh-tools'
import { install } from './src/install.js'

export const name = 'bridge-deliver'
export const inject = ['tools', 'systemPrompt']

export function apply(ctx) {
  install(ctx, defineTool)
}
