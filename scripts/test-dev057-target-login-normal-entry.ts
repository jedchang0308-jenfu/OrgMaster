import assert from 'node:assert/strict'
import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash, randomBytes } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { createServer as createTlsServer } from 'node:https'
import { readFile, writeFile, mkdir, mkdtemp, rm, stat } from 'node:fs/promises'
import { dirname, extname, resolve, sep } from 'node:path'
import pg from 'pg'
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright'
import { createOrgmasterAuthMiddleware, type OrgmasterAuthRuntime } from '../server/orgmasterAuthApi'
import { createOrgmasterSessionRepository } from '../server/orgmasterSessionRepository'
import { createPrincipalAdmissionRepository } from '../server/orgmasterPrincipalAdmissionRepository'
import { createAuthEpochRepository } from '../server/orgmasterAuthEpochRepository'
import { createOrgmasterDatabase, closeOrgmasterDatabase } from '../server/orgmasterDatabase'
import { createUsersService } from '../server/orgmasterUsers'
import { createUsersMiddleware } from '../server/orgmasterUsersApi'
import { createProjedUsersService } from '../server/orgmasterProjedUsers'
import { createGreaseTrapQualificationService } from '../server/orgmasterGreaseTrap'
import { createProjedExternalMiddleware } from '../server/orgmasterProjedExternalApi'
import { createOrgmasterApiMiddleware } from '../server/orgmasterApi'
import { createOrgmasterGovernanceMiddleware } from '../server/orgmasterGovernanceApi'
import { createOrgmasterMigrationGateMiddleware } from '../server/orgmasterMigrationGate'
import { createWorkbenchPreferenceMiddleware } from '../server/workbenchPreferenceApi'
import { readCurrentWorkspaceVersion } from '../server/orgmasterWorkspaceStore'
import { createWorkspaceManifest } from '../src/versionWorkspace'
import { createOrgDocumentFile, parseOrgDocument } from '../src/documentStorage'
import { createDefaultOrganizationLevels } from '../src/organizationLevels'
import { readPersistenceArtifact, writePersistenceArtifacts, withPersistenceActor, withPersistenceTransaction, currentPersistenceTransactionDatabase } from '../server/orgmasterPersistenceRepository'
import { hashSessionToken } from '../server/orgmasterAuthCookies'
import { readApplicationRoleCatalogs } from '../server/applicationRoleCatalogRegistry'
import { loadOrganizationSource } from '../server/orgmasterGovernanceStore'
import { validateDocumentV3 } from '../src/governance/validation'
import { principalFingerprintSha256, issuerFingerprintSha256 } from '../src/governance/identityAdmission'
import { readPublishedAiPdmRoleCatalog } from '../server/aiPdmRoleCatalogRepository'
import { createAiPdmRoleCatalog } from '../src/governance/aiPdmCatalog'
import { readFinancialRoleCatalog } from '../server/financialRoleCatalogRepository'

const root = process.cwd()
const entranceSelection = process.env.DEV057_ENTRY ?? 'both'
assert.ok(['both', 'orgmaster', 'platform', 'fixture', 'governance-fixture'].includes(entranceSelection))
const bindingFile = process.env.DEV057_TARGET_LOGIN_BINDING ?? resolve(process.env.DEV057_LOGIN_PLATFORM_ROOT ?? resolve(root, '../Jenfu-Platform'), 'output/dev-015/target-login/binding.json')
const binding = JSON.parse(await readFile(bindingFile, 'utf8'))
assert.equal(binding.status, 'READY')
assert.equal(binding.database.host, '127.0.0.1')
assert.equal(binding.database.port, 65080)
assert.match(binding.database.databaseName, /^dev014_[a-f0-9]{20}$/)
const base = 'http://127.0.0.1:14880'
assert.equal(binding.callbacks.orgmaster, base + '/api/auth/jenfu-sso/callback')
const output = resolve(root, 'output/dev057-normal-entry')
await mkdir(output, { recursive: true })
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')
const sourceRevision = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', windowsHide: true }).trim()
const referenceServer = { source: 'eeb17fa9766070875f9ead54d28ab0586823fd0a',
  path: 'output/dev057-server-candidates/eeb17fa9766070875f9ead54d28ab0586823fd0a/server.mjs',
  sha256: '60c2edeaac2b92be31f3fc32e1fb810f24ca9a4b7636fee5265aad480df57c39' }
