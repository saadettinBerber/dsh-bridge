import { deliverTool } from './deliver.js'

// dsh's reserved PTC transport: restricting it by name is refused.
const RUN_CODE = 'run_code'
const WORKING_DIRECTORY_CONTEXT = 'working-directory:current'

/**
 * Installs the preset on `ctx`, its scope's plugin context. Every profile-wide tool visible now is denied, so plugins
 * such as a knowledge base cannot pull the agent away from its task; `deliver` is registered in this scope's own layer,
 * which the scope's restriction does not filter. (`allow: []` would hide `deliver` too: an agent sees the preset layer
 * as an ancestor, and a restriction filters everything an agent inherits.) A tool registered profile-wide later is not
 * denied. The working directory context of dsh-base is required, so includeRuntimeContext:false leaves it in; a scoped
 * entry that is not required shadows it and the suppression drops that entry, exactly as in presets/bridge-isolated (a
 * bundle is installed alone, so the two cannot share this code). `define` is `defineTool`, passed in so this stays
 * testable without dsh.
 */
export function install(ctx, define) {
  const profileWide = ctx.tools.schemas().map((schema) => schema.name).filter((name) => name !== RUN_CODE)
  if (profileWide.length > 0) ctx.tools.restrict({ deny: profileWide })
  ctx.systemPrompt.context({
    name: WORKING_DIRECTORY_CONTEXT,
    order: ctx.systemPrompt.getContextOrder('WORKING_DIRECTORY'),
    text: '',
  })
  ctx.tools.register(define(deliverTool()))
}
