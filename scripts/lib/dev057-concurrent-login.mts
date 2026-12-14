import assert from 'node:assert/strict'
import { AsyncLocalStorage } from 'node:async_hooks'
import { randomBytes } from 'node:crypto'
import { realpath } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { relative, resolve } from 'node:path'
import type { Client, Pool } from 'pg'
import { request, type APIRequestContext } from 'playwright'
import { createOrgmasterServer } from '../../server/orgmasterServer'
import { createOrgmasterAuthMiddleware, type OrgmasterAuthRuntime } from '../../server/orgmasterAuthApi'
import { ORGMASTER_SESSION_COOKIE } from '../../server/orgmasterAuthConfig'
import { createOrgmasterDatabase, closeOrgmasterDatabase, resolveOrgmasterDatabaseConfig } from '../../server/orgmasterDatabase'
import { createPrincipalAdmissionRepository } from '../../server/orgmasterPrincipalAdmissionRepository'
import { createAuthEpochRepository } from '../../server/orgmasterAuthEpochRepository'
import { createOrgmasterSessionRepository } from '../../server/orgmasterSessionRepository'
import { createManagedIdentityRepository } from '../../server/orgmasterManagedIdentityRepository'
import { concurrentPortal, closePortalDatabase, resolvePortalDatabaseConfig, issuer, type InitializePrincipal, type Person } from './dev057-concurrent-portal.mts'

type Handle = { targetClass: string; host: string; port: number; databaseName: string; client: Client; taskRoot: string; dataRoot: string }
type Step = { name: string; status?: number; ms?: number; timeout?: boolean; unavailableRedirect?: boolean }
type Sample = {
  ordinal: number; stage: string; steps: Step[]; passed: boolean; identityMatched: boolean
  serverStartMs?: number; serverMeFinishedMs?: number
  startMs?: number; endMs?: number; elapsedMs?: number; failure?: string
}
const local = '127.0.0.1'
const prefix = '/api/auth/jenfu-sso/'
const deadlineMs = 40_000
const current = new AsyncLocalStorage<Sample>()

