/**
 * What a client may choose for a new session, from the one catalog dsh itself builds for its model
 * picker: `groups` (providers with at least one model), `failures` (providers whose models could not be
 * listed) and the profile `default`. Every object is rebuilt field by field, so nothing else the host
 * carries (endpoints, headers, keys) can reach the response.
 */
export async function describeModels(api) {
  const catalog = await api.modelCatalog()
  return {
    default: describeDefault(catalog.default),
    providers: [...catalog.groups.map(describeGroup), ...catalog.failures.map(describeFailure)],
  }
}

/** `available` means dsh lists at least one model for the provider. */
function describeGroup({ id, name, models }) {
  return { id, name, available: true, models: models.map(describeModel) }
}

/** The failure's message may quote a credential, so only the identity is kept. */
function describeFailure({ id, name }) {
  return { id, name, available: false, models: [] }
}

function describeModel({ id, name, reasoning }) {
  return {
    id, name,
    efforts: (reasoning?.efforts ?? []).map((effort) => ({ id: effort.id, name: effort.name })),
    defaultEffort: reasoning?.defaultEffort ?? null,
  }
}

function describeDefault(selection) {
  if (typeof selection?.provider !== 'string' || typeof selection.model !== 'string') return null
  return { provider: selection.provider, model: selection.model, reasoningEffort: selection.reasoningEffort ?? null }
}
