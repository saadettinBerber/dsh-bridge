/** The outcome text of a step that threw: `failed` and why, so a link that did nothing can be explained afterwards. */
export function failure(error) {
  return `failed: ${error instanceof Error ? error.message : String(error)}`
}
