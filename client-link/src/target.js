/**
 * The dsh release whose client services (`sessions`, `uiWorkspace`, the `settings.open` shortcut) this plugin was
 * verified against. Same strict equality as the bridge's gate: any other release, newer or older, closes it.
 */
export const BUILT_AGAINST_DSH = '0.2.2-rc.1'

export function isTargetRelease(version) {
  return version === BUILT_AGAINST_DSH
}

/**
 * The release the Host wrote into the boot data of the page, or undefined when the page carries none. The server
 * half of dsh keeps loading this plugin's entry whatever its own gate says, so the browser half has to check the page
 * it runs in; reading nothing counts as a mismatch, which is the safe direction.
 */
export function pageRelease(win) {
  const version = win.__DSH_BOOT__?.release?.version
  return typeof version === 'string' ? version : undefined
}
