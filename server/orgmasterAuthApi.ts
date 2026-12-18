import { createGreaseTrapQualificationService } from './orgmasterGreaseTrap'
import { createProjedExternalService, type ProJetExternalService } from './orgmasterProjedExternal'
import { createProjedUsersService } from './orgmasterProjedUsers'
import { createUsersService } from './orgmasterUsers'
import { createOrgmasterPdmRevocationClient } from './orgmasterPdmRevocationClient'
import { withOrgmasterPdmRevocationClient } from './orgmasterPdmPublication'
import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Connect, Plugin, PreviewServer, ViteDevServer } from 'vite'
import { createAuthEpochRepository, AuthEpochUnavailableError, type AuthEpochRepository } from './orgmasterAuthEpochRepository'
import { clearSessionCookie, createOpaqueSessionToken, hashSessionToken, readSessionToken, sessionCookie } from './orgmasterAuthCookies'
import { readOrgmasterAuthConfig, type OrgmasterAuthConfig, type OrgmasterAuthConfigResult } from './orgmasterAuthConfig'
import { createOrgmasterDatabase } from './orgmasterDatabase'
import { createFirebaseIdentityProvider, type FirebaseIdentityProvider } from './orgmasterFirebaseIdentityProvider'
import {
  DEVELOPMENT_AUTH_PROFILES,
  DEV_ISSUER,
  clearDevelopmentProfileCookie,
  developmentProfileById,
  developmentProfileCookie,
  isLoopback,
  publicDevelopmentProfiles,
  resolveDevelopmentIdentity,
  isDevelopmentAuthEnabled,
  type DevelopmentAuthProfile,
  type PublicDevelopmentAuthProfile,
} from './orgmasterGovernanceIdentity'
import { createPrincipalAdmissionRepository, PrincipalAdmissionError, type PrincipalAdmissionRepository } from './orgmasterPrincipalAdmissionRepository'
import { readVerifiedRequestIdentity, setVerifiedRequestIdentity, setTrustedRequestIdentityRevalidator } from './orgmasterRequestIdentity'
import { requireOrgmasterLocalSandboxDatabase, withOrgmasterLocalSandboxPersistenceTarget, withPersistenceActor } from './orgmasterPersistenceRepository'
import { createOrgmasterSessionRepository, type OrgmasterSession, type OrgmasterSessionRepository } from './orgmasterSessionRepository'
import { createManagedIdentityService, type ManagedIdentityServiceV1 } from './orgmasterManagedIdentityService'
import { createManagedIdentityRepository } from './orgmasterManagedIdentityRepository'
import { createGoogleDirectoryAuthPort, createGoogleDirectoryReadOnlyPort, readGoogleDirectoryRuntimeConfig } from './orgmasterManagedDirectoryPort'
import { handleOrgmasterSsoRequest, type OrgmasterSsoHandoffDependencies } from './orgmasterSsoHandoff'
import { createGoogleManagedLoginCallerVerifier, type ManagedLoginCallerVerifier } from './orgmasterManagedLoginApi'
import { createManagedLoginOwnerService, type ManagedLoginOwnerServiceV1 } from './orgmasterManagedLoginService'
import { createProjedPrincipalRepository } from './orgmasterProjedPrincipalRepository'
import { createProjedPrincipalService, type ProJetPrincipalService } from './orgmasterProjedPrincipalService'
import {createAdministrationEnrollment,type AdministrationEnrollmentService} from './orgmasterAdministrationEnrollment'
import {createAdministrationLifecycleDispatcher,productionAdministrationLifecycle,stagingAdministrationLifecycle,type AdministrationLifecycleDispatcher} from './orgmasterAdministrationLifecycle'
import {createOrgmasterLocalAdministrationRuntime,localAdministrationPeer,localAdministrationProviders,localAdministrationServiceToken} from './orgmasterLocalAdministrationRuntime'
import {createDev023GoogleReadProviders} from './orgmasterDev023GoogleCredentials'
import {createOrgmasterLocalAdministrationLifecycleClient, createOrgmasterLocalHostLifecycleClient} from './orgmasterPrincipalLifecycleClient'
import {createLocalFinancialCatalogInitializationOwnerReader} from './financialCatalogInitializationOwnerHttp'
import type {FinancialCatalogInitializationOwnerReader} from './financialCatalogInitializationAdoption'
import {createAdministrationEnrollmentMiddleware} from './orgmasterAdministrationEnrollmentApi'
import {createAdministrationLifecycleMiddleware} from './orgmasterAdministrationLifecycleApi'
import { createOrgmasterLocalPrincipalSandbox, OrgmasterLocalPrincipalSandboxError, type OrgmasterLocalPrincipalSandbox } from './orgmasterLocalPrincipalSandbox'

export const ORGMASTER_AUTH_API_PATH = '/api/auth'
const MAX_BODY_BYTES = 32 * 1024
const MAX_ID_TOKEN_BYTES = 16 * 1024
const RATE_WINDOW_MS = 60_000
const RATE_LIMIT = 10

export type AuthDecisionCode =
  | 'auth_request_invalid'
  | 'auth_token_invalid'
  | 'auth_session_invalid'
  | 'auth_epoch_stale'
  | 'principal_not_active'
  | 'principal_ambiguous'
  | 'auth_origin_invalid'
  | 'auth_contract_mismatch'
  | 'auth_request_too_large'
  | 'auth_json_required'
  | 'auth_rate_limited'
  | 'principal_directory_unavailable'
  | 'auth_epoch_unavailable'
  | 'auth_server_not_configured'
  | 'login_not_available'

export class OrgmasterAuthError extends Error {
  constructor(public readonly status: number, public readonly code: AuthDecisionCode, public readonly clearCookie = false) {
    super(code)
  }
}

