/** An observable snapshot like DSH's: `getSnapshot`, `subscribe`; `set` publishes a new value. */
export function observable(initial) {
  let value = initial
  const listeners = new Set()
  return {
    getSnapshot: () => value,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    set(next) {
      value = next
      for (const listener of [...listeners]) listener()
    },
    listenerCount: () => listeners.size,
  }
}

/** A manual clock: `schedule` registers a callback with its delay, `expire` fires every pending one. */
export function manualClock() {
  const pending = new Map()
  return {
    schedule(callback, ms) {
      pending.set(callback, ms)
      return () => pending.delete(callback)
    },
    expire() {
      for (const callback of [...pending.keys()]) callback()
    },
    /** Fires only the pending callbacks that wait exactly `ms`. */
    fire(ms) {
      for (const [callback, delay] of [...pending]) if (delay === ms) callback()
    },
    delays: () => [...pending.values()],
    pendingCount: () => pending.size,
  }
}
