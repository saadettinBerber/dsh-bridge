import { failure } from './failure.js'
import { SERVICE_WAIT_MS, waitFor } from './wait.js'

/** The shortcut command that opens DSH's settings panel; it appears in the public shortcut catalog. */
export const SETTINGS_COMMAND = 'settings.open'

/**
 * Opens the settings panel the way the user would: by pressing the key DSH binds to its settings command.
 * DSH exposes no function for it, only that command, so the binding is read from the shortcut catalog (`shortcuts`
 * is `ctx.shortcuts`) and `press` delivers it. Resolves with `pressed`, `unbound` (the user or the platform leaves
 * the command without a key, Linux web by default), `rejected: <issue>` or `conflict: <commands>` (the catalog flags
 * the binding, so no key is sent), `unavailable` (the catalog never listed it) or `failed: <why>`; it
 * never rejects. `pressed` only says the key was sent: a modal that is open makes DSH ignore it.
 */
export async function openSettings({ shortcuts, press, schedule, waitMs = SERVICE_WAIT_MS }) {
  const row = await waitFor(shortcuts.catalog, settingsRow, schedule, waitMs)
  if (row === undefined) return 'unavailable'
  const keydown = keydownFor(row.binding)
  if (keydown === undefined) return 'unbound'
  const trouble = bindingTrouble(row)
  if (trouble !== undefined) return trouble
  try {
    press(keydown)
    return 'pressed'
  } catch (error) {
    return failure(error)
  }
}

function settingsRow(rows) {
  return Array.isArray(rows) ? rows.find((row) => row?.id === SETTINGS_COMMAND) : undefined
}

/**
 * Why the catalog says this binding would not run the settings command (`issue`: DSH rejects the binding;
 * `conflicts`: other commands share it, so the key may do something else), or undefined when it is clean.
 */
function bindingTrouble({ issue, conflicts }) {
  if (issue !== null && issue !== undefined) {
    return `rejected: ${typeof issue === 'string' ? issue : JSON.stringify(issue)}`
  }
  if (Array.isArray(conflicts) && conflicts.length > 0) return `conflict: ${conflicts.join(', ')}`
  return undefined
}

/** The keydown that matches a catalog binding, or undefined for a missing one or a two-key chord. */
function keydownFor(binding) {
  if (typeof binding?.code !== 'string' || binding.code === '' || binding.secondCode !== undefined) return undefined
  const modifiers = Array.isArray(binding.modifiers) ? binding.modifiers : []
  return {
    code: binding.code,
    ctrlKey: modifiers.includes('control'),
    altKey: modifiers.includes('alt'),
    shiftKey: modifiers.includes('shift'),
    metaKey: modifiers.includes('meta'),
  }
}

/**
 * Sends one keydown from the page body, so it bubbles to the window where DSH listens and counts as a key pressed
 * on the page, not in a text field.
 */
export function pressKey(win, keydown) {
  const target = win.document.body ?? win.document.documentElement
  target.dispatchEvent(new win.KeyboardEvent('keydown', { ...keydown, bubbles: true, cancelable: true }))
}
