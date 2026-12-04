import { randomBytes } from 'node:crypto'

export const MODES = Object.freeze(['watch', 'control'])

const REFRESH_MARGIN_MS = 10 * 60 * 1000
const VIEWER_TICKET_SECONDS = 60 * 60

export function createTicketBook({ spacesd, features, now = Date.now }) {
  const viewer = new Map()
  const relay = new Map()
  const media = new Map()
  const revokeListeners = new Set()

  const scope = mode => mode === 'control'
    ? { policy: 'allow_activation', clipboard: features.clipboard, filesRoot: features.filesRoot, audioUplink: features.microphone }
    : { policy: 'view_only', clipboard: false, filesRoot: '', audioUplink: false }

  return {
    async viewerTicket(mode) {
      const cached = viewer.get(mode)
      if (cached !== undefined) {
        const current = await cached
        if (current.expiresAt - now() > REFRESH_MARGIN_MS) return current
        if (viewer.get(mode) === cached) viewer.delete(mode)
      }
      if (!viewer.has(mode)) {
        const minting = spacesd.createViewerTicket({ ...scope(mode), ttlSeconds: VIEWER_TICKET_SECONDS, name: 'Owner' })
        viewer.set(mode, minting)
        minting.catch(() => { if (viewer.get(mode) === minting) viewer.delete(mode) })
      }
      return viewer.get(mode)
    },

    invalidate(mode) {
      viewer.delete(mode)
    },

    issue(grant) {
      const token = randomBytes(32).toString('base64url')
      relay.set(token, { ...grant })
      return token
    },

    lookup(token) {
      return typeof token === 'string' ? relay.get(token) : undefined
    },

    revoke(token) {
      if (!relay.delete(token)) return
      for (const [ticket, binding] of media) if (binding.relayToken === token) media.delete(ticket)
      for (const listener of revokeListeners) listener(token)
    },

    revokeHolder(holderId, mode) {
      for (const [token, grant] of [...relay]) {
        if (grant.holderId === holderId && (mode === undefined || grant.mode === mode)) this.revoke(token)
      }
    },

    bindMedia(mediaTicket, relayToken, sessionId) {
      if (relay.has(relayToken)) media.set(mediaTicket, { relayToken, sessionId })
    },

    media(mediaTicket) {
      const binding = media.get(mediaTicket)
      const grant = binding === undefined ? undefined : relay.get(binding.relayToken)
      return grant === undefined ? undefined : { ...binding, grant }
    },

    onRevoke(listener) {
      revokeListeners.add(listener)
      return () => revokeListeners.delete(listener)
    },
  }
}