// This setup is called only with the fresh disposable handle from test-dev057-health.
// No caller-provided connection URL, replacement provider binding or admin grant.
async function preparePeople(handle: Handle, addEmployees: (handle: Handle) => Promise<void>, report: Record<string, any>) {
  const { client, host, port, databaseName } = handle
  assert.equal(handle.targetClass, 'task-owned-local')
  assert.equal(host, local)
  assert.match(databaseName, /^dev014_[a-f0-9]{20}$/)
  const db = (await client.query('SELECT current_database() db, host(inet_server_addr()) host, inet_server_port() port, current_setting(\'data_directory\') dir')).rows[0]
  assert.ok(db.db === databaseName && db.host === host && db.port === port)
  assert.equal(relative(await realpath(resolve(handle.taskRoot, 'cluster')), await realpath(handle.dataRoot)), '')
  assert.equal(relative(await realpath(handle.dataRoot), await realpath(db.dir)), '')

  await client.query('BEGIN')
  try {
    const size = async () => (await client.query(
      'SELECT (SELECT count(*)::int FROM orgmaster_core.v_current_workspace_employees_v1) AS employees, ' +
      '(SELECT count(*)::int FROM orgmaster_core.principal_owners_v2) AS principals')).rows[0]
    const before = await size()
    report.stage = 'native-identity-fixture'
    await addEmployees(handle)
    const employees = Array.from({ length: 10 }, (_, i) => 'scaled-employee-' + (i + 500))
    const accounts = (await client.query(
      'SELECT employee_id, principal_id, principal_subject FROM orgmaster_contract.v_active_principal_accounts_v1 ' +
      "WHERE employee_id=ANY($1::text[]) AND principal_issuer=$2 AND account_type='human_personal' AND employee_status='active'",
      [employees, issuer])).rows
    assert.equal(accounts.length, employees.length)
    const people: Person[] = employees.map((employeeId, index) => {
      const account = accounts.find(a => a.employee_id === employeeId)
      assert.ok(account && account.principal_subject === 'scaled-subject-' + (index + 500) + '-1')
      assert.ok(account.principal_id === 'principal-managed:00000000-0000-4000-8000-' + String(index + 500).padStart(12, '0'))
      return { employeeId, subject: account.principal_subject, principalId: account.principal_id,
        email: 'scaled-' + (index + 500) + '@example.invalid' }
    })
    for (const field of ['principalId', 'subject', 'employeeId'] as const) assert.equal(new Set(people.map(p => p[field])).size, 10)
    report.syntheticIdentityCount = people.length
    report.stage = 'synthetic-appointments'

    // Give the new synthetic employees ordinary, permissionless OrgMaster
    // appointments before any session exists. 115's normal triggers maintain the projection.
    const where = "artifact_key='orgmaster-governance.v3.json' AND batch_id=(SELECT active_batch_id FROM orgmaster_core.persistence_authority WHERE singleton)"
    const { rows } = await client.query('SELECT payload FROM orgmaster_core.persistence_artifacts WHERE ' + where + ' FOR UPDATE')
    assert.equal(rows.length, 1)
    const doc = rows[0].payload
    const { policy } = doc.publishedVersions.find((v: any) => v.id === doc.activePolicyVersionId)
    const role = { id: 'role-dev057-login', applicationId: 'orgmaster', code: 'dev057_login',
      name: '隔離登入測試', status: 'active', systemDefined: false }
    assert.ok(!policy.applicationRoles.some((r: any) => r.id === role.id))
    assert.ok(!policy.rolePermissionGrants?.some((g: any) => g.roleId === role.id))
    assert.ok(!policy.roleAssignments.some((r: any) => employees.includes(r.employeeId) && r.status === 'active'))
    assert.ok(!policy.administration?.grants?.some((g: any) => people.some(p => p.principalId === g.principalId)))
    policy.applicationRoles.push(role)
    for (const employeeId of employees) policy.roleAssignments.push({
      id: 'dev057-login-' + employeeId, employeeId, applicationId: role.applicationId, roleId: role.id,
      roleCodeSnapshot: role.code, roleNameSnapshot: role.name, catalogVersion: null, scope: { kind: 'global' },
      status: 'active', validFrom: '2026-01-01T00:00:00.000Z', validTo: null, effectState: 'orgmaster-enforced',
      basis: 'manual', subjectKind: 'employee', targetPrincipalId: null, sources: [],
      metadata: { sponsorEmployeeId: null, reviewDueAt: null }, createdByPrincipalId: 'fixture:dev057', createdReason: 'Isolated concurrent login',
    })
    const update = await client.query('UPDATE orgmaster_core.persistence_artifacts SET payload=$1::jsonb, ' +
      'canonical_sha256=orgmaster_core.administration_sha256_v1($1::jsonb) WHERE ' + where, [JSON.stringify(doc)])
    assert.equal(update.rowCount, 1)
    await client.query('UPDATE orgmaster_core.persistence_authority SET authority_version=authority_version+1 WHERE singleton')
    const after = await size()
    assert.equal(after.employees - before.employees, 10)
    assert.equal(after.principals - before.principals, 10)
    await client.query('COMMIT')
    return { people, population: { before, after } }
  } catch (error) { await client.query('ROLLBACK'); throw error }
}

function isTimeout(error: any) {
  return error?.name === 'TimeoutError' || error?.code === 'ETIMEDOUT' || error?.code === '57014'
    || /timeout|timed out/i.test(String(error?.message))
}

async function timed<T>(sample: Sample, name: string, task: () => Promise<T>, status: (response: T) => number) {
  const step: Step = { name }
  sample.steps.push(step)
  const t = performance.now()
  try {
    const response = await task()
    step.status = status(response)
    step.timeout = step.status === 408 || step.status === 504
    return response
  } catch (error) {
    step.timeout = isTimeout(error)
    throw error
  } finally { step.ms = performance.now() - t }
}

