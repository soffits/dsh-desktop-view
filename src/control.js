import { mkdir, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

export const RELEASE_REASONS = Object.freeze(['released', 'idle', 'disconnected', 'replaced', 'stopped'])

export function createControl({ idleMs, persist, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let holder = null
  let timer
  let lastReason = null
  const listeners = new Set()
  let writing = Promise.resolve()

  const snapshot = () => ({
    controller: holder === null ? null : 'user',
    since: holder === null ? null : new Date(holder.since).toISOString(),
    sessionId: holder?.sessionId ?? null,
    updatedAt: new Date(now()).toISOString(),
    ...(holder === null && lastReason !== null ? { lastReason } : {}),
  })

  const publish = (change) => {
    const state = snapshot()
    writing = writing.then(() => persist(state)).catch(() => {})
    for (const listener of listeners) listener(state, change)
  }

  const arm = () => {
    if (timer !== undefined) clearTimer(timer)
    timer = undefined
    if (holder === null) return
    const due = holder.lastInput + idleMs - now()
    timer = setTimer(() => {
      timer = undefined
      if (holder === null) return
      if (now() - holder.lastInput >= idleMs) end(holder.id, 'idle')
      else arm()
    }, Math.max(due, 0))
    timer?.unref?.()
  }

  function end(id, reason) {
    if (holder === null || holder.id !== id) return false
    const previous = holder
    holder = null
    lastReason = reason
    arm()
    previous.end(reason)
    publish({ kind: 'released', reason, sessionId: previous.sessionId, help: previous.help, heldMs: now() - previous.since })
    return true
  }

  return {
    state: snapshot,

    holds: id => holder?.id === id,

    take(claim) {
      if (holder !== null) end(holder.id, 'replaced')
      const at = now()
      holder = { help: false, ...claim, since: at, lastInput: at }
      arm()
      publish({ kind: 'taken', sessionId: claim.sessionId, help: holder.help })
    },

    touch(id) {
      if (holder?.id === id) holder.lastInput = now()
    },

    release: end,

    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },

    async flush() {
      const state = snapshot()
      writing = writing.then(() => persist(state)).catch(() => {})
      await writing
    },
  }
}

export function fileWriter(path) {
  return async (state) => {
    await mkdir(dirname(path), { recursive: true, mode: 0o700 })
    const temp = `${path}.${process.pid}.tmp`
    await writeFile(temp, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 })
    await rename(temp, path)
  }
}
