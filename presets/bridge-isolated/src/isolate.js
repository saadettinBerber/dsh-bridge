const WORKING_DIRECTORY_TOOL = 'working_directory'
const WORKING_DIRECTORY_CONTEXT = 'working-directory:current'

/**
 * Takes back what dsh-base adds to every agent: includeRuntimeContext:false cannot remove the working directory,
 * because its context is registered as required. A scoped context shadows the global one of the same name, and an entry
 * that is not required is dropped by the registry while runtime context is suppressed, so the persona row of this
 * preset is what makes the shadow work. The directory service itself keeps running; only the agent stops seeing it.
 */
export function isolate(ctx) {
  ctx.tools.restrict({ deny: [WORKING_DIRECTORY_TOOL] })
  ctx.systemPrompt.context({
    name: WORKING_DIRECTORY_CONTEXT,
    order: ctx.systemPrompt.getContextOrder('WORKING_DIRECTORY'),
    text: '',
  })
}
