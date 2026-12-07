import { createProjedExternalMiddleware } from './orgmasterProjedExternalApi'
import { createUsersMiddleware } from './orgmasterUsersApi'
import { readFile, stat } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { extname, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Connect } from 'vite'
import { createOrgmasterApiMiddleware } from './orgmasterApi'
import { createOrgmasterAuthMiddleware, createOrgmasterAuthRuntime, type OrgmasterAuthRuntime } from './orgmasterAuthApi'
import { closeOrgmasterDatabase } from './orgmasterDatabase'
import { createOrgmasterGovernanceMiddleware } from './orgmasterGovernanceApi'
import { createOrgmasterManagementMethodMiddleware } from './managementMethodApi'
import { createOrgmasterMigrationGateMiddleware } from './orgmasterMigrationGate'
import { createOrgmasterAccountEnrollmentRuntime, type AccountEnrollmentHttpRuntimeV1 } from './orgmasterAccountEnrollmentApi'
import { createOrgmasterManagedIdentityMiddleware } from './orgmasterManagedIdentityApi'
import { createManagedIdentityService, type ManagedIdentityServiceV1 } from './orgmasterManagedIdentityService'
import { createLocalDeterministicDirectoryPort, type LocalDirectoryFixture } from './orgmasterManagedDirectoryPort'
import { createWorkbenchPreferenceMiddleware } from './workbenchPreferenceApi'
import { createOrgmasterManagedLoginMiddleware } from './orgmasterManagedLoginApi'
import { createOrgmasterProjedPrincipalMiddleware } from './orgmasterProjedPrincipalApi'
import {createAdministrationEnrollmentMiddleware} from './orgmasterAdministrationEnrollmentApi'
import {createAdministrationLifecycleMiddleware} from './orgmasterAdministrationLifecycleApi'
import { createOrgmasterManagedIdentityLifecycleMiddleware, createOrgmasterManagedIdentityLifecycleRuntime, type ManagedIdentityLifecycleRuntime } from './orgmasterManagedIdentityLifecycleApi'

type Middleware = Connect.NextHandleFunction

export type OrgmasterServerOptions = {
  root?: string
  authRuntime?: OrgmasterAuthRuntime
  devIdentityEnabled?: boolean
  accountEnrollmentEnabled?: boolean
  accountEnrollmentRuntime?: AccountEnrollmentHttpRuntimeV1
  managedIdentityService?: ManagedIdentityServiceV1
  managedIdentityDomain?: string
  managedIdentityDirectoryFixture?: LocalDirectoryFixture
  managedIdentityLifecycleRuntime?: ManagedIdentityLifecycleRuntime
}

const contentTypes: Record<string, string> = {
  '.css': 'text/css; charset=utf-8', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webp': 'image/webp',
}

function runMiddlewares(middlewares: Middleware[], request: IncomingMessage, response: ServerResponse, done: () => void) {
  let index = 0
  const next: Connect.NextFunction = (error?: unknown) => {
    if (error) {
      if (!response.writableEnded) {
        response.statusCode = 500
        response.setHeader('Content-Type', 'application/json; charset=utf-8')
        response.end(JSON.stringify({ error: 'INTERNAL_SERVER_ERROR' }))
      }
      return
    }
    const middleware = middlewares[index++]
    if (!middleware) return done()
    middleware(request, response, next)
  }
  next()
}

