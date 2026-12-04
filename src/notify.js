import { randomUUID } from 'node:crypto'

export const NOTIFY_MODES = Object.freeze(['wake', 'quiet', 'off'])
export const SOURCE_KIND = 'desktop-view'

const RELEASE_WORDING = Object.freeze({
  released: 'gave the desktop back',
  idle: 'stopped using the desktop (idle timeout)',
  disconnected: 'closed the desktop view',
  stopped: 'lost control (the desktop view stopped)',
})

export function noticeText(change, stateFile) {
  if (change.kind === 'taken') {
    return `The owner took control of the desktop. Leave the mouse, keyboard and browser alone until it is given back (state: ${stateFile}).`
  }
  return `The owner ${RELEASE_WORDING[change.reason] ?? RELEASE_WORDING.released}. You may use the desktop again; take a screenshot first.`
}

export function noticeSummary(change) {
  return change.kind === 'taken' ? 'Owner took control' : 'Owner gave control back'
}

export function shouldWake(change, mode, agent) {
  if (mode !== 'wake' || change.kind !== 'released') return false
  return change.help === true || (agent?.status !== undefined && agent.status !== 'idle')
}

export function createNotifier({ ctx, mode, stateFile, logger }) {
  return async (_state, change) => {
    if (mode === 'off' || change.sessionId === null) return
    if (change.kind === 'released' && change.reason === 'replaced') return
    const message = {
      id: randomUUID(),
      role: 'user',
      content: [{ type: 'text', text: noticeText(change, stateFile) }],
      source: { kind: SOURCE_KIND, form: 'notice', summary: noticeSummary(change), change: change.kind },
    }
    const deliver = async () => {
      const live = ctx.get('agents')?.get(change.sessionId)
      const wake = shouldWake(change, mode, live)
      const agent = live ?? (wake ? await resolve(ctx, change.sessionId) : undefined)
      if (agent === undefined) return
      if (wake) agent.steer(message)
      else agent.inject(message)
    }
    try {
      const agents = ctx.get('agents')
      await (agents === undefined ? deliver() : agents.withoutInitiator(deliver))
    } catch (error) {
      logger.warn('could not tell session %s about the desktop: %s', change.sessionId, error instanceof Error ? error.message : String(error))
    }
  }
}

async function resolve(ctx, sessionId) {
  const controller = ctx.get('sessionController')
  if (controller === undefined) return undefined
  const resolved = await controller.resolveAgent(sessionId)
  if ('error' in resolved) throw resolved.error
  return resolved.agent
}
