const RETRY_MS = [1000, 2000, 5000, 10000]

export const FRAME_ALLOW = 'autoplay; clipboard-read; clipboard-write; microphone; fullscreen; keyboard-map'

export function viewerUrl(base, { ticket, hints }, serial) {
  const fragment = new URLSearchParams(hints)
  fragment.set('ticket', ticket)
  return new URL(`d/viewer/?v=${serial}#${fragment}`, base).href
}

export function createDesktopSession({ frame, base, sessionId = null, mode = 'watch', help = false, onStatus }) {
  const root = new URL(base)
  let socket
  let failures = 0
  let retryTimer
  let destroyed = false
  let serial = 0
  let wanted = mode
  let resume = null
  let shown = null
  let latest = null
  let paused = false
  let status = { phase: 'connecting', mode: 'watch', controller: null, mine: false, ended: null }

  const report = (patch) => {
    status = { ...status, ...patch }
    onStatus(status)
  }
  const send = (message) => {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
  }

  frame.allow = FRAME_ALLOW
  const onLoad = () => {
    if (!paused && shown !== null && status.phase === 'connecting') report({ phase: 'live' })
  }
  frame.addEventListener('load', onLoad)

  const show = (grant) => {
    latest = grant
    if (paused) {
      report({ mode: grant.mode })
      return
    }
    if (grant.ticket === shown) {
      report({ phase: frame.src === '' ? 'connecting' : 'live', mode: grant.mode })
      return
    }
    shown = grant.ticket
    serial += 1
    report({ phase: 'connecting', mode: grant.mode })
    frame.src = viewerUrl(root, grant, serial)
  }

  const onMessage = (event) => {
    let message
    try {
      message = JSON.parse(event.data)
    } catch {
      return
    }
    switch (message?.type) {
      case 'hello':
        resume = message.resume
        break
      case 'state':
        report({ controller: message.controller, mine: message.mine === true })
        break
      case 'view':
        if (message.mode === 'watch' && wanted === 'control' && !status.mine) {
          wanted = 'watch'
          send({ type: 'take' })
        }
        show(message)
        break
      case 'ended':
        wanted = 'watch'
        report({ ended: message.reason })
        break
      case 'error':
        report({ phase: 'error' })
        break
      default:
        break
    }
  }

  const connect = () => {
    clearTimeout(retryTimer)
    if (destroyed) return
    const query = new URLSearchParams()
    if (sessionId) query.set('session', sessionId)
    if (resume) query.set('resume', resume)
    if (help) query.set('help', '1')
    const url = new URL(`status${query.size > 0 ? `?${query}` : ''}`, root)
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    const current = new WebSocket(url)
    socket = current
    current.onmessage = onMessage
    current.onopen = () => { failures = 0 }
    current.onclose = () => {
      if (socket !== current || destroyed) return
      socket = undefined
      failures += 1
      wanted = 'watch'
      report({ phase: failures > 2 ? 'error' : 'connecting' })
      retryTimer = setTimeout(connect, RETRY_MS[Math.min(failures - 1, RETRY_MS.length - 1)])
    }
  }

  onStatus(status)
  connect()

  return {
    setMode(next) {
      if (next === 'control') {
        report({ ended: null })
        send({ type: 'take' })
      } else {
        send({ type: 'give' })
      }
    },
    pause() {
      if (paused) return
      paused = true
      shown = null
      frame.src = 'about:blank'
    },
    resume() {
      if (!paused) return
      paused = false
      if (latest !== null) show(latest)
    },
    retry() {
      failures = 0
      if (socket !== undefined) {
        socket.onclose = null
        socket.close(1000)
        socket = undefined
      }
      connect()
    },
    destroy() {
      destroyed = true
      clearTimeout(retryTimer)
      frame.removeEventListener('load', onLoad)
      if (socket !== undefined) {
        socket.onclose = null
        socket.close(1000)
      }
      frame.src = 'about:blank'
    },
  }
}