const migrations: any[] = []
const results: any[] = []
const http: any[] = []
const sqlEvents: any[] = []
const browserRoutes: any[] = []
const verificationFailures: any[] = []
const requestPath = new AsyncLocalStorage<string>()
let browser: Browser | undefined
let server: ReturnType<typeof createServer> | undefined
let tlsProxy: ReturnType<typeof createTlsServer> | undefined
let tlsDirectory: string | undefined
const admin = new pg.Client({ ...binding.database, database: binding.database.databaseName, user: 'postgres', application_name: 'dev057-orgmaster-normal-entry-owner' })
let pool: ReturnType<typeof createOrgmasterDatabase> | undefined
let phase = 'setup'
try {
  await admin.connect()
  await admin.query("SET statement_timeout='30s'; SET lock_timeout='5s'")
  if (['both', 'platform', 'orgmaster'].includes(entranceSelection)) {
    assert.equal(hash(await readFile(resolve(root, referenceServer.path))), referenceServer.sha256)
    const receipt = JSON.parse(await readFile(resolve(root, 'output/dev057-shared-point-readers/108-109.json'), 'utf8'))
    assert.equal(receipt.database, binding.database.databaseName)
    for (const result of receipt.results) {
      assert.equal(result.disposition, 'APPLIED')
      assert.equal(hash(await readFile(resolve(root, result.path))), result.sourceSha256)
      migrations.push({ file: result.path, sourceSha256: result.sourceSha256, state: 'OWNER_APPLIED_EXACT_RETAINED_FIXTURE' })
    }
    const readback = (await admin.query(`SELECT
      (SELECT prosrc LIKE '%mapping_counts AS MATERIALIZED%' FROM pg_proc WHERE oid='orgmaster_core.evaluate_pdm_grants_v1(text,text,boolean,timestamptz,boolean)'::regprocedure) bulk_mapping,
      (SELECT 'plan_cache_mode=force_custom_plan'=ANY(proconfig) FROM pg_proc WHERE oid='orgmaster_core.evaluate_pdm_accounts_v1(text,text,text,boolean,timestamptz,boolean)'::regprocedure) custom_plan`)).rows[0]
    assert.equal(readback.bulk_mapping, true); assert.equal(readback.custom_plan, true)
    if (process.env.DEV057_AFTER_METADATA === '1') {
      const metadata = JSON.parse(await readFile(resolve(root, 'output/dev057-shared-point-readers/110.json'), 'utf8'))
      assert.equal(metadata.database, binding.database.databaseName); assert.equal(metadata.disposition, 'APPLIED')
      assert.equal(hash(await readFile(resolve(root, metadata.path))), metadata.sourceSha256)
      migrations.push({ file: metadata.path, sourceSha256: metadata.sourceSha256, state: 'OWNER_APPLIED_EXACT_RETAINED_FIXTURE' })
      const prior = await readFile(resolve(output, 'independent-results-before110.json'))
      const independent = JSON.parse(prior.toString())
      assert.equal(independent.results.filter((result: any) => result.concurrency === 4 && result.passed).length, 2)
      results.push({ reusedEvidence: 'independent-results-before110.json', sha256: hash(prior), cases: ['four-way PDM/all eight HTTP200', 'qualification filters', 'empty search'], newScope: '110 display equivalence/search and normal roles/late response only' })
    }
  }
  // The owner fixture is retained by Platform. Only install missing OrgMaster
  // task readers after ledger/object readback; never replace an existing one.
  const entries = [
    ['097_dev057_scoped_user_directory.sql', 'orgmaster_core.read_user_directory_v2(jsonb,text)'],
    ['098_dev020_workspace_summary.sql', 'orgmaster_core.read_workspace_summary_v1(text[])'],
    ['099_dev057_managed_refresh_impact.sql', 'orgmaster_core.read_managed_refresh_impact_v1(text,text)'],
    ['100_dev057_confirmed_employee_point_lookup.sql', null],
    ['101_dev057_session_admission_snapshot.sql', 'orgmaster_core.read_session_admission_snapshot_v1(uuid)'],
  ]
  for (const [name, signature] of entries) {
    const version = 'dev057-orgmaster-' + name!.slice(0, 3)
    const bytes = await readFile(resolve(root, 'db/migrations', name!))
    if (name!.startsWith('101_')) assert.equal(hash(bytes), process.env.DEV057_SESSION_SNAPSHOT_SHA256, 'Final session snapshot source must be bound')
    const sql = bytes.toString('utf8').replaceAll('\r\n', '\n')
    const checksum = hash(sql)
    const ledger = (await admin.query('SELECT checksum_sha256 FROM orgmaster_core.schema_migrations WHERE version=$1', [version])).rows
    const present = signature ? Boolean((await admin.query('SELECT to_regprocedure($1)::text AS object', [signature])).rows[0].object) : ledger.length > 0
    if (name!.startsWith('100_') && !ledger.length) {
      const actualBody = (await admin.query(`SELECT prosrc FROM pg_proc WHERE oid=
        'orgmaster_core.read_employee_mapping_candidates_v1(text,timestamptz,boolean)'::regprocedure`)).rows[0]?.prosrc
      const expectedBody = sql.split('$candidates$')[1]?.trim()
      if (expectedBody && actualBody?.replaceAll('\r\n', '\n').trim() === expectedBody) {
        migrations.push({ version, sourceSha256: hash(bytes), appliedSha256: checksum, state: 'REUSED_EXACT_FUNCTION_BODY_WITHOUT_LEDGER' })
        continue
      }
    }
    if (ledger.length) {
      assert.equal(ledger[0].checksum_sha256.trim(), checksum, 'Fixture migration checksum drift: ' + version)
      assert.ok(present, 'Ledger/function mismatch: ' + version)
      migrations.push({ version, sourceSha256: hash(bytes), appliedSha256: checksum, state: 'REUSED' })
    } else if (present) {
      if (!name!.startsWith('101_')) throw new Error('Existing function without task ledger; owner readback required: ' + version)
      const owner = JSON.parse(await readFile(resolve(dirname(bindingFile), 'orgmaster-101-102-applied.json'), 'utf8'))
      assert.equal(owner.database, binding.database.databaseName)
      assert.ok(owner.applied.some((entry: any) => entry.file === 'db/migrations/' + name && entry.sha256 === hash(bytes)))
      let verified = 0
      const functions = /CREATE FUNCTION (orgmaster_core\.[a-z0-9_]+)\(([^)]*)\)[\s\S]*?AS (\$[A-Za-z0-9_]+\$)([\s\S]*?)\3;/g
      for (const match of sql.matchAll(functions)) {
        const types = match[2].trim() ? match[2].split(',').map(argument => argument.trim().split(/\s+/).slice(1).join(' ')).join(',') : ''
        const body = (await admin.query('SELECT prosrc FROM pg_proc WHERE oid=to_regprocedure($1)', [match[1] + '(' + types + ')'])).rows[0]?.prosrc
        assert.equal(body?.replaceAll('\r\n', '\n').trim(), match[4].trim(), 'Owner-applied function drift: ' + match[1])
        verified++
      }
      assert.equal(verified, 7)
      migrations.push({ version, sourceSha256: hash(bytes), appliedSha256: checksum, state: 'REUSED_OWNER_APPLIED_SOURCE_AND_SEVEN_FUNCTIONS' })
    } else {
      await admin.query(sql)
      await admin.query(`INSERT INTO orgmaster_core.schema_migrations(version,name,checksum_sha256,source_revision)
        VALUES($1,$2,$3,$4)`, [version, name, checksum, sourceRevision])
      migrations.push({ version, sourceSha256: hash(bytes), appliedSha256: checksum, state: 'APPLIED_TO_ISOLATED_FIXTURE' })
    }
  }
  const identitySource = await readFile(resolve(root, 'db/migrations/106_dev070_scoped_administration_identity.sql'))
  assert.equal(hash(identitySource), '088cb96269dfaf4ca80cbcb22024b1b73c11f2892bd7edf770ffc430cc773a3d')
  const identityReadback = (await admin.query(`SELECT
    pg_get_functiondef('orgmaster_core.assert_administration_session_v1(jsonb,text,boolean)'::regprocedure) session_guard,
    pg_get_functiondef('orgmaster_core.submit_administration_command_private_v1(jsonb,text,text,jsonb)'::regprocedure) target_guard,
    has_function_privilege('jenfu_orgmaster_runtime','orgmaster_contract.read_ai_pdm_active_principal_accounts_v1(text)','EXECUTE') point_acl`)).rows[0]
  assert.ok(identityReadback.session_guard.includes('FROM orgmaster_core.read_ai_pdm_principal_accounts_v1(p_principal,NULL,NULL,false) account'))
  assert.ok(identityReadback.target_guard.includes("FROM orgmaster_core.read_ai_pdm_principal_accounts_v1(target->>'principalId',NULL,NULL,false) account"))
  assert.equal(identityReadback.point_acl, true)
  migrations.push({ version: 'dev070-orgmaster-106', sourceSha256: hash(identitySource), state: 'OWNER_APPLIED_POINT_GUARDS_AND_ACL_READBACK' })
  const connection = new URL('postgresql://127.0.0.1:' + binding.database.port + '/' + binding.database.databaseName)
  connection.username = 'orgmaster-prod-runtime@jenfu-platform-prod.iam'
  connection.searchParams.set('options', '-c jit=off')
  process.env.ORGMASTER_PERSISTENCE_MODE = 'cloud-sql'
  process.env.ORGMASTER_POSTGRES_URL = connection.toString()
  process.env.NODE_ENV = 'test'
  assert.ok(!process.env.K_SERVICE && !process.env.K_REVISION, 'Local fixture only')
  pool = createOrgmasterDatabase(connection.toString())
  const actualQuery = pool.query.bind(pool) as any
  ;(pool as any).query = async (...args: any[]) => {
    const started = performance.now(), query = String(args[0])
    try {
      const value = await actualQuery(...args)
      sqlEvents.push({ phase, path: requestPath.getStore() ?? 'setup', kind: /read_user_directory_v2/.test(query) ? 'directory' : /read_principal_employee_relationships_v1/.test(query) ? 'relationships' : /read_session_admission_snapshot_v1/.test(query) ? 'session-admission' : /app_sessions/.test(query) ? 'session' : 'other', milliseconds: +(performance.now() - started).toFixed(2), rows: value.rowCount })
      return value
    } catch (error: any) {
      sqlEvents.push({ phase, path: requestPath.getStore() ?? 'setup', kind: 'failed', sqlState: error.code, milliseconds: +(performance.now() - started).toFixed(2) })
      throw error
    }
  }
  const config = { publicBaseUrl: new URL(base), postgresUrl: connection.toString(), sessionHashPepper: randomBytes(32).toString('hex'), secureCookie: false,
    firebaseProjectId: 'isolated-native-project', identityIssuer: binding.identityIssuer, identityAudience: 'isolated-native-project',
    firebasePublicConfig: { apiKey: 'isolated-fixture', authDomain: 'fixture.invalid', projectId: 'isolated-native-project', appId: 'fixture' } }
  const runtime: OrgmasterAuthRuntime = { configResult: { configured: true, config }, ssoHandoffEnabled: true,
    firebase: { verifyIdToken: async () => { throw new Error('Firebase token login is outside this synthetic SSO fixture') } },
    principals: createPrincipalAdmissionRepository(pool), epochs: createAuthEpochRepository(pool), sessions: createOrgmasterSessionRepository(pool),
    users: createUsersService(pool), projedUsers: createProjedUsersService(pool), greaseTrapQualifications: createGreaseTrapQualificationService(pool) }
  const environment = { ...process.env, ORGMASTER_JENFU_SSO_HANDOFF_MODE: 'on', ORGMASTER_JENFU_SSO_BROKER_ORIGIN: binding.origin }
  const auth = createOrgmasterAuthMiddleware(() => runtime, false, { environment,
    serviceToken: async () => 'fixture-orgmaster',
    fetch: async (input, options) => {
      const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
      assert.equal(url.origin, binding.origin)
      return fetch(binding.loopbackOrigin + url.pathname + url.search, { ...options, headers: { ...Object.fromEntries(new Headers(options?.headers)), host: new URL(binding.origin).host } })
    } })
  const chain: any[] = [createOrgmasterMigrationGateMiddleware(root), auth,
    createProjedExternalMiddleware(runtime.projedUsers, undefined, 'users'), createUsersMiddleware(runtime.users),
    createProjedExternalMiddleware(runtime.greaseTrapQualifications, undefined, 'grease-trap'),
    createWorkbenchPreferenceMiddleware(root), createOrgmasterApiMiddleware(root), createOrgmasterGovernanceMiddleware(root)]
  const types: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' }
  server = createServer((request, response) => requestPath.run(new URL(request.url!, base).pathname, () => {
    const started = performance.now(), url = new URL(request.url!, base)
    response.once('finish', () => http.push({ phase, path: url.pathname, applicationId: url.searchParams.get('applicationId'), status: response.statusCode, milliseconds: +(performance.now() - started).toFixed(2) }))
    let nextIndex = 0
    const next = (error?: any) => {
      if (error) { response.writeHead(500, { 'content-type': 'application/json' }); response.end(JSON.stringify({ code: 'MIDDLEWARE_FAILURE' })); return }
      const middleware = chain[nextIndex++]
      if (middleware) return middleware(request, response, next)
      void (async () => {
        if (url.pathname.startsWith('/api/')) { response.writeHead(404, { 'content-type': 'application/json' }); response.end(JSON.stringify({ code: 'API_ROUTE_NOT_FOUND' })); return }
        const dist = resolve(root, 'dist'), candidate = resolve(dist, '.' + decodeURIComponent(url.pathname))
        let file = candidate.startsWith(dist + sep) ? candidate : resolve(dist, 'index.html')
        try { if (!(await stat(file)).isFile()) file = resolve(dist, 'index.html') } catch { file = resolve(dist, 'index.html') }
        const body = await readFile(file)
        response.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' }); response.end(body)
      })().catch(() => { response.writeHead(503); response.end('Static build unavailable') })
    }
    next()
  }))
  await new Promise<void>((yes, no) => { server!.once('error', no); server!.listen(14880, '127.0.0.1', yes) })
  console.log('DEV057_ORGMASTER_NORMAL_ENTRY_READY ' + base)
  // Edge follows a navigation redirect outside Playwright's first-request
  // route interception. A task-owned TLS forwarder preserves the real 302/303
  // chain, cookies and logical HTTPS issuer without changing system DNS/trust.
  tlsDirectory = await mkdtemp(resolve(root, '.codex-tmp/dev057-normal-entry-tls-'))
  const keyFile = resolve(tlsDirectory, 'key.pem'), certificateFile = resolve(tlsDirectory, 'certificate.pem')
  execFileSync('C:/Program Files/Git/usr/bin/openssl.exe', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes',
    '-keyout', keyFile, '-out', certificateFile, '-subj', '/CN=portal.example.invalid', '-days', '1'], { windowsHide: true, stdio: 'ignore' })
  tlsProxy = createTlsServer({ key: await readFile(keyFile), cert: await readFile(certificateFile) }, (request, response) => {
    void (async () => {
      const parts = []
      for await (const part of request) parts.push(Buffer.from(part))
      const upstream = await fetch(binding.loopbackOrigin + request.url, { method: request.method,
        headers: { ...request.headers, host: new URL(binding.origin).host } as any, redirect: 'manual',
        signal: AbortSignal.timeout(120000),
        ...(!['GET', 'HEAD'].includes(request.method!) ? { body: Buffer.concat(parts) } : {}) })
      const headers: any = Object.fromEntries(upstream.headers)
      for (const name of ['content-encoding', 'content-length', 'transfer-encoding', 'connection']) delete headers[name]
      if (upstream.headers.getSetCookie().length) headers['set-cookie'] = upstream.headers.getSetCookie()
      response.writeHead(upstream.status, headers); response.end(Buffer.from(await upstream.arrayBuffer()))
    })().catch(() => { response.writeHead(502); response.end('Fixture forwarder unavailable') })
  })
  await new Promise<void>((yes, no) => { tlsProxy!.once('error', no); tlsProxy!.listen(0, '127.0.0.1', yes) })
  const tlsPort = (tlsProxy.address() as any).port
  console.log('DEV057_OWNED_TLS_FORWARDER ' + tlsPort)
  browser = await chromium.launch({ channel: 'msedge', headless: true,
    args: ['--no-proxy-server', '--host-resolver-rules=MAP portal.example.invalid 127.0.0.1:' + tlsPort] })
  async function context(): Promise<BrowserContext> {
    const value = await browser!.newContext({ viewport: { width: 1440, height: 960 }, ignoreHTTPSErrors: true })
    value.on('request', request => {
      const url = new URL(request.url())
      browserRoutes.push({ origin: url.origin, path: url.pathname })
    })
    return value
  }
  async function checkpoint(name: string, page: Page) {
    await writeFile(resolve(output, name + '.txt'), await page.locator('body').innerText())
    await page.screenshot({ path: resolve(output, name + '.png'), fullPage: false })
  }
  async function prepareUiWorkspace(page?: Page, verifiedFixtureSession?: any) {
    try { await readCurrentWorkspaceVersion(root); return }
    catch (error: any) { assert.equal(error.code, 'WORKSPACE_INVALID') }
    assert.equal(process.env.DEV057_PREPARE_UI_FIXTURE, '1', 'Explicit isolated UI fixture preparation required')
    const manifest = await readPersistenceArtifact({ localPath: '', artifactKey: 'orgmaster-workspace.v1.json', artifactKind: 'workspace-manifest' })
    assert.deepEqual(Object.keys(manifest.payload), ['currentVersionId'])
    assert.equal(typeof manifest.payload.currentVersionId, 'string')
    const versionKey = 'orgmaster-versions/' + manifest.payload.currentVersionId + '.json'
    const stored = await readPersistenceArtifact({ localPath: '', artifactKey: versionKey, artifactKind: 'workspace-version' })
    assert.deepEqual(Object.keys(stored.payload).sort(), ['kind', 'state'])
    assert.deepEqual(Object.keys(stored.payload.state as any), ['employees'])
    const originalEmployees = (stored.payload.state as any).employees
    assert.ok(originalEmployees.every((employee: any) => Object.keys(employee).every(key => ['id', 'status'].includes(key))))
    const savedAt = new Date().toISOString()
    const state: any = { employees: originalEmployees.map((employee: any) => ({ name: employee.id, departmentIds: [], primaryAssignmentId: null, administrativeApproverOverrideEmployeeId: null, ...employee })),
      departments: [], roles: [], positions: [], assignments: [], members: [], roleCombinationRiskRules: [],
      organizationLevels: createDefaultOrganizationLevels(), organizationLayout: { mode: 'tree', showLevelGuides: true, positionYOverrides: {} },
      duties: [], dutyPositionRelations: [], processes: [], processNodes: [], processEdges: [], processNodeDutyLinks: [] }
    const document = createOrgDocumentFile(state, 'document', savedAt)
    assert.equal(parseOrgDocument(document).ok, true)
    for (const [index, original] of originalEmployees.entries()) for (const key of Object.keys(original)) assert.deepEqual((document.state.employees[index] as any)[key], original[key])
    const nextManifest = createWorkspaceManifest(manifest.payload.currentVersionId as string, savedAt)
    const cookie = page && (await page.context().cookies(base)).find(value => value.name === 'orgmaster_session')
    assert.ok(cookie || verifiedFixtureSession, 'Real SSO callback session required for fixture writer')
    const session = verifiedFixtureSession ?? await runtime.sessions!.findByHash(hashSessionToken(config.sessionHashPepper, cookie!.value))
    assert.ok(session && !session.revokedAt && session.principalId === binding.principalId && session.employeeId === binding.employeeId)
    const targetVersions = async () => {
      const value = []
      for (const application of ['ai-pdm', 'financial-management-system', 'grease-trap']) value.push(...(await admin.query('SELECT * FROM orgmaster_contract.read_portal_target_visibility_v1($1,$2)', [binding.principalId, application])).rows)
      return value
    }
    const externalBefore = await targetVersions()
    const principalInputs = async () => (await admin.query(`SELECT
      (SELECT md5(jsonb_agg(to_jsonb(owner) ORDER BY principal_id)::text) FROM orgmaster_core.principal_owners_v2 owner) owners,
      (SELECT md5(jsonb_agg(to_jsonb(subject) ORDER BY principal_id,principal_issuer,principal_subject)::text) FROM orgmaster_core.principal_subjects_v2 subject) subjects`)).rows
    const principalsBefore = await principalInputs()
    const ownInputs = async (database: any) => ({
      employees: ((await readPersistenceArtifact({ localPath: '', artifactKey: versionKey, artifactKind: 'workspace-version', database })).payload.state as any).employees
        .map((employee: any) => ({ employee_id: employee.id, employee_status: employee.status })),
      governance: (await database.query("SELECT canonical_sha256 FROM orgmaster_core.read_active_persistence_artifact_v1('orgmaster-governance.v3.json')")).rows,
      epoch: (await database.query('SELECT * FROM platform_contract.read_principal_auth_state_v3($1)', [binding.principalId])).rows,
    })
    await writeFile(resolve(output, 'ui-fixture-before-manifest.json'), manifest.raw)
    await writeFile(resolve(output, 'ui-fixture-before-document.json'), stored.raw)
    await withPersistenceActor({ principalId: session!.principalId, employeeId: session!.employeeId, issuer: session!.identityIssuer, subject: session!.identitySubject,
      bootstrap: false, sessionId: session!.id, principalAuthEpoch: session!.principalAuthEpoch!, authenticatedAt: session!.authenticatedAt!, assuranceLevel: session!.assuranceLevel }, () => withPersistenceTransaction(async () => {
      const database = currentPersistenceTransactionDatabase()
      const originalQuery = database.query.bind(database) as any
      ;(database as any).query = async (...args: any[]) => {
        try { return await originalQuery(...args) }
        catch (error: any) {
          sqlEvents.push({ phase: 'fixture-writer', sqlState: error.code,
            contractCode: /^[A-Z][A-Z0-9_]+$/.test(error.message) ? error.message : 'UNCLASSIFIED',
            routines: [...String(error.where ?? '').matchAll(/function (?:orgmaster_core\.)?([a-z0-9_]+)\(/g)].map(match => match[1]) })
          throw error
        }
      }
      const before = await ownInputs(database)
      await writePersistenceArtifacts([
        { artifactKey: 'orgmaster-workspace.v1.json', artifactKind: 'workspace-manifest', localPath: '', payload: nextManifest as any, raw: JSON.stringify(nextManifest), expectedRevision: manifest.revision },
        { artifactKey: versionKey, artifactKind: 'workspace-version', localPath: '', payload: document as any, raw: JSON.stringify(document), expectedRevision: stored.revision },
      ], { updatedBy: session!.principalId, reasonCode: 'dev057_isolated_ui_fixture_envelope', operationId: 'dev057-ui-fixture-' + randomBytes(12).toString('hex') })
      assert.deepEqual(await ownInputs(database), before, 'Cross-App identity/grants/epoch inputs must not change')
    }))
    assert.deepEqual(await targetVersions(), externalBefore, 'Target authorization versions must not change')
    assert.deepEqual(await principalInputs(), principalsBefore, 'Principal owner/provider rows must not change')
    assert.equal((await readCurrentWorkspaceVersion(root)).document.state.employees.length, originalEmployees.length)
    await writeFile(resolve(output, 'ui-fixture-repair-diff.json'), JSON.stringify({ writer: 'real SSO Principal/context fenced v3 artifact writer', employeeCount: originalEmployees.length,
      existingEmployeeFieldsPreserved: true, addedEmployeeFields: ['name=id', 'departmentIds=[]', 'primaryAssignmentId=null', 'administrativeApproverOverrideEmployeeId=null'],
      manifestAddedKeys: Object.keys(nextManifest).filter(key => !(key in manifest.payload)), documentAddedKeys: ['app', 'version=7', 'savedAt', 'state non-employee collections/layout'],
      identityGrantEpochInputsUnchanged: true, targetAuthorizationVersionsUnchanged: true, beforeManifestRevision: manifest.revision, beforeDocumentRevision: stored.revision }, null, 2))
    results.push({ uiFixturePreparation: 'native-writer-CAS', employeesPreserved: originalEmployees.length, crossAppInputsUnchanged: true })
    if (page) await page.reload({ waitUntil: 'domcontentloaded' })
  }
  async function inspectDirectory(page: Page, entrance: string) {
    for (let attempt = 0; attempt < 200 && !http.some(value => value.phase === phase && value.path === '/api/auth/jenfu-sso/callback' && value.status === 303); attempt++) await new Promise(done => setTimeout(done, 50))
    assert.ok(http.some(value => value.phase === phase && value.path === '/api/auth/jenfu-sso/callback' && value.status === 303), 'Native SSO callback must complete')
    const me = await page.request.get(base + '/api/auth/me')
    assert.equal(me.status(), 200)
    const identity = await me.json()
    assert.equal(identity.user.principalId, binding.principalId)
    assert.equal(identity.user.employeeId, binding.employeeId)
    results.push({ entrance, nativeCallback: 303, nativeSessionMe: 200, principalMatched: true, employeeMatched: true })
    await prepareUiWorkspace(page)
    await page.getByRole('navigation', { name: '功能清單' }).waitFor({ timeout: 120000 })
    const initialAll = process.env.DEV057_RESUME_UI === '1' ? page.waitForResponse(response => {
      const url = new URL(response.url()); return url.pathname === '/api/orgmaster/users/v1' && !url.searchParams.has('applicationId')
    }, { timeout: 120000 }) : null
    await page.getByRole('button', { name: /^角色治理/ }).click()
    await page.getByRole('tablist', { name: '子系統' }).waitFor({ timeout: 120000 })
    await page.waitForFunction(() => document.querySelector('.governance-users')?.getAttribute('aria-busy') === 'false', undefined, { timeout: 120000 })
    const counts: Record<string, number> = {}
    const snapshots: Record<string, any> = {}
    if (initialAll) {
      const response = await initialAll
      assert.equal(response.status(), 200); snapshots['全部'] = await response.json()
      counts['全部'] = await page.locator('.governance-users tbody tr').count()
      assert.equal(counts['全部'], snapshots['全部'].users.length)
      results.push({ entrance, continuation: 'Prior successful four-tab HTTP/UI evidence retained; only the affected equivalence/filters/roles/late-response cases continue',
        initialAll: 200, displayed: counts['全部'] })
    }
    const directoryResponse = (tab: string) => page.waitForResponse(response => {
      const url = new URL(response.url())
      return url.pathname === (tab === 'ProJED' ? '/api/orgmaster/projed-users/v1' : '/api/orgmaster/users/v1')
        && (tab === 'ProJED' || url.searchParams.get('applicationId') === (tab === 'AI-PDM' ? 'ai-pdm' : null))
    }, { timeout: 120000 })
    const normalizePdm = (snapshot: any) => snapshot.users.filter((user: any) => user.systems.some((system: any) => system.applicationId === 'ai-pdm'))
      .map((user: any) => { const { observedAt: _observedAt, ...relationship } = user.employeeRelationship ?? {}; return { ...user,
        employeeRelationship: relationship, systems: user.systems.filter((system: any) => system.applicationId === 'ai-pdm') } }).sort((left: any, right: any) => left.id.localeCompare(right.id))
    for (const tab of initialAll ? ['AI-PDM'] : ['AI-PDM', '全部', 'ProJED', 'AI-PDM']) {
      const before = http.length
      const started = performance.now()
      const responsePromise = directoryResponse(tab)
      await page.getByRole('tab', { name: tab, exact: true }).click()
      const response = await responsePromise
      assert.equal(response.status(), 200, entrance + '/' + tab + ' API status')
      snapshots[tab] = await response.json()
      await page.getByRole('tab', { name: tab, exact: true }).waitFor()
      await page.waitForFunction(() => document.querySelector('.governance-users')?.getAttribute('aria-busy') === 'false', undefined, { timeout: 120000 })
      assert.equal(await page.locator('.governance-users [role="alert"]').count(), 0, entrance + '/' + tab + ' reader failure')
      const displayed = await page.locator('.governance-users tbody tr').count()
      counts[tab] = displayed
      const requests = http.slice(before).filter(item => ['/api/orgmaster/users/v1', '/api/orgmaster/projed-users/v1'].includes(item.path))
      assert.ok(requests.length > 0 || tab === '全部', 'Expected normal UI directory request')
      assert.ok(requests.every(item => item.status === 200), 'Directory API must return 200')
      if (tab === 'AI-PDM') assert.ok(requests.every(item => item.applicationId === 'ai-pdm'))
      results.push({ entrance, tab, displayed, milliseconds: +(performance.now() - started).toFixed(2), requests })
      await checkpoint(entrance + '-' + tab.replaceAll('/', '-'), page)
    }
    await writeFile(resolve(output, entrance + '-directory-snapshots.json'), JSON.stringify(snapshots, null, 2))
    let sameDataPdmAllRowsEqual = true
    try { assert.deepEqual(normalizePdm(snapshots['AI-PDM']), normalizePdm(snapshots['全部'])) }
    catch {
      sameDataPdmAllRowsEqual = false
      verificationFailures.push({ entrance, case: 'same-data full-field equality', excluded: 'per-read employeeRelationship.observedAt only', snapshots: entrance + '-directory-snapshots.json' })
    }
    results.push({ entrance, sameDataPdmAllRowsEqual, pdmSetSha256: hash(JSON.stringify(normalizePdm(snapshots['AI-PDM']))), allUserCount: snapshots['全部'].users.length })
    if (process.env.DEV057_AFTER_METADATA !== '1') {
    const reload = await Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname === '/api/orgmaster/users/v1'
        && new URL(response.url()).searchParams.get('applicationId') === 'ai-pdm'),
      page.getByRole('button', { name: '重新載入', exact: true }).first().click(),
    ]).then(([response]) => response)
    assert.equal(reload.status(), 200)
    await page.waitForFunction(() => document.querySelector('.governance-users')?.getAttribute('aria-busy') === 'false')
    assert.equal(await page.locator('.governance-users tbody tr').count(), counts['AI-PDM'])
    }
    try {
    if (process.env.DEV057_AFTER_METADATA !== '1') {
    for (const status of ['ELIGIBLE', 'INELIGIBLE', 'DISABLED', 'all']) {
      await page.locator('.users-filters label').filter({ hasText: /^登入資格/ }).locator('select').selectOption(status)
      const expected = snapshots['AI-PDM'].users.filter((user: any) => status === 'all' || user.systems.some((system: any) => system.applicationId === 'ai-pdm' && system.status === status)).length
      assert.equal(await page.locator('.governance-users tbody tr').count(), expected)
      results.push({ entrance, qualificationFilter: status, displayed: expected })
    }
    }
    const search = page.getByPlaceholder('姓名、Email 或 Principal')
    const sample = snapshots['AI-PDM'].users.find((user: any) => user.displayName && user.email)
    assert.ok(sample, 'The native profile metadata must include the retained name/email sample')
    for (const field of ['displayName', 'email']) {
      const query = sample[field].toLocaleLowerCase()
      const expected = snapshots['AI-PDM'].users.filter((user: any) => [user.displayName, user.email, user.principalId, user.id].some(value => value?.toLocaleLowerCase().includes(query))).length
      await search.fill(sample[field])
      assert.equal(await page.locator('.governance-users tbody tr').count(), expected)
      assert.ok(expected > 0)
      results.push({ entrance, nativeProfileSearch: field, displayed: expected })
      await checkpoint(entrance + '-search-' + field, page)
    }
    await search.fill('')
    await search.fill('DEV057-NO-SUCH-SYNTHETIC-USER')
    await page.getByText('沒有符合條件的使用者。', { exact: true }).waitFor()
    await checkpoint(entrance + '-empty-search', page)
    results.push({ entrance, emptySearch: 'PASS', displayed: 0 })
    await search.fill('')
    await checkpoint(entrance + '-filtered-empty-restored', page)
    // Follow the shipped user-detail action to the real role page, then return.
    try {
    await page.locator('.governance-users tbody tr').first().getByRole('button', { name: /^查看 / }).click()
    const detail = page.getByRole('dialog')
    const pdmDetail = detail.locator('.users-app-detail').filter({ has: page.getByText('AI-PDM', { exact: true }) })
    const greaseResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/orgmaster/grease-trap-qualifications/v1')
    await pdmDetail.getByRole('button', { name: '查看角色', exact: true }).click()
    await page.getByRole('tablist', { name: '角色指派分頁' }).waitFor()
    assert.equal((await greaseResponse).status(), 200, 'Normal roles page must use the native grease qualification route')
    assert.equal(await page.locator('.governance-center [role="alert"]').count(), 0)
    await checkpoint(entrance + '-roles', page)
    results.push({ entrance, rolesDetailRoute: 'PASS', nativeGreaseRoute: 200 })
    } catch (error: any) {
      const message = String(error.message).split('\n')[0].replace(/https?:\/\/\S+/g, '<url>')
      verificationFailures.push({ entrance, case: 'normal roles page', message })
      results.push({ entrance, rolesDetailRoute: 'FAILED', message, fastSwitchContinues: true })
      await checkpoint(entrance + '-roles-failure', page).catch(() => {})
    }
    const allResponse = directoryResponse('全部')
    await page.getByRole('navigation', { name: '治理區段' }).getByRole('button', { name: '使用者管理', exact: true }).click()
    assert.equal((await allResponse).status(), 200)
    await page.waitForFunction(() => document.querySelector('.governance-users')?.getAttribute('aria-busy') === 'false')
    // Hold one genuine PDM response, finish ProJED and a newer PDM request,
    // then release the old response. No fabricated API payload is used.
    let releaseLate!: () => void, receivedLate!: () => void, completedLate!: () => void
    const releaseGate = new Promise<void>(resolve => { releaseLate = resolve })
    const received = new Promise<void>(resolve => { receivedLate = resolve })
    const completed = new Promise<void>(resolve => { completedLate = resolve })
    let delayed = false
    let oldResponseOutcome = 'pending'
    const pattern = '**/api/orgmaster/users/v1?applicationId=ai-pdm'
    const hold = async (route: any) => {
      if (delayed) return route.continue()
      delayed = true
      try { const response = await route.fetch(); assert.equal(response.status(), 200); receivedLate(); await releaseGate;
        await route.fulfill({ response }).then(() => { oldResponseOutcome = 'fulfilled after newer selection' }, () => { oldResponseOutcome = 'request cancelled by normal UI before old response release' }) }
      finally { completedLate() }
    }
    await page.route(pattern, hold)
    try {
      await page.getByRole('tab', { name: 'AI-PDM', exact: true }).click()
      let timeout: ReturnType<typeof setTimeout> | undefined
      try { await Promise.race([received, new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('Native delayed PDM response timeout')), 35000) })]) }
      finally { if (timeout) clearTimeout(timeout) }
      const projedResponse = directoryResponse('ProJED')
      await page.getByRole('tab', { name: 'ProJED', exact: true }).click()
      assert.equal((await projedResponse).status(), 200)
      await page.waitForFunction(() => document.querySelector('.governance-users')?.getAttribute('aria-busy') === 'false')
      const latestPdm = directoryResponse('AI-PDM')
      await page.getByRole('tab', { name: 'AI-PDM', exact: true }).click()
      assert.equal((await latestPdm).status(), 200)
      await page.waitForFunction(() => document.querySelector('.governance-users')?.getAttribute('aria-busy') === 'false')
      releaseLate(); await completed
      assert.equal(await page.getByRole('tab', { name: 'AI-PDM', exact: true }).getAttribute('aria-selected'), 'true')
      assert.equal(await page.locator('.governance-users tbody tr').count(), counts['AI-PDM'])
      results.push({ entrance, fastSwitchLateNativeResponse: 'PASS', oldResponseOutcome })
    } finally { releaseLate(); await page.unroute(pattern, hold) }
    } catch (error: any) {
      const message = String(error.message).split('\n')[0].replace(/https?:\/\/\S+/g, '<url>')
      verificationFailures.push({ entrance, case: 'independent UI controls', message })
      results.push({ entrance, independentUiControls: 'FAILED', message, apiConcurrencyContinues: true })
      await checkpoint(entrance + '-controls-failure', page).catch(() => {})
    }
    if (process.env.DEV057_CONCURRENCY === '1' && entrance === 'orgmaster') {
      for (const app of ['ai-pdm', 'all']) {
        const endpoint = base + '/api/orgmaster/users/v1' + (app === 'all' ? '' : '?applicationId=ai-pdm')
        const expectedHash = hash(JSON.stringify(normalizePdm(snapshots[app === 'all' ? '全部' : 'AI-PDM'])))
        const started = performance.now()
        const requests = await Promise.all(Array.from({ length: 4 }, async (_, index) => {
          const requestStarted = performance.now()
          try {
            const response = await page.request.get(endpoint, { timeout: 40000 })
            const payload = await response.json()
            return { index, status: response.status(), milliseconds: +(performance.now() - requestStarted).toFixed(2),
              users: payload.users?.length ?? null, normalizedPdmHash: response.status() === 200 ? hash(JSON.stringify(normalizePdm(payload))) : null }
          } catch (error: any) { return { index, status: null, milliseconds: +(performance.now() - requestStarted).toFixed(2), error: String(error.message).split('\n')[0].replace(/https?:\/\/\S+/g, '<url>') } }
        }))
        const passed = requests.every(request => request.status === 200 && request.normalizedPdmHash === expectedHash)
        results.push({ entrance, concurrency: 4, applicationId: app, sqlDeadline: 'unchanged 30 seconds', requests, passed,
          totalMilliseconds: +(performance.now() - started).toFixed(2) })
        if (!passed) verificationFailures.push({ entrance, case: 'four-way directory ' + app, requests })
        console.log(JSON.stringify({ event: 'four-way-directory', app, passed, requests }))
      }
    }
    results.push({ entrance, reload: process.env.DEV057_AFTER_METADATA === '1' ? 'REUSED_BEFORE110' : 'PASS', principalMatched: true, employeeMatched: true })
  }
  async function prepareGovernanceDraft(session: any) {
    assert.equal(process.env.DEV057_PREPARE_GOVERNANCE_FIXTURE, '1')
    const intentPath = resolve(output, 'ui-governance-writer-intent.json')
    await stat(intentPath).then(() => { throw new Error('Existing writer intent requires provider readback; never resend') }, (error: any) => { if (error.code !== 'ENOENT') throw error })
    const stored = await readPersistenceArtifact({ artifactKey: 'orgmaster-governance.v3.json', artifactKind: 'governance', localPath: '' })
    const document: any = structuredClone(stored.payload), draft = document.draft
    const original = structuredClone(document)
    const offlineCatalog = process.env.DEV057_CATALOG_OWNER_INPUT
    if (offlineCatalog) assert.equal(process.env.DEV057_GOVERNANCE_PLAN_ONLY, '1', 'Captured producer readback is offline validation only; a writer requires live native contracts')
    const catalogs = offlineCatalog ? await (async () => {
      const owner = JSON.parse(await readFile(offlineCatalog, 'utf8'))
      // The package contains a compact owner readback, not all SQL columns.
      // Offline only: validate the pinned immutable artifact independently,
      // then bind its version/hash/role identities to those observed rows.
      const publication = await readPublishedAiPdmRoleCatalog(root, 'ai-pdm.role-catalog.2026-10-10.v7')
      assert.equal(publication.catalogSha256, '4d624b16a58299a78bc3bac4b7f39f261ec2ba34ae604f06ed7cdb7a078e01f9')
      assert.equal(owner.readback.rows.length, publication.roles.length)
      for (const [index, role] of publication.roles.entries()) {
        const row = owner.readback.rows[index]
        assert.equal(row.catalog_sha256, publication.catalogSha256); assert.equal(row.catalog_version, publication.catalogVersion)
        assert.equal(row.stable_role_id, role.stableRoleId); assert.equal(row.role_code, role.roleCode)
      }
      return [createAiPdmRoleCatalog('valid', publication.publishedAt, publication), await readFinancialRoleCatalog('valid', root)]
    })() : await readApplicationRoleCatalogs(root)
    const source = await loadOrganizationSource(root)
    const evidenceHash = hash(stored.raw)
    const links = new Map<string, any>(draft.identityLinks.map((link: any) => [link.id, link]))
    for (const link of draft.identityLinks) if (!('validTo' in link)) link.validTo = null
    draft.principalAdmissions.forEach((admission: any, index: number) => {
      const link = links.get(admission.identityLinkId)
      assert.ok(link && ['human_personal', 'human_privileged'].includes(admission.accountType))
      const defaults = { id: 'dev057-ui-admission-' + index, principalFingerprintSha256: principalFingerprintSha256(link.issuer, link.subject),
        issuerFingerprintSha256: issuerFingerprintSha256(link.issuer), evidenceRefSha256: evidenceHash,
        sharedRetirementState: 'not_applicable', recordedAt: draft.updatedAt }
      for (const [key, value] of Object.entries(defaults)) if (!(key in admission)) admission[key] = value
    })
    // External role definitions belong to the live producer contract; this only
    // removes the fixture's illegal draft definition, never a published grant.
    draft.applicationRoles = draft.applicationRoles.filter((role: any) => role.applicationId === 'orgmaster')
    draft.roleAssignments.forEach((assignment: any, index: number) => {
      if (!('id' in assignment)) assignment.id = 'dev057-ui-assignment-' + index
      if (!('validTo' in assignment)) assignment.validTo = null
      if (!('basis' in assignment)) assignment.basis = 'manual'
      if (!('sources' in assignment)) assignment.sources = []
      if (assignment.applicationId === 'orgmaster') {
        const role = draft.applicationRoles.find((value: any) => value.id === assignment.roleId)
        assert.ok(role)
        Object.assign(assignment, { catalogVersion: null, roleCodeSnapshot: role.code, roleNameSnapshot: role.name, effectState: 'orgmaster-enforced' })
      } else {
        const catalog = catalogs.find(value => value.applicationId === assignment.applicationId)
        const role = catalog?.roles.find(value => value.stableRoleId === assignment.roleId)
        assert.ok(catalog && role, 'The native producer must provide the original draft role')
        Object.assign(assignment, { catalogVersion: catalog.catalogVersion, roleCodeSnapshot: role.code, roleNameSnapshot: role.displayName, effectState: 'not-synchronized' })
      }
    })
    const issues = validateDocumentV3(document, source, catalogs)
    assert.deepEqual(issues, [], 'The full production validator must accept the repaired draft')
    const unchangedDocument = ({ draft: _draft, ...rest }: any) => rest
    assert.deepEqual(unchangedDocument(document), unchangedDocument(original))
    assert.deepEqual(draft.administration, original.draft.administration)
    for (const [index, link] of original.draft.identityLinks.entries()) for (const key of Object.keys(link)) assert.deepEqual(draft.identityLinks[index][key], link[key])
    for (const [index, assignment] of original.draft.roleAssignments.entries()) for (const key of ['id','employeeId','applicationId','roleId','scope','status','validFrom','subjectKind','targetPrincipalId']) if (key in assignment) assert.deepEqual(draft.roleAssignments[index][key], assignment[key])
    await writeFile(resolve(output, 'ui-governance-candidate.json'), JSON.stringify(document, null, 2))
    if (process.env.DEV057_GOVERNANCE_PLAN_ONLY === '1') {
      const plan = { status: 'VALIDATED_ONLY_NO_WRITE', catalogSource: offlineCatalog ? 'captured producer owner readback; live writer forbidden' : 'live native contracts', issueCount: issues.length, publishedPolicyUnchanged: true,
        employeesUnchanged: true, originalIdentityLinkFieldsPreserved: true, originalAssignmentScopeStatusTargetsPreserved: true,
        catalogs: catalogs.map(catalog => ({ applicationId: catalog.applicationId, catalogVersion: catalog.catalogVersion, payloadHash: catalog.payloadHash, roles: catalog.roles.length })) }
      await writeFile(resolve(output, 'ui-governance-plan.json'), JSON.stringify(plan, null, 2))
      results.push(plan)
      return
    }
    const ownerDigests = async () => {
      const values = []
      for (const app of ['ai-pdm','financial-management-system','grease-trap']) values.push({ applicationId: app, rows: (await admin.query('SELECT * FROM orgmaster_contract.read_portal_target_visibility_v1($1,$2)', [binding.principalId, app])).rows })
      return { readAt: new Date().toISOString(), snapshot: 'owner connection outside writer transaction', values }
    }
    const ownerBefore = await ownerDigests()
    const operationId = 'dev057-ui-governance-' + randomBytes(12).toString('hex')
    await writeFile(resolve(output, 'ui-governance-original.raw.json'), stored.raw, { flag: 'wx' })
    await writeFile(intentPath, JSON.stringify({ operationId, expectedRevision: stored.revision, status: 'SUBMITTED_UNKNOWN_UNTIL_PROVIDER_READBACK', ownerBefore, validatedIssueCount: 0 }, null, 2), { flag: 'wx' })
    const ownInputs = async (database: any) => {
      const governance = await readPersistenceArtifact({ artifactKey: 'orgmaster-governance.v3.json', artifactKind: 'governance', localPath: '', database })
      const workspace = await readPersistenceArtifact({ artifactKey: 'orgmaster-versions/current.json', artifactKind: 'workspace-version', localPath: '', database })
      return { published: unchangedDocument(governance.payload), workspaceRevision: workspace.revision,
        principal: (await database.query('SELECT * FROM orgmaster_contract.read_ai_pdm_active_principal_accounts_v1($1)', [binding.principalId])).rows,
        epoch: (await database.query('SELECT * FROM platform_contract.read_principal_auth_state_v3($1)', [binding.principalId])).rows }
    }
    await withPersistenceActor({ principalId: session.principalId, employeeId: session.employeeId, issuer: session.identityIssuer, subject: session.identitySubject,
      bootstrap: false, sessionId: session.id, principalAuthEpoch: session.principalAuthEpoch, authenticatedAt: session.authenticatedAt, assuranceLevel: session.assuranceLevel }, () => withPersistenceTransaction(async () => {
      const database = currentPersistenceTransactionDatabase()
      const before = await ownInputs(database)
      await writeFile(resolve(output, 'ui-governance-transaction-before.json'), JSON.stringify(before, null, 2))
      await writePersistenceArtifacts([{ artifactKey: 'orgmaster-governance.v3.json', artifactKind: 'governance', localPath: '', payload: document, raw: JSON.stringify(document), expectedRevision: stored.revision }],
        { operationId, reasonCode: 'dev057_isolated_ui_draft_metadata', updatedBy: session.principalId })
      assert.deepEqual(await ownInputs(database), before)
      await writeFile(resolve(output, 'ui-governance-transaction-proof.json'), JSON.stringify({ operationId, publishedEmployeePrincipalEpochUnchanged: true, beforeCommit: true }, null, 2))
    }))
    const ownerAfter = await ownerDigests()
    assert.deepEqual(ownerAfter.values, ownerBefore.values)
    const readback = await readPersistenceArtifact({ artifactKey: 'orgmaster-governance.v3.json', artifactKind: 'governance', localPath: '' })
    assert.deepEqual(readback.payload, document)
    await writeFile(resolve(output, 'ui-governance-commit-readback.json'), JSON.stringify({ operationId, status: 'COMMITTED_PROVIDER_READBACK', revision: readback.revision,
      publishedEmployeePrincipalEpochUnchanged: true, ownerBefore, ownerAfter, ownerTargetDigestsEqualAcrossSeparateSnapshots: true }, null, 2))
    results.push({ governanceFixturePreparation: 'native-v3-CAS-draft-metadata-only', publishedPolicyUnchanged: true })
  }
  if (['fixture','governance-fixture'].includes(entranceSelection)) {
    // Owner-fixture preparation may reuse an already provider-created SSO
    // session from this exact Principal/pair. Exclude SQL helper session hashes;
    // no token/cookie or new session is created by this path.
    const existing = (await admin.query(`SELECT session_id_hash FROM orgmaster_core.app_sessions
      WHERE principal_id=$1 AND employee_id=$2 AND identity_issuer=$3 AND identity_subject=$4
        AND revoked_at IS NULL AND expires_at>CURRENT_TIMESTAMP AND session_schema_version=2 AND epoch_kind='principal'
        AND session_id_hash ~ '^[a-f0-9]{64}$' AND session_id_hash !~ '^0{32}'
        AND issued_at>CURRENT_TIMESTAMP-interval '1 hour' ORDER BY issued_at DESC LIMIT 1`,
      [binding.principalId,binding.employeeId,binding.identityIssuer,binding.identitySubject])).rows[0]
    assert.ok(existing, 'Existing real SSO session from this fixture required')
    const session = await runtime.sessions!.findByHash(existing.session_id_hash)
    assert.ok(session)
    const admission = await runtime.sessions!.readAdmissionState!(session.id)
    assert.equal(admission.admissionValid, true)
    assert.equal(admission.authEpoch, session.principalAuthEpoch)
    if (entranceSelection === 'fixture') await prepareUiWorkspace(undefined, session)
    else await prepareGovernanceDraft(session)
  }
  const entranceFailures: any[] = []
  async function runEntrance(entrance: string, run: () => Promise<void>) {
    try { await run() } catch (error: any) {
      const message = String(error.message).split('\n')[0].replace(/https?:\/\/\S+/g, '<url>')
      const failedAt = new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-')
      entranceFailures.push({ entrance, message })
      await writeFile(resolve(output, entrance + '-failure-' + failedAt + '.json'), JSON.stringify({ entrance, message, results, http, sqlEvents, browserRoutes }, null, 2))
      if (browser) for (const [index, page] of browser.contexts().flatMap(value => value.pages()).entries()) {
        const body = await page.locator('body').innerText({ timeout: 2000 }).catch(() => null)
        if (body !== null) await writeFile(resolve(output, entrance + '-failure-' + index + '.txt'), body)
        await page.screenshot({ path: resolve(output, entrance + '-failure-' + index + '.png'), fullPage: true, timeout: 5000 }).catch(() => {})
      }
      for (const value of browser?.contexts() ?? []) await value.close()
      results.push({ entrance, status: 'FAILED', message })
      console.log(JSON.stringify({ entrance, state: 'FAILED', message, independentEntranceContinues: true }))
    }
  }
  if (['both', 'platform'].includes(entranceSelection)) await runEntrance('platform', async () => {
  phase = 'platform-entry'
  const portalContext = await context(), portal = await portalContext.newPage()
  portal.setDefaultTimeout(120000)
  await portal.goto(binding.origin + binding.loginPath + '?returnTo=/', { waitUntil: 'domcontentloaded' })
  await checkpoint('platform-before-launch', portal)
  const entry = portal.locator('a[href*="/api/apps/orgmaster/launch"]').first()
  await entry.waitFor()
  const target = await Promise.all([portalContext.waitForEvent('page', { timeout: 30000 }), entry.click()]).then(([page]) => page)
  await target.waitForURL(url => url.origin === base, { timeout: 120000 })
  await inspectDirectory(target, 'platform')
  await portalContext.close()
  })

  if (['both', 'orgmaster'].includes(entranceSelection)) await runEntrance('orgmaster', async () => {
  phase = 'orgmaster-entry'
  const directContext = await context(), direct = await directContext.newPage()
  direct.setDefaultTimeout(120000)
  await direct.goto(binding.origin + binding.loginPath + '?returnTo=' + encodeURIComponent(binding.metricsPath), { waitUntil: 'domcontentloaded' })
  await direct.goto(base, { waitUntil: 'domcontentloaded' })
  await direct.getByRole('button', { name: '使用 Google 登入', exact: true }).waitFor()
  await checkpoint('orgmaster-before-login', direct)
  await direct.getByRole('button', { name: '使用 Google 登入', exact: true }).click()
  await inspectDirectory(direct, 'orgmaster')
  const unauthorized = await (await browser.newContext()).request.get(base + '/api/orgmaster/users/v1?applicationId=ai-pdm')
  assert.equal(unauthorized.status(), 401)
  results.push({ unauthenticatedDirectory: 401 })
  await directContext.close()
  })
  if (entranceFailures.length) throw new Error('Normal entry failures: ' + entranceFailures.map(value => value.entrance).join(', '))
  if (verificationFailures.length) {
    await writeFile(resolve(output, 'verification-failures.json'), JSON.stringify({ verificationFailures, results, http, sqlEvents }, null, 2))
    throw new Error('Verification cases failed: ' + verificationFailures.map(value => value.case).join(', '))
  }
  const metrics = ['fixture','governance-fixture'].includes(entranceSelection) ? null : await (await fetch(binding.loopbackOrigin + binding.metricsPath, {signal:AbortSignal.timeout(10000)})).json()
  const evidence = JSON.stringify({ scope: 'ISOLATED_SYNTHETIC_NORMAL_SSO', entranceSelection, sourceRevision,
    scriptSha256: hash(await readFile(resolve(root, 'scripts/test-dev057-target-login-normal-entry.ts'))),
    executedBundleSha256: hash(await readFile(new URL(import.meta.url))), referenceServer,
    sourceBinding: 'Integration bundle executes production modules with the documented fixture transport; reference server bundle is independently hash-bound', database: binding.database, migrations,
    fixtureIdentity: { principalId: binding.principalId, employeeId: binding.employeeId }, results, http, sqlEvents,
    brokerMetrics: metrics, frontendSha256: hash(await readFile(resolve(root, 'dist/index.html'))), cleanup: 'Only owned 14880 server/browser/TLS-forwarder/pool; Platform retained fixture untouched' }, null, 2)
  await writeFile(resolve(output, 'result.json'), evidence)
  await writeFile(resolve(output, 'result-' + entranceSelection + '.json'), evidence)
  console.log(JSON.stringify({ state: 'PASS', results, output }))
} catch (error: any) {
  const message = String(error.message).split('\n')[0].replace(/https?:\/\/\S+/g, '<url>')
  const failedAt = new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-')
  const failure = JSON.stringify({ phase, name: error.name, message, migrations, results, http, sqlEvents, browserRoutes }, null, 2)
  await writeFile(resolve(output, 'failure.json'), failure, { flag: 'wx' }).catch(async (writeError: any) => {
    if (writeError.code !== 'EEXIST') throw writeError
    await writeFile(resolve(output, 'failure-' + failedAt + '.json'), failure)
  })
  if (browser) for (const [index, page] of browser.contexts().flatMap(value => value.pages()).entries()) {
    const body = await page.locator('body').innerText({ timeout: 2000 }).catch(() => null)
    if (body !== null) await writeFile(resolve(output, 'failure-' + index + '.txt'), body).catch(() => {})
    await page.screenshot({ path: resolve(output, 'failure-' + index + '.png'), fullPage: true, timeout: 5000 }).catch(() => {})
  }
  console.log(JSON.stringify({ state: 'FAILED', phase, message, output }))
  process.exitCode = 1
} finally {
  await browser?.close()
  if (server) { server.closeAllConnections(); await new Promise<void>(done => server!.close(() => done())) }
  if (tlsProxy) { tlsProxy.closeAllConnections(); await new Promise<void>(done => tlsProxy!.close(() => done())) }
  if (tlsDirectory) {
    assert.equal(dirname(tlsDirectory), resolve(root, '.codex-tmp'))
    assert.ok(tlsDirectory.startsWith(resolve(root, '.codex-tmp/dev057-normal-entry-tls-')))
    await rm(tlsDirectory, { recursive: true })
  }
  await closeOrgmasterDatabase()
  await admin.end()
}