export type OrgmasterAuthRuntime = {
  standalone?: ReturnType<typeof createStandaloneAuth>
  configResult: OrgmasterAuthConfigResult
  localSandbox?: OrgmasterLocalPrincipalSandbox
  firebase?: FirebaseIdentityProvider
  principals?: PrincipalAdmissionRepository
  epochs?: AuthEpochRepository
  sessions?: OrgmasterSessionRepository
  managedIdentity?: ManagedIdentityServiceV1
  managedLoginOwner?: ManagedLoginOwnerServiceV1
  managedLoginCallerVerifier?: ManagedLoginCallerVerifier
  projedExternal?: ProJetExternalService
  projedUsers?: ReturnType<typeof createProjedUsersService>
  greaseTrapQualifications?: ReturnType<typeof createGreaseTrapQualificationService>
  users?: ReturnType<typeof createUsersService>
  projedExternalCallerVerifier?: ManagedLoginCallerVerifier
  projedPrincipalOwner?: ProJetPrincipalService
  administrationEnrollment?: AdministrationEnrollmentService
  administrationLifecycle?: AdministrationLifecycleDispatcher
  administrationLocalGuard?:()=>Promise<void>
  pdmRevocationClient?: ReturnType<typeof createOrgmasterPdmRevocationClient>
  financialCatalogInitializationOwnerReader?:FinancialCatalogInitializationOwnerReader
  financialCatalogHandoffSource?:'formal'|'local_test'
  managedLoginEnabled?: boolean
  employeeNumberManagementEnabled?: boolean
  ssoHandoffEnabled?: boolean
  readSessionEmail?: (employeeId: string) => Promise<string | null>
}

type RuntimeFactory = () => OrgmasterAuthRuntime

const statusForCode: Record<AuthDecisionCode, number> = {
  auth_request_invalid: 400,
  auth_token_invalid: 401,
  auth_session_invalid: 401,
  auth_epoch_stale: 401,
  principal_not_active: 403,
  principal_ambiguous: 403,
  auth_origin_invalid: 403,
  auth_contract_mismatch: 409,
  auth_request_too_large: 413,
  auth_json_required: 415,
  auth_rate_limited: 429,
  principal_directory_unavailable: 503,
  auth_epoch_unavailable: 503,
  auth_server_not_configured: 503,
  login_not_available: 403,
}

function correlationId(request: IncomingMessage) {
  const candidate = request.headers['x-correlation-id']
  return typeof candidate === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(candidate) ? candidate : randomUUID()
}

function sendJson(response: ServerResponse, status: number, payload: unknown, id: string, cookie?: string | string[]) {
  response.statusCode = status
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('X-Correlation-Id', id)
  if (cookie) response.setHeader('Set-Cookie', cookie)
  response.end(JSON.stringify(payload))
}

function asAuthError(error: unknown) {
  if (error instanceof OrgmasterAuthError) return error
  if (error instanceof OrgmasterLocalPrincipalSandboxError) {
    const code: AuthDecisionCode = error.status === 401 ? 'auth_session_invalid'
      : error.status === 403 ? 'auth_origin_invalid'
        : error.status === 409 ? 'auth_contract_mismatch'
          : error.status === 404 ? 'auth_request_invalid'
            : 'auth_server_not_configured'
    return new OrgmasterAuthError(error.status, code, error.clearCookie)
  }
  if (error instanceof PrincipalAdmissionError) return new OrgmasterAuthError(statusForCode[error.code], error.code)
  if (error instanceof AuthEpochUnavailableError) return new OrgmasterAuthError(503, 'auth_epoch_unavailable')
  return new OrgmasterAuthError(503, 'auth_server_not_configured')
}

function dependencies(runtime: OrgmasterAuthRuntime) {
  if (!runtime.configResult.configured || !runtime.firebase || !runtime.principals || !runtime.epochs || !runtime.sessions) {
    throw new OrgmasterAuthError(503, 'auth_server_not_configured')
  }
  return {
    config: runtime.configResult.config,
    firebase: runtime.firebase,
    principals: runtime.principals,
    epochs: runtime.epochs,
    sessions: runtime.sessions,
  }
}

export function isAllowedOrgmasterRequestOrigin(origin: string | undefined, config: OrgmasterAuthConfig, environment: NodeJS.ProcessEnv = process.env) {
  if (origin === config.publicBaseUrl.origin) return true
  const candidateValue = String(environment.ORGMASTER_RELEASE_CANDIDATE_ORIGIN ?? '').trim()
  if (!origin || origin !== candidateValue || !candidateValue || config.publicBaseUrl.protocol !== 'https:') return false
  try {
    const candidate = new URL(candidateValue)
    const tag = candidate.hostname.slice(0, candidate.hostname.indexOf('---'))
    return candidate.protocol === 'https:' && !candidate.port && !candidate.username && !candidate.password && candidate.pathname === '/' && !candidate.search && !candidate.hash && candidate.origin === candidateValue && /^candidate-[a-f0-9]{12}$/u.test(tag) && candidate.hostname === `${tag}---${config.publicBaseUrl.hostname}`
  } catch {
    return false
  }
}

function requireOrigin(request: IncomingMessage, config: OrgmasterAuthConfig) {
  const origin = typeof request.headers.origin === 'string' ? request.headers.origin : undefined
  if (!isAllowedOrgmasterRequestOrigin(origin, config)) throw new OrgmasterAuthError(403, 'auth_origin_invalid')
}

function requireDevelopmentOrigin(request: IncomingMessage) {
  const origin = request.headers.origin
  const host = request.headers.host
  if (typeof origin !== 'string' || typeof host !== 'string') throw new OrgmasterAuthError(403, 'auth_origin_invalid')
  try {
    const url = new URL(origin)
    const hostname = url.hostname.replace(/^\[|\]$/g, '').toLowerCase()
    const loopback = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1' || hostname.startsWith('127.')
    if (!loopback || url.host !== host) throw new Error('origin mismatch')
  } catch {
    throw new OrgmasterAuthError(403, 'auth_origin_invalid')
  }
}

type LocalAuthDiagnosticStage = 'runtime_dependencies' | 'session_lookup' | 'principal_resolution' | 'principal_state'
const LOCAL_PERSISTENT_COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60

