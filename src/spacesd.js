import { readFile } from 'node:fs/promises'
import { decodeMessage, encodeMessage, grpcWebFrame, message, number, parseGrpcWebResponse, text } from './proto.js'

export const POLICY = Object.freeze({ view_only: 1, allow_activation: 3 })

const CALL_TIMEOUT_MS = 10_000

export const UNAUTHENTICATED = 16

export class SpacesdError extends Error {
  constructor(message, status) {
    super(message)
    this.name = 'SpacesdError'
    this.status = status
  }
}

export function createSpacesd({ endpoint, tokenFile, fetch = globalThis.fetch, readToken }) {
  const base = endpoint.replace(/\/+$/, '')
  const token = readToken ?? (async path => (await readFile(path, 'utf8')).trim())

  async function call(service, method, body) {
    const secret = await token(tokenFile).catch((error) => {
      throw new SpacesdError(`cannot read the cua-spacesd token file (${error.code ?? 'error'})`)
    })
    if (secret === '') throw new SpacesdError('the cua-spacesd token file is empty')
    let response
    try {
      response = await fetch(`${base}/cua.env.v1.${service}/${method}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/grpc-web+proto',
          'x-grpc-web': '1',
          'x-cua-env-authorization': `Bearer ${secret}`,
        },
        body: grpcWebFrame(body),
        signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
      })
    } catch (error) {
      throw new SpacesdError(`cua-spacesd is not reachable at ${base} (${error.cause?.code ?? error.name})`)
    }
    if (!response.ok) throw new SpacesdError(`cua-spacesd answered HTTP ${response.status} to ${method}`)
    const parsed = parseGrpcWebResponse(Buffer.from(await response.arrayBuffer()), response.headers)
    if (parsed.status !== 0) {
      throw new SpacesdError(`cua-spacesd ${method} failed (status ${parsed.status}): ${parsed.statusMessage}`, parsed.status)
    }
    return decodeMessage(parsed.message ?? Buffer.alloc(0))
  }

  return {
    base,

    async createViewerTicket(options) {
      return decodeViewerTicket(await call('SystemService', 'CreateViewerTicket', encodeViewerTicket(options)))
    },
  }
}

export function encodeViewerTicket({ policy, clipboard, filesRoot, audioUplink, ttlSeconds, name }) {
  const policyValue = POLICY[policy]
  if (policyValue === undefined) throw new Error(`unknown viewer policy ${JSON.stringify(policy)}`)
  return encodeMessage([
    [1, 'message', encodeMessage([[1, 'varint', ttlSeconds]])],
    [2, 'varint', policyValue],
    [3, 'varint', clipboard ? 1 : 0],
    [4, 'string', filesRoot],
    [5, 'varint', audioUplink ? 1 : 0],
    [6, 'message', encodeMessage([[1, 'string', 'dsh-owner'], [2, 'string', name], [4, 'varint', 1]])],
  ])
}

export function decodeViewerTicket(fields) {
  const ticket = text(fields, 1)
  if (ticket === '') throw new SpacesdError('cua-spacesd returned no viewer ticket')
  const expires = message(fields, 2)
  const fragment = new URLSearchParams(text(fields, 3).split('#')[1] ?? '')
  fragment.delete('ticket')
  return { ticket, expiresAt: number(expires, 1) * 1000, hints: fragment.toString() }
}

export function decodeOpenMedia(fields) {
  const sessionId = text(fields, 1)
  const ticket = text(fields, 2)
  return sessionId === '' || ticket === '' ? undefined : { sessionId, ticket }
}
