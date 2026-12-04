import WebSocket from 'ws'
import { checkClientMessage } from './filter.js'

export const MAX_BUFFERED_BYTES = 4 * 1024 * 1024

export const CLOSE = Object.freeze({
  CONTROL_ENDED: 4100,
  UPSTREAM_FAILED: 4502,
})

export function videoKeyframe(data) {
  if (data.length < 8 || data[0] !== 0) return undefined
  const length = data.readUInt32BE(0)
  if (8 + length > data.length) return undefined
  try {
    const header = JSON.parse(data.subarray(8, 8 + length).toString('utf8'))
    return header?.direction === 'video' ? header.message?.keyframe === true : undefined
  } catch {
    return undefined
  }
}

export function mediaTicketOf(url, protocols) {
  const query = new URL(url ?? '/', 'http://relay.invalid').searchParams.get('ticket')
  if (query) return query
  for (const offered of (protocols ?? '').split(',')) {
    const name = offered.trim()
    if (name.startsWith('cua.ticket.')) return name.slice('cua.ticket.'.length)
  }
  return undefined
}

export function pipeMedia({ browser, mode, sessionId, onInput = () => {}, connect, logger }) {
  let closed = false
  let skipping = false
  const pending = []
  const upstream = connect()

  const close = (code = 1000, reason = '') => {
    if (closed) return
    closed = true
    if (browser.readyState === browser.OPEN || browser.readyState === browser.CONNECTING) browser.close(code, reason)
    upstream.terminate()
  }

  browser.on('close', () => close())
  browser.on('error', () => close(1011))
  browser.on('message', (data, binary) => {
    const checked = checkClientMessage(data, binary, mode, sessionId)
    if (!checked.ok) {
      logger.debug('dropped a browser media message: %s', checked.reason)
      return
    }
    if (checked.type === 'interactive_input') onInput()
    if (upstream.readyState === WebSocket.OPEN) upstream.send(checked.data, { binary: checked.binary })
    else if (upstream.readyState === WebSocket.CONNECTING) pending.push(checked)
  })

  upstream.on('open', () => {
    for (const message of pending.splice(0)) upstream.send(message.data, { binary: message.binary })
  })
  upstream.on('message', (data, binary) => {
    if (browser.readyState !== browser.OPEN) return
    if (!binary) {
      browser.send(data, { binary: false })
      return
    }
    const keyframe = videoKeyframe(data)
    if (keyframe !== undefined) {
      if (skipping && !keyframe) return
      if (!skipping && !keyframe && browser.bufferedAmount > MAX_BUFFERED_BYTES) {
        skipping = true
        upstream.send(JSON.stringify({ type: 'request_keyframe', payload: { session_id: sessionId } }))
        return
      }
      skipping = false
    }
    browser.send(data, { binary: true })
  })
  upstream.on('close', (code, reason) => {
    close(code >= 4000 && code < 5000 ? code : CLOSE.UPSTREAM_FAILED, String(reason).slice(0, 120))
  })
  upstream.on('error', (error) => {
    logger.warn('media socket error: %s', error.message)
    close(CLOSE.UPSTREAM_FAILED, 'desktop stream unavailable')
  })

  return { close }
}
