import { hashSessionToken, localCookieName } from './orgmasterAuthCookies'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createOrgmasterAuthMiddleware, type OrgmasterAuthRuntime } from './orgmasterAuthApi'
import type { OrgmasterAuthConfig } from './orgmasterAuthConfig'
import { parseHandoff, type OrgmasterSsoHandoffDependencies } from './orgmasterSsoHandoff'
import v2Vectors from '../contracts/jenfu-sso-handoff/v2/conformance-vectors.json'
import type { OrgmasterSession } from './orgmasterSessionRepository'

const googleAuthMocks = vi.hoisted(() => ({
  GoogleAuth: vi.fn(),
  Impersonated: vi.fn(),
  getClient: vi.fn(),
  getIdTokenClient: vi.fn(),
  legacyFetchIdToken: vi.fn(),
  impersonatedFetchIdToken: vi.fn(),
}))
vi.mock('google-auth-library', async (importOriginal) => ({
  ...(await importOriginal<typeof import('google-auth-library')>()),
  GoogleAuth: googleAuthMocks.GoogleAuth,
  Impersonated: googleAuthMocks.Impersonated,
}))

const openServers: Array<ReturnType<typeof createServer>> = []
afterEach(async () => { await Promise.all(openServers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve())))) })

const now = Date.parse('2026-09-17T03:00:00.000Z')
const publicOrigin = 'https://orgmaster-stg-123456789.asia-east1.run.app'
const brokerOrigin = 'https://jenfu-platform-stg-123456789.asia-east1.run.app'

beforeEach(() => {
  vi.clearAllMocks()
  googleAuthMocks.GoogleAuth.mockImplementation(function () { return { getClient: googleAuthMocks.getClient, getIdTokenClient: googleAuthMocks.getIdTokenClient } })
  googleAuthMocks.Impersonated.mockImplementation(function () { return { fetchIdToken: googleAuthMocks.impersonatedFetchIdToken } })
  googleAuthMocks.getClient.mockResolvedValue({ sourceClient: true })
  googleAuthMocks.getIdTokenClient.mockResolvedValue({ idTokenProvider: { fetchIdToken: googleAuthMocks.legacyFetchIdToken } })
  googleAuthMocks.legacyFetchIdToken.mockResolvedValue('legacy-service-token')
  googleAuthMocks.impersonatedFetchIdToken.mockResolvedValue('google-signed-service-token')
})

function runtime() {
  const config: OrgmasterAuthConfig = {
    publicBaseUrl: new URL(publicOrigin), postgresUrl: 'postgres://test', sessionHashPepper: 'p'.repeat(32), firebaseProjectId: 'jenfu-platform-nonprod',
    identityIssuer: 'https://securetoken.google.com/jenfu-platform-nonprod', identityAudience: 'jenfu-platform-nonprod',
    firebasePublicConfig: { apiKey: 'public-api-key', authDomain: 'jenfu-platform-nonprod.firebaseapp.com', projectId: 'jenfu-platform-nonprod', appId: '1:2:web:abc' }, secureCookie: true,
  }
  const value: OrgmasterAuthRuntime = {
    configResult: { configured: true, config }, ssoHandoffEnabled: true,
    principals: { resolveActivePrincipal: vi.fn(async () => ({ principalId: 'principal-1', employeeId: 'employee-1', mappingVersion: 1, publishedAt: new Date(now).toISOString() })) },
    epochs: { read: vi.fn(async () => 7), readState: vi.fn(async () => ({ authEpoch: 7, revokedBefore: null })), readPrincipalState: vi.fn(async () => ({ authEpoch: 7, revokedBefore: null })) },
    sessions: { create: vi.fn(async (input) => ({ id: 'session-1', ...input, revokedAt: null })), findByHash: vi.fn(async () => null), revokeByHash: vi.fn(async () => undefined) },
  }
  return value
}

function handoff() {
  return {
    contractVersion: 'jenfu.sso-handoff.v2', issuer: `${brokerOrigin}/api/sso`, audience: 'orgmaster',
    identity: { identityIssuer: 'https://securetoken.google.com/jenfu-platform-nonprod', identitySubject: 'uid-1', principalId: 'principal-1', employeeId: 'employee-1' },
    authentication: { authenticatedAt: '2026-09-17T02:55:00.000Z', email: 'fixture@example.invalid', emailVerified: true, signInProvider: 'password', secondFactor: null, assuranceLevel: 'aal1' },
    authState: { authEpoch: 7, revokedBefore: null }, sourceSessionExpiresAt: '2026-09-17T04:00:00.000Z', issuedAt: '2026-09-17T02:59:30.000Z', expiresAt: '2026-09-17T03:00:30.000Z',
  }
}

async function listen(value: OrgmasterAuthRuntime, dependencies: OrgmasterSsoHandoffDependencies) {
  const middleware = createOrgmasterAuthMiddleware(() => value, false, dependencies)
  const server = createServer((request, response) => middleware(request, response, () => { response.statusCode = 404; response.end() }))
  openServers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('missing test address')
  return `http://127.0.0.1:${address.port}`
}

function dependencies(mode: 'off' | 'on', exchange = handoff()): OrgmasterSsoHandoffDependencies {
  return {
    environment: { NODE_ENV: 'production', ORGMASTER_JENFU_SSO_HANDOFF_MODE: mode, ORGMASTER_JENFU_SSO_BROKER_ORIGIN: brokerOrigin },
    now: () => now,
    randomBytes: (size) => Buffer.alloc(size, size),
    serviceToken: vi.fn(async () => 'google-signed-service-token'),
    fetch: vi.fn(async (_input, init) => {
      expect(init?.redirect).toBe('error')
      expect(new Headers(init?.headers).get('x-jenfu-service-identity')).toBe('Bearer google-signed-service-token')
      return new Response(JSON.stringify(exchange), { status: 200, headers: { 'content-type': 'application/json' } })
    }),
  }
}

