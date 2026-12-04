import { randomBytes, randomUUID } from 'node:crypto'
import { keepAlive } from './keepalive.js'

export const CLOSE_STOPPED = 1001

export const RESUME_GRACE_MS = 30_000

export function createViews({ control, tickets, viewer, logger, graceMs = RESUME_GRACE_MS, keepalive = {} }) {
  const views = new Map()

  function createView(sessionId, help) {
    const holderId = randomUUID()
    const resume = randomBytes(24).toString('base64url')
    let socket
    let ended = false
    let graceTimer
    let current

    const send = (message) => {
      if (socket !== undefined && socket.readyState === socket.OPEN) socket.send(JSON.stringify(message))
    }
    const sendState = state => send({ type: 'state', controller: state.controller, since: state.since, mine: control.holds(holderId) })

    const grant = async (mode) => {
      try {
        const { hints } = await tickets.viewerTicket(mode)
        if (ended || (mode === 'control' && !control.holds(holderId))) return
        tickets.revokeHolder(holderId, mode)
        const ticket = tickets.issue({ mode, holderId, sessionId })
        const fragment = new URLSearchParams(hints)
        fragment.set('fps', String(viewer.maxFps))
        if (mode === 'watch') fragment.set('view_only', '1')
        current = { type: 'view', mode, ticket, hints: fragment.toString() }
        send(current)
      } catch (error) {
        logger.warn('could not open the desktop viewer: %s', error.message)
        send({ type: 'error', message: 'desktop unavailable' })
      }
    }

    const onMessage = (data, binary) => {
      if (binary) return
      let message
      try {
        message = JSON.parse(String(data))
      } catch {
        return
      }
      if (message?.type === 'take') {
        if (control.holds(holderId)) return
        control.take({
          id: holderId,
          sessionId,
          help,
          end: (reason) => {
            tickets.revokeHolder(holderId, 'control')
            if (reason !== 'released' && reason !== 'disconnected') send({ type: 'ended', reason })
            if (!ended) grant('watch')
          },
        })
        grant('control')
      } else if (message?.type === 'give') {
        control.release(holderId, 'released')
      }
    }

    const end = (reason) => {
      if (ended) return
      ended = true
      clearTimeout(graceTimer)
      views.delete(resume)
      unsubscribe()
      control.release(holderId, reason)
      tickets.revokeHolder(holderId)
    }

    const unsubscribe = control.subscribe(sendState)

    const view = {
      holderId,
      resume,
      attach(next) {
        clearTimeout(graceTimer)
        if (socket !== undefined && socket !== next) socket.terminate()
        socket = next
        next.on('message', onMessage)
        keepAlive(next, { ...keepalive, beat: () => send({ type: 'heartbeat' }) })
        next.on('close', (code) => {
          if (socket !== next || ended) return
          socket = undefined
          if (code === 1000) end('disconnected')
          else graceTimer = setTimeout(() => end('disconnected'), graceMs)
        })
        send({ type: 'hello', resume })
        sendState(control.state())
        if (current !== undefined) send(current)
      },
      close() {
        end('stopped')
        if (socket !== undefined && socket.readyState === socket.OPEN) socket.close(CLOSE_STOPPED, 'stopped')
      },
      start() {
        grant('watch')
      },
    }
    return view
  }

  return {
    attach(socket, { sessionId, resume, help = false }) {
      const resumed = resume === null ? undefined : views.get(resume)
      if (resumed !== undefined) {
        resumed.attach(socket)
        return resumed
      }
      const view = createView(sessionId, help)
      views.set(view.resume, view)
      view.attach(socket)
      view.start()
      return view
    },

    closeAll() {
      for (const view of [...views.values()]) view.close()
    },
  }
}
