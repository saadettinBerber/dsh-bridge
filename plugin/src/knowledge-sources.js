/**
 * The knowledge sources dsh-rag has registered, by name and technology only. Where a source lives and
 * how it authenticates stays in the profile patch, which the bridge never reads. `installed` tells a
 * profile without dsh-rag from one that has it but no source.
 */
export function describeKnowledgeSources(api) {
  const knowledge = api.knowledge()
  if (knowledge === undefined) return { installed: false, sources: [] }
  return { installed: true, sources: knowledge.sourceNames().map((name) => ({ name, technology: knowledge.technologyOf(name) })) }
}