async function login(person: Person, context: APIRequestContext, sample: Sample, app: string, broker: string, t0: number) {
  sample.startMs = performance.now() - t0
  const get = async (name: string, url: URL, expected: number) => {
    sample.stage = name
    const response = await timed(sample, name, () => context.get(url.href, { maxRedirects: 0, maxRetries: 0, timeout: deadlineMs }), r => r.status())
    assert.equal(response.status(), expected)
    return response
  }
  async function redirect(name: string, url: URL, origin: string, path: string) {
    const response = await get(name, url, 303)
    const destination = new URL(response.headers().location, url)
    const error = destination.searchParams.get('error')
    if (error === 'temporarily_unavailable' || error === 'sso_dependency_unavailable') {
      sample.steps.find(s => s.name === name)!.unavailableRedirect = true
    }
    assert.ok(!error && !destination.username && !destination.password && destination.origin === origin && destination.pathname === path)
    return destination
  }
  try {
    const authorize = await redirect('start', new URL(prefix + 'start?returnTo=%2F', app), broker, '/api/sso/authorize')
    const callback = await redirect('authorize', authorize, app, prefix + 'callback')
    assert.ok(callback.searchParams.has('code') && callback.searchParams.get('state') === authorize.searchParams.get('state'))
    const result = await redirect('callback', callback, app, '/')
    assert.equal(result.search, '')
    const me = await (await get('me', new URL('/api/auth/me', app), 200)).json()
    sample.endMs = performance.now() - t0
    sample.identityMatched = me?.user?.principalId === person.principalId && me?.user?.employeeId === person.employeeId
    assert.ok(sample.identityMatched)
    sample.stage = 'cookie'
    const cookies = (await context.storageState()).cookies.filter(c => c.name === ORGMASTER_SESSION_COOKIE)
    assert.ok(cookies.length === 1 && cookies[0].value && cookies[0].httpOnly)
    assert.deepEqual(sample.steps.filter(s => s.name === 'token').map(s => s.status), [200])
    sample.stage = 'complete'
    sample.passed = true
    return cookies[0].value
  } catch (error) {
    sample.failure = isTimeout(error) ? 'TIMEOUT' : error instanceof assert.AssertionError ? 'UNEXPECTED_RESULT' : 'REQUEST_ERROR'
  } finally {
    sample.endMs ??= performance.now() - t0
    sample.elapsedMs = sample.endMs - sample.startMs
  }
}

async function listen(server: Server) {
  await new Promise<void>((yes, no) => { server.once('error', no); server.listen(0, local, yes) })
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  return 'http://' + local + ':' + address.port
}

async function close(server: Server) {
  if (server.listening) await new Promise<void>((yes, no) => {
    server.close(error => error ? no(error) : yes())
    server.closeAllConnections()
  })
}

