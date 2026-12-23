import { stagingFmsMarker } from './stagingFinancialCatalogGate'
import { ssoReturnTo } from '../src/auth/ssoReturnTo'
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { GoogleAuth, Impersonated } from 'google-auth-library'
import type { OrgmasterAuthRuntime } from './orgmasterAuthApi'
import { ORGMASTER_SESSION_COOKIE, ORGMASTER_SESSION_MAX_AGE_SECONDS } from './orgmasterAuthConfig'
import { createOpaqueSessionToken, hashSessionToken, readSessionToken, sessionCookie, localCookieName } from './orgmasterAuthCookies'

const COOKIE = '__Host-jenfu_sso_tx'
// HTTP loopback development cannot use a __Host- cookie without Secure.
// Keep local applications distinct because cookies do not isolate by port.
function transactionCookieName(secure: boolean,origin?:string,environment=process.env) { return localCookieName(secure?COOKIE:'orgmaster_sso_tx',origin,environment) }
const MAX_RETURN_TO = 1024
const SSO_TRANSACTION_TTL_MS = 15 * 60_000
const SSO_TRANSACTION_TTL_SECONDS = SSO_TRANSACTION_TTL_MS / 1000
const IMPERSONATE_SERVICE_ACCOUNT_ENV = 'JENFU_SSO_IMPERSONATE_SERVICE_ACCOUNT'
const CLOUD_PLATFORM_SCOPE = 'https://www.googleapis.com/auth/cloud-platform'

type Tx = { state: string; verifier: string; returnTo: string; issuer: string; clientId: 'orgmaster'; expiresAt: number; reauthBinding?: string }
type Handoff = {
  contractVersion: 'jenfu.sso-handoff.v2'
  issuer: string
  audience: string
  identity: { identityIssuer: string; identitySubject: string; principalId: string; employeeId: string }
  authentication: { authenticatedAt: string; email: string; emailVerified: boolean; signInProvider: string; secondFactor: 'totp' | null; assuranceLevel: 'aal1' | 'aal2' }
  authState: { authEpoch: number; revokedBefore: string | null }
  sourceSessionExpiresAt: string
  issuedAt: string
  expiresAt: string
}
const LOCAL_PERSISTENT_COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60

class BrokerExchangeFailure extends Error {
  constructor(readonly status: number, readonly publicCode: string) { super('broker exchange failed') }
}

const BROKER_PUBLIC_FAILURES = new Map<string, number>([
  ['sso_reauthentication_required', 401],
  ['sso_access_denied', 403],
  ['sso_principal_stale', 403],
  ['sso_code_invalid', 400],
  ['sso_code_expired', 400],
  ['sso_code_consumed', 400],
  ['sso_pkce_invalid', 400],
])

export type OrgmasterSsoHandoffDependencies = {
  environment?: NodeJS.ProcessEnv
  now?: () => number
  randomBytes?: (size: number) => Buffer
  fetch?: typeof fetch
  serviceToken?: (audience: string) => Promise<string>
}

function write(response: ServerResponse, status: number, body: unknown, id: string, cookies?: string[]) {
  response.statusCode = status
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('Referrer-Policy', 'no-referrer')
  response.setHeader('X-Correlation-Id', id)
  if (cookies?.length) response.setHeader('Set-Cookie', cookies)
  response.end(JSON.stringify(body))
}

function error(response: ServerResponse, status: number, code: string, id: string, cookies?: string[]) { write(response, status, { code, correlationId: id }, id, cookies) }

function exactObject(value: unknown, keys: readonly string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const object = value as Record<string, unknown>
  return Object.keys(object).length === keys.length && keys.every((key) => Object.prototype.hasOwnProperty.call(object, key))
}

function isActiveSession(session: { expiresAt: string; revokedAt: string | null; localPersistent?: boolean; localPolicyVersion?: string | null }, nowMs: number) {
  const expiresAt = Date.parse(session.expiresAt)
  return !session.revokedAt && (session.localPersistent === true && session.localPolicyVersion === 'jenfu.local-session-policy.v1' || Number.isFinite(expiresAt) && expiresAt > nowMs)
}

