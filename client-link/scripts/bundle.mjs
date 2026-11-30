import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
export const PLUGIN_ID = 'dsh-client-link'
/** Dependency order: a module comes after the ones it imports. */
const MODULES = ['target', 'failure', 'query', 'wait', 'session', 'settings', 'link', 'client']
const RELATIVE_IMPORT = /^import \{[^}]*\} from '\.\/[a-z]+\.js'\n/gmu
const TOP_LEVEL_NAME = /^(?:export )?(?:async )?(?:function|const|class) (\w+)/gmu

/**
 * The source as one file in the shape DSH's web client loads a plugin in: a factory registered with
 * `window.__ModuleLoader__`, which hands over the module exports. The client takes no relative file from a plugin,
 * so the modules are joined here: their relative imports go, their `export` keywords go, and the two names the
 * client reads (`apply`, `inject`) are exported by hand. A name declared by two modules would silently shadow the
 * other, so that stops the build.
 */
export function bundleClient() {
  const seen = new Set()
  const bodies = MODULES.map((name) => {
    const source = readFileSync(join(ROOT, 'src', `${name}.js`), 'utf8')
    for (const [, declared] of source.matchAll(TOP_LEVEL_NAME)) {
      if (seen.has(declared)) throw new Error(`"${declared}" is declared by two modules`)
      seen.add(declared)
    }
    const body = source.replace(RELATIVE_IMPORT, '').replace(/^export /gmu, '')
    return `// src/${name}.js\n${body.trim()}\n`
  })
  return [
    `window.__ModuleLoader__.load({ id: ${JSON.stringify(PLUGIN_ID)}, factory: (require) => {`,
    '"use strict";',
    'var module = { exports: {} }; var exports = module.exports;',
    ...bodies,
    'exports.apply = apply; exports.inject = inject;',
    'return module.exports; } });',
    '',
  ].join('\n')
}