describe('DEV-013 OrgMaster startup, health, direct start and callback', () => {
  it.each(['v1','central-v2','google-v1'] as const)('exchanges a local %s handoff once and creates the matching native session', async (wire) => {
    const persistent = wire !== 'v1'
    const google = wire === 'google-v1'
    const value = runtime()
    if (!value.configResult.configured) throw new Error('missing fixture config')
    value.configResult.config.publicBaseUrl = new URL('http://localhost:12010')
    value.configResult.config.postgresUrl = 'postgres://runtime@127.0.0.1/jenfu_local_test'
    value.configResult.config.secureCookie = false
    const broker = 'http://localhost:12000'
    const localToken = 't'.repeat(43)
    const deps: OrgmasterSsoHandoffDependencies = {
      environment: { NODE_ENV: 'development', JENFU_LOCAL_HOST_MODE: 'integrated',
        ORGMASTER_JENFU_SSO_HANDOFF_MODE: 'on', ORGMASTER_JENFU_SSO_BROKER_ORIGIN: broker,
        ORGMASTER_LOCAL_HOST_CALLER_TOKEN: localToken },
      now: () => now,
      serviceToken: vi.fn(async () => { throw new Error('unexpected Google caller') }),
      fetch: vi.fn(async (_url, init) => {
        expect(new Headers(init?.headers).get('x-jenfu-service-identity')).toBe('Bearer ' + localToken)
        return Response.json({
          contractVersion: google ? 'jenfu.local-google-handoff.v1' : persistent ? 'jenfu.local-host-handoff.v2' : 'jenfu.local-host-handoff.v1', issuer: broker + '/api/sso', audience: 'orgmaster', source: google ? 'google' : 'central-test',
          identity: { identityIssuer: 'urn:jenfu:local-principal-sandbox', identitySubject: 'local-active', principalId: 'principal-1', employeeId: 'employee-1' },
          mappingRevision: '1', authState: { authEpoch: 7, revokedBefore: null },
          authenticatedAt: '2026-09-17T02:55:00.000Z', issuedAt: '2026-09-17T02:59:30.000Z',
          expiresAt: '2026-09-17T03:00:30.000Z', sourceSessionExpiresAt: persistent ? null : '2026-09-17T04:00:00.000Z',
          ...(persistent ? { sessionPolicy: { policyVersion: 'jenfu.local-session-policy.v1', persistence: 'local-unbounded' } } : {}),
          ...(google ? { googleProof: { email: 'person@example.invalid', emailVerified: true, signInProvider: 'google.com', secondFactor: 'totp' } } : {}),
          authorization: { applicationId: 'orgmaster', assignmentVersion: 1 },
        })
      }),
    }
    const base = await listen(value, deps)
    const start = await fetch(base + '/api/auth/jenfu-sso/start?returnTo=/people', { redirect: 'manual' })
    const authorize = new URL(start.headers.get('location')!)
    const callback = new URL('/api/auth/jenfu-sso/callback', base)
    callback.search = new URLSearchParams({ code: 'c'.repeat(43), state: authorize.searchParams.get('state')!, iss: broker + '/api/sso' }).toString()
    const result = await fetch(callback, { redirect: 'manual', headers: { cookie: start.headers.get('set-cookie')!.split(';')[0] } })
    expect(result.status).toBe(303)
    expect(result.headers.get('location')).toBe('http://localhost:12010/people')
    expect(deps.fetch).toHaveBeenCalledTimes(1)
    expect(deps.serviceToken).not.toHaveBeenCalled()
    expect(value.sessions!.create).toHaveBeenCalledWith(expect.objectContaining({
      identityIssuer: 'urn:jenfu:local-principal-sandbox', principalAuthEpoch: 7, sessionSchemaVersion: 2, epochKind: 'principal',
      localPersistent: persistent, localPolicyVersion: persistent ? 'jenfu.local-session-policy.v1' : null,
      assuranceLevel: google ? 'aal2' : 'aal1',
    }))
    expect(result.headers.get('set-cookie')).toContain('Max-Age=' + (persistent ? 2592000 : 3600))
  })
  const staging = 'https://orgmaster-stg-1055054506544.asia-east1.run.app'
  const first = '/?staging-first=fms'
  it.each([
    [staging, first, first],
    [publicOrigin, first, '/'],
    [staging, first + '&code=untrusted', '/'],
    [staging, first + '&staging-first=fms', '/'],
    [staging, '/?staging-first=other', '/'],
  ])('limits catalog return to the exact staging route %s %s', async (origin, target, expected) => {
    const value = runtime()
    if (!value.configResult.configured) throw Error()
    value.configResult.config.publicBaseUrl = new URL(origin)
    const base = await listen(value, dependencies('on'))
    const start = await fetch(base + '/api/auth/jenfu-sso/start?returnTo=' + encodeURIComponent(target), { redirect: 'manual' })
    const authorize = new URL(start.headers.get('location')!)
    const callback = new URL('/api/auth/jenfu-sso/callback', base)
    callback.search = new URLSearchParams({ code: 'c'.repeat(43), state: authorize.searchParams.get('state')!, iss: brokerOrigin + '/api/sso' }).toString()
    const result = await fetch(callback, { redirect: 'manual', headers: { cookie: start.headers.get('set-cookie')!.split(';')[0] } })
    expect(result.headers.get('location')).toBe(origin + expected)
  })

  it.each(['access_denied', 'temporarily_unavailable'])('returns a verified %s to local login with the original destination and no session', async refusal => {
    const value = runtime(); const deps = dependencies('on'); const base = await listen(value, deps)
    const start = await fetch(`${base}/api/auth/jenfu-sso/start?returnTo=${encodeURIComponent('/people?tab=active')}`, { redirect: 'manual' })
    const authorize = new URL(start.headers.get('location')!)
    const callback = new URL('/api/auth/jenfu-sso/callback', base)
    callback.search = new URLSearchParams({ error: refusal, state: authorize.searchParams.get('state')!, iss: `${brokerOrigin}/api/sso` }).toString()
    const response = await fetch(callback, { redirect: 'manual', headers: { cookie: start.headers.get('set-cookie')!.split(';')[0] } })
    expect(response.status).toBe(303)
    const login = new URL(response.headers.get('location')!)
    expect(login.origin).toBe(publicOrigin); expect(login.pathname).toBe('/login')
    expect(login.searchParams.get('auth_error')).toBe(refusal === 'access_denied' ? 'sso_access_denied' : 'sso_dependency_unavailable')
    expect(login.searchParams.get('returnTo')).toBe('/people?tab=active')
    expect(response.headers.get('set-cookie')).toContain('Max-Age=0')
    expect(deps.fetch).not.toHaveBeenCalled(); expect(deps.serviceToken).not.toHaveBeenCalled()
    expect(value.sessions!.create).not.toHaveBeenCalled()
  })

  it.each(['denial', 'exchange-denial', 'ordinary', 'temporary', 'changed', 'duplicate', 'storage-error'] as const)(
    'binds reauthentication refusal to the initiating session (%s)', async scenario => {
      const value = runtime()
      const deps = dependencies('on')
      if (scenario === 'exchange-denial') deps.fetch = vi.fn(async () => Response.json({ code: 'sso_access_denied' }, { status: 403 }))
      if (scenario === 'storage-error') vi.mocked(value.sessions!.revokeByHash).mockRejectedValue(new Error('private detail'))
      const base = await listen(value, deps)
      const original = 'orgmaster_session=original'
      const start = await fetch(base + '/api/auth/jenfu-sso/start?returnTo=%2Fpeople' + (scenario === 'ordinary' ? '' : '&reauth=1'),
        { redirect: 'manual', headers: { cookie: original } })
      const state = new URL(start.headers.get('location')!).searchParams.get('state')!
      const callback = new URL('/api/auth/jenfu-sso/callback', base)
      callback.searchParams.set('state', state)
      callback.searchParams.set('iss', brokerOrigin + '/api/sso')
      if (scenario === 'exchange-denial') callback.searchParams.set('code', 'fixture-code')
      else callback.searchParams.set('error', scenario === 'temporary' ? 'temporarily_unavailable' : 'access_denied')
      const current = scenario === 'changed' ? 'orgmaster_session=new' : scenario === 'duplicate' ? original + '; orgmaster_session=new' : original
      const cookie = start.headers.get('set-cookie')!.split(';')[0] + '; ' + current
      const response = await fetch(callback, { redirect: 'manual', headers: { cookie } })
      expect(response.headers.get('set-cookie') ?? '').not.toContain('orgmaster_session=')
      expect(value.sessions!.create).not.toHaveBeenCalled()
      if (scenario === 'storage-error') {
        expect(response.status).toBe(503)
        expect(response.headers.get('location')).toBeNull()
        expect(await response.text()).not.toContain('private detail')
        return
      }
      expect(response.status).toBe(303)
      const login = new URL(response.headers.get('location')!)
      expect(login.pathname).toBe('/login')
      expect(login.searchParams.get('returnTo')).toBe('/people')
      expect(login.searchParams.get('auth_error')).toBe(scenario === 'temporary' ? 'sso_dependency_unavailable' : 'sso_access_denied')
      if (scenario === 'denial' || scenario === 'exchange-denial') {
        expect(value.sessions!.revokeByHash).toHaveBeenCalledTimes(1)
        expect(value.sessions!.revokeByHash).toHaveBeenCalledWith(hashSessionToken('p'.repeat(32), 'original'), 'sso_access_denied')
      } else expect(value.sessions!.revokeByHash).not.toHaveBeenCalled()
    })

  it.each(['state', 'issuer', 'missing-cookie', 'duplicate-cookie', 'expired', 'mixed', 'duplicate-error', 'unknown-error', 'extra'])('rejects %s refusal callbacks without accepting cancellation or restarting SSO', async defect => {
    const value = runtime(); const deps = dependencies('on'); const base = await listen(value, deps)
    const start = await fetch(`${base}/api/auth/jenfu-sso/start?reauth=1&returnTo=%2Fpeople`, { redirect: 'manual', headers: { cookie: 'orgmaster_session=original' } })
    const authorize = new URL(start.headers.get('location')!); const callback = new URL('/api/auth/jenfu-sso/callback', base)
    callback.search = new URLSearchParams({ error: 'access_denied', state: authorize.searchParams.get('state')!, iss: `${brokerOrigin}/api/sso` }).toString()
    let cookie = start.headers.get('set-cookie')!.split(';')[0]
    if (defect === 'state') callback.searchParams.set('state', 'x'.repeat(22))
    if (defect === 'issuer') callback.searchParams.set('iss', 'https://foreign.example/api/sso')
    if (defect === 'missing-cookie') cookie = ''
    if (defect === 'duplicate-cookie') cookie += '; ' + cookie
    cookie += '; orgmaster_session=original'
    if (defect === 'expired') deps.now = () => now + 15 * 60_000
    if (defect === 'mixed') callback.searchParams.set('code', 'untrusted-code')
    if (defect === 'duplicate-error') callback.searchParams.append('error', 'access_denied')
    if (defect === 'unknown-error') callback.searchParams.set('error', 'login_required')
    if (defect === 'extra') callback.searchParams.set('returnTo', 'https://foreign.example')
    const response = await fetch(callback, { redirect: 'manual', headers: { cookie } })
    expect(response.status).toBe(400); expect(await response.json()).toMatchObject({ code: 'sso_request_invalid' })
    expect(response.headers.get('location')).toBeNull()
    expect(value.sessions!.revokeByHash).not.toHaveBeenCalled()
    expect(deps.fetch).not.toHaveBeenCalled(); expect(value.sessions!.create).not.toHaveBeenCalled()
  })

  it.each([1010, 12010])('completes local v2 handoff, app-local read and logout for A/B at localhost:%i', async port => {
    const value = runtime()
    if (!value.configResult.configured) throw new Error('fixture config missing')
    const origin = `http://localhost:${port}`
    value.configResult.config.publicBaseUrl = new URL(origin)
    value.configResult.config.secureCookie = false
    value.firebase = {} as NonNullable<OrgmasterAuthRuntime['firebase']>
    const localBroker = `http://localhost:${port === 1010 ? 1000 : 12000}`
    const clock = Date.now()
    let proof = handoff()
    const sessions = new Map<string, OrgmasterSession>()
    value.principals!.resolveActivePrincipal = vi.fn(async () => ({ ...proof.identity, mappingVersion: 1, publishedAt: new Date(clock).toISOString() }))
    value.sessions!.create = vi.fn(async input => {
      const session = { ...input, id: 'fixture-session-' + sessions.size, revokedAt: null }
      sessions.set(input.sessionIdHash, session)
      return session
    })
    value.sessions!.findByHash = vi.fn(async hash => sessions.get(hash) ?? null)
    value.sessions!.revokeByHash = vi.fn(async hash => { const session = sessions.get(hash); if (session) session.revokedAt = new Date(clock).toISOString() })
    const deps: OrgmasterSsoHandoffDependencies = {
      environment: { NODE_ENV: 'development', ORGMASTER_JENFU_SSO_HANDOFF_MODE: 'on', ORGMASTER_JENFU_SSO_BROKER_ORIGIN: localBroker },
      now: () => clock,
      serviceToken: vi.fn(async () => 'injected-service-proof'),
      fetch: vi.fn(async (_url, init) => {
        const request = new URLSearchParams(String(init?.body))
        expect(request.get('redirect_uri')).toBe(`${origin}/api/auth/jenfu-sso/callback`)
        expect(request.get('code_verifier')).toBeTruthy()
        return new Response(JSON.stringify(proof), { status: 200 })
      }),
    }
    const base = await listen(value, deps)
    for (const id of ['a', 'b']) {
      proof = { ...handoff(), issuer: `${localBroker}/api/sso`, identity: { ...handoff().identity, principalId: `principal-${id}`, employeeId: `employee-${id}`, identitySubject: `uid-${id}` },
        authentication: { ...handoff().authentication, authenticatedAt: new Date(clock - 1000).toISOString() },
        sourceSessionExpiresAt: new Date(clock + 3600000).toISOString(), issuedAt: new Date(clock - 1000).toISOString(), expiresAt: new Date(clock + 30000).toISOString() }
      const start = await fetch(`${base}/api/auth/jenfu-sso/start`, { redirect: 'manual' })
      const authorize = new URL(start.headers.get('location')!)
      expect(authorize.origin).toBe(localBroker)
      expect(authorize.searchParams.get('redirect_uri')).toBe(`${origin}/api/auth/jenfu-sso/callback`)
      const callback = new URL('/api/auth/jenfu-sso/callback', base)
      callback.search = new URLSearchParams({ code: `fixture-code-${id}`, state: authorize.searchParams.get('state')!, iss: `${localBroker}/api/sso` }).toString()
      const accepted = await fetch(callback, { redirect: 'manual', headers: { cookie: start.headers.get('set-cookie')!.split(';')[0] } })
      expect(accepted.status).toBe(303)
      const localCookie = accepted.headers.getSetCookie().find(cookie => cookie.startsWith(localCookieName('orgmaster_session',origin)+'='))!
      expect(localCookie).toContain('HttpOnly')
      const cookie = localCookie.split(';')[0]
      const exchangeCount = vi.mocked(deps.fetch!).mock.calls.length
      expect(value.sessions!.create).toHaveBeenLastCalledWith(expect.objectContaining({ issuedAt: proof.issuedAt }))
      const current = await fetch(`${base}/api/auth/me`, { headers: { cookie } })
      expect(current.status).toBe(200)
      expect(await current.json()).toMatchObject({ user: { principalId: `principal-${id}`, employeeId: `employee-${id}` } })
      expect(vi.mocked(deps.fetch!).mock.calls.length).toBe(exchangeCount)
      // Sign the same user into a second isolated cookie jar, then deny a
      // reauthentication in that jar. The first device remains signed in.
      const secondStart = await fetch(base + '/api/auth/jenfu-sso/start', { redirect: 'manual' })
      callback.searchParams.set('state', new URL(secondStart.headers.get('location')!).searchParams.get('state')!)
      callback.searchParams.set('code', 'second-device-' + id)
      const second = await fetch(callback, { redirect: 'manual', headers: { cookie: secondStart.headers.get('set-cookie')!.split(';')[0] } })
      const secondCookie = second.headers.getSetCookie().find(c => c.startsWith(localCookieName('orgmaster_session', origin) + '='))!.split(';')[0]
      const read = (session: string) => fetch(base + '/api/auth/me', { headers: { cookie: session } }).then(r => r.status)
      expect(await read(secondCookie)).toBe(200)
      const change = await fetch(base + '/api/auth/jenfu-sso/start?reauth=1&returnTo=%2F', { redirect: 'manual', headers: { cookie: secondCookie } })
      callback.searchParams.delete('code')
      callback.searchParams.set('state', new URL(change.headers.get('location')!).searchParams.get('state')!)
      callback.searchParams.set('error', 'access_denied')
      const refused = await fetch(callback, { redirect: 'manual', headers: { cookie: secondCookie + '; ' + change.headers.get('set-cookie')!.split(';')[0] } })
      expect(refused.status).toBe(303)
      expect(refused.headers.get('location')).toBe(origin + '/login?auth_error=sso_access_denied&returnTo=%2F')
      expect(await read(secondCookie)).toBe(401)
      expect(await read(cookie)).toBe(200)
      const logout = await fetch(`${base}/api/auth/logout`, { method: 'POST', headers: { cookie, origin, 'content-type': 'application/json' }, body: '{}' })
      expect(logout.status).toBe(200)
      expect((await fetch(`${base}/api/auth/me`, { headers: { cookie } })).status).toBe(401)
    }
  })
  it('checks the locked v2 wire vector and rejects extra authority or expired proof', () => {
    const vector = { ...v2Vectors.valid, audience: 'orgmaster' }
    const clock = Date.parse(v2Vectors.clock)
    expect(parseHandoff(vector, vector.issuer, clock)).toMatchObject({
      contractVersion: 'jenfu.sso-handoff.v2', identity: { principalId: 'principal-one' },
    })
    expect(() => parseHandoff({ ...vector, authorization: { applicationId: 'orgmaster', assignmentVersion: 1 } }, vector.issuer, clock)).toThrow('handoff invalid')
    expect(() => parseHandoff({ ...vector, contractVersion: 'jenfu.sso-handoff.v1', authorization: { applicationId: 'orgmaster', assignmentVersion: 1 } }, vector.issuer, clock)).toThrow('handoff invalid')
    expect(() => parseHandoff({ ...vector, expiresAt: '2026-09-24T11:59:59.000Z' }, vector.issuer, clock)).toThrow('handoff expired')
    expect(() => parseHandoff({ ...vector, authState: { authEpoch: -1, revokedBefore: null } }, vector.issuer, clock)).toThrow('handoff invalid')
    expect(() => parseHandoff({ ...vector, audience: 'ai-pdm' }, vector.issuer, clock)).toThrow('handoff invalid')
  })
  it.each(['state', 'audience', 'service-proof', 'account-conflict'])('fails closed for %s without creating a local session', async failure => {
    const value = runtime()
    const proof = handoff()
    if (failure === 'audience') proof.audience = 'ai-pdm'
    const deps = dependencies('on', proof)
    if (failure === 'service-proof') deps.serviceToken = vi.fn(async () => { throw new Error('injected credential unavailable') })
    if (failure === 'account-conflict') vi.mocked(value.sessions!.findByHash).mockResolvedValue({ id: 'existing-session', identityIssuer: 'issuer', identitySubject: 'subject', principalId: 'different-principal', employeeId: 'employee-2', authEpoch: 0, sessionSchemaVersion: 2, epochKind: 'principal', principalAuthEpoch: 7, issuedAt: new Date(now).toISOString(), authenticatedAt: new Date(now).toISOString(), expiresAt: '2099-01-01T00:00:00Z', revokedAt: null, assuranceLevel: 'aal1' })
    const base = await listen(value, deps)
    const start = await fetch(`${base}/api/auth/jenfu-sso/start`, { redirect: 'manual' })
    const authorize = new URL(start.headers.get('location')!)
    const callback = new URL('/api/auth/jenfu-sso/callback', base)
    callback.search = new URLSearchParams({ code: 'fixture-code', state: failure === 'state' ? 'incorrect-state' : authorize.searchParams.get('state')!, iss: `${brokerOrigin}/api/sso` }).toString()
    const cookie = start.headers.get('set-cookie')!.split(';')[0] + (failure === 'account-conflict' ? '; orgmaster_session=existing-fixture' : '')
    const denied = await fetch(callback, { redirect: 'manual', headers: { cookie } })
    expect(denied.status).toBe(failure === 'account-conflict' ? 409 : failure === 'service-proof' ? 303 : 400)
    expect(value.sessions!.create).not.toHaveBeenCalled()
    if (failure === 'state' || failure === 'service-proof') expect(deps.fetch).not.toHaveBeenCalled()
  })

  it('replaces an expired local session when the new SSO principal differs', async () => {
    const value = runtime()
    vi.mocked(value.sessions!.findByHash).mockResolvedValue({ id: 'expired-session', identityIssuer: 'issuer', identitySubject: 'subject', principalId: 'different-principal', employeeId: 'employee-2', authEpoch: 0, sessionSchemaVersion: 2, epochKind: 'principal', principalAuthEpoch: 7, issuedAt: '2026-09-17T01:00:00.000Z', authenticatedAt: '2026-09-17T01:00:00.000Z', expiresAt: '2026-09-17T02:59:59.000Z', revokedAt: null, assuranceLevel: 'aal1' })
    const base = await listen(value, dependencies('on'))
    const start = await fetch(`${base}/api/auth/jenfu-sso/start`, { redirect: 'manual' })
    const location = new URL(start.headers.get('location')!)
    const callback = new URL('/api/auth/jenfu-sso/callback', base)
    callback.search = new URLSearchParams({ code: 'fixture-code', state: location.searchParams.get('state')!, iss: `${brokerOrigin}/api/sso` }).toString()
    const accepted = await fetch(callback, { redirect: 'manual', headers: { cookie: `${start.headers.get('set-cookie')!.split(';')[0]}; orgmaster_session=expired-fixture` } })
    expect(accepted.status).toBe(303)
    expect(value.sessions!.create).toHaveBeenCalledWith(expect.objectContaining({ principalId: 'principal-1' }))
  })
  it('keeps health available and direct start fail-closed while mode is off', async () => {
    const value = runtime()
    value.ssoHandoffEnabled = false
    const base = await listen(value, dependencies('off'))
    const health = await fetch(`${base}/api/auth/mode`)
    expect(health.status).toBe(200)
    expect(await health.json()).toMatchObject({ authMode: 'jenfu_firebase_bff', ssoHandoffEnabled: false })
    const start = await fetch(`${base}/api/auth/jenfu-sso/start`, { redirect: 'manual' })
    expect(start.status).toBe(404)
    expect(await start.json()).toMatchObject({ code: 'sso_request_invalid' })
  })

  it.each([[1, 1], [8, 8], [16, 16], [20, 16]])('bounds the callback session from %i source hours to %i hours and keeps the original auth time', async (sourceHours, targetHours) => {
    const value = runtime()
    const deps = dependencies('on', { ...handoff(), sourceSessionExpiresAt: new Date(now + sourceHours * 60 * 60 * 1000).toISOString() })
    const base = await listen(value, deps)
    const start = await fetch(`${base}/api/auth/jenfu-sso/start?returnTo=%2F`, { redirect: 'manual' })
    expect(start.status).toBe(303)
    const location = new URL(start.headers.get('location')!)
    expect(location.origin).toBe(brokerOrigin)
    expect(location.pathname).toBe('/api/sso/authorize')
    expect(location.searchParams.get('redirect_uri')).toBe(`${publicOrigin}/api/auth/jenfu-sso/callback`)
    expect(location.searchParams.get('code_challenge_method')).toBe('S256')
    const transactionCookie = start.headers.get('set-cookie')!.split(';')[0]
    expect(start.headers.get('set-cookie')).toContain('Max-Age=900')
    const callback = new URL('/api/auth/jenfu-sso/callback', base)
    callback.searchParams.set('code', 'opaque-code')
    callback.searchParams.set('state', location.searchParams.get('state')!)
    callback.searchParams.set('iss', `${brokerOrigin}/api/sso`)
    const accepted = await fetch(callback, { redirect: 'manual', headers: { cookie: transactionCookie } })
    expect(accepted.status).toBe(303)
    expect(accepted.headers.get('location')).toBe(`${publicOrigin}/`)
    expect(accepted.headers.get('set-cookie')).toContain('orgmaster_session=')
    expect(value.epochs!.readPrincipalState).toHaveBeenCalledWith('principal-1')
    expect(value.sessions!.create).toHaveBeenCalledWith(expect.objectContaining({
      authEpoch: 0, sessionSchemaVersion: 2, epochKind: 'principal', principalAuthEpoch: 7,
      authenticatedAt: '2026-09-17T02:55:00.000Z',
      expiresAt: new Date(now + targetHours * 60 * 60 * 1000).toISOString(),
    }))
    expect(accepted.headers.get('set-cookie')).toContain('Max-Age=' + targetHours * 60 * 60)
  })

  it('adds a one-shot login prompt for the shared reauthentication flow', async () => {
    const value = runtime()
    const base = await listen(value, dependencies('on'))
    const start = await fetch(`${base}/api/auth/jenfu-sso/start?reauth=1&returnTo=%2Fgovernance`, { redirect: 'manual' })
    expect(start.status).toBe(303)
    const location = new URL(start.headers.get('location')!)
    expect(location.searchParams.get('prompt')).toBe('login')
    expect(location.searchParams.get('client_id')).toBe('orgmaster')
    expect(location.searchParams.get('redirect_uri')).toBe(`${publicOrigin}/api/auth/jenfu-sso/callback`)
  })

  it('rejects malformed reauthentication requests before creating a transaction', async () => {
    const value = runtime()
    const base = await listen(value, dependencies('on'))
    const response = await fetch(`${base}/api/auth/jenfu-sso/start?reauth=yes`, { redirect: 'manual' })
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ code: 'sso_request_invalid' })
  })

  it.each([
    ['/positions/../api/auth/jenfu-sso/start', '/'],
    ['/%2e%2e/login?returnTo=/people','/'],
    ['/api/orgmaster/duty-map','/'],
    ['//elsewhere.invalid','/'],
    ['https://elsewhere.invalid','/'],
    ['/people?tab=active&code=unwanted&claim=bad','/people?tab=active'],
    ['/?panels=governance&governanceSection=identity#chapter','/?panels=governance&governanceSection=identity#chapter'],
  ])('A06 returns once to a safe local destination for %s', async (destination, expected) => {
    const value = runtime()
    const deps = dependencies('on')
    const base = await listen(value, deps)
    const start = await fetch(base + '/api/auth/jenfu-sso/start?returnTo=' + encodeURIComponent(destination), { redirect: 'manual' })
    const authorize = new URL(start.headers.get('location')!)
    expect(authorize.origin).toBe(brokerOrigin)
    const callback = new URL('/api/auth/jenfu-sso/callback', base)
    callback.search = new URLSearchParams({ code: 'fixture-code', state: authorize.searchParams.get('state')!, iss: brokerOrigin + '/api/sso' }).toString()
    const accepted = await fetch(callback, { redirect: 'manual', headers: { cookie: start.headers.get('set-cookie')!.split(';')[0] } })
    expect(accepted.headers.get('location')).toBe(publicOrigin + expected)
    const repeated = await fetch(callback, { redirect: 'manual' })
    const stop = new URL(repeated.headers.get('location')!)
    expect(stop.origin).toBe(publicOrigin)
    expect(stop.pathname).toBe('/login')
    expect(stop.searchParams.get('auth_error')).toBe('sso_transaction_expired')
    expect(value.sessions!.create).toHaveBeenCalledTimes(1)
    expect(deps.fetch).toHaveBeenCalledTimes(1)
  })

  it('stops an expired 15-minute transaction without exchanging the stale code', async () => {
    const value = runtime()
    let clock = now
    const deps = dependencies('on')
    deps.now = () => clock
    const base = await listen(value, deps)
    const start = await fetch(`${base}/api/auth/jenfu-sso/start?returnTo=%2Fpositions`, { redirect: 'manual' })
    const location = new URL(start.headers.get('location')!)
    const transactionCookie = start.headers.get('set-cookie')!.split(';')[0]
    expect(start.headers.get('set-cookie')).toContain('Max-Age=900')

    clock += 15 * 60_000
    const callback = new URL('/api/auth/jenfu-sso/callback', base)
    callback.search = new URLSearchParams({
      code: 'expired-one-time-code',
      state: location.searchParams.get('state')!,
      iss: `${brokerOrigin}/api/sso`,
    }).toString()
    const restarted = await fetch(callback, { redirect: 'manual', headers: { cookie: transactionCookie } })

    expect(restarted.status).toBe(303)
    const restartLocation = new URL(restarted.headers.get('location')!)
    expect(restartLocation.origin).toBe(publicOrigin)
    expect(restartLocation.pathname).toBe('/login')
    expect(restartLocation.searchParams.get('auth_error')).toBe('sso_transaction_expired')
    expect(restartLocation.searchParams.get('returnTo')).toBe('/positions')
    expect(restarted.headers.get('set-cookie')).toContain('Max-Age=0')
    expect(deps.fetch).not.toHaveBeenCalled()
    expect(value.sessions!.create).not.toHaveBeenCalled()
  })

  it('keeps the existing getIdTokenClient path when impersonation is unset', async () => {
    const value = runtime()
    const deps = dependencies('on')
    delete deps.serviceToken
    googleAuthMocks.legacyFetchIdToken.mockResolvedValue('google-signed-service-token')
    const base = await listen(value, deps)
    const start = await fetch(`${base}/api/auth/jenfu-sso/start`, { redirect: 'manual' })
    const location = new URL(start.headers.get('location')!)
    const callback = new URL('/api/auth/jenfu-sso/callback', base)
    callback.searchParams.set('code', 'opaque-code')
    callback.searchParams.set('state', location.searchParams.get('state')!)
    callback.searchParams.set('iss', `${brokerOrigin}/api/sso`)
    const accepted = await fetch(callback, { redirect: 'manual', headers: { cookie: start.headers.get('set-cookie')!.split(';')[0] } })
    expect(accepted.status).toBe(303)
    expect(googleAuthMocks.getIdTokenClient).toHaveBeenCalledWith(brokerOrigin)
    expect(googleAuthMocks.getClient).not.toHaveBeenCalled()
    expect(googleAuthMocks.Impersonated).not.toHaveBeenCalled()
  })

  it.each(['http://127.0.0.1:4317', 'https://localhost:4317'])('uses development loopback impersonation for %s', async (localBrokerOrigin) => {
    const value = runtime()
    const deps = dependencies('on', { ...handoff(), issuer: `${localBrokerOrigin}/api/sso` })
    delete deps.serviceToken
    deps.environment = {
      NODE_ENV: 'development',
      ORGMASTER_JENFU_SSO_HANDOFF_MODE: 'on',
      ORGMASTER_JENFU_SSO_BROKER_ORIGIN: localBrokerOrigin,
      JENFU_SSO_IMPERSONATE_SERVICE_ACCOUNT: 'owner-nonprod@project.iam.gserviceaccount.com',
      CLOUDSDK_CONFIG: process.cwd(),
    }
    const base = await listen(value, deps)
    const start = await fetch(`${base}/api/auth/jenfu-sso/start`, { redirect: 'manual' })
    const location = new URL(start.headers.get('location')!)
    const callback = new URL('/api/auth/jenfu-sso/callback', base)
    callback.searchParams.set('code', 'opaque-code')
    callback.searchParams.set('state', location.searchParams.get('state')!)
    callback.searchParams.set('iss', `${localBrokerOrigin}/api/sso`)
    const accepted = await fetch(callback, { redirect: 'manual', headers: { cookie: start.headers.get('set-cookie')!.split(';')[0] } })
    expect(accepted.status).toBe(303)
    expect(googleAuthMocks.getClient).toHaveBeenCalledOnce()
    expect(googleAuthMocks.getIdTokenClient).not.toHaveBeenCalled()
    expect(googleAuthMocks.GoogleAuth).toHaveBeenCalledWith({
      scopes: ['https://www.googleapis.com/auth/cloud-platform'],
      keyFilename: path.join(process.cwd(), 'application_default_credentials.json'),
    })
    expect(googleAuthMocks.Impersonated).toHaveBeenCalledWith({ sourceClient: { sourceClient: true }, targetPrincipal: 'owner-nonprod@project.iam.gserviceaccount.com', targetScopes: ['https://www.googleapis.com/auth/cloud-platform'], lifetime: 300 })
    expect(googleAuthMocks.impersonatedFetchIdToken).toHaveBeenCalledWith(localBrokerOrigin)
  })

  it('rejects production impersonation configuration before broker exchange', async () => {
    const value = runtime()
    const deps = dependencies('on')
    delete deps.serviceToken
    deps.environment = { ...deps.environment, JENFU_SSO_IMPERSONATE_SERVICE_ACCOUNT: 'owner-nonprod@project.iam.gserviceaccount.com' }
    const base = await listen(value, deps)
    const start = await fetch(`${base}/api/auth/jenfu-sso/start`, { redirect: 'manual' })
    const location = new URL(start.headers.get('location')!)
    const callback = new URL('/api/auth/jenfu-sso/callback', base)
    callback.searchParams.set('code', 'opaque-code')
    callback.searchParams.set('state', location.searchParams.get('state')!)
    callback.searchParams.set('iss', `${brokerOrigin}/api/sso`)
    const rejected = await fetch(callback, { redirect: 'manual', headers: { cookie: start.headers.get('set-cookie')!.split(';')[0] } })
    expect(rejected.status).toBe(303)
    const failedLogin = new URL(rejected.headers.get('location')!)
    expect(failedLogin.pathname).toBe('/login')
    expect(failedLogin.searchParams.get('auth_error')).toBe('sso_dependency_unavailable')
    expect(failedLogin.searchParams.get('returnTo')).toBe('/')
    expect(googleAuthMocks.getClient).not.toHaveBeenCalled()
    expect(googleAuthMocks.getIdTokenClient).not.toHaveBeenCalled()
    expect(deps.fetch).not.toHaveBeenCalled()
  })

  it.each([
    [401, 'sso_reauthentication_required'],
    [403, 'sso_access_denied'],
    [403, 'sso_principal_stale'],
    [400, 'sso_code_invalid'],
    [400, 'sso_code_expired'],
    [400, 'sso_code_consumed'],
    [400, 'sso_pkce_invalid'],
  ])('preserves the safe broker failure %i %s', async (status, code) => {
    const value = runtime()
    const deps = dependencies('on')
    deps.fetch = vi.fn(async () => new Response(JSON.stringify({ code }), { status, headers: { 'content-type': 'application/json' } }))
    const base = await listen(value, deps)
    const start = await fetch(`${base}/api/auth/jenfu-sso/start`, { redirect: 'manual' })
    const location = new URL(start.headers.get('location')!)
    const callback = new URL('/api/auth/jenfu-sso/callback', base)
    callback.searchParams.set('code', 'opaque-code')
    callback.searchParams.set('state', location.searchParams.get('state')!)
    callback.searchParams.set('iss', `${brokerOrigin}/api/sso`)
    const rejected = await fetch(callback, { redirect: 'manual', headers: { cookie: start.headers.get('set-cookie')!.split(';')[0] } })
    expect(rejected.status).toBe(status)
    expect(await rejected.json()).toMatchObject({ code })
    expect(value.sessions!.create).not.toHaveBeenCalled()
  })

  it.each([
    ['unknown code', 400, JSON.stringify({ code: 'internal_failure' })],
    ['status mismatch', 503, JSON.stringify({ code: 'sso_reauthentication_required' })],
    ['malformed JSON', 400, '{'],
    ['oversized body', 400, JSON.stringify({ code: 'sso_code_invalid', padding: 'x'.repeat(4097) })],
  ])('keeps %s broker failures generic', async (_case, status, body) => {
    const value = runtime()
    const deps = dependencies('on')
    deps.fetch = vi.fn(async () => new Response(body, { status }))
    const base = await listen(value, deps)
    const start = await fetch(`${base}/api/auth/jenfu-sso/start`, { redirect: 'manual' })
    const location = new URL(start.headers.get('location')!)
    const callback = new URL('/api/auth/jenfu-sso/callback', base)
    callback.searchParams.set('code', 'opaque-code')
    callback.searchParams.set('state', location.searchParams.get('state')!)
    callback.searchParams.set('iss', `${brokerOrigin}/api/sso`)
    const rejected = await fetch(callback, { redirect: 'manual', headers: { cookie: start.headers.get('set-cookie')!.split(';')[0] } })
    expect(rejected.status).toBe(303)
    const failedLogin = new URL(rejected.headers.get('location')!)
    expect(failedLogin.pathname).toBe('/login')
    expect(failedLogin.searchParams.get('auth_error')).toBe('sso_dependency_unavailable')
    expect(failedLogin.searchParams.get('returnTo')).toBe('/')
    expect(value.sessions!.create).not.toHaveBeenCalled()
  })

  it.each([
    ['empty target', { JENFU_SSO_IMPERSONATE_SERVICE_ACCOUNT: '' }, 'JENFU_SSO_IMPERSONATION_TARGET_INVALID'],
    ['Cloud Run', { K_SERVICE: 'run-service', JENFU_SSO_IMPERSONATE_SERVICE_ACCOUNT: 'owner-nonprod@project.iam.gserviceaccount.com' }, 'JENFU_SSO_IMPERSONATION_CLOUD_RUN_FORBIDDEN'],
    ['relative ADC config', { CLOUDSDK_CONFIG: 'relative/gcloud' }, 'JENFU_SSO_ADC_CONFIG_INVALID'],
  ])('rejects %s local impersonation configuration before broker exchange', async (_label, extra, _errorCode) => {
    const value = runtime()
    const localBrokerOrigin = 'http://127.0.0.1:4317'
    const deps = dependencies('on', { ...handoff(), issuer: `${localBrokerOrigin}/api/sso` })
    delete deps.serviceToken
    deps.environment = {
      NODE_ENV: 'development',
      ORGMASTER_JENFU_SSO_HANDOFF_MODE: 'on',
      ORGMASTER_JENFU_SSO_BROKER_ORIGIN: localBrokerOrigin,
      JENFU_SSO_IMPERSONATE_SERVICE_ACCOUNT: 'owner-nonprod@project.iam.gserviceaccount.com',
      ...extra,
    }
    const base = await listen(value, deps)
    const start = await fetch(`${base}/api/auth/jenfu-sso/start`, { redirect: 'manual' })
    const location = new URL(start.headers.get('location')!)
    const callback = new URL('/api/auth/jenfu-sso/callback', base)
    callback.searchParams.set('code', 'opaque-code')
    callback.searchParams.set('state', location.searchParams.get('state')!)
    callback.searchParams.set('iss', `${localBrokerOrigin}/api/sso`)
    const rejected = await fetch(callback, { redirect: 'manual', headers: { cookie: start.headers.get('set-cookie')!.split(';')[0] } })
    expect(rejected.status).toBe(303)
    const failedLogin = new URL(rejected.headers.get('location')!)
    expect(failedLogin.pathname).toBe('/login')
    expect(failedLogin.searchParams.get('auth_error')).toBe('sso_dependency_unavailable')
    expect(failedLogin.searchParams.get('returnTo')).toBe('/')
    expect(googleAuthMocks.getClient).not.toHaveBeenCalled()
    expect(googleAuthMocks.getIdTokenClient).not.toHaveBeenCalled()
    expect(googleAuthMocks.Impersonated).not.toHaveBeenCalled()
    expect(deps.fetch).not.toHaveBeenCalled()
  })

  it('does not fall back when local source credential acquisition fails', async () => {
    const value = runtime()
    const localBrokerOrigin = 'http://127.0.0.1:4317'
    const deps = dependencies('on', { ...handoff(), issuer: `${localBrokerOrigin}/api/sso` })
    delete deps.serviceToken
    deps.environment = {
      NODE_ENV: 'development',
      ORGMASTER_JENFU_SSO_HANDOFF_MODE: 'on',
      ORGMASTER_JENFU_SSO_BROKER_ORIGIN: localBrokerOrigin,
      JENFU_SSO_IMPERSONATE_SERVICE_ACCOUNT: 'owner-nonprod@project.iam.gserviceaccount.com',
    }
    googleAuthMocks.getClient.mockRejectedValue(new Error('source credential unavailable'))
    const base = await listen(value, deps)
    const start = await fetch(`${base}/api/auth/jenfu-sso/start`, { redirect: 'manual' })
    const location = new URL(start.headers.get('location')!)
    const callback = new URL('/api/auth/jenfu-sso/callback', base)
    callback.searchParams.set('code', 'opaque-code')
    callback.searchParams.set('state', location.searchParams.get('state')!)
    callback.searchParams.set('iss', `${localBrokerOrigin}/api/sso`)
    const rejected = await fetch(callback, { redirect: 'manual', headers: { cookie: start.headers.get('set-cookie')!.split(';')[0] } })
    expect(rejected.status).toBe(303)
    const failedLogin = new URL(rejected.headers.get('location')!)
    expect(failedLogin.pathname).toBe('/login')
    expect(failedLogin.searchParams.get('auth_error')).toBe('sso_dependency_unavailable')
    expect(failedLogin.searchParams.get('returnTo')).toBe('/')
    expect(googleAuthMocks.getIdTokenClient).not.toHaveBeenCalled()
    expect(googleAuthMocks.Impersonated).not.toHaveBeenCalled()
    expect(deps.fetch).not.toHaveBeenCalled()
  })

  it('uses and clears only the local transaction cookie for loopback HTTP development', async () => {
    const value=runtime()
    if (!value.configResult.configured) throw new Error('missing fixture config')
    value.configResult.config.publicBaseUrl=new URL('http://127.0.0.1:5000')
    value.configResult.config.secureCookie=false
    const deps=dependencies('on')
    deps.environment={...deps.environment,NODE_ENV:'test'}
    const base=await listen(value,deps)
    const start=await fetch(`${base}/api/auth/jenfu-sso/start`,{redirect:'manual'})
    const cookie=start.headers.get('set-cookie')!
    expect(cookie).toMatch(/^orgmaster_sso_tx=/u)
    expect(cookie).toContain('Path=/; HttpOnly; SameSite=Lax')
    expect(cookie).not.toContain('Secure')
    expect(cookie).not.toContain('__Host-')
    const location=new URL(start.headers.get('location')!)
    const callback=new URL('/api/auth/jenfu-sso/callback',base)
    callback.search=new URLSearchParams({code:'opaque-code',state:location.searchParams.get('state')!,iss:`${brokerOrigin}/api/sso`}).toString()
    const accepted=await fetch(callback,{redirect:'manual',headers:{cookie:cookie.split(';')[0]}})
    expect(accepted.status).toBe(303)
    expect(accepted.headers.get('set-cookie')).toContain('orgmaster_sso_tx=; Max-Age=0')
    expect(value.sessions!.create).toHaveBeenCalledOnce()
  })

  it('does not accept the local cookie name on the HTTPS handoff lane',async()=>{
    const value=runtime(),deps=dependencies('on'),base=await listen(value,deps)
    const start=await fetch(`${base}/api/auth/jenfu-sso/start`,{redirect:'manual'})
    const cookie=start.headers.get('set-cookie')!
    expect(cookie).toMatch(/^__Host-jenfu_sso_tx=/u)
    expect(cookie).toContain('; Secure')
    expect(cookie).not.toContain('Domain=')
    const location=new URL(start.headers.get('location')!)
    const callback=new URL('/api/auth/jenfu-sso/callback',base)
    callback.search=new URLSearchParams({code:'opaque-code',state:location.searchParams.get('state')!,iss:`${brokerOrigin}/api/sso`}).toString()
    const rejected=await fetch(callback,{redirect:'manual',headers:{cookie:cookie.split(';')[0].replace('__Host-jenfu_sso_tx=','orgmaster_sso_tx=')}})
    expect(rejected.status).toBe(400)
    expect(deps.serviceToken).not.toHaveBeenCalled()
    expect(value.sessions!.create).not.toHaveBeenCalled()
  })

  it('rejects callback when original authentication time is at or before revokedBefore', async () => {
    const value = runtime()
    vi.mocked(value.epochs!.readPrincipalState).mockResolvedValue({ authEpoch: 7, revokedBefore: '2026-09-17T02:56:00.000Z' })
    const base = await listen(value, dependencies('on'))
    const start = await fetch(`${base}/api/auth/jenfu-sso/start`, { redirect: 'manual' })
    const location = new URL(start.headers.get('location')!)
    const callback = new URL('/api/auth/jenfu-sso/callback', base)
    callback.searchParams.set('code', 'opaque-code')
    callback.searchParams.set('state', location.searchParams.get('state')!)
    callback.searchParams.set('iss', `${brokerOrigin}/api/sso`)
    const denied = await fetch(callback, { redirect: 'manual', headers: { cookie: start.headers.get('set-cookie')!.split(';')[0] } })
    expect(denied.status).toBe(403)
    expect(await denied.json()).toMatchObject({ code: 'sso_principal_stale' })
    expect(value.sessions!.create).not.toHaveBeenCalled()
  })

  it('issues a principal-bound v2 session and rejects a v1 authorization field on v2', async () => {
    const v2 = { ...handoff(), contractVersion: 'jenfu.sso-handoff.v2' }
    delete (v2 as Partial<typeof v2>).authorization
    const value = runtime()
    const base = await listen(value, dependencies('on', v2 as ReturnType<typeof handoff>))
    const start = await fetch(`${base}/api/auth/jenfu-sso/start`, { redirect: 'manual' })
    const location = new URL(start.headers.get('location')!)
    const callback = new URL('/api/auth/jenfu-sso/callback', base)
    callback.searchParams.set('code', 'opaque-code')
    callback.searchParams.set('state', location.searchParams.get('state')!)
    callback.searchParams.set('iss', `${brokerOrigin}/api/sso`)
    const accepted = await fetch(callback, { redirect: 'manual', headers: { cookie: start.headers.get('set-cookie')!.split(';')[0] } })
    expect(accepted.status).toBe(303)
    expect(value.epochs!.readPrincipalState).toHaveBeenCalledWith('principal-1')
    expect(value.epochs!.readState).not.toHaveBeenCalled()
    expect(value.sessions!.create).toHaveBeenCalledWith(expect.objectContaining({
      principalId: 'principal-1', authEpoch: 0, sessionSchemaVersion: 2,
      epochKind: 'principal', principalAuthEpoch: 7,
    }))

    const malformed = { ...v2, authorization: { applicationId: 'orgmaster', assignmentVersion: 1 } }
    const deniedValue = runtime()
    const deniedBase = await listen(deniedValue, dependencies('on', malformed as ReturnType<typeof handoff>))
    const deniedStart = await fetch(`${deniedBase}/api/auth/jenfu-sso/start`, { redirect: 'manual' })
    const deniedLocation = new URL(deniedStart.headers.get('location')!)
    const deniedCallback = new URL('/api/auth/jenfu-sso/callback', deniedBase)
    deniedCallback.searchParams.set('code', 'opaque-code')
    deniedCallback.searchParams.set('state', deniedLocation.searchParams.get('state')!)
    deniedCallback.searchParams.set('iss', `${brokerOrigin}/api/sso`)
    const denied = await fetch(deniedCallback, { redirect: 'manual', headers: { cookie: deniedStart.headers.get('set-cookie')!.split(';')[0] } })
    expect(denied.status).toBe(400)
    expect(deniedValue.sessions!.create).not.toHaveBeenCalled()
  })
})