const diagnosticErrorNames = new Set([
  'AggregateError', 'AuthEpochUnavailableError', 'DatabaseError', 'Error', 'OrgmasterAuthError',
  'PrincipalAdmissionError', 'RangeError', 'TypeError',
])
const diagnosticNodeCodes = new Set(['ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH', 'ENOTFOUND', 'ETIMEDOUT'])

function isLoopbackHostname(hostname: string) {
  const normalized = hostname.replace(/^\[|\]$/gu, '').toLowerCase()
  return normalized === 'localhost' || normalized === '127.0.0.1' || normalized === '::1' || normalized.startsWith('127.')
}

function localDiagnosticEnabled(request: IncomingMessage, runtime: OrgmasterAuthRuntime) {
  if (!isLoopback(request) || !['development', 'test'].includes(String(process.env.NODE_ENV ?? ''))) return false
  try {
    const baseUrl = runtime.configResult.configured
      ? runtime.configResult.config.publicBaseUrl
      : new URL(process.env.ORGMASTER_PUBLIC_BASE_URL ?? '')
    return baseUrl.protocol === 'http:' && isLoopbackHostname(baseUrl.hostname)
  } catch {
    return false
  }
}

function sanitizedErrorName(error: unknown) {
  const candidate = error instanceof Error ? error.constructor.name : ''
  return diagnosticErrorNames.has(candidate) ? candidate : 'UnknownError'
}

function sanitizedErrorCode(error: unknown) {
  if (error instanceof OrgmasterAuthError || error instanceof PrincipalAdmissionError) return error.code
  if (error instanceof AuthEpochUnavailableError) return 'auth_epoch_unavailable'
  const candidate = error && typeof error === 'object' && 'code' in error
    ? (error as { code?: unknown }).code
    : undefined
  if (typeof candidate !== 'string') return 'unclassified_error'
  if (/^[0-9A-Z]{5}$/u.test(candidate)) return candidate
  if (diagnosticNodeCodes.has(candidate)) return candidate
  return 'unclassified_error'
}

function sanitizedStackFrames(error: unknown) {
  if (!(error instanceof Error) || typeof error.stack !== 'string') return [] as string[]
  const frames: string[] = []
  for (const line of error.stack.split('\n').slice(1)) {
    const match = line.match(/^\s*at (?:(.*?) \()?(.+?):(\d+):(\d+)\)?$/u)
    if (!match) continue
    const functionName = (match[1] ?? 'anonymous').trim().replace(/^async\s+/u, '')
    const safeFunction = /^[A-Za-z0-9_$.:<>-]{1,80}$/u.test(functionName) ? functionName : 'anonymous'
    const sourceName = (match[2].split(/[\\/]/u).pop() ?? '').replace(/[^A-Za-z0-9_.-]/gu, '').slice(-64) || 'source'
    frames.push(`${safeFunction}@${sourceName}:${match[3]}`)
    if (frames.length === 3) break
  }
  return frames
}

function emitLocalAuthDiagnostic(
  request: IncomingMessage,
  runtime: OrgmasterAuthRuntime,
  correlationId: string,
  stage: LocalAuthDiagnosticStage,
  error: unknown,
) {
  if (!localDiagnosticEnabled(request, runtime)) return
  try {
    console.error('ORGMASTER_AUTH_DIAGNOSTIC', JSON.stringify({
      event: 'orgmaster_auth_failure',
      correlationId,
      stage,
      errorName: sanitizedErrorName(error),
      errorCode: sanitizedErrorCode(error),
      stackFrames: sanitizedStackFrames(error),
    }))
  } catch {
    // Diagnostics must never change the authentication decision.
  }
}