async function sendStatic(root: string, request: IncomingMessage, response: ServerResponse) {
  let pathname: string
  try { pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://orgmaster.local').pathname) }
  catch {
    response.statusCode = 400
    response.setHeader('Content-Type', 'text/plain; charset=utf-8')
    response.end('Invalid request path.')
    return
  }
  if (pathname.startsWith('/api/')) {
    response.statusCode = 404
    response.setHeader('Content-Type', 'application/json; charset=utf-8')
    response.end(JSON.stringify({ error: 'API_ROUTE_NOT_FOUND' }))
    return
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.statusCode = 405
    response.setHeader('Allow', 'GET, HEAD')
    response.end()
    return
  }
  const dist = resolve(root, 'dist')
  const candidate = resolve(dist, `.${pathname}`)
  const safeCandidate = candidate === dist || candidate.startsWith(`${dist}${sep}`) ? candidate : resolve(dist, 'index.html')
  let file = safeCandidate
  try {
    const metadata = await stat(file)
    if (!metadata.isFile()) file = resolve(dist, 'index.html')
  } catch {
    file = resolve(dist, 'index.html')
  }
  try {
    const body = await readFile(file)
    response.statusCode = 200
    response.setHeader('Content-Type', contentTypes[extname(file)] ?? 'application/octet-stream')
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.end(request.method === 'HEAD' ? undefined : body)
  } catch {
    response.statusCode = 503
    response.setHeader('Content-Type', 'text/plain; charset=utf-8')
    response.end('OrgMaster client build is unavailable.')
  }
}

export function createOrgmasterServer(options: OrgmasterServerOptions = {}) {
  const root = options.root ?? process.cwd()
  const runtime = options.authRuntime ?? createOrgmasterAuthRuntime()
  const devIdentityEnabled = options.devIdentityEnabled ?? false
  const accountEnrollmentEnabled = options.accountEnrollmentEnabled ?? false
  const managedIdentityService = options.managedIdentityService ?? (devIdentityEnabled && options.managedIdentityDomain
    ? createManagedIdentityService({ root, devEnabled: true, managedDomain: options.managedIdentityDomain, directoryCustomerId: options.managedIdentityDirectoryFixture?.customerId, directory: createLocalDeterministicDirectoryPort({ ...options.managedIdentityDirectoryFixture, domain: options.managedIdentityDomain }) })
    : runtime.managedIdentity)
  const employeeNumberManagementEnabled = runtime.employeeNumberManagementEnabled === true && Boolean(managedIdentityService)
  const accountRuntime = accountEnrollmentEnabled ? (options.accountEnrollmentRuntime ?? createOrgmasterAccountEnrollmentRuntime({ root, devEnabled: devIdentityEnabled })) : null
  const middlewares: Middleware[] = [
    createOrgmasterMigrationGateMiddleware(root),
    createOrgmasterManagedIdentityLifecycleMiddleware(options.managedIdentityLifecycleRuntime ?? createOrgmasterManagedIdentityLifecycleRuntime()),
    createAdministrationEnrollmentMiddleware(runtime.administrationEnrollment,runtime.managedLoginCallerVerifier),
    createAdministrationLifecycleMiddleware(runtime.administrationLifecycle,runtime.managedLoginCallerVerifier),
    createOrgmasterManagedLoginMiddleware(runtime.managedLoginOwner, runtime.managedLoginCallerVerifier),
    createOrgmasterProjedPrincipalMiddleware(runtime.projedPrincipalOwner, runtime.managedLoginCallerVerifier),
    createProjedExternalMiddleware(runtime.projedExternal, runtime.projedExternalCallerVerifier, 'internal'),
    createOrgmasterAuthMiddleware(() => runtime, devIdentityEnabled),
    createProjedExternalMiddleware(runtime.projedExternal, runtime.projedExternalCallerVerifier),
    createProjedExternalMiddleware(runtime.projedUsers, undefined, 'users'),
    createProjedExternalMiddleware(runtime.greaseTrapQualifications, undefined, 'grease-trap'),
    createUsersMiddleware(runtime.users),
    ...(employeeNumberManagementEnabled ? [createOrgmasterManagedIdentityMiddleware(root, devIdentityEnabled, managedIdentityService)] : []),
    createWorkbenchPreferenceMiddleware(root),
    ...(accountRuntime ? [accountRuntime.middleware] : []),
    createOrgmasterApiMiddleware(root),
    createOrgmasterGovernanceMiddleware(root, devIdentityEnabled, accountEnrollmentEnabled,runtime.financialCatalogInitializationOwnerReader?{initializationOwnerReader:runtime.financialCatalogInitializationOwnerReader,handoffSource:runtime.financialCatalogHandoffSource??'formal'}:{},{lifecycle:runtime.administrationLifecycle,verifyRuntime:runtime.administrationLocalGuard}),
    createOrgmasterManagementMethodMiddleware(root, devIdentityEnabled),
  ]
  const server=createServer((request, response) => runMiddlewares(middlewares, request, response, () => { void sendStatic(root, request, response) }))
  server.once('close',()=>runtime.administrationLifecycle?.close())
  return server
}

export async function startOrgmasterServer(environment: NodeJS.ProcessEnv = process.env) {
  const runtime = createOrgmasterAuthRuntime(environment)
  if (!runtime.configResult.configured) {
    const detail = runtime.configResult.missing.length ? ` Missing: ${runtime.configResult.missing.join(', ')}` : ''
    throw new Error(`OrgMaster auth preflight failed: ${runtime.configResult.reason}${detail}`)
  }
  const port = Number(environment.PORT ?? 8080)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be an integer from 1 to 65535.')
  const host = environment.ORGMASTER_HOST?.trim() || '0.0.0.0'
  const readinessStartedAt = Date.now()
  try {
    await runtime.startupReadiness?.()
  } catch {
    await runtime.administrationLifecycle?.close()
    await closeOrgmasterDatabase()
    throw new Error('OrgMaster database startup readiness failed.')
  }
  process.stdout.write(`OrgMaster database startup readiness passed in ${Date.now() - readinessStartedAt} ms.\n`)
  const server = createOrgmasterServer({ authRuntime: runtime })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, resolve)
  })
  process.stdout.write(`OrgMaster listening on ${host}:${port}\n`)
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void startOrgmasterServer().catch(() => {
    process.stderr.write('OrgMaster startup failed.\n')
    process.exitCode = 1
  })
}