const producerProofPath = process.env.DEV015_HANDOFF_PROOF_INPUT
if (producerProofPath) {
  it('accepts the Platform producer proof through the OrgMaster HTTP callback', async () => {
    const proof = (JSON.parse(readFileSync(producerProofPath, 'utf8')) as { orgmaster: ReturnType<typeof handoff> }).orgmaster
    const issuedAt = Date.parse(proof.issuedAt)
    expect(parseHandoff(proof, proof.issuer, issuedAt + 1_000)).toMatchObject({
      audience: 'orgmaster', identity: { principalId: proof.identity.principalId },
    })
    const value = runtime()
    if (!value.configResult.configured) throw new Error('missing test config')
    value.configResult.config.publicBaseUrl = new URL('https://orgmaster.example.test')
    vi.mocked(value.epochs!.readPrincipalState).mockResolvedValue({ authEpoch: proof.authState.authEpoch, revokedBefore: null })
    const deps = dependencies('on', proof)
    deps.now = () => issuedAt + 1_000
    deps.environment = { NODE_ENV: 'test', ORGMASTER_JENFU_SSO_HANDOFF_MODE: 'on',
      ORGMASTER_JENFU_SSO_BROKER_ORIGIN: new URL(proof.issuer).origin }
    const base = await listen(value, deps)
    const start = await fetch(`${base}/api/auth/jenfu-sso/start`, { redirect: 'manual' })
    expect(start.status).toBe(303)
    const authorize = new URL(start.headers.get('location')!)
    expect(authorize.searchParams.get('redirect_uri')).toBe('https://orgmaster.example.test/api/auth/jenfu-sso/callback')
    const callback = new URL('/api/auth/jenfu-sso/callback', base)
    callback.searchParams.set('code', 'producer-issued-code')
    callback.searchParams.set('state', authorize.searchParams.get('state')!)
    callback.searchParams.set('iss', proof.issuer)
    const accepted = await fetch(callback, { redirect: 'manual', headers: {
      cookie: start.headers.get('set-cookie')!.split(';')[0],
    } })
    expect(accepted.status).toBe(303)
    expect(accepted.headers.get('set-cookie')).toContain('orgmaster_session=')
    expect(value.sessions!.create).toHaveBeenCalledWith(expect.objectContaining({
      principalId: proof.identity.principalId, employeeId: proof.identity.employeeId,
      principalAuthEpoch: proof.authState.authEpoch, epochKind: 'principal', sessionSchemaVersion: 2,
    }))
    const exchangeBody = new URLSearchParams(vi.mocked(deps.fetch!).mock.calls[0][1]?.body as string)
    expect(exchangeBody.get('redirect_uri')).toBe('https://orgmaster.example.test/api/auth/jenfu-sso/callback')
  })
}