function callbackFailure(errorValue: unknown) {
  if (errorValue instanceof BrokerExchangeFailure) return { status: errorValue.status, code: errorValue.publicCode }
  const code = errorValue instanceof Error ? errorValue.message : ''
  if (code === 'handoff invalid' || code === 'handoff expired') return { status: 400, code: 'sso_code_invalid' }
  if (code === 'stale handoff') return { status: 403, code: 'sso_principal_stale' }
  if (code === 'handoff factor invalid') return { status: 401, code: 'auth_token_invalid' }
  return { status: 502, code: 'sso_dependency_unavailable' }
}

async function brokerFailure(response: Response) {
  let code = ''
  try {
    const body = await response.text()
    if (Buffer.byteLength(body, 'utf8') <= 4096) {
      const parsed = JSON.parse(body) as { code?: unknown }
      if (typeof parsed?.code === 'string') code = parsed.code
    }
  } catch { /* fixed generic failure below */ }
  const expectedStatus = BROKER_PUBLIC_FAILURES.get(code)
  if (expectedStatus !== undefined && response.status === expectedStatus) throw new BrokerExchangeFailure(expectedStatus, code)
  throw new Error('broker exchange unavailable')
}

function cookieValue(header: string | undefined, secure: boolean,origin?:string,environment=process.env) {
  const name = transactionCookieName(secure,origin,environment)
  const items = header?.split(';').map((value) => value.trim()).filter((value) => value.startsWith(`${name}=`)) ?? []
  const item = items.length === 1 ? items[0] : null
  if (!item) return null
  try { return decodeURIComponent(item.slice(name.length + 1)) } catch { return null }
}

// Bind only explicit reauthentication to one browser session. Never put the
// bearer token or its stable database lookup key into the transaction.
function reauthSession(header: string | undefined, origin: URL, secret: string, state: string) {
  const name = localCookieName(ORGMASTER_SESSION_COOKIE, origin)
  if (header?.split(';').filter(part => part.split('=', 1)[0].trim() === name).length !== 1) return null
  const token = readSessionToken(header, origin)
  if (!token) return null
  const hash = hashSessionToken(secret, token)
  const binding = createHmac('sha256', secret).update('orgmaster-reauth-v1\0').update(state).update('\0').update(hash).digest('base64url')
  return { hash, binding }
}

function transactionCookiePresent(header: string | undefined, secure: boolean,origin?:string,environment=process.env) {
  const selected=transactionCookieName(secure,origin,environment)
  const names = selected!==(secure?COOKIE:'orgmaster_sso_tx')?[selected]:[selected, secure ? 'orgmaster_sso_tx' : COOKIE]
  return header?.split(';').map((value) => value.trim())
    .some((value) => names.some((name) => value.startsWith(`${name}=`))) ?? false
}

function sign(value: string, secret: string) {
  return createHmac('sha256', secret).update('jenfu-sso-transaction-v1\0').update(value).digest('base64url')
}

function encodeTx(tx: Tx, secret: string) {
  const payload = Buffer.from(JSON.stringify(tx), 'utf8').toString('base64url')
  return `${payload}.${sign(payload, secret)}`
}

function decodeTx(value: string | null, secret: string, now: number, origin: string): { tx: Tx; expired: boolean } | null {
  if (!value) return null
  const separator = value.lastIndexOf('.')
  if (separator <= 0) return null
  const payload = value.slice(0, separator)
  const expected = Buffer.from(sign(payload, secret))
  const actual = Buffer.from(value.slice(separator + 1))
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null
  try {
    const tx = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Tx
    if (tx.clientId !== 'orgmaster' || !/^[A-Za-z0-9_-]{22,256}$/u.test(tx.state) || !/^[A-Za-z0-9_-]{43,128}$/u.test(tx.verifier) || !Number.isSafeInteger(tx.expiresAt)) return null
    if (!tx.returnTo.startsWith('/') || tx.returnTo.startsWith('//') || tx.returnTo.includes('\\') || tx.returnTo.length > MAX_RETURN_TO) return null
    tx.returnTo = ssoReturnTo(tx.returnTo, origin)
    return { tx, expired: tx.expiresAt <= now }
  } catch { return null }
}

