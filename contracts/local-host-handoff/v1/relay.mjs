import { readFileSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { createHash, timingSafeEqual } from 'node:crypto'

const digest = value => createHash('sha256').update(value).digest('hex')
const loopback = value => /^http:\/\/(localhost|127\.0\.0\.1):[0-9]+$/.test(value)
function entries(environment) {
  if (environment.NODE_ENV !== 'development' || environment.JENFU_LOCAL_HOST_MODE !== 'integrated' ||
    environment.K_SERVICE || environment.K_REVISION) throw new Error('local_relay_disabled')
  const file = environment.JENFU_LOCAL_HOST_RELAY_FILE
  if (!file || !isAbsolute(file)) throw new Error('local_relay_unconfigured')
  const value = JSON.parse(readFileSync(file, 'utf8'))
  if (value.contractVersion !== 'jenfu.local-host-relay.v1' || !Array.isArray(value.bindings)) throw new Error('local_relay_invalid')
  for (const b of value.bindings) {
    if (!loopback(b.sourceOrigin) || !loopback(b.targetOrigin) || b.sourceOrigin === b.targetOrigin ||
      !['orgmaster', 'platform', 'ai-pdm', 'fms', 'projed', 'grease-trap'].includes(b.sourceApp) ||
      !['orgmaster', 'platform', 'ai-pdm', 'fms', 'projed', 'grease-trap'].includes(b.targetApp) ||
      b.sourceApp === b.targetApp || !/^\/api\/internal\/[a-z0-9/-]+$/.test(b.path) ||
      !/^[a-f0-9]{64}$/.test(b.tokenHash)) throw new Error('local_relay_invalid')
  }
  return value.bindings
}
export function relayToken({ sourceApp, sourceOrigin, targetOrigin, path }, environment = process.env) {
  const matches = entries(environment).filter(b => b.sourceApp === sourceApp && b.sourceOrigin === sourceOrigin && b.targetOrigin === targetOrigin && b.path === path)
  if (matches.length !== 1 || !/^[A-Za-z0-9_-]{43}$/.test(matches[0].token ?? '') ||
    digest(matches[0].token) !== matches[0].tokenHash) throw new Error('local_relay_binding_invalid')
  return matches[0].token
}
export function verifyRelay(request, { sourceApp, targetApp, targetOrigin }, environment = process.env) {
  const url = new URL(request.url), expected = new URL(targetOrigin)
  if (request.method !== 'POST' || url.search || request.headers.get('host') !== expected.host ||
    request.headers.get('x-jenfu-local-relay') !== 'jenfu.local-host-relay.v1' ||
    request.headers.has('x-forwarded-host') && request.headers.get('x-forwarded-host') !== expected.host) throw new Error('local_relay_request_invalid')
  const matches = entries(environment).filter(b => b.sourceApp === sourceApp && b.targetApp === targetApp &&
    b.targetOrigin === targetOrigin && b.path === url.pathname)
  const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.get('authorization') ?? '')?.[1]
  if (matches.length !== 1 || !token || !timingSafeEqual(Buffer.from(digest(token), 'hex'), Buffer.from(matches[0].tokenHash, 'hex'))) throw new Error('local_relay_caller_invalid')
  return true
}
