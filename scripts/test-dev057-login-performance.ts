import assert from 'node:assert/strict'
import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash, randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { appendFile, access, mkdir, readFile, statfs, writeFile } from 'node:fs/promises'
import { resolve, dirname, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import net from 'node:net'
import { journeyPlan, summarizeJourneys } from './lib/dev057-journey-plan.mts'

type Options = { matrix: boolean; soakMinutes: number; phase: string; sourceRoot: string; sourceRef: string | null; frontendRoot: string; platformRoot: string;
  binding: string; output: string; rounds: number; entry: 'direct' | 'platform'; tabs: boolean; sequence: string[]; warmup: number; runHttp: boolean; check: boolean; label: string; compare: string | null }
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')
const cleanError = (error: any) => ({ name: String(error?.name ?? 'Error'), code: /^[A-Z0-9_]+$/.test(String(error?.code)) ? error.code : undefined,
  message: String(error?.message ?? error).split('\n')[0].replace(/https?:\/\/\S+/g, '<url>') })
const sourceImport = (options: Options, file: string) => import(pathToFileURL(resolve(options.sourceRoot, file)).href)

function optionsFromArgs(): Options {
  const values: Record<string, string> = {}, flags = new Set<string>()
  const valued = new Set(['--soak-minutes', '--entry', '--phase', '--source-root', '--source-ref', '--frontend-root', '--platform-root', '--binding', '--output', '--rounds', '--sequence', '--warmup-me-count', '--label', '--compare'])
  for (let index = 2; index < process.argv.length; index++) {
    const name = process.argv[index]
    if (['--matrix', '--tabs', '--check', '--run-http', '--help'].includes(name)) { flags.add(name); continue }
    assert.ok(valued.has(name) && process.argv[index + 1] && !process.argv[index + 1].startsWith('--'), 'Invalid option: ' + name)
    values[name] = process.argv[++index]
  }
  if (flags.has('--help')) {
    console.log('node scripts/test-dev057-login-performance.ts --phase before|after --source-root PATH --source-ref REF --binding PATH --rounds 1 --sequence cold,warm --check|--run-http [--label UNIQUE] [--compare BEFORE_RESULT_JSON]')
    process.exit(0)
  }
  const entry = values['--entry'] ?? 'direct'
  assert.ok(entry === 'direct' || entry === 'platform')
  const result: Options = {
    entry, matrix: flags.has('--matrix'), tabs: flags.has('--tabs'), soakMinutes: Number(values['--soak-minutes'] ?? 0),
    phase: values['--phase'] ?? '', sourceRoot: resolve(values['--source-root'] ?? root), sourceRef: values['--source-ref'] ?? null,
    frontendRoot: resolve(values['--frontend-root'] ?? root),
    platformRoot: resolve(values['--platform-root'] ?? process.env.DEV057_LOGIN_PLATFORM_ROOT ?? resolve(root, '../Jenfu-Platform')),
    binding: resolve(values['--binding'] ?? 'output/dev057-login-performance/restored-fixture/binding.json'),
    output: resolve(values['--output'] ?? 'output/dev057-login-performance/benchmark'), rounds: Number(values['--rounds'] ?? 1),
    sequence: (values['--sequence'] ?? 'cold,warm').split(','), warmup: Number(values['--warmup-me-count'] ?? 8),
    runHttp: flags.has('--run-http'), check: flags.has('--check'), label: values['--label'] ?? '',
    compare: values['--compare'] ? resolve(values['--compare']) : null,
  }
  assert.ok(['before', 'after'].includes(result.phase)); assert.ok(result.runHttp !== result.check, 'Choose exactly --check or --run-http')
  assert.ok(Number.isInteger(result.soakMinutes) && result.soakMinutes >= 0 && result.soakMinutes <= 4320)
  if (result.matrix) assert.ok(result.runHttp && result.phase === 'after' && result.tabs && !result.soakMinutes
    && !result.compare && result.rounds === 1 && ['journey-check', 'journeys'].includes(result.label))
  if (result.soakMinutes) assert.ok(result.rounds === 1 && result.tabs && result.phase === 'after' && result.sequence.join(',') === 'cold')
  assert.match(result.label, /^[a-zA-Z0-9_-]{0,80}$/)
  assert.ok(Number.isInteger(result.rounds) && result.rounds >= 1 && result.rounds <= 30)
  assert.ok(['cold', 'cold,warm'].includes(result.sequence.join(',')))
  assert.ok(Number.isInteger(result.warmup) && result.warmup >= 0 && result.warmup <= 8)
  assert.match(result.label, /^[a-zA-Z0-9_-]{0,40}$/)
  assert.ok(result.output.startsWith(root + sep), 'Output must remain in this workspace')
  return result
}

async function inspect(options: Options) {
  const bytes = await readFile(options.binding), binding = JSON.parse(bytes.toString())
  assert.equal(binding.status, 'READY'); assert.equal(binding.targetClass, 'task-owned-local')
  assert.equal(binding.database.host, '127.0.0.1'); assert.notEqual(binding.database.port, 65080, 'Stopped predecessor is forbidden')
  assert.ok(Number.isInteger(binding.database.port) && binding.database.port >= 1024)
  assert.match(binding.database.databaseName, /^dev014_[a-f0-9]{20}$/)
  for (const key of ['principalId', 'employeeId', 'identityIssuer', 'identitySubject']) assert.ok(binding[key])
  const files = [...options.matrix ? ['server/orgmasterGovernanceStore.ts', 'server/orgmasterGovernanceApi.ts',
    'server/orgmasterApi.ts', 'server/orgmasterPersistenceRepository.ts', 'db/migrations/117_dev057_current_governance_read.sql',
    'db/migrations/118_dev057_directory_batch_assembly.sql', 'db/migrations/119_dev057_identity_scoped_mappings.sql',
    'db/migrations/120_dev057_directory_relationship_reuse.sql', 'db/migrations/121_dev057_login_publication_inputs.sql',
    'src/components/GovernanceUsers.tsx', 'src/components/GovernanceUsers.css',
    'server/orgmasterUserEmployeeRelationships.ts',
    'src/components/GovernanceCenter.tsx', 'src/governance/apiClient.ts'] : [], 'server/orgmasterServer.ts', 'server/orgmasterSsoHandoff.ts', 'db/migrations/115_dev057_current_governance_inputs.sql', 'server/orgmasterAuthApi.ts', 'server/orgmasterPrincipalAdmissionRepository.ts',
    'server/orgmasterManagedIdentityRepository.ts', 'server/orgmasterSessionRepository.ts', 'server/orgmasterUsers.ts']
  const products: Record<string, string> = {}
  for (const file of files.filter(file => options.phase === 'after' || !file.startsWith('db/'))) products[file] = hash(await readFile(resolve(options.sourceRoot, file)))
  const frontend = await readFile(resolve(options.frontendRoot, 'dist/index.html'))
  const assets: Record<string, string> = {}
  for (const match of frontend.toString().matchAll(/(?:src|href)="(\/assets\/[^"?]+)"/g)) assets[match[1]] = hash(await readFile(resolve(options.frontendRoot, 'dist', '.' + match[1])))
  await access(resolve(options.platformRoot, 'src/lib/auth/dev015-target-login-broker.ts'))
  return { binding, provenance: { scope: 'RESTORED_OWNED_SYNTHETIC_DATABASE_ONLY', sourceRoot: options.sourceRoot,
    sourceRefDeclared: options.sourceRef, products, bindingSha256: hash(bytes), database: binding.database,
    backup: { dumpSha256: binding.backup?.dumpSha256, globalsSha256: binding.backup?.globalsSha256 },
    frontend: { root: options.frontendRoot, indexSha256: hash(frontend), assets },
    brokerSourceSha256: hash(await readFile(resolve(options.platformRoot, 'src/lib/auth/dev015-target-login-broker.ts'))),
    scriptSha256: hash(await readFile(fileURLToPath(import.meta.url))) } }
}

async function closedPort(port: number) {
  return new Promise<boolean>(resolveResult => {
    const socket = net.connect({ host: '127.0.0.1', port })
    socket.once('connect', () => { socket.destroy(); resolveResult(false) })
    socket.once('error', () => { socket.destroy(); resolveResult(true) })
    socket.setTimeout(1000, () => { socket.destroy(); resolveResult(false) })
  })
}

async function benchmark(options: Options) {
  assert.ok(options.runHttp && !options.check)
  const { binding, provenance } = await inspect(options)
  const check = options.label === 'journey-check'
  const plan = options.matrix ? journeyPlan(check) : null
  if (plan) {
    assert.equal(binding.mode, options.label)
    assert.equal(binding.sourceRevision, options.sourceRef)
    assert.deepEqual(binding.groups.map((g: any) => g.group), ['base', 'history', 'users'])
    assert.equal(binding.groups[0].database, binding.database.databaseName)
    assert.equal(new Set(binding.groups.map((g: any) => g.database)).size, 3)
    for (const group of binding.groups) {
      assert.match(group.database, /^dev014_[a-f0-9]{20}$/)
      assert.deepEqual(group.hashes, binding.groups[0].hashes)
    }
  }
  const rounds = plan?.length ?? options.rounds
  const expectedRows = new Map<string, string>()
  const seenSessions = new Set<string>()
  const comparison = options.compare ? JSON.parse(await readFile(options.compare, 'utf8')) : null
  if (comparison) {
    assert.equal(comparison.status, 'PASS', 'Comparison must be a completed successful baseline')
    assert.equal(options.entry, comparison.entry ?? 'direct')
    assert.equal(options.tabs, comparison.tabs ?? false)
    assert.deepEqual(provenance.backup, comparison.backup, 'Before/after restored dataset must have the same backup hashes')
    assert.deepEqual(provenance.database, comparison.database, 'Before/after must use the same owned database')
  }
  assert.ok(!process.env.K_SERVICE && !process.env.K_REVISION, 'Local owner only')
  const phaseDir = resolve(options.output, options.phase + (options.label ? '-' + options.label : ''))
  await mkdir(options.output, { recursive: true }); await mkdir(phaseDir) // Never overwrite a prior run.
  const save = (name: string, value: any) => writeFile(resolve(phaseDir, name), JSON.stringify(value, null, 2), { flag: 'wx' })
  const { default: pg } = await import('pg')
  const { chromium } = await import('playwright')
  let imported: any[], brokerModule: any
  try {
  imported = await Promise.all([
    'orgmasterServer', 'orgmasterAuthApi', 'orgmasterDatabase', 'orgmasterPrincipalAdmissionRepository', 'orgmasterAuthEpochRepository',
    'orgmasterSessionRepository', 'orgmasterUsers', 'orgmasterProjedUsers', 'orgmasterGreaseTrap', 'orgmasterManagedIdentityRepository', 'orgmasterManagedIdentityService',
  ].map(name => sourceImport(options, 'server/' + name + '.ts')))
  brokerModule = await import(pathToFileURL(resolve(options.platformRoot, 'src/lib/auth/dev015-target-login-broker.ts')).href)
  } catch (error: any) { await save('result.json', { ...provenance, status: 'FAILED', stage: 'module-loading', firstFailure: cleanError(error), httpStarted: false }); throw error }
  const [serverModule, authModule, dbModule, principalModule, epochModule, sessionModule, usersModule, projedModule,
    greaseModule, managedModule, managedServiceModule] = imported
  const { serveTargetLoginBroker } = brokerModule
  const sessionCookie = plan ? (await sourceImport(options, 'server/orgmasterAuthConfig.ts')).ORGMASTER_SESSION_COOKIE : ''
  if (plan) assert.ok(typeof sessionCookie === 'string' && sessionCookie.length)
  const exchanges: any[] = []
  const states: any[] = [], sql: any[] = [], http: any[] = [], email: any[] = [], backendEvents: any[] = []
  const pathContext = new AsyncLocalStorage<string>()
  let stage = 'setup', firstFailure: any = null, browser: any
  const report: any = { ...provenance, entry: options.entry, tabs: options.tabs, phase: options.phase, phaseDir, processId: process.pid,
    sequence: options.sequence, rounds: options.rounds, warmupMeCount: options.warmup,
    runtimeRoot: options.frontendRoot, transport: 'HTTP loopback; native SSO/PKCE/state/session; test-only service identity token',
    coldDefinition: 'New runtime pool and broker backend, not a PostgreSQL shared-buffer/cache reset',
    warmDefinition: 'Same pool/context; explicit point /me warmups outside journey timing; repeat native SSO', states, sql, http, email, backendEvents }
  if (plan) {
    report.entry = 'direct+platform'; report.sequence = plan; report.rounds = rounds; report.warmupMeCount = 0
    report.warmDefinition = 'Two full SSO warmups (one per entry) per block. Same Portal session and runtime, remove only OrgMaster cookie before each SSO.'
    report.clock = 'Browser navigation to confirmed search and through AI-PDM filter. SQL work spans both pages. Overlapping intervals must not be added to browser time.'
    report.exchanges = exchanges
    await save('plan.json', plan)
  }
  await save('source.json', provenance)
  try {
    browser = await chromium.launch({ channel: 'msedge', headless: true })
    for (let round = 1; round <= rounds; round++) {
      const visits = plan?.[round - 1] ?? options.sequence.map(temperature => ({
        temperature, entry: options.entry, group: 'base', warmup: false,
      }))
      const group = binding.groups?.find((g: any) => g.group === visits[0].group)
      if (plan) assert.ok(group)
      const roundDir = resolve(phaseDir, 'round-' + round); await mkdir(roundDir)
      let server: any, platform: any, admin: any, brokerPromise: Promise<void> | undefined, brokerBinding: any, pool: any
      let origin = '', context: any, roundError: any, brokerError: any
      const cleanup: any = { round, pgStopped: false, browserContextClosed: false }
      try {
        stage = 'r' + round + '-setup'
        const target = { host: binding.database.host, port: binding.database.port, database: plan ? group.database : binding.database.databaseName }
        admin = new pg.Client({ ...target, user: 'postgres', application_name: 'dev057-login-performance-target-check', statement_timeout: 30000, lock_timeout: 5000 })
        await admin.connect()
        const actual = (await admin.query('SELECT current_database() database,inet_server_port() port')).rows[0]
        assert.equal(actual.database, target.database); assert.equal(actual.port, target.port)
        if (plan) {
          const dir = (await admin.query("SELECT current_setting('data_directory') AS dir")).rows[0].dir
          assert.equal(resolve(dir), resolve(binding.taskRoot, 'cluster')); assert.equal(resolve(dir), resolve(binding.dataRoot))
          cleanup.group = group.group; cleanup.database = target.database
        }
        await admin.end(); admin = undefined // Target verification must not consume a runtime connection slot.
        const url = new URL('postgresql://127.0.0.1:' + target.port + '/' + target.database)
        url.username = 'orgmaster-prod-runtime@jenfu-platform-prod.iam'
        process.env.NODE_ENV = 'test'; process.env.ORGMASTER_PERSISTENCE_MODE = 'cloud-sql'; process.env.ORGMASTER_POSTGRES_URL = url.toString()
        process.env.ORGMASTER_ROOT = options.frontendRoot
        await dbModule.closeOrgmasterDatabase()
        pool = dbModule.createOrgmasterDatabase(url.toString())
        const runtimeConfig = dbModule.resolveOrgmasterDatabaseConfig(process.env)
        assert.equal(runtimeConfig.statementTimeoutMillis, 30000, 'SQL deadline must remain 30 seconds')
        pool.on('connect', (client: any) => backendEvents.push({ stage, kind: 'new-runtime-backend', pid: client.processID, at: performance.now() }))
        // Pool.query delegates via callbacks. Instrument promise-based client
        // queries separately so the callback transaction is visible exactly once.
        const observe = (query: any) => async (...args: any[]) => {
          const start = performance.now(), statement = String(args[0]), event: any = { stage, path: pathContext.getStore() ?? 'outside-http',
            kind: /read_employee_managed_identity_v1/.test(statement) ? 'session-email-readmodel' : /read_user_directory_v2/.test(statement) ? 'directory' : /read_session_admission_snapshot/.test(statement) ? 'admission' : /app_sessions/.test(statement) ? 'session' : 'other' }
          if (plan) {
            if (statement.includes('read_current_governance_document_v1')) event.kind = 'current-governance'
            else if (statement.includes('read_principal_employee_relationships_v1')) event.kind = 'relationships'
            else if (statement.includes('read_active_persistence_artifact_v1')) {
              event.kind = args[1]?.[0] === 'orgmaster-governance.v3.json' ? 'governance-artifact' : 'other-artifact'
            } else if (statement.includes('read_orgmaster_session_principals_for_identity_v1')) event.kind = 'pair'
            else if (event.kind === 'directory') event.kind = args[1]?.includes('ai-pdm') ? 'ai-pdm-directory' : 'all-directory'
          }
          try { const result = await query(...args); event.rows = result.rowCount; return result }
          catch (error: any) { event.error = cleanError(error); throw error }
          finally { event.milliseconds = performance.now() - start; sql.push(event) }
        }
        pool.query = observe(pool.query.bind(pool))
        pool.on('connect', (client: any) => {
          const native = client.query.bind(client)
          const timed = observe(native)
          client.query = (...args: any[]) => typeof args.at(-1) === 'function' ? native(...args) : timed(...args)
        })
        const managed = managedModule.createManagedIdentityRepository({ root: options.frontendRoot, devEnabled: false, database: pool })
        const managedIdentity = managedServiceModule.createManagedIdentityService({ root: options.frontendRoot, devEnabled: false, repository: managed })
        const config: any = { publicBaseUrl: new URL('http://127.0.0.1:1'), postgresUrl: url.toString(), sessionHashPepper: randomBytes(32).toString('hex'),
          secureCookie: false, firebaseProjectId: 'isolated-native-project', identityIssuer: binding.identityIssuer, identityAudience: 'isolated-native-project',
          firebasePublicConfig: { apiKey: 'isolated-fixture', authDomain: 'fixture.invalid', projectId: 'isolated-native-project', appId: 'fixture' } }
        const runtime: any = { configResult: { configured: true, config }, ssoHandoffEnabled: true,
          firebase: { verifyIdToken: async () => { throw new Error('Firebase token login is not used in this native SSO benchmark') } },
          principals: principalModule.createPrincipalAdmissionRepository(pool), epochs: epochModule.createAuthEpochRepository(pool),
          sessions: sessionModule.createOrgmasterSessionRepository(pool), users: usersModule.createUsersService(pool),
          projedUsers: projedModule.createProjedUsersService(pool), greaseTrapQualifications: greaseModule.createGreaseTrapQualificationService(pool),
          managedIdentity, employeeNumberManagementEnabled: true, managedLoginEnabled: false,
          readSessionEmail: async (employeeId: string) => {
            const start = performance.now(), event: any = { stage, path: pathContext.getStore(), semantics: 'native readmodel; AuthApi catches failure to null' }
            try { const model = await managed.readEmployeeManagedIdentity(employeeId); const value = model?.employee.id === employeeId ? model.identity.primaryEmail?.trim() || null : null; event.available = value !== null; return value }
            catch (error: any) { event.error = cleanError(error); throw error }
            finally { event.milliseconds = performance.now() - start; email.push(event) }
          } }
        server = serverModule.createOrgmasterServer({ root: options.frontendRoot, authRuntime: runtime, devIdentityEnabled: false })
        const nativeHandlers = server.listeners('request'); assert.equal(nativeHandlers.length, 1)
        server.removeListener('request', nativeHandlers[0])
        let sso: any
        server.on('request', (request: any, response: any) => {
          const pathname = new URL(request.url, 'http://local').pathname, started = performance.now(), requestStage = stage
          response.once('finish', () => http.push({ stage: requestStage, path: pathname,
            applicationId: new URL(request.url, 'http://local').searchParams.get('applicationId'), status: response.statusCode, milliseconds: performance.now() - started }))
          pathContext.run(pathname, () => {
            const native = () => nativeHandlers[0].call(server, request, response)
            if (['/api/auth/jenfu-sso/start', '/api/auth/jenfu-sso/callback'].includes(pathname) && sso) sso(request, response, native)
            else native()
          })
        })
        await new Promise<void>((yes, no) => { server.once('error', no); server.listen(0, '127.0.0.1', yes) })
        origin = 'http://127.0.0.1:' + server.address().port; config.publicBaseUrl = new URL(origin)
        cleanup.orgPort = server.address().port
        platform = new pg.Client({ ...target, user: 'platform-prod-runtime@jenfu-platform-prod.iam', application_name: 'dev057-login-performance-broker', statement_timeout: 30000, lock_timeout: 5000 })
        await platform.connect(); backendEvents.push({ stage, kind: 'new-broker-backend', pid: platform.processID })
        const platformQuery = platform.query.bind(platform)
        platform.query = async (...args: any[]) => {
          const start = performance.now(), event: any = { stage, path: 'portal-broker', kind: 'platform-native-query' }
          if (plan) event.kind = /v_active_principal_mappings_v1|read_active_principal_mappings_for_identity_v1/.test(String(args[0])) ? 'portal-mapping'
            : /read_portal_orgmaster_visibility_v1/.test(String(args[0])) ? 'portal-target' : 'platform-native-query'
          try { const result = await platformQuery(...args); event.rows = result.rowCount; return result }
          catch (error: any) { event.error = cleanError(error); throw error }
          finally { event.milliseconds = performance.now() - start; sql.push(event) }
        }
        const brokerOutput = resolve(roundDir, 'broker')
        const runningBroker: Promise<void> = serveTargetLoginBroker({ output: brokerOutput, port: 0, callbacks: { orgmaster: origin + '/api/auth/jenfu-sso/callback' } },
          { platform, handle: { ...binding.database, databaseName: target.database, targetClass: 'task-owned-local' }, account: { principal_issuer: binding.identityIssuer, principal_subject: binding.identitySubject }, principalId: binding.principalId, employeeId: binding.employeeId })
        brokerPromise = runningBroker
        void runningBroker.catch((error: any) => { brokerError = error })
        const readyDeadline = performance.now() + 10000
        while (!brokerBinding && performance.now() < readyDeadline) {
          if (brokerError) throw brokerError
          try { const value = JSON.parse(await readFile(resolve(brokerOutput, 'binding.json'), 'utf8')); if (value.status === 'READY' && value.brokerProcessId === process.pid) brokerBinding = value } catch {}
          if (!brokerBinding) await new Promise(yes => setTimeout(yes, 50))
        }
        assert.ok(brokerBinding, 'Owned broker readiness timeout')
        cleanup.brokerPort = new URL(brokerBinding.loopbackOrigin).port
        const environment = { ...process.env, ORGMASTER_JENFU_SSO_HANDOFF_MODE: 'on', ORGMASTER_JENFU_SSO_BROKER_ORIGIN: brokerBinding.origin }
        const timedExchange = async (input: string, init: RequestInit) => {
          assert.equal(input, brokerBinding.loopbackOrigin + '/api/sso/token')
          const start = performance.now(), event: any = { stage }
          try { const response = await fetch(input, init); event.status = response.status; return response }
          finally { event.headersMs = performance.now() - start; exchanges.push(event) }
        }
        sso = authModule.createOrgmasterAuthMiddleware(() => runtime, false, { environment,
          serviceToken: async () => 'fixture-orgmaster', ...(plan && { fetch: timedExchange }) })
        console.log(JSON.stringify({ event: 'LOGIN_BENCH_RUNTIME_READY', processId: process.pid, round, orgOrigin: origin, brokerOrigin: brokerBinding.loopbackOrigin, output: phaseDir, databasePort: target.port }))
        context = await browser.newContext({ viewport: { width: 1440, height: 960 }, serviceWorkers: 'block' })
        const page = await context.newPage(); page.setDefaultTimeout(30000)
        await page.route(brokerBinding.loopbackOrigin + '/**', (route: any) =>
          /^\/(?:__fixture|api)\//.test(new URL(route.request().url()).pathname) ? route.continue() : route.abort())
        await page.goto(brokerBinding.loopbackOrigin + '/__fixture/login?returnTo=' + encodeURIComponent('/__fixture/metrics'), { waitUntil: 'domcontentloaded' })
        const returnTo = '/?panels=governance&focus=governance'
        for (const { temperature, entry, warmup } of visits) {
          if (plan) {
            await page.goto('about:blank')
            await context.clearCookies({ name: sessionCookie })
            assert.ok(!(await context.cookies()).some((c: any) => c.name === sessionCookie))
          }
          stage = 'r' + round + '-' + temperature
          if (temperature === 'warm') for (let index = 0; index < options.warmup; index++) {
            stage = 'r' + round + '-warmup'; const response = await context.request.get(origin + '/api/auth/me', { timeout: 40000 }); assert.equal(response.status(), 200)
          }
          stage = 'r' + round + '-' + temperature
          const trace: any[] = [], bodies = new Map<string, any>(), pending: Promise<any>[] = [], requestTimes = new WeakMap<object, number>()
          let t0: number | undefined
          const onRequest = (request: any) => { const at = performance.now(); requestTimes.set(request, at); const pathname = new URL(request.url()).pathname; if (pathname === (entry === 'platform' ? '/api/apps/orgmaster/launch' : '/api/auth/jenfu-sso/start') && t0 === undefined) t0 = at }
          const onResponse = (response: any) => {
            const url = new URL(response.url()); if (![origin, brokerBinding.loopbackOrigin].includes(url.origin) || !url.pathname.startsWith('/api/')) return
            const entry: any = { path: url.pathname, applicationId: url.searchParams.get('applicationId'), status: response.status(), requestAt: requestTimes.get(response.request()), headersAt: performance.now() }
            if (url.pathname === '/api/auth/jenfu-sso/callback') {
              const location = response.headers().location
              if (location) { const destination = new URL(location, origin); entry.redirectPath = destination.pathname; entry.authError = destination.searchParams.get('auth_error') ?? destination.searchParams.get('error') }
            }
            trace.push(entry)
            pending.push((async () => { await response.finished(); entry.finishedAt = performance.now();
              if (['/api/auth/me', '/api/orgmaster/governance/session', '/api/orgmaster/users/v1'].includes(url.pathname)) bodies.set(url.pathname, await response.json())
            })().catch((error: any) => { entry.error = cleanError(error) }))
          }
          page.on('request', onRequest); page.on('response', onResponse)
          const journey: any = { round, temperature, backendPolicy: temperature === 'cold' ? 'fresh runtime/broker backend' : 'same pool after explicit /me warmup', warmupMeCount: temperature === 'warm' ? options.warmup : 0 }
          try {
            if (plan) {
              Object.assign(journey, { entry, group: group.group, warmup, at: new Date().toISOString(),
                backendPolicy: warmup ? 'block warmup' : 'same pool after two full logins' })
              t0 = performance.now()
            }
            if (entry === 'platform') {
              await page.goto(brokerBinding.loopbackOrigin + '/api/apps/orgmaster/launch', { waitUntil: 'domcontentloaded' })
              const launcher = page.locator('#workspace-launcher').getByRole('button', { name: /角色治理/ })
              await launcher.waitFor()
              if (await launcher.getAttribute('aria-pressed') !== 'true') await launcher.click()
            } else {
              await page.goto(origin + '/api/auth/jenfu-sso/start?returnTo=' + encodeURIComponent(returnTo), { waitUntil: 'domcontentloaded' })
            }
            await page.locator('.governance-users').waitFor({ state: 'visible' })
            await page.waitForFunction(() => document.querySelector('.governance-users')?.getAttribute('aria-busy') === 'false'
              && !document.querySelector('.governance-loading') && !document.querySelector('.governance-center [role="alert"]'))
            await Promise.all(pending)
            assert.ok(t0 !== undefined)
            const me = bodies.get('/api/auth/me'), projection = bodies.get('/api/orgmaster/governance/session'), snapshot = bodies.get('/api/orgmaster/users/v1')
            assert.equal(me?.user.principalId, binding.principalId); assert.equal(me?.user.employeeId, binding.employeeId)
            assert.equal(projection?.principalId, binding.principalId); assert.equal(projection?.permissions['orgmaster.governance.manage'], true)
            assert.equal(await page.getByRole('tab', { name: '全部', exact: true }).getAttribute('aria-selected'), 'true')
            assert.equal(snapshot?.contractVersion, 'orgmaster.users.v1')
            const rows = snapshot.users.map((user: any) => { const { observedAt: _observedAt, ...relationship } = user.employeeRelationship ?? {}; return { ...user, employeeRelationship: relationship } }).sort((a: any, b: any) => a.id.localeCompare(b.id))
            assert.ok(rows.length > 0, 'The full native directory response must contain data; no truncation or subset is applied')
            assert.equal(await page.locator('.governance-users tbody tr').count(), rows.length)
            const search = page.getByPlaceholder('姓名、Email 或 Principal'); assert.ok(await search.isEnabled())
            assert.ok(await page.locator('.governance-users').getByRole('button', { name: '重新載入', exact: true }).isEnabled())
            journey.domReadyMs = performance.now() - t0!
            await search.fill('DEV057-BENCH-NO-SUCH-USER')
            await page.getByText('沒有符合條件的使用者。', { exact: true }).waitFor()
            journey.interactionConfirmedMs = performance.now() - t0!; await search.fill('')
            journey.rows = rows.length; journey.fullRowHash = hash(JSON.stringify(rows)); journey.identityMatched = true
            journey.nativeMeCount = trace.filter(row => row.path === '/api/auth/me').length
            assert.equal(journey.nativeMeCount, 1, 'Observe exactly the native page /me; no extra measured probe')
            if (!plan && states.length) assert.equal(journey.fullRowHash, states[0].fullRowHash, 'Cold/warm full rows must match')
            if (comparison) {
              const before = comparison.states.find((entry: any) => entry.round === round && entry.temperature === temperature)
              assert.ok(before, 'Matching before round/temperature is required')
              assert.equal(rows.length, before.rows, 'Before/after full directory denominator must remain unchanged')
              assert.equal(journey.fullRowHash, before.fullRowHash, 'Before/after must preserve every row field except observedAt')
              journey.comparison = { result: options.compare, fullRowsEqual: true, beforeDomReadyMs: before.domReadyMs, changeMs: journey.domReadyMs - before.domReadyMs }
            }
            journey.usersRequests = trace.filter(row => row.path === '/api/orgmaster/users/v1').map(({ applicationId, status }: any) => ({ applicationId, status }))
            assert.ok(journey.usersRequests.length >= 1 && journey.usersRequests.every((row: any) => row.applicationId === null && row.status === 200))
            if (!plan) await writeFile(resolve(roundDir, temperature + '-users.json'), JSON.stringify({ excluded: 'employeeRelationship.observedAt only', rows }, null, 2), { flag: 'wx' })
            if (!plan) await page.screenshot({ path: resolve(roundDir, temperature + '-ready.png'), fullPage: false })
            if (options.tabs) {
              const directory = page.locator('.governance-users')
              const tab = (name: string) => directory.getByRole('tab', { name, exact: true })
              const measure = async (action: () => Promise<void>) => {
                const start = performance.now()
                const [result] = await Promise.all([
                  page.waitForResponse((r: any) => new URL(r.url()).searchParams.get('applicationId') === 'ai-pdm'
                    && new URL(r.url()).pathname === '/api/orgmaster/users/v1'), action(),
                ])
                assert.equal(result.status(), 200)
                const data = await result.json()
                assert.deepEqual(data.systems, [{ applicationId: 'ai-pdm', state: 'READY' }])
                await page.locator('.governance-users[aria-busy="false"]').waitFor()
                assert.equal(await tab('AI-PDM').getAttribute('aria-selected'), 'true')
                assert.equal(await directory.locator('tbody tr').count(), data.users.length)
                const eligible = data.users.filter((row: any) => row.systems.some((app: any) => app.applicationId === 'ai-pdm' && app.status === 'ELIGIBLE')).length
                const filter = directory.getByLabel('登入資格')
                await filter.selectOption('ELIGIBLE')
                assert.equal(await directory.locator('tbody tr').count(), eligible)
                const end = performance.now(), elapsed = end - start
                if (plan) journey.throughFilterMs = end - t0!
                await filter.selectOption('all')
                const normalized = data.users.map((user: any) => ({ ...user, employeeRelationship: { ...user.employeeRelationship, observedAt: null } }))
                return { elapsed, rows: data.users.length, eligible, hash: hash(JSON.stringify(normalized)) }
              }
              journey.aiPdm = await measure(() => tab('AI-PDM').click())
              if (plan) {
                assert.equal(journey.rows, group.owners)
                assert.equal(journey.aiPdm.rows, group.owners)
                assert.equal(journey.aiPdm.eligible, 2)
                const key = group.group === 'users' ? 'users' : 'base'
                const combined = journey.fullRowHash + ':' + journey.aiPdm.hash
                if (!expectedRows.has(key)) expectedRows.set(key, combined)
                assert.equal(combined, expectedRows.get(key), 'All rows and AI-PDM must match across logins and unchanged populations')
                const cookies = (await context.cookies()).filter((c: any) => c.name === sessionCookie)
                assert.ok(cookies.length === 1 && cookies[0].httpOnly && cookies[0].value)
                const fingerprint = hash(cookies[0].value)
                assert.ok(!seenSessions.has(fingerprint), 'Each login requires a new native session')
                seenSessions.add(fingerprint)
                const actions = (path: string, status: number) => {
                  const matches = trace.filter(row => row.path === path && row.applicationId === null)
                  assert.equal(matches.length, 1, path)
                  assert.equal(matches[0].status, status, path)
                  return matches[0]
                }
                if (entry === 'platform') actions('/api/apps/orgmaster/launch', 307)
                actions('/api/auth/jenfu-sso/start', 303)
                const authorize = actions('/api/sso/authorize', 303)
                const callback = actions('/api/auth/jenfu-sso/callback', 303)
                assert.equal(callback.authError, null)
                const token = exchanges.filter(e => e.stage === stage)
                assert.equal(token.length, 1); assert.equal(token[0].status, 200)
                const api = (path: string) => actions(path, 200)
                const duration = (row: any) => row.headersAt - row.requestAt
                journey.metrics = { handoff: callback.headersAt - t0, authorize: duration(authorize),
                  callback: duration(callback), tokenHeaders: token[0].headersMs, meReady: api('/api/auth/me').finishedAt - t0,
                  governanceSession: duration(api('/api/orgmaster/governance/session')), usersHttp: duration(api('/api/orgmaster/users/v1')),
                  domReady: journey.domReadyMs, allSearch: journey.interactionConfirmedMs,
                  aiPdmFilter: journey.aiPdm.elapsed, throughFilter: journey.throughFilterMs }
                const calls = sql.filter(s => s.stage === stage)
                const platformSql = calls.filter(s => s.path === 'portal-broker')
                const orgSql = calls.filter(s => s.path !== 'portal-broker')
                const work = (list: any[], kind?: string) => list.reduce((ms, q) => ms + (!kind || q.kind === kind ? q.milliseconds : 0), 0)
                journey.sql = { platformCalls: platformSql.length, platformMs: work(platformSql),
                  orgCalls: orgSql.length, orgMs: work(orgSql), pairMs: work(orgSql, 'pair'),
                  pairQueries: orgSql.filter(q => q.kind === 'pair').length, relationshipsMs: work(orgSql, 'relationships'),
                  currentGovernanceMs: work(orgSql, 'current-governance'),
                  governanceArtifactMs: work(orgSql, 'governance-artifact'), allDirectoryMs: work(orgSql, 'all-directory'),
                  aiPdmDirectoryMs: work(orgSql, 'ai-pdm-directory') }
                assert.ok(calls.every(s => !s.error) && platformSql.length && orgSql.length, 'SQL observation')
                assert.ok(journey.sql.currentGovernanceMs > 0 && journey.sql.allDirectoryMs > 0 && journey.sql.aiPdmDirectoryMs > 0,
                  'Verify active SQL inputs and both complete directory reads')
                assert.ok(trace.every(s => s.status < 400), 'Browser API failure')
              } else {
                journey.reload = await measure(() => directory.getByRole('button', { name: '重新載入', exact: true }).click())
                await tab('ProJED').click()
                journey.returnTab = await measure(() => tab('AI-PDM').click())
                assert.equal(journey.reload.hash, journey.aiPdm.hash)
                assert.equal(journey.returnTab.hash, journey.aiPdm.hash)
                if (comparison) assert.equal(journey.aiPdm.hash, comparison.states[states.length].aiPdm.hash)
              }
            }
            journey.status = 'PASS'
          } catch (error: any) {
            journey.status = 'FAILED'; journey.error = cleanError(error); firstFailure ??= { round, temperature, ...cleanError(error) }
            await page.screenshot({ path: resolve(roundDir, temperature + '-failure.png'), fullPage: false, timeout: 5000 }).catch(() => {})
            if (!plan) await writeFile(resolve(roundDir, temperature + '-failure.txt'), await page.locator('body').innerText({ timeout: 2000 }).catch(() => ''), { flag: 'wx' })
          } finally {
            await Promise.allSettled(pending); page.off('request', onRequest); page.off('response', onResponse)
            journey.trace = trace.map(({ requestAt, headersAt, finishedAt, ...entry }: any) => ({ ...entry, requestMs: t0 === undefined || requestAt === undefined ? null : requestAt - t0, headersMs: t0 === undefined ? null : headersAt - t0, finishedMs: finishedAt === undefined || t0 === undefined ? null : finishedAt - t0 }))
            if (plan) {
              const service = exchanges.filter(e => e.stage === stage)
              journey.responses503 = [...trace, ...service].filter(r => r.status === 503).length
              journey.unavailableRedirect = trace.some(r => !!r.authError)
              journey.timeout = /timeout|timed out/i.test(JSON.stringify([journey.error, ...trace.map(r => r.error),
                ...sql.filter(s => s.stage === stage).map(s => s.error)]))
              if (journey.responses503 || journey.unavailableRedirect || journey.timeout) {
                journey.status = 'FAILED'; firstFailure ??= { round, temperature, reason: 'request-failure' }
              }
            }
            states.push(journey); await writeFile(resolve(roundDir, temperature + '.json'), JSON.stringify(journey, null, 2), { flag: 'wx' })
            console.log(JSON.stringify({ event: 'LOGIN_BENCH_JOURNEY', round, temperature, status: journey.status, domReadyMs: journey.domReadyMs, rows: journey.rows, fullRowHash: journey.fullRowHash, error: journey.error }))
          }
          if (journey.status !== 'PASS' && (!plan || warmup)) break // A failed warmup blocks measurements on this pool.
        }
        if (!plan && !firstFailure && options.phase === 'after' && options.tabs) {
          const duration = options.soakMinutes * 60000, startTime = Date.now()
          const cutoff = performance.now() + duration
          const storage = async () => {
            const fs = await statfs(roundDir)
            const availableBytes = fs.bavail * fs.bsize
            const databaseBytes = Number((await platform.query('SELECT pg_database_size(current_database()) AS bytes')).rows[0].bytes)
            assert.ok(availableBytes > 2 ** 30 && databaseBytes < 2 ** 30, 'Isolated soak storage limit')
            return { availableBytes, databaseBytes }
          }
          if (duration) await writeFile(resolve(roundDir, 'soak.json'), JSON.stringify({
            started: new Date(startTime), deadline: new Date(startTime + duration), source: options.sourceRef,
            appPid: process.pid, appPort: cleanup.orgPort, brokerPort: cleanup.brokerPort,
            postgresPort: target.port, storage: await storage(),
          }, null, 2), { flag: 'wx' })
          const counters = [sql, http, email, backendEvents]
          const initial = counters.map(list => list.length)
          let cycle = 0, loginAt = performance.now()
          do {
            const started = performance.now(), cpu = process.cpuUsage()
            const disk = duration && cycle % 30 === 0 ? await storage() : undefined
            stage = 'reopen'
            // The second cycle exercises renewal even in the short preflight.
            const renew = cycle === 1 || started - loginAt > 10 * 60000
            if (renew) {
              await page.goto(brokerBinding.loopbackOrigin + '/__fixture/login?returnTo=' + encodeURIComponent('/__fixture/metrics'))
              loginAt = started
            }
            await page.goto(origin + (renew ? '/api/auth/jenfu-sso/start?returnTo=' + encodeURIComponent(returnTo) : returnTo))
            const directory = page.locator('.governance-users')
            const ready = page.locator('.governance-users[aria-busy="false"]')
            await ready.waitFor()
            assert.equal(await directory.locator('tbody tr').count(), states[0].rows)
            const search = page.getByPlaceholder('姓名、Email 或 Principal')
            await search.fill('DEV057-BENCH-NO-SUCH-USER')
            await page.getByText('沒有符合條件的使用者。', { exact: true }).waitFor()
            const reopenMs = performance.now() - started
            await search.fill('')
            const reload = directory.getByRole('button', { name: '重新載入', exact: true })
            stage = 'disconnect'
            await context.setOffline(true)
            try {
              await reload.click()
              await directory.getByRole('alert').waitFor()
            } finally { await context.setOffline(false) }
            stage = 'recover'
            const recoveryStarted = performance.now()
            const recovered = page.waitForResponse((r: any) => new URL(r.url()).pathname === '/api/orgmaster/users/v1')
            await reload.click()
            assert.equal((await recovered).status(), 200)
            await ready.waitFor()
            assert.equal(await directory.locator('tbody tr').count(), states[0].rows)
            const recoveryMs = performance.now() - recoveryStarted
            const active = { memory: process.memoryUsage(), clients: pool.totalCount, waiting: pool.waitingCount }
            stage = 'idle'
            await page.evaluate(() => window.dispatchEvent(new Event('blur')))
            const idleStart = http.length
            await page.waitForTimeout(options.soakMinutes ? 30000 : 3200)
            const idlePaths = http.slice(idleStart).map(event => event.path)
            const sample = { cycle: ++cycle, at: new Date().toISOString(), renew, reopenMs, active, idlePaths, disk,
              appPid: process.pid, newBackends: backendEvents.length - initial[3],
              recoveryMs,
              requests: http.length - initial[1], sqlCalls: sql.length - initial[0],
              memory: process.memoryUsage(), clients: pool.totalCount, idle: pool.idleCount, waiting: pool.waitingCount,
              cpu: process.cpuUsage(cpu), cycleMs: performance.now() - started,
              failures: http.slice(initial[1]).filter(item => item.status >= 400).length }
            await appendFile(resolve(roundDir, 'cycles.jsonl'), JSON.stringify(sample) + '\n')
            assert.equal(sample.failures, 0)
            if (options.soakMinutes) counters.forEach((list, index) => { list.length = initial[index] })
            await page.evaluate(() => window.dispatchEvent(new Event('focus')))
          } while (performance.now() < cutoff)
          report.cycles = cycle
        }
        stage = 'r' + round + '-unauthenticated'
        const anonymous = await browser.newContext()
        try { const response = await anonymous.request.get(origin + '/api/orgmaster/users/v1', { timeout: 40000 }); assert.equal(response.status(), 401); report.unauthenticated = 401 } finally { await anonymous.close() }
        report.runtimeConfig = runtimeConfig
      } catch (error: any) { roundError = error; firstFailure ??= { round, ...cleanError(error) } }
      finally {
        if (context) { await context.close(); cleanup.browserContextClosed = true }
        if (server?.listening) { server.closeAllConnections(); await new Promise<void>(yes => server.close(() => yes())) }
        if (brokerBinding) await fetch(brokerBinding.loopbackOrigin + brokerBinding.stopPath, { method: 'POST', signal: AbortSignal.timeout(35000) }).catch((error: any) => { cleanup.brokerStopError = cleanError(error) })
        if (brokerPromise) await brokerPromise.catch((error: any) => { cleanup.brokerError = cleanError(error) })
        await dbModule.closeOrgmasterDatabase(); await platform?.end(); await admin?.end()
        cleanup.orgPortClosed = cleanup.orgPort ? await closedPort(cleanup.orgPort) : true
        cleanup.brokerPortClosed = cleanup.brokerPort ? await closedPort(Number(cleanup.brokerPort)) : true
        cleanup.pgLifecycleOwner = 'parent retained; no stop/controlOrigin/stopNonce invoked'
        await writeFile(resolve(roundDir, 'cleanup.json'), JSON.stringify(cleanup, null, 2), { flag: 'wx' })
      }
      if (plan) {
        if (!cleanup.orgPortClosed || !cleanup.brokerPortClosed || cleanup.brokerStopError || cleanup.brokerError) {
          firstFailure ??= { round, reason: 'cleanup' }; break
        }
      } else if (roundError || firstFailure) break
    }
    report.plannedJourneys = plan?.flat().length ?? options.rounds * options.sequence.length; report.completedJourneys = states.length
    report.status = firstFailure || states.length !== report.plannedJourneys ? 'FAILED' : 'PASS'; report.firstFailure = firstFailure
  } catch (error: any) { firstFailure ??= cleanError(error); report.status = 'FAILED'; report.firstFailure = firstFailure }
  finally {
    await browser?.close(); report.browserClosed = true
    await save('result.json', report)
    if (plan) {
      const summary = summarizeJourneys(plan, states, check)
      await save('journey-summary.json', { ...summary, runStatus: report.status, firstFailure })
      assert.ok(summary.complete && summary.verdict !== 'OVER_LIMIT', 'Inspect journey-summary.json')
    }
  }
  assert.equal(report.status, 'PASS', 'Benchmark failure preserved at ' + phaseDir)
}

if (process.env.DEV057_LOGIN_WORKER === '1') {
  const options: Options = JSON.parse(process.env.DEV057_LOGIN_OPTIONS!)
  const { it } = await import('vitest')
  it('records native SSO to first default all directory and operable DOM', () => benchmark(options), options.matrix ? 5400000 : 600000 + options.soakMinutes * 60000)
} else {
  const options = optionsFromArgs()
  if (options.check) {
    const inspected = await inspect(options)
    console.log(JSON.stringify({ status: 'CHECKED_NO_DATABASE_OR_HTTP_STARTED', options, provenance: inspected.provenance }, null, 2))
  } else {
    const child = spawn(process.execPath, [resolve(root, 'node_modules/vitest/vitest.mjs'), 'run', '--config', resolve(root, 'scripts/lib/dev057-login-performance.config.mts'), '--configLoader', 'runner'],
      { cwd: root, stdio: 'inherit', windowsHide: true, env: { ...process.env, DEV057_LOGIN_WORKER: '1', DEV057_LOGIN_OPTIONS: JSON.stringify(options), DEV057_LOGIN_PLATFORM_ROOT: options.platformRoot } })
    process.exitCode = await new Promise<number>(yes => { child.once('exit', code => yes(code ?? 1)); child.once('error', () => yes(1)) })
  }
}