function clearCookie(secure: boolean,origin?:string,environment=process.env) { return `${transactionCookieName(secure,origin,environment)}=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}` }
function returnToLogin(response: ServerResponse, origin: string, returnTo: string, code: string, id: string, secure: boolean,environment=process.env) {
  const target = new URL('/login', origin)
  target.searchParams.set('auth_error', code)
  target.searchParams.set('returnTo', returnTo)
  response.statusCode = 303
  response.setHeader('Location', target.toString())
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('Referrer-Policy', 'no-referrer')
  response.setHeader('X-Correlation-Id', id)
  response.setHeader('Set-Cookie', clearCookie(secure,origin,environment))
  response.end()
}
function transactionCookie(value: string, secure: boolean, maxAge = SSO_TRANSACTION_TTL_SECONDS,origin?:string,environment=process.env) { return `${transactionCookieName(secure,origin,environment)}=${encodeURIComponent(value)}; Max-Age=${maxAge}; Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}` }

function baseConfig(runtime: OrgmasterAuthRuntime, environment: NodeJS.ProcessEnv) {
  if (!runtime.configResult.configured || !runtime.epochs || !runtime.principals || !runtime.sessions) throw new Error('not configured')
  const env = environment
  const brokerOrigin = String(env.ORGMASTER_JENFU_SSO_BROKER_ORIGIN ?? '').trim()
  const phase = String(env.ORGMASTER_JENFU_SSO_HANDOFF_MODE ?? 'off').trim()
  if (!brokerOrigin || !['off', 'on'].includes(phase)) throw new Error('sso config invalid')
  const broker = new URL(brokerOrigin)
  if (env.JENFU_LOCAL_HOST_MODE === 'integrated'
    && (env.NODE_ENV !== 'development' || env.K_SERVICE || env.K_REVISION
      || broker.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(broker.hostname)
      || broker.origin !== brokerOrigin || runtime.configResult.config.secureCookie
      || runtime.configResult.config.publicBaseUrl.protocol !== 'http:'
      || !['localhost', '127.0.0.1'].includes(runtime.configResult.config.publicBaseUrl.hostname)
      || !/^[A-Za-z0-9_-]{43}$/.test(env.ORGMASTER_LOCAL_HOST_CALLER_TOKEN ?? ''))) {
    throw new Error('local integrated caller binding invalid')
  }
  if (broker.protocol !== 'https:' && !(environment.NODE_ENV === 'development' || environment.NODE_ENV === 'test') ) throw new Error('sso broker must use https')
  return { config: runtime.configResult.config, brokerOrigin: broker.origin, issuer: `${broker.origin}/api/sso`, phase: phase as 'off' | 'on', principals: runtime.principals, epochs: runtime.epochs, sessions: runtime.sessions }
}

function validImpersonationTarget(value: string | undefined) {
  const target = value?.trim()
  if (!target || !/^[^\s@]+@[^\s@]+\.gserviceaccount\.com$/u.test(target)) throw new Error('JENFU_SSO_IMPERSONATION_TARGET_INVALID')
  return target
}

function validLoopbackAudience(value: string, environment: NodeJS.ProcessEnv) {
  let parsed: URL
  try { parsed = new URL(value) } catch { throw new Error('JENFU_SSO_IMPERSONATION_AUDIENCE_INVALID') }
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/gu, '')
  const loopback = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1'
  if (environment.NODE_ENV !== 'development' || !['http:', 'https:'].includes(parsed.protocol) || !loopback || parsed.username || parsed.password || (parsed.pathname !== '/' && parsed.pathname !== '') || parsed.search || parsed.hash) throw new Error('JENFU_SSO_IMPERSONATION_AUDIENCE_INVALID')
  return parsed.origin
}

async function defaultServiceToken(audience: string, environment: NodeJS.ProcessEnv) {
  const configuredTarget = environment[IMPERSONATE_SERVICE_ACCOUNT_ENV]
  if (configuredTarget === undefined) {
    const auth = new GoogleAuth()
    const client = await auth.getIdTokenClient(audience)
    return client.idTokenProvider.fetchIdToken(audience)
  }
  if (environment.K_SERVICE !== undefined) throw new Error('JENFU_SSO_IMPERSONATION_CLOUD_RUN_FORBIDDEN')
  if (environment.NODE_ENV !== 'development') throw new Error('JENFU_SSO_IMPERSONATION_DEVELOPMENT_ONLY')
  const targetPrincipal = validImpersonationTarget(configuredTarget)
  const loopbackAudience = validLoopbackAudience(audience, environment)
  // google-auth-library resolves ADC from the default gcloud directory and does
  // not consistently honor CLOUDSDK_CONFIG. The isolated local SSO lane keeps
  // ADC in its task-specific gcloud directory, so bind that file explicitly.
  const configDirectory = environment.CLOUDSDK_CONFIG?.trim()
  if (configDirectory && !path.isAbsolute(configDirectory)) throw new Error('JENFU_SSO_ADC_CONFIG_INVALID')
  const auth = new GoogleAuth({
    scopes: [CLOUD_PLATFORM_SCOPE],
    ...(configDirectory ? { keyFilename: path.join(configDirectory, 'application_default_credentials.json') } : {}),
  })
  const sourceClient = await auth.getClient()
  const impersonated = new Impersonated({ sourceClient, targetPrincipal, targetScopes: [CLOUD_PLATFORM_SCOPE], lifetime: 300 })
  return impersonated.fetchIdToken(loopbackAudience)
}

