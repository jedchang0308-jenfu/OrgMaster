import { readFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import pg from 'pg'
import type { Connect } from 'vite'
import { isPassiveSessionRead, createOpaqueSessionToken, hashSessionToken, localCookieName } from './orgmasterAuthCookies'
import { createOrgmasterSessionRepository, type OrgmasterSession } from './orgmasterSessionRepository'
import { createOrgmasterLocalListenerVerifier } from './orgmasterLocalSandboxListener.mjs'
import { withOrgmasterLocalSandboxPersistenceTarget, withPersistenceActor } from './orgmasterPersistenceRepository'
import { setVerifiedRequestIdentity, setTrustedRequestIdentityRevalidator } from './orgmasterRequestIdentity'
import { withStandaloneAppointment, type StandaloneAppointment } from './orgmasterStandalonePolicy'

export type StandaloneConfig = { format: 'orgmaster.local-host.v1'; origin: string; databaseUrl: string; sessionKey: string }
const ISSUER = 'urn:orgmaster:standalone'
const COOKIE = 'orgmaster_standalone_session'
const LEGACY_MAX_AGE = 8 * 60 * 60
const PERSISTENT_COOKIE_MAX_AGE = 30 * 24 * 60 * 60
const profiles = [
 { id: 'administrator', roleCode: 'orgmaster_admin', roleName: 'OrgMaster 管理員', employeeId: 'employee-orgmaster-standalone-administrator', employeeName: '測試管理員', description: '維護本機組織與職位' },
 { id: 'employee', roleCode: 'orgmaster_workspace_viewer', roleName: '唯讀人員', employeeId: 'employee-orgmaster-standalone-employee', employeeName: '測試唯讀員', description: '讀取本機組織與職位' },
]
export function readStandaloneConfig(environment: NodeJS.ProcessEnv): StandaloneConfig {
 if (environment.NODE_ENV !== 'development' || environment.K_SERVICE || environment.K_REVISION || environment.JENFU_LOCAL_HOST_MODE !== 'standalone') throw new Error('STANDALONE_DISABLED')
 const config: StandaloneConfig = JSON.parse(readFileSync(environment.ORGMASTER_LOCAL_HOST_CONFIG!, 'utf8'))
 const origin = new URL(config.origin), db = new URL(config.databaseUrl)
 if (config.format !== 'orgmaster.local-host.v1' || origin.origin !== config.origin || origin.protocol !== 'http:' || !['localhost','127.0.0.1'].includes(origin.hostname)
  || !['postgresql:','postgres:'].includes(db.protocol) || db.hostname !== '127.0.0.1' || !/^\/jenfu_local_[a-z0-9_]+$/.test(db.pathname)
  || !db.username || !db.password || db.search || db.hash || !/^[a-f0-9]{64}$/.test(config.sessionKey)) throw new Error('STANDALONE_CONFIG_INVALID')
 return config
}
function token(request: IncomingMessage,name:string) { return (request.headers.cookie ?? '').split(';').map(row => row.trim()).find(row => row.startsWith(name + '='))?.slice(name.length + 1) }
function cookie(value: string, age = LEGACY_MAX_AGE,name=COOKIE) { return name + '=' + value + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + age }
function json(response: ServerResponse, status: number, body: unknown, value?: string) {
 response.statusCode = status
 response.setHeader('Content-Type','application/json')
 response.setHeader('Cache-Control','no-store')
 if (value) response.setHeader('Set-Cookie',value)
 response.end(JSON.stringify(body))
}
function publicSession(session: OrgmasterSession) { return { user: { principalId: session.principalId, employeeId: session.employeeId }, session: session.localPersistent && session.localPolicyVersion === 'jenfu.local-session-policy.v1' ? { expiresAt: null, persistence: 'local-unbounded' as const, policyVersion: 'jenfu.local-session-policy.v1' as const } : { expiresAt: session.expiresAt }, assuranceLevel: session.assuranceLevel } }

export function createStandaloneAuth(environment = process.env) {
 const config = readStandaloneConfig(environment)
 const cookieName = localCookieName(COOKIE,config.origin,environment)
 const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 4 })
 const sessions = createOrgmasterSessionRepository(pool, { localSessionPolicy: true })
 const listener = createOrgmasterLocalListenerVerifier()
 async function appointment(profile: string) {
  const result = await pool.query<StandaloneAppointment>('SELECT * FROM orgmaster_core.local_standalone_appointments WHERE profile_id=$1 AND enabled AND company_id=$2', [profile,'company-jenfu'])
  return result.rows[0]
 }
 async function verify(request: IncomingMessage) {
  const value = token(request,cookieName)
  if (!value) throw Object.assign(new Error('auth_session_invalid'), { status: 401 })
  const session = await sessions.findByHash(hashSessionToken(config.sessionKey,value), isPassiveSessionRead(request))
  const actor = session && await appointment(session.identitySubject)
  if (!session || !actor || session.identityIssuer !== ISSUER || actor.principal_id !== session.principalId || actor.employee_id !== session.employeeId
   || session.revokedAt || (!session.localPersistent && Date.parse(session.expiresAt) <= Date.now()) || session.principalAuthEpoch !== Number(actor.epoch)
   ) throw Object.assign(new Error('auth_session_invalid'), { status: 401 })
  return { session, actor }
 }
 async function handle(request: IncomingMessage, response: ServerResponse, next: Connect.NextFunction) {
  const path = new URL(request.url!,config.origin).pathname
  if (!path.startsWith('/api/')) return next()
  await listener({ origin: config.origin })
  const target = await pool.query(`SELECT current_database() database_name,session_user,host(inet_server_addr()) host,
    (SELECT shobj_description(oid,'pg_database') FROM pg_database WHERE datname=current_database()) marker,
    rolsuper OR rolcreaterole OR rolcreatedb OR rolbypassrls OR rolreplication elevated,
    pg_has_role(rolname,'jenfu_orgmaster_migrator','MEMBER') migrator,
    pg_has_role(rolname,'jenfu_orgmaster_runtime','MEMBER') runtime
    FROM pg_roles WHERE rolname=session_user`)
  const row = target.rows[0]
  if (!row || row.elevated || row.migrator || !row.runtime || row.host !== '127.0.0.1' ||
    row.database_name !== new URL(config.databaseUrl).pathname.slice(1) ||
    !row.marker?.startsWith('jenfu.local-principal-bootstrap.v1:')) throw new Error('STANDALONE_DATABASE_INVALID')
  if (request.headers.host !== new URL(config.origin).host || request.headers.forwarded || request.headers['x-forwarded-host']) throw Object.assign(new Error('auth_origin_invalid'), { status: 403 })
  if (!['GET','HEAD'].includes(request.method!) && request.headers.origin !== config.origin) throw Object.assign(new Error('auth_origin_invalid'), { status: 403 })
  if (path === '/api/auth/development/profiles' && request.method === 'GET') return json(response,200,{ authMode: 'local_development', profiles })
  if (path === '/api/auth/development/session' && request.method === 'POST') {
   if (!String(request.headers['content-type']).startsWith('application/json')) return json(response,415,{ code: 'auth_json_required' })
   let body = ''
   for await (const chunk of request) { body += chunk; if (body.length > 1024) return json(response,413,{ code: 'auth_request_too_large' }) }
   const parsed = JSON.parse(body)
   if (Object.keys(parsed).length !== 1 || !profiles.some(profile => profile.id === parsed.profileId)) return json(response,400,{ code: 'auth_request_invalid' })
   const actor = await appointment(parsed.profileId)
   if (!actor) return json(response,403,{ code: 'principal_not_active' })
   const value = createOpaqueSessionToken()
   const now = new Date().toISOString()
   const client = await pool.connect()
   try {
    await client.query('BEGIN')
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('orgmaster-standalone:' || $1,0))",[actor.profile_id])
    const fresh = (await client.query<StandaloneAppointment>('SELECT * FROM orgmaster_core.local_standalone_appointments WHERE profile_id=$1',[actor.profile_id])).rows[0]
    if (!fresh.enabled || fresh.epoch !== actor.epoch) throw new Error('appointment_changed')
    if (token(request,cookieName)) await createOrgmasterSessionRepository(client).revokeByHash(hashSessionToken(config.sessionKey,token(request,cookieName)!),'standalone_switch')
    const session = await createOrgmasterSessionRepository(client, { localSessionPolicy: true }).create({
     sessionIdHash: hashSessionToken(config.sessionKey,value), identityIssuer: ISSUER, identitySubject: actor.profile_id,
     principalId: actor.principal_id, employeeId: actor.employee_id, authEpoch: Number(actor.epoch), principalAuthEpoch: Number(actor.epoch),
     sessionSchemaVersion: 2, epochKind: 'principal', issuedAt: now, authenticatedAt: now,
     expiresAt: new Date(Date.now() + LEGACY_MAX_AGE * 1000).toISOString(), assuranceLevel: 'aal1', localPersistent: true,
     localPolicyVersion: 'jenfu.local-session-policy.v1',
    })
    await client.query('COMMIT')
    return json(response,200,publicSession(session),cookie(value,PERSISTENT_COOKIE_MAX_AGE,cookieName))
   } catch(error) { await client.query('ROLLBACK'); throw error } finally { client.release() }
  }
  if (path === '/api/auth/mode') return json(response,200,{ authMode: 'local_development', profiles })
  if (path === '/api/auth/logout' && request.method === 'POST') {
   if (token(request,cookieName)) await sessions.revokeByHash(hashSessionToken(config.sessionKey,token(request,cookieName)!),'standalone_logout')
   return json(response,200,{ status: 'completed' },cookie('',0,cookieName))
  }
  if (path.startsWith('/api/auth/') && path !== '/api/auth/me') return json(response,404,{ code: 'auth_request_invalid' })
  const { session, actor } = await verify(request)
  if (path === '/api/auth/me') return json(response,200,publicSession(session),!isPassiveSessionRead(request) && session.localPersistent ? cookie(token(request,cookieName)!,PERSISTENT_COOKIE_MAX_AGE,cookieName) : undefined)
  // App-local appointments cannot be published into central governance.
  if (path.startsWith('/api/orgmaster/governance') && !['GET','HEAD'].includes(request.method!)) return json(response,403,{ error: 'STANDALONE_CENTRAL_PUBLICATION_FORBIDDEN' })
  setVerifiedRequestIdentity(request,session)
  setTrustedRequestIdentityRevalidator(request,async () => (await verify(request)).session)
  if (!isPassiveSessionRead(request) && session.localPersistent) response.setHeader('Set-Cookie', cookie(token(request,cookieName)!, PERSISTENT_COOKIE_MAX_AGE,cookieName))
  withOrgmasterLocalSandboxPersistenceTarget(config.databaseUrl,() => withPersistenceActor({
   principalId: session.principalId, employeeId: session.employeeId, issuer: ISSUER, subject: session.identitySubject,
   bootstrap: false, sessionId: session.id, principalAuthEpoch: session.principalAuthEpoch, authenticatedAt: session.authenticatedAt, assuranceLevel: session.assuranceLevel,
  },() => withStandaloneAppointment(actor,next)))
 }
  return {
  middleware(request: IncomingMessage,response: ServerResponse,next: Connect.NextFunction) {
   void handle(request,response,next).catch(error => json(response,error.status ?? 503,{ code: error.status ? error.message : 'auth_server_not_configured' }))
  },
  close: () => pool.end(),
 }
}
