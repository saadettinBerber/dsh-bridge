/**
 * What a client may choose for session permissions, from the optional `permissionPresets`
 * service. Every option is rebuilt field by field so host-only properties never leak.
 */
export function describePermissions(api) {
  const catalog = api.permissionCatalog()
  if (catalog === undefined) return { available: false, defaultPreset: null, options: [] }
  return {
    available: true,
    defaultPreset: catalog.defaultPreset ?? null,
    options: (catalog.options ?? []).map(describeOption),
  }
}

function describeOption({ value, name, description }) {
  return {
    value,
    name,
    ...(description === undefined ? {} : { description }),
  }
}