export function parseHandoff(value: unknown, expectedIssuer: string, now: number): Handoff {
  const handoff = value as Handoff
  const sharedKeys = ['contractVersion', 'issuer', 'audience', 'identity', 'authentication', 'authState', 'sourceSessionExpiresAt', 'issuedAt', 'expiresAt']
  if (handoff?.contractVersion !== 'jenfu.sso-handoff.v2' || !exactObject(handoff, sharedKeys) ||
    !exactObject(handoff.identity, ['identityIssuer', 'identitySubject', 'principalId', 'employeeId']) ||
    !exactObject(handoff.authentication, ['authenticatedAt', 'email', 'emailVerified', 'signInProvider', 'secondFactor', 'assuranceLevel']) ||
    !exactObject(handoff.authState, ['authEpoch', 'revokedBefore']) ||
    handoff.issuer !== expectedIssuer || handoff.audience !== 'orgmaster' ||
    !handoff.identity.identityIssuer || !handoff.identity.identitySubject || !handoff.identity.principalId || !handoff.identity.employeeId ||
    !handoff.authentication.authenticatedAt || !handoff.authentication.email || handoff.authentication.emailVerified !== true ||
    !handoff.authentication.signInProvider || !['aal1', 'aal2'].includes(handoff.authentication.assuranceLevel) ||
    !Number.isSafeInteger(handoff.authState.authEpoch) || handoff.authState.authEpoch < 0 ||
    (handoff.authState.revokedBefore !== null && typeof handoff.authState.revokedBefore !== 'string') ||
    !handoff.sourceSessionExpiresAt || !handoff.expiresAt ||
    (handoff.authentication.secondFactor !== null && handoff.authentication.secondFactor !== 'totp') ||
    (handoff.authentication.assuranceLevel === 'aal2' && handoff.authentication.secondFactor === null)) throw new Error('handoff invalid')
  const authenticatedAt = Date.parse(handoff.authentication.authenticatedAt)
  const issuedAt = Date.parse(handoff.issuedAt)
  const sourceExpiresAt = Date.parse(handoff.sourceSessionExpiresAt)
  const expiresAt = Date.parse(handoff.expiresAt)
  const revokedBefore = handoff.authState.revokedBefore === null ? null : Date.parse(handoff.authState.revokedBefore)
  if (![authenticatedAt, issuedAt, sourceExpiresAt, expiresAt].every(Number.isFinite) ||
    (revokedBefore !== null && !Number.isFinite(revokedBefore)) ||
    authenticatedAt > now + 60_000 || issuedAt > now + 60_000 ||
    expiresAt <= now || sourceExpiresAt <= now ||
    expiresAt <= issuedAt || expiresAt > sourceExpiresAt || expiresAt - issuedAt > 60_000) throw new Error('handoff expired')
  if (handoff.authentication.secondFactor !== null && handoff.authentication.secondFactor !== 'totp') throw new Error('handoff factor invalid')
  return handoff
}