export async function runConcurrentLogin(
  handle: Handle, report: Record<string, any>, addEmployees: (handle: Handle) => Promise<void>,
  initializePrincipal: InitializePrincipal,
) {
  report.stage = 'verify-disposable'
  const { people, population } = await preparePeople(handle, addEmployees, report)
  report.population = population
  const samples: Sample[] = people.map((_, index) => ({
    ordinal: index + 1, stage: 'pending', steps: [], passed: false, identityMatched: false,
  }))
  report.samples = samples
  const contexts: APIRequestContext[] = []
  const servers: Server[] = []
  let runtimePool: Pool | undefined
  try {
    report.stage = 'runtime'
    const connection = (name: 'orgmaster' | 'platform') => {
      const url = new URL('postgresql://' + local + ':' + handle.port + '/' + handle.databaseName)
      url.username = name + '-prod-runtime@jenfu-platform-prod.iam'
      return url.href
    }
    const orgUrl = connection('orgmaster')
    process.env.ORGMASTER_PERSISTENCE_MODE = 'cloud-sql'
    process.env.ORGMASTER_POSTGRES_URL = orgUrl
    process.env.ORGMASTER_ROOT = process.cwd()
    report.pools = { orgmaster: resolveOrgmasterDatabaseConfig({}), platform: resolvePortalDatabaseConfig({}) }
    const pool = createOrgmasterDatabase(orgUrl, {}) as Pool
    runtimePool = pool
    const capacity = { peak: 0, beforeBurst: 0, total: 0, idle: 0, waiting: 0, afterClose: -1 }
    report.orgmasterPool = capacity
    const samplePool = () => { capacity.peak = Math.max(capacity.peak, pool.totalCount) }
    pool.on('connect', samplePool)
    pool.on('acquire', samplePool)
    const managed = createManagedIdentityRepository({ root: process.cwd(), devEnabled: false, database: pool })
    const principals = createPrincipalAdmissionRepository(pool)
    const sessions = createOrgmasterSessionRepository(pool)
    assert.ok(sessions.createFromHandoff, 'Use native transactional session issuance')
    const project = 'isolated-native-project'
    const config = {
      publicBaseUrl: new URL('http://127.0.0.1:1'), postgresUrl: orgUrl, sessionHashPepper: randomBytes(32).toString('hex'),
      secureCookie: false, firebaseProjectId: project, identityIssuer: issuer, identityAudience: project,
      firebasePublicConfig: { apiKey: 'isolated-fixture', authDomain: 'fixture.invalid', projectId: project, appId: 'fixture' },
    }
    const runtime: OrgmasterAuthRuntime = {
      configResult: { configured: true, config }, ssoHandoffEnabled: true,
      firebase: { verifyIdToken: async () => { throw new Error('SSO_ONLY') } },
      principals, epochs: createAuthEpochRepository(pool), sessions,
      readSessionEmail: async employeeId => {
        const model = await managed.readEmployeeManagedIdentity(employeeId)
        return model?.employee.id === employeeId ? model.identity.primaryEmail?.trim() || null : null
      },
    }
    const server = createOrgmasterServer({ root: process.cwd(), authRuntime: runtime, devIdentityEnabled: false })
    const brokerServer = createServer()
    servers.push(server, brokerServer)
    const app = await listen(server)
    config.publicBaseUrl = new URL(app)
    const broker = await listen(brokerServer)
    report.origins = { app, broker }
    const serviceToken = randomBytes(32).toString('base64url')
    const portal = concurrentPortal(connection('platform'), broker, app, people, serviceToken, initializePrincipal)
    let active = 0
    report.peakAuthorizations = 0
    brokerServer.on('request', async (incoming, outgoing) => {
      const url = new URL(incoming.url!, broker)
      const authorize = incoming.method === 'GET' && url.pathname === '/api/sso/authorize'
      const exchange = incoming.method === 'POST' && url.pathname === '/api/sso/token'
      if (url.origin !== broker || !(authorize || exchange)) { outgoing.writeHead(404).end(); return }
      if (authorize) report.peakAuthorizations = Math.max(report.peakAuthorizations, ++active)
      try {
        const chunks = []
        for await (const chunk of incoming) chunks.push(chunk)
        const request = new Request(url, { method: incoming.method, headers: incoming.headers as HeadersInit,
          ...(exchange ? { body: Buffer.concat(chunks) } : {}) })
        const result = await (authorize ? portal.authorize : portal.exchange)(request)
        const body = Buffer.from(await result.arrayBuffer())
        result.headers.forEach((value, name) => { if (name !== 'set-cookie') outgoing.setHeader(name, value) })
        if (result.headers.has('set-cookie')) outgoing.setHeader('set-cookie', result.headers.getSetCookie())
        outgoing.writeHead(result.status).end(body)
      } catch { outgoing.writeHead(500).end() }
      finally { if (authorize) active-- }
    })

    // Preserve the native /me stack. Only the SSO HTTP adapter supplies a
    // synthetic service identity; the token request still goes over loopback.
    const [native] = server.listeners('request')
    assert.equal(server.listeners('request').length, 1)
    server.removeListener('request', native)
    const sso = createOrgmasterAuthMiddleware(() => runtime, false, {
      environment: { NODE_ENV: 'test', ORGMASTER_JENFU_SSO_HANDOFF_MODE: 'on', ORGMASTER_JENFU_SSO_BROKER_ORIGIN: broker },
      serviceToken: async audience => { assert.ok(audience === broker); return serviceToken },
      fetch: async (input, init) => {
        assert.ok(input === broker + '/api/sso/token' && init?.method === 'POST')
        return timed(current.getStore()!, 'token', () => fetch(input, init), result => result.status)
      },
    })
    let t0 = 0
    server.on('request', (req, res) => {
      // This ordinal records time only. Identity comes exclusively from native cookies and PKCE.
      const sample = samples[Number(req.headers['x-dev057-ordinal']) - 1]
      const path = new URL(req.url!, app).pathname
      if (!sample || req.method !== 'GET' || ![prefix + 'start', prefix + 'callback', '/api/auth/me'].includes(path)) {
        res.writeHead(404).end(); return
      }
      if (path === prefix + 'start') sample.serverStartMs = performance.now() - t0
      if (path === '/api/auth/me') res.once('finish', () => { sample.serverMeFinishedMs = performance.now() - t0 })
      current.run(sample, () => {
        const next = () => native.call(server, req, res)
        if (path === '/api/auth/me') next()
        else sso(req, res, next)
      })
    })

    const portalTokens = new Set<string>()
    for (const [i, person] of people.entries()) {
      report.stage = 'preflight-' + (i + 1)
      const sample = samples[i]
      sample.stage = 'portal-admission'
      const cookie = await portal.prepare(person, step => { report.stage = 'preflight-' + (i + 1) + '-' + step })
      portalTokens.add(cookie.value)
      sample.stage = 'orgmaster-admission'
      report.stage = 'preflight-' + (i + 1) + '-orgmaster-admission'
      const admitted = await principals.resolveActivePrincipal(issuer, person.subject)
      assert.ok(admitted.principalId === person.principalId && admitted.employeeId === person.employeeId)
      contexts.push(await request.newContext({
        extraHTTPHeaders: { 'x-dev057-ordinal': String(i + 1) },
        storageState: { cookies: [cookie], origins: [] },
      }))
      sample.stage = 'ready'
    }
    report.distinctPortalCookies = portalTokens.size
    assert.equal(portalTokens.size, 10)
    report.stage = 'burst'
    report.status = 'FAILED'
    report.httpDeadlineMs = deadlineMs
    capacity.beforeBurst = pool.totalCount
    const cpu = process.cpuUsage()
    report.startedAt = new Date().toISOString()
    t0 = performance.now()
    const outcomes = await Promise.allSettled(people.map((person, i) => login(person, contexts[i], samples[i], app, broker, t0)))
    report.durationMs = performance.now() - t0
    report.finishedAt = new Date().toISOString()
    // This process also hosts the synthetic Platform broker and HTTP clients.
    const used = process.cpuUsage(cpu)
    report.combinedNodeCpuMs = (used.user + used.system) / 1000
    capacity.total = pool.totalCount
    capacity.idle = pool.idleCount
    capacity.waiting = pool.waitingCount
    const tokens = outcomes.map(outcome => outcome.status === 'fulfilled' ? outcome.value : undefined)
    report.distinctOrgmasterCookies = new Set(tokens.filter(Boolean)).size
    for (const [i, token] of tokens.entries()) {
      if (token && (portalTokens.has(token) || tokens.indexOf(token) !== tokens.lastIndexOf(token))) {
        samples[i].passed = false
        samples[i].failure = 'COOKIE_COLLISION'
      }
    }
    report.commonOverlapMs = samples.every(s => s.serverStartMs != null && s.serverMeFinishedMs != null)
      ? Math.min(...samples.map(s => s.serverMeFinishedMs!)) - Math.max(...samples.map(s => s.serverStartMs!)) : null
    const steps = samples.flatMap(sample => sample.steps)
    report.http503 = steps.filter(s => s.status === 503).length
    report.unavailableRedirects = steps.filter(s => s.unavailableRedirect).length
    report.timeouts = steps.filter(s => s.timeout).length
    const latencies = samples.filter(s => s.passed).map(s => s.elapsedMs!).sort((a, b) => a - b)
    report.successes = latencies.length
    report.failures = report.planned - report.successes
    report.successLatencyMs = { n: latencies.length, p50: latencies[Math.ceil(latencies.length * .5) - 1] ?? null,
      p95: latencies[Math.ceil(latencies.length * .95) - 1] ?? null,
      p99: latencies[Math.ceil(latencies.length * .99) - 1] ?? null }
    assert.ok(capacity.peak > 0 && capacity.peak <= 6 && capacity.total === capacity.idle && capacity.waiting === 0)
    if (report.successes === 10 && report.distinctOrgmasterCookies === 10 && report.commonOverlapMs > 0
      && report.peakAuthorizations > 1 && !report.http503 && !report.unavailableRedirects && !report.timeouts) {
      report.status = 'PASS'
    }
  } finally {
    const results = await Promise.allSettled([...contexts.map(context => context.dispose()), ...servers.map(close)])
    results.push(...await Promise.allSettled([closeOrgmasterDatabase(), closePortalDatabase()]))
    if (runtimePool) {
      report.orgmasterPool.afterClose = runtimePool.totalCount
      assert.equal(runtimePool.totalCount, 0)
    }
    report.httpAndPoolsClosed = results.every(result => result.status === 'fulfilled')
    assert.ok(report.httpAndPoolsClosed)
  }
}
