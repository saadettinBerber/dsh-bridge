/** How long a page service (the session list, the shortcut catalog) may take to show what a link needs. */
export const SERVICE_WAIT_MS = 15_000

/**
 * Resolves with the first value `pick` extracts from the source's snapshot, or with undefined once `ms` has passed.
 * `source` is a DSH observable snapshot (`getSnapshot`, `subscribe`); `schedule(callback, ms)` returns a disposer.
 * The subscription and the timer are both released whichever comes first, and also when reading the snapshot throws
 * (the promise then rejects with that error).
 */
export function waitFor(source, pick, schedule, ms) {
  return new Promise((resolve, reject) => {
    const releases = []
    let done = false
    const finish = (settle, value) => {
      if (done) return
      done = true
      for (const release of releases) release()
      settle(value)
    }
    const check = () => {
      try {
        const value = pick(source.getSnapshot())
        if (value !== undefined) finish(resolve, value)
      } catch (error) {
        finish(reject, error)
      }
    }
    releases.push(source.subscribe(check))
    releases.push(schedule(() => finish(resolve, undefined), ms))
    check()
  })
}