export async function handleOrgmasterSsoRequest(request: IncomingMessage, response: ServerResponse, runtime: OrgmasterAuthRuntime, id: string, dependencies: OrgmasterSsoHandoffDependencies = {}) {
  const url = new URL(request.url ?? '/', 'http://orgmaster.local')
  if (url.pathname !== '/api/auth/jenfu-sso/start' && url.pathname !== '/api/auth/jenfu-sso/callback') return false
  const environment = dependencies.environment ?? process.env
  const now = dependencies.now ?? Date.now
  const random = dependencies.randomBytes ?? randomBytes
  const fetchImpl = dependencies.fetch ?? fetch
  const getServiceToken = dependencies.serviceToken ?? ((audience: string) => defaultServiceToken(audience, environment))
  let setup
  try { setup = baseConfig(runtime, environment) } catch { error(response, 503, 'sso_server_not_configured', id); return true }
  if (setup.phase !== 'on') { error(response, 404, 'sso_request_invalid', id); return true }
  if (url.pathname.endsWith('/start')) {
    if (request.method !== 'GET') { error(response, 405, 'sso_request_invalid', id); return true }
    const reauth = url.searchParams.get('reauth')
    if (url.searchParams.getAll('reauth').length > 1 || (reauth !== null && reauth !== '1')) { error(response, 400, 'sso_request_invalid', id); return true }
    const returnTo = ssoReturnTo(url.searchParams.get('returnTo') ?? '/', setup.config.publicBaseUrl.origin)
    const state = random(16).toString('base64url')
    const verifier = random(32).toString('base64url')
    const callback = `${setup.config.publicBaseUrl.origin}/api/auth/jenfu-sso/callback`
    const authorize = new URL('/api/sso/authorize', setup.brokerOrigin)
    for (const [key, value] of [['response_type', 'code'], ['client_id', 'orgmaster'], ['redirect_uri', callback], ['state', state], ['code_challenge', createHash('sha256').update(verifier, 'ascii').digest('base64url')], ['code_challenge_method', 'S256']] as const) authorize.searchParams.set(key, value)
    if (reauth === '1') authorize.searchParams.set('prompt', 'login')
    const tx: Tx = { state, verifier, returnTo, issuer: setup.issuer, clientId: 'orgmaster', expiresAt: now() + SSO_TRANSACTION_TTL_MS }
    if (reauth === '1') tx.reauthBinding = reauthSession(request.headers.cookie, setup.config.publicBaseUrl, setup.config.sessionHashPepper, state)?.binding
    response.statusCode = 303
    response.setHeader('Location', authorize.toString())
    response.setHeader('Cache-Control', 'no-store')
    response.setHeader('Referrer-Policy', 'no-referrer')
    response.setHeader('X-Correlation-Id', id)
    response.setHeader('Set-Cookie', transactionCookie(encodeTx(tx, setup.config.sessionHashPepper), setup.config.secureCookie,undefined,setup.config.publicBaseUrl.origin,environment))
    response.end()
    return true
  }
  if (request.method !== 'GET') { error(response, 405, 'sso_request_invalid', id); return true }
  const rawTransaction = cookieValue(request.headers.cookie, setup.config.secureCookie,setup.config.publicBaseUrl.origin,environment)
  const decoded = decodeTx(rawTransaction, setup.config.sessionHashPepper, now(), setup.config.publicBaseUrl.origin)
  const state = url.searchParams.get('state')
  const code = url.searchParams.get('code')
  const refusal = url.searchParams.get('error')
  const issuer = url.searchParams.get('iss')
  const callbackKeys = url.searchParams.has('error') ? ['error', 'state', 'iss'] : ['code', 'state', 'iss']
  const exactCallback = [...url.searchParams.keys()].every((key) => callbackKeys.includes(key))
    && callbackKeys.every((key) => url.searchParams.getAll(key).length === 1)
    && !!state && /^[A-Za-z0-9_-]{22,256}$/u.test(state) && issuer === setup.issuer
    && (refusal !== null ? ['access_denied', 'temporarily_unavailable'].includes(refusal) : !!code && code.length <= 4096)
  if (!exactCallback) { error(response, 400, 'sso_request_invalid', id, [clearCookie(setup.config.secureCookie,setup.config.publicBaseUrl.origin,environment)]); return true }
  if (!decoded) {
    if (refusal !== null || transactionCookiePresent(request.headers.cookie, setup.config.secureCookie,setup.config.publicBaseUrl.origin,environment)) { error(response, 400, 'sso_request_invalid', id, [clearCookie(setup.config.secureCookie,setup.config.publicBaseUrl.origin,environment)]); return true }
    returnToLogin(response, setup.config.publicBaseUrl.origin, '/', 'sso_transaction_expired', id, setup.config.secureCookie,environment)
    return true
  }
  const { tx, expired } = decoded
  if (state !== tx.state || issuer !== tx.issuer) { error(response, 400, 'sso_request_invalid', id, [clearCookie(setup.config.secureCookie,setup.config.publicBaseUrl.origin,environment)]); return true }
  if (expired) {
    if (refusal !== null) { error(response, 400, 'sso_request_invalid', id, [clearCookie(setup.config.secureCookie,setup.config.publicBaseUrl.origin,environment)]); return true }
    returnToLogin(response, setup.config.publicBaseUrl.origin, tx.returnTo, 'sso_transaction_expired', id, setup.config.secureCookie,environment)
    return true
  }
  const denied = async () => {
    const { publicBaseUrl, sessionHashPepper, secureCookie } = setup.config
    const current = reauthSession(request.headers.cookie, publicBaseUrl, sessionHashPepper, tx.state)
    if (current && current.binding === tx.reauthBinding && now() < tx.expiresAt) {
      // A delayed Set-Cookie deletion could erase a new login in another tab.
      // Invalidate only this hash. /me will reject the old cookie on every read.
      try { await setup.sessions.revokeByHash(current.hash, 'sso_access_denied') }
      catch {
        error(response, 503, 'sso_dependency_unavailable', id)
        return
      }
    }
    returnToLogin(response, publicBaseUrl.origin, tx.returnTo, 'sso_access_denied', id, secureCookie, environment)
  }
  if (refusal !== null) {
    if (refusal === 'access_denied') await denied()
    else returnToLogin(response, setup.config.publicBaseUrl.origin, tx.returnTo, 'sso_dependency_unavailable', id, setup.config.secureCookie,environment)
    return true
  }
  try {
    const localCaller = environment.JENFU_LOCAL_HOST_MODE === 'integrated' ? environment.ORGMASTER_LOCAL_HOST_CALLER_TOKEN : undefined
    const token = localCaller ?? await getServiceToken(setup.brokerOrigin)
    const body = new URLSearchParams({ grant_type: 'authorization_code', code: code!, client_id: 'orgmaster', redirect_uri: `${setup.config.publicBaseUrl.origin}/api/auth/jenfu-sso/callback`, code_verifier: tx.verifier })
    const brokerResponse = await fetchImpl(`${setup.brokerOrigin}/api/sso/token`, { method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Jenfu-Service-Identity': `Bearer ${token}` }, body })
    if (!brokerResponse.ok) await brokerFailure(brokerResponse)
    const exchanged = await brokerResponse.json()
    const localHandoff = exchanged.contractVersion === 'jenfu.local-host-handoff.v1' || exchanged.contractVersion === 'jenfu.local-host-handoff.v2' || exchanged.contractVersion === 'jenfu.local-google-handoff.v1'
      ? parseOrgmasterLocalHostHandoff(exchanged, setup.issuer, now(), environment, setup.config.publicBaseUrl.origin) : null
    const handoff = localHandoff ? {
      ...localHandoff, authentication: localHandoff.googleProof ? {
        authenticatedAt: localHandoff.authenticatedAt, email: localHandoff.googleProof.email, emailVerified: true,
        signInProvider: 'google.com', secondFactor: localHandoff.googleProof.secondFactor,
        assuranceLevel: localHandoff.googleProof.secondFactor === 'totp' ? 'aal2' as const : 'aal1' as const,
      } : { authenticatedAt: localHandoff.authenticatedAt, secondFactor: null },
    } : parseHandoff(exchanged, setup.issuer, now())
    // The local handoff also carries a mapping revision and must check it.
    const issue = !localHandoff && setup.sessions.createFromHandoff
      ? setup.sessions.createFromHandoff.bind(setup.sessions) : null
    if (!issue) {
      const [principal, authState] = await Promise.all([
        setup.principals.resolveActivePrincipal(handoff.identity.identityIssuer, handoff.identity.identitySubject),
        setup.epochs.readPrincipalState(handoff.identity.principalId),
      ])
      if (principal.principalId !== handoff.identity.principalId || principal.employeeId !== handoff.identity.employeeId
        || localHandoff && String(principal.mappingVersion) !== localHandoff.mappingRevision
        || authState.authEpoch !== handoff.authState.authEpoch || (authState.revokedBefore && Date.parse(handoff.authentication.authenticatedAt) <= Date.parse(authState.revokedBefore))) throw new Error('stale handoff')
    }
    const existingToken = readSessionToken(request.headers.cookie,setup.config.publicBaseUrl)
    if (existingToken) {
      const existing = await setup.sessions.findByHash(hashSessionToken(setup.config.sessionHashPepper, existingToken))
      if (existing && isActiveSession(existing, now()) && existing.principalId !== handoff.identity.principalId) { error(response, 409, 'sso_account_conflict', id, [clearCookie(setup.config.secureCookie,setup.config.publicBaseUrl.origin,environment)]); return true }
    }
    const nowMs = now()
    let localDatabase = false
    try { const database = new URL(setup.config.postgresUrl); localDatabase = database.protocol.startsWith('postgres') && database.hostname === '127.0.0.1' && /^\/jenfu_local_[a-z0-9_]{3,51}$/u.test(database.pathname) } catch { /* fail closed */ }
    const localPersistent = !!localHandoff?.sessionPolicy && environment.JENFU_LOCAL_HOST_MODE === 'integrated' && environment.NODE_ENV === 'development'
      && !environment.K_SERVICE && !environment.K_REVISION && setup.config.publicBaseUrl.protocol === 'http:'
      && ['localhost','127.0.0.1'].includes(setup.config.publicBaseUrl.hostname) && localDatabase
    const sourceExpiry = localHandoff ? localHandoff.sourceSessionExpiresAt : handoff.sourceSessionExpiresAt
    const maxExpiry = localPersistent ? nowMs + ORGMASTER_SESSION_MAX_AGE_SECONDS * 1000
      : Math.min(nowMs + ORGMASTER_SESSION_MAX_AGE_SECONDS * 1000, typeof sourceExpiry === 'string' ? Date.parse(sourceExpiry) : Number.NaN)
    if (!Number.isFinite(maxExpiry) || maxExpiry <= nowMs) throw new Error('handoff expired')
    const localToken = createOpaqueSessionToken()
    // Preserve the age of a callback that crossed an OrgMaster permission change.
    const issuedAt = new Date(Math.min(nowMs, Date.parse(handoff.issuedAt))).toISOString()
    await (issue ?? setup.sessions.create.bind(setup.sessions))({ sessionIdHash: hashSessionToken(setup.config.sessionHashPepper, localToken), identityIssuer: handoff.identity.identityIssuer, identitySubject: handoff.identity.identitySubject, principalId: handoff.identity.principalId, employeeId: handoff.identity.employeeId, authEpoch: 0, sessionSchemaVersion: 2, epochKind: 'principal', principalAuthEpoch: handoff.authState.authEpoch, issuedAt, authenticatedAt: handoff.authentication.authenticatedAt, expiresAt: new Date(maxExpiry).toISOString(), assuranceLevel: handoff.authentication.secondFactor === 'totp' ? 'aal2' : 'aal1', localPersistent, localPolicyVersion: localPersistent ? 'jenfu.local-session-policy.v1' : null })
    const location = new URL(tx.returnTo, setup.config.publicBaseUrl.origin).toString()
    response.statusCode = 303
    response.setHeader('Location', location)
    response.setHeader('Cache-Control', 'no-store')
    response.setHeader('Referrer-Policy', 'no-referrer')
    response.setHeader('X-Correlation-Id', id)
    response.setHeader('Set-Cookie', [...(handoff.contractVersion === 'jenfu.sso-handoff.v2' ? stagingFmsMarker(environment,localToken,handoff,nowMs) : []), sessionCookie(localToken, setup.config.secureCookie, localPersistent ? LOCAL_PERSISTENT_COOKIE_MAX_AGE_SECONDS : Math.max(1, Math.floor((maxExpiry - nowMs) / 1000)),setup.config.publicBaseUrl), clearCookie(setup.config.secureCookie,setup.config.publicBaseUrl.origin,environment)])
    response.end()
  } catch (errorValue) {
    const failure = callbackFailure(errorValue)
    if (failure.code === 'sso_access_denied' && tx.reauthBinding) {
      await denied()
      return true
    }
    if (failure.status >= 500) {
      returnToLogin(response, setup.config.publicBaseUrl.origin, tx.returnTo, 'sso_dependency_unavailable', id, setup.config.secureCookie,environment)
      return true
    }
    error(response, failure.status, failure.code, id, [clearCookie(setup.config.secureCookie,setup.config.publicBaseUrl.origin,environment)])
  }
  return true
}
import { parseOrgmasterLocalHostHandoff } from './orgmasterLocalHostHandoff'