async function readJsonBody(request: IncomingMessage) {
  if (!String(request.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) {
    throw new OrgmasterAuthError(415, 'auth_json_required')
  }
  const contentLength = Number(request.headers['content-length'] ?? 0)
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) throw new OrgmasterAuthError(413, 'auth_request_too_large')
  return new Promise<Record<string, unknown>>((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    let tooLarge = false
    request.on('data', (value: Buffer | string) => {
      const chunk = Buffer.from(value)
      size += chunk.byteLength
      if (size > MAX_BODY_BYTES) {
        tooLarge = true
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => {
      if (tooLarge) {
        reject(new OrgmasterAuthError(413, 'auth_request_too_large'))
        return
      }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('invalid body')
        resolve(parsed as Record<string, unknown>)
      } catch {
        reject(new OrgmasterAuthError(400, 'auth_request_invalid'))
      }
    })
    request.on('error', reject)
  })
}

function publicUser(session: OrgmasterSession) {
  return { principalId: session.principalId, employeeId: session.employeeId }
}

function publicDevelopmentProfile(profile: DevelopmentAuthProfile): PublicDevelopmentAuthProfile {
  const { id, roleCode, roleName, employeeId, employeeName, description } = profile
  return { id, roleCode, roleName, employeeId, employeeName, description }
}

function publicSession(session: OrgmasterSession, id: string, developmentProfile?: DevelopmentAuthProfile) {
  return {
    user: publicUser(session),
    session: session.localPersistent && session.localPolicyVersion === 'jenfu.local-session-policy.v1'
      ? { expiresAt: null, persistence: 'local-unbounded' as const, policyVersion: 'jenfu.local-session-policy.v1' as const }
      : { expiresAt: session.expiresAt },
    assuranceLevel: session.assuranceLevel,
    ...(developmentProfile ? { developmentProfile: publicDevelopmentProfile(developmentProfile) } : {}),
    correlationId: id,
  }
}

function localPersistentSessionAllowed(request: IncomingMessage, runtime: OrgmasterAuthRuntime, session: OrgmasterSession) {
  if (session.localPersistent !== true || session.localPolicyVersion !== 'jenfu.local-session-policy.v1' ||
    session.identityIssuer !== 'urn:jenfu:local-principal-sandbox' || process.env.NODE_ENV !== 'development' ||
    process.env.K_SERVICE || process.env.K_REVISION || process.env.JENFU_LOCAL_HOST_MODE !== 'integrated' ||
    !runtime.configResult.configured || !isLoopback(request) || request.headers.forwarded || request.headers['x-forwarded-host']) return false
  try {
    const origin = runtime.configResult.config.publicBaseUrl
    const database = new URL(runtime.configResult.config.postgresUrl)
    return origin.protocol === 'http:' && isLoopbackHostname(origin.hostname) && request.headers.host === origin.host &&
      ['postgres:', 'postgresql:'].includes(database.protocol) && database.hostname === '127.0.0.1' &&
      /^\/jenfu_local_[a-z0-9_]{3,51}$/u.test(database.pathname)
  } catch { return false }
}

async function verifySession(request: IncomingMessage, runtime: OrgmasterAuthRuntime, correlationId: string) {
  let authDependencies: ReturnType<typeof dependencies>
  try {
    authDependencies = dependencies(runtime)
  } catch (error) {
    emitLocalAuthDiagnostic(request, runtime, correlationId, 'runtime_dependencies', error)
    throw error
  }
  const { config, principals, epochs, sessions } = authDependencies
  const token = readSessionToken(request.headers.cookie,config.publicBaseUrl)
  if (!token) throw new OrgmasterAuthError(401, 'auth_session_invalid', true)
  let session: OrgmasterSession | null
  try {
    session = await sessions.findByHash(hashSessionToken(config.sessionHashPepper, token))
  } catch (error) {
    emitLocalAuthDiagnostic(request, runtime, correlationId, 'session_lookup', error)
    throw new OrgmasterAuthError(503, 'auth_server_not_configured')
  }
  if (!session || session.revokedAt ||
    (session.localPersistent ? !localPersistentSessionAllowed(request, runtime, session) : Date.parse(session.expiresAt) <= Date.now())) throw new OrgmasterAuthError(401, 'auth_session_invalid', true)
  if (session.sessionSchemaVersion !== 2 || session.epochKind !== 'principal' ||
    typeof session.principalAuthEpoch !== 'number' || !Number.isSafeInteger(session.principalAuthEpoch) ||
    session.principalAuthEpoch < 0 || !session.authenticatedAt) {
    throw new OrgmasterAuthError(401, 'auth_session_invalid', true)
  }
  let state: {authEpoch:number;revokedBefore:string|null}
  if (sessions.readAdmissionState && !session.localPersistent) {
    let admission: Awaited<ReturnType<NonNullable<typeof sessions.readAdmissionState>>>
    try { admission=await sessions.readAdmissionState(session.id) }
    catch(error) {
      emitLocalAuthDiagnostic(request,runtime,correlationId,'principal_resolution',error)
      throw new OrgmasterAuthError(503,'auth_server_not_configured')
    }
    if(!admission.admissionValid || admission.principalId!==session.principalId) throw new OrgmasterAuthError(401,'auth_session_invalid',true)
    state=admission
  } else {
  const [principal, currentState] = await Promise.all([
    principals.resolveActivePrincipal(session.identityIssuer, session.identitySubject).catch(error => {
      emitLocalAuthDiagnostic(request, runtime, correlationId, 'principal_resolution', error)
      throw error
    }),
    epochs.readPrincipalState(session.principalId).catch(error => {
      emitLocalAuthDiagnostic(request, runtime, correlationId, 'principal_state', error)
      throw error
    }),
  ])
  if (principal.principalId !== session.principalId || principal.employeeId !== session.employeeId) {
    throw new OrgmasterAuthError(401, 'auth_session_invalid', true)
  }
  state=currentState
  }
  if (state.authEpoch !== session.principalAuthEpoch) throw new OrgmasterAuthError(401, 'auth_epoch_stale', true)
  if (state.revokedBefore && Date.parse(session.authenticatedAt) <= Date.parse(state.revokedBefore)) {
    throw new OrgmasterAuthError(401, 'auth_epoch_stale', true)
  }
  setVerifiedRequestIdentity(request, session)
  return session
}

function developmentSessionForProfile(profile: DevelopmentAuthProfile): OrgmasterSession {
  const now = new Date()
  return {
    id: `development-${profile.id}`, identityIssuer: DEV_ISSUER, identitySubject: profile.subject,
    principalId: profile.principalId, employeeId: profile.employeeId, authEpoch: 0,
    sessionSchemaVersion: 1, epochKind: 'provider_pair', principalAuthEpoch: null,
    issuedAt: now.toISOString(), authenticatedAt: now.toISOString(), expiresAt: new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString(), revokedAt: null, assuranceLevel: 'aal1',
  }
}

function developmentSession(request: IncomingMessage, enabled: boolean): { session: OrgmasterSession; profile: DevelopmentAuthProfile | null } | null {
  const actor = resolveDevelopmentIdentity(request, enabled)
  if (!actor) return null
  const profile = DEVELOPMENT_AUTH_PROFILES.find((candidate) => candidate.subject === actor.subject && candidate.principalId === actor.principalId) ?? null
  if (profile) return { session: developmentSessionForProfile(profile), profile }
  const now = new Date()
  const session: OrgmasterSession = {
    id: 'development-loopback', identityIssuer: actor.issuer, identitySubject: actor.subject,
    principalId: actor.principalId, employeeId: actor.employeeId ?? 'development-loopback', authEpoch: 0,
    sessionSchemaVersion: 1, epochKind: 'provider_pair', principalAuthEpoch: null,
    issuedAt: now.toISOString(), authenticatedAt: null, expiresAt: new Date(now.getTime() + 60_000).toISOString(), revokedAt: null, assuranceLevel: 'aal1',
  }
  return { session, profile: null }
}

function createRateLimiter() {
  const attempts = new Map<string, number[]>()
  return (request: IncomingMessage) => {
    const key = request.socket.remoteAddress ?? 'unknown'
    const now = Date.now()
    const recent = (attempts.get(key) ?? []).filter((time) => now - time < RATE_WINDOW_MS)
    if (recent.length >= RATE_LIMIT) throw new OrgmasterAuthError(429, 'auth_rate_limited')
    recent.push(now)
    attempts.set(key, recent)
  }
}

export function createOrgmasterAuthRuntime(environment: NodeJS.ProcessEnv = process.env): OrgmasterAuthRuntime {
  if (environment.JENFU_LOCAL_HOST_MODE === 'standalone') return {
    configResult: { configured: false, missing: [], reason: 'App-local standalone identity source.' },
    standalone: createStandaloneAuth(environment),
  }
  if (environment.JENFU_LOCAL_SANDBOX_ENABLED === '1') {
    return {
      configResult: { configured: false, missing: [], reason: 'Local principal sandbox runtime is active.' },
      localSandbox: createOrgmasterLocalPrincipalSandbox({ environment }),
      projedUsers: createProjedUsersService(requireOrgmasterLocalSandboxDatabase),
      greaseTrapQualifications: createGreaseTrapQualificationService(requireOrgmasterLocalSandboxDatabase),
      users: createUsersService(requireOrgmasterLocalSandboxDatabase),
    }
  }
  const configResult = readOrgmasterAuthConfig(environment)
  if (!configResult.configured) return { configResult }
  const database = createOrgmasterDatabase(configResult.config.postgresUrl,environment)
  const localAdministration=createOrgmasterLocalAdministrationRuntime({database,connectionString:configResult.config.postgresUrl,environment})
  const dev023GoogleProviders=createDev023GoogleReadProviders({database,environment})
  const localProviders=localAdministration?localAdministrationProviders(localAdministration):dev023GoogleProviders
  if(localAdministration&&(configResult.config.publicBaseUrl.origin!==localAdministrationPeer(localAdministration).audience||configResult.config.identityAudience!=='jenfu-platform-nonprod'||configResult.config.identityIssuer!=='https://securetoken.google.com/jenfu-platform-nonprod'))throw new Error('DEV070_LOCAL_ADMINISTRATION_UNAVAILABLE')
  const administrationLifecycle=localAdministration
    ? createAdministrationLifecycleDispatcher({database,beforeQuery:localAdministration.verify,dispatch:createOrgmasterLocalAdministrationLifecycleClient(localAdministration).dispatch})
    : environment.JENFU_LOCAL_HOST_MODE === 'integrated' && environment.JENFU_LOCAL_HOST_RELAY_FILE
      ? createAdministrationLifecycleDispatcher({ database, dispatch: createOrgmasterLocalHostLifecycleClient(environment).dispatch })
      : environment.ORGMASTER_DEPLOYMENT_ENV === 'staging'
        ? stagingAdministrationLifecycle(environment)
        : productionAdministrationLifecycle(environment)
  const directoryConfig = readGoogleDirectoryRuntimeConfig(environment)
  if(localProviders&&directoryConfig.enabled&&['customerId','domain','delegatedSubject','serviceAccountEmail'].some(key=>directoryConfig[key as keyof typeof directoryConfig]!==localProviders.directory[key]))throw new Error('DEV070_LOCAL_ADMINISTRATION_UNAVAILABLE')
  const managedDirectory = directoryConfig.enabled
    ? createGoogleDirectoryReadOnlyPort({
        customerId: directoryConfig.customerId,
        domain: directoryConfig.domain,
        auth: createGoogleDirectoryAuthPort({ delegatedSubject: directoryConfig.delegatedSubject, serviceAccountEmail: directoryConfig.serviceAccountEmail,sourceAuth:localProviders?.sourceAuth }),
      })
    : undefined
  const managedRepository = createManagedIdentityRepository({ root: environment.ORGMASTER_ROOT?.trim() || process.cwd(), devEnabled: false, database })
  const firebase = createFirebaseIdentityProvider(configResult.config.identityIssuer, configResult.config.identityAudience,localProviders?{credential:localProviders.firebaseCredential,appName:localProviders.firebaseAppName,userAdc:{projectId:configResult.config.identityAudience,sourceAuth:localProviders.sourceAuth}}:undefined)
  const managedLoginOwner = managedDirectory && directoryConfig.enabled
    ? createManagedLoginOwnerService({ repository: managedRepository, directory: managedDirectory, firebase, directoryCustomerId: directoryConfig.customerId })
    : undefined
  const ordinaryCallerVerifier = environment.ORGMASTER_PLATFORM_LOGIN_CALLER_EMAIL?.trim() && environment.ORGMASTER_PLATFORM_LOGIN_CALLER_SUBJECT?.trim()
    ? createGoogleManagedLoginCallerVerifier({ audience: configResult.config.publicBaseUrl.origin, expectedEmail: environment.ORGMASTER_PLATFORM_LOGIN_CALLER_EMAIL, expectedSubject: environment.ORGMASTER_PLATFORM_LOGIN_CALLER_SUBJECT })
    : undefined
  const localCallerVerifier=localAdministration?createGoogleManagedLoginCallerVerifier(localAdministrationPeer(localAdministration)):undefined
  const managedLoginCallerVerifier=localAdministration&&localCallerVerifier?{async verify(token:string){await localAdministration.verify();const caller=await localCallerVerifier.verify(token);await localAdministration.verify();return caller}}:ordinaryCallerVerifier
  const administrationDirectory=localProviders?createGoogleDirectoryReadOnlyPort({customerId:localProviders.directory.customerId,domain:localProviders.directory.domain,auth:createGoogleDirectoryAuthPort({delegatedSubject:localProviders.directory.delegatedSubject,serviceAccountEmail:localProviders.directory.serviceAccountEmail,sourceAuth:localProviders.sourceAuth})}):managedDirectory
  const administrationFirebase=localAdministration?{async verifyIdToken(token:string){await localAdministration.verify();return firebase.verifyIdToken(token)}}:firebase
  const managedIdentity = createManagedIdentityService({
    root: environment.ORGMASTER_ROOT?.trim() || process.cwd(),
    devEnabled: false,
    repository: managedRepository,
    directory: managedDirectory,
    managedDomain: directoryConfig.enabled ? directoryConfig.domain : undefined,
    directoryCustomerId: directoryConfig.enabled ? directoryConfig.customerId : undefined,
  })
  return {
    configResult,
    firebase,
    principals: createPrincipalAdmissionRepository(database),
    epochs: createAuthEpochRepository(database),
    sessions: createOrgmasterSessionRepository(database, {
      localSessionPolicy: environment.NODE_ENV === 'development' && environment.JENFU_LOCAL_HOST_MODE === 'integrated' && !environment.K_SERVICE && !environment.K_REVISION,
    }),
    readSessionEmail: async (employeeId) => {
      const model = await managedRepository.readEmployeeManagedIdentity(employeeId)
      return model?.employee.id === employeeId ? model.identity.primaryEmail?.trim() || null : null
    },
    managedIdentity,
    employeeNumberManagementEnabled: Boolean(managedIdentity),
    managedLoginOwner,
    managedLoginCallerVerifier,
    projedExternal: createProjedExternalService(database, localAdministration?.verify),
    projedUsers: createProjedUsersService(database, localAdministration?.verify, administrationDirectory, () => managedRepository.reserveDirectoryRead()),
    greaseTrapQualifications: createGreaseTrapQualificationService(database, localAdministration?.verify, firebase.readAccountEmails),
    users: createUsersService(database, localAdministration?.verify),
    projedExternalCallerVerifier: environment.ORGMASTER_PROJED_CALLER_EMAIL?.trim() && environment.ORGMASTER_PROJED_CALLER_SUBJECT?.trim()
      ? createGoogleManagedLoginCallerVerifier({ audience: configResult.config.publicBaseUrl.origin, expectedEmail: environment.ORGMASTER_PROJED_CALLER_EMAIL, expectedSubject: environment.ORGMASTER_PROJED_CALLER_SUBJECT }) : undefined,
    projedPrincipalOwner: createProjedPrincipalService({ firebase, repository: createProjedPrincipalRepository(database) }),
    administrationLifecycle,
    administrationLocalGuard:localAdministration?.verify,
    pdmRevocationClient: localAdministration ? createOrgmasterPdmRevocationClient({
      local: true,
      localRuntime:localAdministration,
      tokenProvider: audience => localAdministrationServiceToken(localAdministration, audience),
    }) : undefined,
    financialCatalogHandoffSource:localAdministration?'local_test':undefined,
    financialCatalogInitializationOwnerReader:localAdministration?createLocalFinancialCatalogInitializationOwnerReader(localAdministration):undefined,
    administrationEnrollment: administrationDirectory ? createAdministrationEnrollment({database:localAdministration?.database??database,firebase:administrationFirebase,directory:administrationDirectory,directoryCustomerId:localProviders?.directory.customerId??(directoryConfig.enabled?directoryConfig.customerId:''),dispatcher:administrationLifecycle}) : undefined,
    managedLoginEnabled: directoryConfig.enabled,
    ssoHandoffEnabled: environment.ORGMASTER_JENFU_SSO_HANDOFF_MODE === 'on' && Boolean(environment.ORGMASTER_JENFU_SSO_BROKER_ORIGIN?.trim()),
  }
}

export function createOrgmasterAuthMiddleware(runtimeFactory: RuntimeFactory = () => createOrgmasterAuthRuntime(), devEnabled = false, ssoDependencies: OrgmasterSsoHandoffDependencies = {}): Connect.NextHandleFunction {
  const runtime = runtimeFactory()
  devEnabled = !runtime.localSandbox?.enabledCandidate && isDevelopmentAuthEnabled(devEnabled, ssoDependencies.environment ?? process.env) && runtime.ssoHandoffEnabled !== true
  const bindRevalidator = (request: IncomingMessage, run: () => Promise<OrgmasterSession>) =>
    setTrustedRequestIdentityRevalidator(request, async () => {
      try { return await run() } catch (error) { throw asAuthError(error) }
    })
  const rateLimit = createRateLimiter()
  return (request, response, next) => {
    if (runtime.standalone) return runtime.standalone.middleware(request, response, next)
    const pathname = new URL(request.url ?? '/', 'http://orgmaster.local').pathname
    if (!pathname.startsWith('/api/')) return next()
    const id = correlationId(request)
    const handle = async () => {
      if (runtime.localSandbox?.enabledCandidate) {
        if (pathname === `${ORGMASTER_AUTH_API_PATH}/development/profiles` || pathname === `${ORGMASTER_AUTH_API_PATH}/development/session`) {
          sendJson(response, 404, { code: 'auth_request_invalid', correlationId: id }, id)
          return
        }
        if ((pathname === `${ORGMASTER_AUTH_API_PATH}/local-sandbox/start` || pathname === `${ORGMASTER_AUTH_API_PATH}/jenfu-sso/start`) && request.method === 'GET') {
          rateLimit(request)
          const result = await runtime.localSandbox.start(request)
          response.statusCode = 302
          response.setHeader('Location', result.location)
          response.setHeader('Cache-Control', 'no-store')
          response.setHeader('X-Correlation-Id', id)
          response.setHeader('Set-Cookie', result.cookie)
          response.end()
          return
        }
        if ((pathname === `${ORGMASTER_AUTH_API_PATH}/local-sandbox/callback` || pathname === `${ORGMASTER_AUTH_API_PATH}/jenfu-sso/callback`) && request.method === 'GET') {
          rateLimit(request)
          const result = await runtime.localSandbox.callback(request)
          response.statusCode = 302
          response.setHeader('Location', result.location)
          response.setHeader('Cache-Control', 'no-store')
          response.setHeader('Referrer-Policy', 'no-referrer')
          response.setHeader('X-Correlation-Id', id)
          response.setHeader('Set-Cookie', [result.clearTransactionCookie, result.cookie])
          response.end()
          return
        }
        if (pathname === `${ORGMASTER_AUTH_API_PATH}/mode` && request.method === 'GET') {
          sendJson(response, 200, await runtime.localSandbox.mode(id), id)
          return
        }
        if (pathname === `${ORGMASTER_AUTH_API_PATH}/logout` && request.method === 'POST') {
          const body = await readJsonBody(request)
          if (Object.keys(body).length !== 0) throw new OrgmasterAuthError(400, 'auth_request_invalid')
          const result = await runtime.localSandbox.logout(request)
          sendJson(response, 200, { status: 'completed', correlationId: id }, id, result.cookies)
          return
        }
        if (pathname === `${ORGMASTER_AUTH_API_PATH}/firebase/session` && request.method === 'POST') {
          sendJson(response, 410, { code: 'auth_route_retired', correlationId: id }, id)
          return
        }
        if (pathname.startsWith(ORGMASTER_AUTH_API_PATH) && (pathname !== `${ORGMASTER_AUTH_API_PATH}/me` || request.method !== 'GET')) {
          sendJson(response, 404, { code: 'auth_request_invalid', correlationId: id }, id)
          return
        }
        const authenticated = await runtime.localSandbox.verify(request, id)
        setVerifiedRequestIdentity(request, authenticated.session)
        bindRevalidator(request, async () => {
          const fresh = await runtime.localSandbox!.verify(request, id)
          if (fresh.persistenceTargetUrl !== authenticated.persistenceTargetUrl) throw new OrgmasterAuthError(401, 'auth_session_invalid')
          return fresh.session
        })
        if (pathname === `${ORGMASTER_AUTH_API_PATH}/me`) {
          sendJson(response, 200, publicSession(authenticated.session, id), id)
          return
        }
        const verified = readVerifiedRequestIdentity(request)
        if (!verified) throw new OrgmasterAuthError(401, 'auth_session_invalid')
        withOrgmasterLocalSandboxPersistenceTarget(authenticated.persistenceTargetUrl, () =>
          withPersistenceActor({principalId:verified.principalId,employeeId:verified.employeeId,issuer:verified.identityIssuer,subject:verified.identitySubject,bootstrap:false,sessionId:verified.id,principalAuthEpoch:verified.principalAuthEpoch,authenticatedAt:verified.authenticatedAt,assuranceLevel:verified.assuranceLevel}, next))
        return
      }
      if (pathname === `${ORGMASTER_AUTH_API_PATH}/development/profiles` && request.method === 'GET') {
        if (!devEnabled || !isLoopback(request)) {
          sendJson(response, 404, { code: 'auth_request_invalid', correlationId: id }, id)
          return
        }
        const current = developmentSession(request, devEnabled)
        sendJson(response, 200, {
          authMode: 'local_development',
          employeeNumberManagementEnabled: runtime.employeeNumberManagementEnabled === true && Boolean(runtime.managedIdentity),
          profiles: publicDevelopmentProfiles(),
          session: current ? publicSession(current.session, id, current.profile ?? undefined) : null,
          correlationId: id,
        }, id)
        return
      }
      if (pathname === `${ORGMASTER_AUTH_API_PATH}/development/session` && request.method === 'POST') {
        if (!devEnabled || !isLoopback(request)) {
          sendJson(response, 404, { code: 'auth_request_invalid', correlationId: id }, id)
          return
        }
        requireDevelopmentOrigin(request)
        rateLimit(request)
        const body = await readJsonBody(request)
        const profile = developmentProfileById(body.profileId)
        if (!profile) throw new OrgmasterAuthError(400, 'auth_request_invalid')
        const session = developmentSessionForProfile(profile)
        setVerifiedRequestIdentity(request, session)
        sendJson(response, 200, publicSession(session, id, profile), id, developmentProfileCookie(profile.id))
        return
      }
      if (pathname === `${ORGMASTER_AUTH_API_PATH}/jenfu-sso/start` || pathname === `${ORGMASTER_AUTH_API_PATH}/jenfu-sso/callback`) {
        await handleOrgmasterSsoRequest(request, response, runtime, id, ssoDependencies)
        return
      }
      if (pathname === `${ORGMASTER_AUTH_API_PATH}/mode` && request.method === 'GET') {
        if (!runtime.configResult.configured) throw new OrgmasterAuthError(503, 'auth_server_not_configured')
        sendJson(response, 200, { authMode: 'jenfu_firebase_bff', firebase: runtime.configResult.config.firebasePublicConfig, managedLoginEnabled: runtime.managedLoginEnabled === true, employeeNumberManagementEnabled: runtime.employeeNumberManagementEnabled === true && Boolean(runtime.managedIdentity), ssoHandoffEnabled: runtime.ssoHandoffEnabled === true, localHostIntegrated: process.env.JENFU_LOCAL_HOST_MODE === 'integrated', correlationId: id }, id)
        return
      }
      if (pathname === `${ORGMASTER_AUTH_API_PATH}/managed/alias` && request.method === 'POST') {
        sendJson(response, 404, { code: 'auth_request_invalid', correlationId: id }, id)
        return
      }
      if (pathname === `${ORGMASTER_AUTH_API_PATH}/firebase/session` && request.method === 'POST') {
        sendJson(response, 410, { code: 'auth_route_retired', correlationId: id }, id)
        return
      }
      if (pathname === `${ORGMASTER_AUTH_API_PATH}/logout` && request.method === 'POST') {
        if (devEnabled && isLoopback(request)) {
          requireDevelopmentOrigin(request)
          await readJsonBody(request)
          sendJson(response, 200, { status: 'completed', correlationId: id }, id, [clearDevelopmentProfileCookie(), clearSessionCookie(false)])
          return
        }
        const { config, sessions } = dependencies(runtime)
        requireOrigin(request, config)
        await readJsonBody(request)
        const token = readSessionToken(request.headers.cookie,config.publicBaseUrl)
        if (token) {
          try { await sessions.revokeByHash(hashSessionToken(config.sessionHashPepper, token), 'local_logout') }
          catch { throw new OrgmasterAuthError(503, 'auth_server_not_configured') }
        }
        sendJson(response, 200, { status: 'completed', correlationId: id }, id, clearSessionCookie(config.secureCookie,config.publicBaseUrl))
        return
      }
      if (pathname.startsWith(ORGMASTER_AUTH_API_PATH)) {
        if (pathname !== `${ORGMASTER_AUTH_API_PATH}/me` || request.method !== 'GET') {
          sendJson(response, 404, { code: 'auth_request_invalid', correlationId: id }, id)
          return
        }
        const development = developmentSession(request, devEnabled)
        if (!development && devEnabled && isLoopback(request) && !runtime.configResult.configured) throw new OrgmasterAuthError(401, 'auth_session_invalid', true)
        const session = development?.session ?? await verifySession(request, runtime, id)
        if (development) setVerifiedRequestIdentity(request, session)
        if (request.headers['x-jenfu-agent-status'] === 'v1' && !development) {
          const {agentStatus} = await import('./agentStatus')
          sendJson(response, 200, await agentStatus(session.principalId,session.employeeId), id)
          return
        }
        const payload = publicSession(session, id, development?.profile ?? undefined)
        // Display-only own email; optional directory metadata never decides session authority.
        const email = !development && session.identityIssuer !== 'urn:jenfu:local-principal-sandbox' && runtime.readSessionEmail
          ? await runtime.readSessionEmail(session.employeeId).catch(() => null)
          : null
        const persistentCookie = session.localPersistent && session.localPolicyVersion === 'jenfu.local-session-policy.v1'
          ? sessionCookie(readSessionToken(request.headers.cookie)!, runtime.configResult.configured && runtime.configResult.config.secureCookie, LOCAL_PERSISTENT_COOKIE_MAX_AGE_SECONDS)
          : undefined
        sendJson(response, 200, { ...payload, user: { ...payload.user, email } }, id, persistentCookie ? [persistentCookie] : undefined)
        return
      }
      const development = developmentSession(request, devEnabled)
      if (development) setVerifiedRequestIdentity(request, development.session)
      else {
        if (devEnabled && isLoopback(request) && !runtime.configResult.configured) throw new OrgmasterAuthError(401, 'auth_session_invalid', true)
        const session = await verifySession(request, runtime, id)
        if (session.localPersistent && session.localPolicyVersion === 'jenfu.local-session-policy.v1') {
          const token = readSessionToken(request.headers.cookie)
          if (token) response.setHeader('Set-Cookie', sessionCookie(token, runtime.configResult.configured && runtime.configResult.config.secureCookie, LOCAL_PERSISTENT_COOKIE_MAX_AGE_SECONDS))
        }
      }
      if (development) {
        const original = { ...development.session }
        bindRevalidator(request, async () => {
          const fresh = developmentSession(request, devEnabled)
          if (!fresh) throw new OrgmasterAuthError(401, 'auth_session_invalid')
          // This adapter has a stateless synthetic profile, not a native DB session.
          // Preserve the original synthetic lifetime instead of minting a new one.
          return { ...fresh.session, issuedAt: original.issuedAt, authenticatedAt: original.authenticatedAt, expiresAt: original.expiresAt }
        })
      } else bindRevalidator(request, () => verifySession(request, runtime, id))
      const verified = readVerifiedRequestIdentity(request)
      if (!verified) throw new OrgmasterAuthError(401, 'auth_session_invalid', true)
      withPersistenceActor({ principalId:verified.principalId,employeeId:verified.employeeId,issuer:verified.identityIssuer,subject:verified.identitySubject,bootstrap:false,sessionId:verified.id,principalAuthEpoch:verified.principalAuthEpoch,authenticatedAt:verified.authenticatedAt,assuranceLevel:verified.assuranceLevel },
      () => runtime.pdmRevocationClient ? withOrgmasterPdmRevocationClient(runtime.pdmRevocationClient, next) : next())
    }
    void handle().catch((unknownError) => {
      if (response.writableEnded) return
      const error = asAuthError(unknownError)
      const secure = runtime.configResult.configured ? runtime.configResult.config.secureCookie : true
      const cookie = error.clearCookie
        ? runtime.localSandbox?.enabledCandidate
          ? runtime.localSandbox.clearSessionCookie().catch(() => undefined)
          : Promise.resolve(clearSessionCookie(secure,runtime.configResult.configured?runtime.configResult.config.publicBaseUrl:undefined))
        : Promise.resolve(undefined)
      void cookie.then((value) => sendJson(response, error.status, { code: error.code, correlationId: id }, id, value))
    })
  }
}

export function orgmasterAuthApiPlugin(runtimeFactory:RuntimeFactory=()=>createOrgmasterAuthRuntime()): Plugin {
  return {
    name: 'orgmaster-auth-api',
    configureServer(server: ViteDevServer) {
      const runtime = runtimeFactory()
      server.middlewares.use(createAdministrationEnrollmentMiddleware(runtime.administrationEnrollment,runtime.managedLoginCallerVerifier))
      server.middlewares.use(createAdministrationLifecycleMiddleware(runtime.administrationLifecycle,runtime.managedLoginCallerVerifier))
      server.middlewares.use(createOrgmasterAuthMiddleware(() => runtime, server.config.command === 'serve' && server.config.mode === 'development'))
      server.httpServer?.once('close', () => { runtime.administrationLifecycle?.close();void runtime.localSandbox?.close();void runtime.standalone?.close() })
    },
    configurePreviewServer(server: PreviewServer) {
      const runtime = runtimeFactory()
      server.middlewares.use(createAdministrationEnrollmentMiddleware(runtime.administrationEnrollment,runtime.managedLoginCallerVerifier))
      server.middlewares.use(createAdministrationLifecycleMiddleware(runtime.administrationLifecycle,runtime.managedLoginCallerVerifier))
      server.middlewares.use(createOrgmasterAuthMiddleware(() => runtime, false))
      server.httpServer?.once('close', () => { runtime.administrationLifecycle?.close();void runtime.localSandbox?.close() })
    },
  }
}
import { createStandaloneAuth } from './orgmasterStandaloneAuth'
