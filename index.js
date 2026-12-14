import WebSocket, { WebSocketServer } from 'ws'
import { Config } from './src/config.js'
import { createControl, fileWriter } from './src/control.js'
import { MAX_CLIENT_MESSAGE_BYTES } from './src/filter.js'
import { MEDIA_PATH, PREFIX, STATUS_PATH, admitOwner, createPageHandler, pageAuth, refuseUpgrade, statusQuery } from './src/http.js'
import { keepAlive } from './src/keepalive.js'
import { CLOSE, mediaTicketOf, pipeMedia } from './src/media.js'
import { createNotifier } from './src/notify.js'
import { createSpacesd } from './src/spacesd.js'
import { createViews } from './src/status.js'
import { createTicketBook } from './src/tickets.js'
import { createViewerProxy } from './src/viewer.js'

export const name = 'dsh-desktop-view'
export const inject = ['webServer', 'connection']
export { Config }

const MAX_MEDIA_MESSAGE_BYTES = 1024 * 1024

export function apply(ctx, config) {
  const logger = ctx.logger('desktop-view')
  const spacesd = createSpacesd({ endpoint: config.endpoint, tokenFile: config.tokenFile })
  const write = fileWriter(config.stateFile)
  const control = createControl({
    idleMs: config.idleSeconds * 1000,
    persist: state => write(state).catch(error => logger.warn('could not write %s: %s', config.stateFile, error.message)),
  })
  const notify = createNotifier({ ctx, mode: config.notifyAgent, stateFile: config.stateFile, logger })
  const tickets = createTicketBook({
    spacesd,
    features: { clipboard: config.clipboard, filesRoot: config.filesRoot, microphone: config.microphone },
  })
  const mediaUrl = new URL('media', `${spacesd.base}/`)
  mediaUrl.protocol = mediaUrl.protocol === 'https:' ? 'wss:' : 'ws:'

  ctx.effect(() => {
    const unsubscribe = control.subscribe((state, change) => { notify(state, change) })
    const views = createViews({ control, tickets, viewer: { maxFps: config.maxFps }, logger })
    const media = new Map()
    const statusServer = new WebSocketServer({ noServer: true, maxPayload: MAX_CLIENT_MESSAGE_BYTES, perMessageDeflate: false })
    const mediaServer = new WebSocketServer({
      noServer: true,
      maxPayload: MAX_MEDIA_MESSAGE_BYTES,
      perMessageDeflate: false,
      handleProtocols: offered => (offered.has('rcdp.v2') ? 'rcdp.v2' : false),
    })
    control.flush()

    const stopRevoke = tickets.onRevoke((token) => {
      for (const [piped, owner] of media) if (owner === token) piped.close(CLOSE.CONTROL_ENDED, 'control ended')
    })

    const viewer = createViewerProxy({ endpoint: config.endpoint, tickets, touch: id => control.touch(id), logger })
    const disposePage = ctx.webServer.register({
      kind: 'prefix',
      path: PREFIX,
      auth: pageAuth,
      handler: createPageHandler({ connection: ctx.connection, viewer }),
    })

    const disposeStatus = ctx.webServer.registerUpgrade({
      path: STATUS_PATH,
      handler(req, socket, head, peer) {
        const admitted = admitOwner(ctx.connection, req, peer)
        if (!admitted.ok) return refuseUpgrade(socket, admitted.status)
        statusServer.handleUpgrade(req, socket, head, (browser) => {
          views.attach(browser, statusQuery(req.url))
        })
      },
    })

    const disposeMedia = ctx.webServer.registerUpgrade({
      path: MEDIA_PATH,
      handler(req, socket, head, peer) {
        const admitted = admitOwner(ctx.connection, req, peer)
        if (!admitted.ok) return refuseUpgrade(socket, admitted.status)
        const ticket = mediaTicketOf(req.url, req.headers['sec-websocket-protocol'])
        const binding = ticket === undefined ? undefined : tickets.media(ticket)
        if (binding === undefined) return refuseUpgrade(socket, 401)
        mediaServer.handleUpgrade(req, socket, head, (browser) => {
          const url = new URL(mediaUrl)
          url.searchParams.set('ticket', ticket)
          const piped = pipeMedia({
            browser,
            mode: binding.grant.mode,
            sessionId: binding.sessionId,
            onInput: () => control.touch(binding.grant.holderId),
            connect: () => new WebSocket(url, ['rcdp.v2'], { perMessageDeflate: false }),
            logger,
          })
          media.set(piped, binding.relayToken)
          keepAlive(browser)
          browser.once('close', () => media.delete(piped))
        })
      },
    })

    return async () => {
      disposeMedia()
      disposeStatus()
      disposePage()
      stopRevoke()
      views.closeAll()
      for (const piped of media.keys()) piped.close(1001, 'stopped')
      statusServer.close()
      mediaServer.close()
      unsubscribe()
      await control.flush()
    }
  }, 'desktop-view.relay()')
}
