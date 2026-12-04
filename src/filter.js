export const MAX_CLIENT_MESSAGE_BYTES = 64 * 1024

const WATCH_TYPES = Object.freeze(['request_keyframe', 'get_stats', 'frame_ack', 'ping'])
const CONTROL_TYPES = Object.freeze([...WATCH_TYPES, 'interactive_input', 'set_window_geometry', 'audio_uplink_state'])

export const ALLOWED_TYPES = Object.freeze({ watch: WATCH_TYPES, control: CONTROL_TYPES })

export function checkClientMessage(data, binary, mode, sessionId) {
  if (binary) {
    if (mode !== 'control') return { ok: false, reason: 'binary messages are not accepted on a watch socket' }
    return { ok: true, type: 'audio', data, binary: true }
  }
  const text = typeof data === 'string' ? data : data.toString('utf8')
  if (Buffer.byteLength(text) > MAX_CLIENT_MESSAGE_BYTES) return { ok: false, reason: 'message too large' }
  let value
  try {
    value = JSON.parse(text)
  } catch {
    return { ok: false, reason: 'not JSON' }
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return { ok: false, reason: 'not an object' }
  const { type, payload } = value
  if (typeof type !== 'string' || !ALLOWED_TYPES[mode]?.includes(type)) {
    return { ok: false, reason: `type ${JSON.stringify(type)} is not allowed on a ${mode} socket` }
  }
  if (payload !== undefined && (payload === null || typeof payload !== 'object' || Array.isArray(payload))) {
    return { ok: false, reason: 'payload is not an object' }
  }
  if (payload?.session_id !== undefined && payload.session_id !== sessionId) {
    return { ok: false, reason: 'message names another media session' }
  }
  return { ok: true, type, data: JSON.stringify(payload === undefined ? { type } : { type, payload }), binary: false }
}
