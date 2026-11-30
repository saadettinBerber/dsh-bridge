import { reportDshVersion, requireCompatible } from './src/version-check.js'

export const name = 'dsh-client-link'

/**
 * Host half of a browser-only plugin: it adds nothing to the server except the version gate. The browser half is
 * `lib/client.js`, which dsh serves for the entries it loads; a dsh other than the verified one refuses to load this
 * entry, so that half is not served either.
 */
export function apply() {
  requireCompatible(reportDshVersion())
}
