import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { readFile, realpath } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { request } from 'playwright'
import pg from 'pg'
import { signLocalRequest, verifyLocalResponse } from '../contracts/local-principal-sandbox/v1/protocol.mjs'
import { ADMIN_SCOPE_ENTRY, FMS_PROJECTION_CURRENT, FULL_ACCESS_ENTRY, GREASE_TRAP_ENTRY } from './lib/dev070-fms-projection-current-migration.mjs'
import { unwrapMigrationTransaction } from './lib/dev040-orgmaster-independent-release.mjs'
import { executeMigration, insertLedger } from './lib/dev060-local-native-bootstrap-owner.mjs'
import { fullAccessDefinitionBindings } from '../src/governance/administrativeDefinitions.ts'

const root = fileURLToPath(new URL('../', import.meta.url))
const platform = path.resolve(root, '../Jenfu-Platform')
const origin = 'http://localhost:1010'
const portal = 'http://localhost:1000'
const databaseName = 'jenfu_local_shared_daily'
const principalId = 'local-active'
const employeeId = 'employee-local-active'
const issuer = 'urn:jenfu:local-principal-sandbox'
const employeeName = '1010 本機合成登入身分'
const jsonFile = async filename => JSON.parse(await readFile(filename, 'utf8'))

async function readTarget() {
  const binding = await jsonFile(path.join(platform, '.dev-local-daily.local.json'))
  const { describeDailyTarget } = await import(pathToFileURL(path.join(platform, 'scripts/dev-local-daily.mjs')))
  const { suite, target, targetDigest } = await describeDailyTarget(platform, binding)
  const app = suite.applications.orgmaster
  assert.equal(targetDigest, binding.targetDigest, 'daily binding changed')
  assert.equal(suite.sandboxId, 'shared-daily')
  assert.equal(target.cluster.port, 51870)
  assert.equal(app.config.origin, origin)
  assert.equal(app.config.platformOrigin, portal)
  assert.equal(app.config.databaseName, databaseName)
  const runtimeDb = new URL(app.config.databaseUrl)
  assert.ok(['postgresql:', 'postgres:'].includes(runtimeDb.protocol) && runtimeDb.hostname === '127.0.0.1' &&
    runtimeDb.port === '51870' && runtimeDb.pathname === '/' + databaseName, 'runtime database target mismatch')
  assert.equal(await realpath(root), await realpath(app.worktree))
  const profile = await jsonFile(path.join(target.profileRoot, 'control/orgmaster-runtime.json'))
  assert.equal(profile.sandboxId, suite.sandboxId)
  const identities = profile.fixture.scenarios.filter(row => row.scenarioId === 'active' || row.principalId === principalId || row.employeeId === employeeId)
  assert.equal(identities.length, 1)
  const [identity] = identities
  assert.ok(identity.scenarioId === 'active' && identity.principalId === principalId && identity.employeeId === employeeId &&
    identity.identityIssuer === issuer && identity.identitySubject === principalId && identity.accountType === 'human_personal')
  return { target, config: app.config, profile }
}

async function login(client) {
  for (let attempt=0; ; attempt++) {
    try { return await loginOnce(client) }
    catch (error) {
      if (attempt >= 2 || !/503|ECONNREFUSED|socket hang up|Timeout|auth_server_not_configured/.test(String(error.message))) throw error
      await new Promise(resolve=>setTimeout(resolve,2000))
    }
  }
}

async function loginOnce(client) {
  const mode = await client.get(origin + '/api/auth/mode', { maxRedirects: 0 })
  assert.equal(mode.status(),200,'1010 auth/mode: '+mode.status())
  assert.equal((await mode.json()).authMode, 'local_principal_sandbox')
  const login = await client.post(portal + '/api/local-sandbox/login', { data: { scenarioId: 'active' }, headers: { origin: portal }, maxRedirects: 0 })
  assert.equal(login.status(), 200, 'local Portal login failed')
  let url = new URL('/api/auth/local-sandbox/start?returnTo=/', origin)
  for (let step = 0; step < 8; step++) {
    const response = await client.get(url.href, { maxRedirects: 0 })
    if (response.status() === 200 && url.origin === origin && url.pathname === '/') break
    assert.ok([302, 303, 307].includes(response.status()), 'local SSO failed at ' + url.pathname + ': ' + response.status() + ' ' + (await response.json().catch(()=>({}))).code)
    url = new URL(response.headers().location, url)
    assert.ok([origin, portal].includes(url.origin) && !url.username && !url.password, 'unexpected SSO origin')
  }
  const me = await client.get(origin + '/api/auth/me', { maxRedirects: 0 })
  assert.equal(me.status(), 200, '1010 auth/me: ' + me.status())
  const { user } = await me.json()
  assert.ok(user.principalId === principalId && user.employeeId === employeeId, 'unexpected local session')
}

async function withOwner(target, profile, work) {
  const { inspectLocalPostgresCluster } = await import(pathToFileURL(path.join(platform, 'scripts/lib/dev021-local-postgres-cluster.mjs')))
  const cluster = await inspectLocalPostgresCluster({ taskRoot: target.clusterRoot })
  assert.ok(cluster.sandboxId === target.sandboxId && cluster.postmaster.port === 51870 &&
    cluster.postmaster.dataDirectory === target.cluster.dataDirectory && cluster.root === target.clusterRoot, 'owner cluster mismatch')
  const db = new pg.Client({ ...cluster.adminConnection, database: databaseName, application_name: 'orgmaster-1010-initialize' })
  try {
    await db.connect()
    await verifyDatabaseTarget(db, profile.generation)
    const { rows: [identity] } = await db.query(`SELECT session_user, current_user, current_setting('data_directory') AS directory,
      (SELECT rolSuper FROM pg_roles WHERE rolname=session_user) AS operator`)
    assert.ok(identity.session_user === 'postgres' && identity.current_user === 'postgres' && identity.operator &&
      path.resolve(identity.directory) === path.resolve(cluster.postmaster.dataDirectory), 'owner identity mismatch')
    return await work(db)
  } finally { await db.end() }
}

// Only called through readTarget + withOwner for the verified 1010 daily profile.
async function installGreaseTrap(db, rehearse) {
  const revision = execFileSync('git', ['-C',root,'rev-parse','HEAD'], {encoding:'utf8'}).trim()
  const digest = bytes => createHash('sha256').update(bytes).digest('hex')
  const files = ['001_cases.sql', '002_platform_sessions.sql']
  const consumer = path.resolve(root, '../Grease-Trap-Design-System')
  const consumerSql = files.map(file => execFileSync('git',['-C',consumer,'show','HEAD:db/migrations/'+file],{encoding:'utf8'}))
  const entries = [GREASE_TRAP_ENTRY, {version:'dev038-orgmaster-079', path:'db/migrations/079_dev038_grease_trap_administrator.sql'}]
  await db.query('BEGIN')
  try {
    await db.query("SET LOCAL lock_timeout='5s'")
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended('orgmaster:local-1010-grease-install',0))")
    const before = await db.query("SELECT * FROM orgmaster_contract.v_portal_app_visibility_v1 WHERE application_id <> 'grease-trap' ORDER BY 1,2,3,4,5")
    const {rows:[current]} = await db.query("SELECT to_regprocedure('grease_trap_contract.invalidate_principal_sessions_v1(text)') AS consumer")
    if (!current.consumer) {
      await db.query('CREATE ROLE jenfu_grease_trap_migrator NOLOGIN; CREATE ROLE jenfu_grease_trap_runtime NOLOGIN')
      await db.query('CREATE SCHEMA grease_trap_core AUTHORIZATION jenfu_grease_trap_migrator; CREATE SCHEMA grease_trap_contract AUTHORIZATION jenfu_grease_trap_migrator')
      await db.query('SET LOCAL ROLE jenfu_grease_trap_migrator')
      for (const sql of consumerSql) await db.query(sql)
      await db.query('GRANT USAGE ON SCHEMA grease_trap_core,grease_trap_contract TO jenfu_grease_trap_runtime; GRANT USAGE ON SCHEMA grease_trap_contract TO jenfu_orgmaster_migrator,jenfu_platform_migrator')
      await db.query('RESET ROLE')
    }
    for (const entry of entries) {
      const bytes = execFileSync('git',['-C',root,'show',revision+':'+entry.path])
      const sql = unwrapMigrationTransaction(bytes)
      const appliedSha256 = digest(sql)
      if (entry.appliedSha256) assert.equal(appliedSha256,entry.appliedSha256)
      const ledger = await db.query('SELECT checksum_sha256 FROM orgmaster_core.schema_migrations WHERE version=$1',[entry.version])
      if (ledger.rowCount) { assert.equal(ledger.rows[0].checksum_sha256,appliedSha256); continue }
      await db.query('SET LOCAL ROLE jenfu_orgmaster_migrator')
      await db.query(sql)
      await insertLedger(db,{owner:'orgmaster',version:entry.version,name:path.basename(entry.path,'.sql').slice(4),appliedSha256},revision)
      await db.query('RESET ROLE')
    }
    const after = await db.query("SELECT * FROM orgmaster_contract.v_portal_app_visibility_v1 WHERE application_id <> 'grease-trap' ORDER BY 1,2,3,4,5")
    assert.deepEqual(after.rows,before.rows)
    await db.query(rehearse ? 'ROLLBACK' : 'COMMIT')
    console.log(rehearse ? '1010 schema rehearsal rolled back' : '1010 schema installed and verified')
  } catch (error) { await db.query('ROLLBACK'); throw error }
}

async function inspectSchema(db) {
  const { rows } = await db.query(`SELECT version FROM orgmaster_core.schema_migrations ORDER BY version`)
  const required = await db.query(`SELECT to_regprocedure('orgmaster_core.administrative_definition_current_v2(text,jsonb)') IS NOT NULL AS definitions,
    to_regprocedure('orgmaster_core.read_fms_authority_at_v1(text,text,timestamptz)') IS NOT NULL AS fms,
    to_regprocedure('orgmaster_contract.read_portal_orgmaster_visibility_v1(text,text)') IS NOT NULL AS portal`)
  const relays = await db.query(`SELECT owner,purpose,enabled,provider_issuer,db_session_user
    FROM orgmaster_core.workload_principal_bindings WHERE purpose IN ('managed-identity-lifecycle','principal-lifecycle-invalidation') ORDER BY owner`)
  return { ledger: rows.map(row => row.version), ...required.rows[0], relays: relays.rows }
}

async function readLegacyPlan(db, includeRevoked = false) {
  const result = await db.query(`WITH policy AS (
      SELECT orgmaster_core.read_administration_publication_v1()->'policy' AS value
    ), legacy AS (
      SELECT item FROM policy, jsonb_array_elements(value->'roleAssignments') item
      WHERE (item->>'applicationId',item->>'roleId') IN
        (('orgmaster','role-orgmaster-admin'),('ai-pdm','role-pdm-admin'),('ai-pdm','role-system-admin'),
         ('financial-management-system','role-owner'))
        AND (item->>'status'='active' OR $3 AND item->>'status'='revoked') AND (item->>'validFrom')::timestamptz<=now()
        AND ($3 AND item->>'status'='revoked' OR (item->>'validTo') IS NULL OR (item->>'validTo')::timestamptz>now())
    )
    , mapped AS (SELECT item, ARRAY(SELECT DISTINCT principal_id FROM orgmaster_contract.v_active_principal_accounts_v1
        WHERE employee_id=item->>'employeeId' AND employee_status='active' AND principal_issuer=$1
          AND (item->>'targetPrincipalId' IS NULL OR principal_id=item->>'targetPrincipalId')
        ORDER BY principal_id) AS principals FROM legacy)
    SELECT item->>'applicationId' AS application, item->>'id' AS appointment, item->>'roleId' AS role,
      item->>'status' AS legacy_status, item->>'employeeId' AS employee, item->>'validTo' AS expiry, principals,
      EXISTS(SELECT 1 FROM orgmaster_contract.v_application_administrator_grants_v1 g
        JOIN orgmaster_core.administrative_command_receipts_v1 receipt ON receipt.result->'grantIds' ? g.grant_id::text
        WHERE cardinality(principals)=1 AND g.principal_id=principals[1] AND g.employee_id=item->>'employeeId'
          AND g.application_id=item->>'applicationId' AND g.valid_until IS NOT DISTINCT FROM
            CASE WHEN item->>'status'='revoked' AND item->>'id'=ANY($4::text[]) THEN NULL ELSE (item->>'validTo')::timestamptz END
          AND g.role_definition_hash=$2::jsonb->g.application_id->>'roleDefinitionHash'
          AND g.catalog_version=$2::jsonb->g.application_id->>'catalogVersion'
          AND g.catalog_content_sha256=$2::jsonb->g.application_id->>'contentSha256'
          AND g.stable_role_id=$2::jsonb->g.application_id->>'stableRoleId'
          AND orgmaster_core.administration_receipt_response_v1(receipt.result)->>'activation'='acknowledged') AS replacement_effective
    FROM mapped ORDER BY application,appointment`, [issuer, fullAccessDefinitionBindings, includeRevoked, transfers.map(([id])=>id)])
  return result.rows
}

async function installFullAccess(db, verifyOnly) {
  const sourceRevision = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
  const hash = value => createHash('sha256').update(value).digest('hex')
  const pending = []
  for (const entry of [FMS_PROJECTION_CURRENT, ADMIN_SCOPE_ENTRY, FULL_ACCESS_ENTRY]) {
    const existing = await db.query('SELECT checksum_sha256 FROM orgmaster_core.schema_migrations WHERE version=$1', [entry.version])
    if (existing.rowCount) {
      assert.equal(existing.rows[0].checksum_sha256, entry.appliedSha256)
      continue
    }
    const bytes = execFileSync('git', ['-C', root, 'show', sourceRevision + ':' + entry.path])
    const sql = unwrapMigrationTransaction(bytes)
    assert.equal(hash(bytes), entry.sourceSha256)
    assert.equal(hash(sql), entry.appliedSha256)
    pending.push({ ...entry, owner: 'orgmaster', name: path.basename(entry.path, '.sql').slice(4), sql })
  }
  await db.query('BEGIN')
  try {
    await db.query('SET LOCAL ROLE jenfu_orgmaster_migrator')
    await db.query('SET LOCAL search_path TO pg_catalog, orgmaster_core, orgmaster_contract, public')
    for (const entry of pending) await db.query(entry.sql)
  } finally { await db.query('ROLLBACK') }
  if (!verifyOnly) {
    for (const entry of pending) await executeMigration(db, entry, sourceRevision)
  }
  return pending.map(row => row.version)
}

async function installUserDirectory(db, verifyOnly) {
  const sourceRevision = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
  const bindings = [
    ['071_dev057_all_user_directory', '1d62ade3e30a487d4b22439c10dd6a67db59291ccca2f1eefd5a8b9c1d55144d', 'da4bd59644f1bd66f71fe75f878bc08c274d74db451776915e2bba9fa5cfa9d4'],
    ['072_dev057_user_directory_optimized_grants', '30557828dc97ea11ac74a55dfd7b51dde01f7f09016bfca43a3c931164c246b9', 'c2d6d66989f23b9ce149fce104e985a4c31212e88b089d844d560f3fd1e6f08d'],
    ['073_dev057_bulk_principal_mapping_counts', 'd50d40ac401b4cc0137d760374972c89f1da4383862ede9fd1f1c6d189dcbf45', 'e9d12647d530e3b7b8166fa95662b677a64b94afa474787240feb2ad85743ff9'],
    ['074_dev057_materialize_active_principal_publication', '07edbcd4e68e8494c9c7a59ef25bc6b45c9f53ba6e632f6414e672e56bbc27a4', '747c54177b55d1e6135534059d35b75b8e3c06b226db67ab9da9dc74b04fef15'],
  ]
  const pending = []
  for (const [name, sourceSha256, appliedSha256] of bindings) {
    const migrationPath = 'db/migrations/' + name + '.sql', version = 'dev057-orgmaster-' + name.slice(0, 3)
    const bytes = execFileSync('git', ['-C', root, 'show', sourceRevision + ':' + migrationPath])
    const sql = unwrapMigrationTransaction(bytes)
    assert.equal(createHash('sha256').update(bytes).digest('hex'), sourceSha256)
    assert.equal(createHash('sha256').update(sql).digest('hex'), appliedSha256)
    const existing = await db.query('SELECT checksum_sha256 FROM orgmaster_core.schema_migrations WHERE version=$1', [version])
    if (existing.rowCount) { assert.equal(existing.rows[0].checksum_sha256, appliedSha256); continue }
    pending.push({ owner: 'orgmaster', version, path: migrationPath, name: name.slice(4), sql, appliedSha256 })
  }
  await db.query('BEGIN')
  try {
    await db.query('SET LOCAL ROLE jenfu_orgmaster_migrator')
    for (const entry of pending) await db.query(entry.sql)
  } finally { await db.query('ROLLBACK') }
  if (!verifyOnly) for (const entry of pending) await executeMigration(db, entry, sourceRevision)
  // The fixed shared-daily profile predates ProJED's V2 ownership registry.
  // Keep its Employee-only metadata source local; never install sibling schema.
  if (!(await db.query("SELECT to_regclass('orgmaster_core.principal_owners_v2') IS NOT NULL AS present")).rows[0].present) {
    const migrationPath = 'db/migrations/local/051_dev057_1010_user_directory.sql'
    const sql = unwrapMigrationTransaction(execFileSync('git', ['-C', root, 'show', sourceRevision + ':' + migrationPath]))
    const entry = { owner: 'orgmaster', version: 'local-dev057-orgmaster-051', name: 'dev057_1010_user_directory', path: migrationPath, sql,
      appliedSha256: createHash('sha256').update(sql).digest('hex') }
    const existing = await db.query('SELECT checksum_sha256 FROM orgmaster_core.schema_migrations WHERE version=$1', [entry.version])
    if (existing.rowCount) assert.equal(existing.rows[0].checksum_sha256, entry.appliedSha256)
    else {
      await db.query('BEGIN')
      try { await db.query('SET LOCAL ROLE jenfu_orgmaster_migrator'); await db.query(sql) } finally { await db.query('ROLLBACK') }
      if (!verifyOnly) await executeMigration(db, entry, sourceRevision)
      pending.push(entry)
    }
  }
  return { versions: pending.map(entry => entry.version), applied: !verifyOnly, rehearsal: 'passed' }
}

async function installGovernanceMigration(db, verifyOnly, changeLog = false) {
  const sourceRevision = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
  const migrationPath = changeLog ? 'db/migrations/081_dev070_grease_trap_change_log.sql' : 'db/migrations/080_dev070_administration_session_lifetime.sql'
  const sql = unwrapMigrationTransaction(execFileSync('git', ['-C', root, 'show', sourceRevision + ':' + migrationPath]))
  const entry = { owner: 'orgmaster', version: changeLog ? 'dev070-orgmaster-081' : 'dev070-orgmaster-080', name: changeLog ? 'dev070_grease_trap_change_log' : 'dev070_administration_session_lifetime',
    path: migrationPath, sql, appliedSha256: createHash('sha256').update(sql).digest('hex') }
  const existing = await db.query('SELECT checksum_sha256 FROM orgmaster_core.schema_migrations WHERE version=$1', [entry.version])
  if (existing.rowCount) {
    assert.equal(existing.rows[0].checksum_sha256, entry.appliedSha256, 'governance migration changed')
    return { version: entry.version, applied: true }
  }
  await db.query('BEGIN')
  try {
    await db.query('SET LOCAL ROLE jenfu_orgmaster_migrator')
    await db.query(sql)
  } finally { await db.query('ROLLBACK') }
  if (!verifyOnly) await executeMigration(db, entry, sourceRevision)
  return { version: entry.version, applied: !verifyOnly, rehearsal: 'passed' }
}

async function verifySessionPolicy(db) {
  const { rows: [session] } = await db.query(`SELECT id,principal_auth_epoch,authenticated_at,assurance_level,
    floor(extract(epoch FROM clock_timestamp()-authenticated_at))::int AS age_seconds
    FROM orgmaster_core.app_sessions WHERE app_id='orgmaster' AND principal_id=$1 AND employee_id=$2
      AND revoked_at IS NULL AND expires_at>clock_timestamp() AND authenticated_at<clock_timestamp()-interval '5 minutes'
    ORDER BY authenticated_at DESC LIMIT 1`, [principalId, employeeId])
  assert.ok(session, 'an existing active session older than five minutes is required')
  const actor = {kind:'principal',principalId,sessionId:session.id,principalAuthEpoch:Number(session.principal_auth_epoch),
    authenticatedAt:session.authenticated_at.toISOString(),assuranceLevel:session.assurance_level}
  const manage = async command => (await db.query('SELECT orgmaster_core.manage_grease_trap_qualification_v1($1::jsonb,$2::jsonb) AS result',
    [actor,command])).rows[0].result
  const readData = async () => (await db.query(`SELECT
    (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY principal_id,assignment_role),'[]') FROM orgmaster_core.grease_trap_qualifications_v1 q) AS qualifications,
    (SELECT count(*)::text FROM orgmaster_core.grease_trap_commands_v1) AS commands`)).rows[0]
  const before = await readData()
  let outcome
  await db.query('BEGIN')
  try {
    const directory = await manage(null)
    const person = directory.administrators.find(row => row.displayName === '1010 權限測試身分（不同公司）' && row.identityActive && row.status !== 'active')
    assert.ok(person, 'the screenshot target must be an active, currently unassigned synthetic identity')
    const {rows:[clock]} = await db.query('SELECT CURRENT_TIMESTAMP AS starts_at')
    const command = {contractVersion:'orgmaster.grease-trap-command.v1',assignmentRole:'administrator',commandId:randomUUID(),
      principalId:person.principalId,employeeId:person.employeeId,expectedRevision:person.revision,status:'active',
      validFrom:clock.starts_at.toISOString(),validUntil:null,reason:'本機 1010 發布路徑驗證；交易回滾'}
    const granted = (await manage(command)).administrators.find(row => row.principalId === person.principalId)
    assert.ok(granted?.eligible && granted.status === 'active', 'appointment did not take effect')
    const retired = (await manage({...command,commandId:randomUUID(),status:'retired',expectedRevision:granted.revision})).administrators.find(row => row.principalId === person.principalId)
    assert.ok(retired && !retired.eligible && retired.status === 'retired', 'revocation did not take effect')
    for (const invalid of [{...actor,principalAuthEpoch:actor.principalAuthEpoch+1},{...actor,principalId:person.principalId}]) {
      await db.query('SAVEPOINT invalid_session')
      await assert.rejects(db.query('SELECT orgmaster_core.manage_grease_trap_qualification_v1($1::jsonb,$2::jsonb)',[invalid,command]), /IDENTITY_CONTEXT_REQUIRED/)
      await db.query('ROLLBACK TO SAVEPOINT invalid_session')
    }
    outcome = {sessionAgeSeconds:session.age_seconds,grant:'effective',revoke:'effective',invalidSessions:'denied'}
  } finally { await db.query('ROLLBACK') }
  assert.deepEqual(await readData(), before, 'appointment or command data changed after rollback')
  return {...outcome,rollback:'verified',persistedAppointmentChanges:0}
}

// Only a local cluster operator can enter this transaction. The HTTP runtime
// never imports it. The human proof is from this invocation's own SSO flow.
async function initialize(db, profile, sessionHash, workspace, commit) {
  assert.ok((await preflight(db, profile.generation)).fullAccess, 'full-access definition missing')
  await db.query('BEGIN')
  try {
    await db.query('SET LOCAL ROLE jenfu_orgmaster_migrator')
    await db.query("SET LOCAL lock_timeout='5s'")
    await db.query("SET LOCAL statement_timeout='30s'")
    const { rows: [operator] } = await db.query('SELECT session_user AS operator,current_user AS role,transaction_timestamp() AS started')
    assert.ok(operator.operator === 'postgres' && operator.role === 'jenfu_orgmaster_migrator')
    await db.query('SELECT 1 FROM orgmaster_core.managed_identity_admission_authority WHERE singleton FOR UPDATE')
    await db.query('SELECT 1 FROM orgmaster_core.persistence_authority WHERE singleton FOR UPDATE')
    const proof = await db.query(`SELECT jsonb_build_object('kind','principal','sessionId',s.id,'principalAuthEpoch',s.principal_auth_epoch,
      'authenticatedAt',s.authenticated_at,'assuranceLevel',s.assurance_level) AS actor
      FROM orgmaster_core.app_sessions s JOIN orgmaster_core.local_sandbox_session_bindings b ON b.session_id=s.id
      WHERE s.app_id='orgmaster' AND s.session_id_hash=$1 AND s.identity_issuer=$2 AND s.identity_subject=$3
        AND s.principal_id=$3 AND s.employee_id=$4 AND b.generation=$5 AND b.scenario_id='active'
        AND b.sandbox_id='shared-daily' AND b.fixture_hash=$6 AND b.status='active' FOR SHARE OF s,b`,
    [sessionHash, issuer, principalId, employeeId, profile.generation, profile.fixture.fixtureHash])
    assert.equal(proof.rowCount, 1, 'authenticated session is not bound to this fixture')
    await db.query('SELECT orgmaster_core.assert_administration_session_v1($1::jsonb,$2,true)', [proof.rows[0].actor, principalId])
    const named = await db.query(`SELECT DISTINCT employee_name FROM orgmaster_contract.v_principal_display_profiles_v1
      WHERE principal_id=$1 AND employee_id=$2`, [principalId, employeeId])
    assert.ok(named.rowCount === 1 && named.rows[0].employee_name === employeeName, 'employee name or binding changed')
    const state = (await db.query('SELECT * FROM orgmaster_contract.read_administration_state_v1()')).rows[0]
    if (state.initialized_by_command_id) {
      const existing = await db.query(`SELECT 1 FROM orgmaster_contract.v_platform_administrator_grants_v1
        WHERE principal_id=$1 AND employee_id=$2`, [principalId, employeeId])
      assert.equal(existing.rowCount, 1, 'initialized with a different or inactive root')
      await db.query('ROLLBACK')
      return { status: 'already_initialized', commandId: state.initialized_by_command_id }
    }
    assert.ok(!workspace.initialized && workspace.administrationVersion === 0 && Number(state.administration_version) === 0)
    const legacy = await readLegacyPlan(db)
    assert.ok(legacy.length === 5 && legacy.every(row => row.principals.length === 1), 'legacy transfer list changed')
    assert.ok(legacy.some(row => row.application === 'orgmaster' && row.employee === employeeId &&
      row.principals[0] === principalId && row.expiry === null), 'initial OrgMaster assignment changed')
    const actorId = 'principal-workload:orgmaster-1010-initialize'
    const now = operator.started.toISOString()
    // The synthetic issuer supplies this address for its active scenario.
    // The verified issuer, subject, employee and session establish identity.
    const facts = { issuer, subject: principalId, employeeId, principalId, primaryEmail: 'active@local.invalid',
      generation: profile.generation, fixtureHash: profile.fixture.fixtureHash }
    const target = { principalId, employeeId, directoryKey: null,
      identityFactsHash: (await db.query('SELECT orgmaster_core.administration_sha256_v1($1::jsonb) hash',[facts])).rows[0].hash }
    const command = { contractVersion: 'orgmaster.administration-command.v1', commandId: randomUUID(),
      operation: 'initialize_platform_administrator', environmentKey: databaseName, target,
      reason: '依指定初始化 1010 本機合成登入身分為首位平台超級管理員，承接其 OrgMaster 管理員任用',
      expected: { governanceRevision: workspace.governanceRevision, organizationRevision: workspace.organizationRevision, administrationVersion: 0 },
      catalogBindings: { orgmaster: fullAccessDefinitionBindings.orgmaster }, plannedProtectedOperations: [],
      grants: [{roleCode:'platform_super_admin',applicationId:null,validFrom:now,validTo:null},
        {roleCode:'application_system_admin',applicationId:'orgmaster',validFrom:now,validTo:null}] }
    const { rows: [preview] } = await db.query(`SELECT orgmaster_core.administration_sha256_v1(jsonb_build_object(
       'requestHash',orgmaster_core.administration_sha256_v1(jsonb_build_object('actorId',$1::text,'environmentKey',current_database(),'payload',$2::jsonb)),
       'expected',$2::jsonb->'expected','catalogBindings',$2::jsonb->'catalogBindings','authentication',null,
       'targetFacts',jsonb_build_object('principalId',principal_id,'employeeId',min(employee_id),'accountType',min(account_type),'mappingVersion',min(mapping_version)::text))) AS hash
       FROM orgmaster_contract.v_active_principal_accounts_v1 WHERE principal_id=$3 AND employee_id=$4 AND employee_status='active'
       GROUP BY principal_id HAVING count(DISTINCT account_type)=1`, [actorId, command, principalId, employeeId])
    assert.ok(preview?.hash)
    const schema = await readFile(new URL('../db/migrations/local/048_dev070_1010_owner_initialization.sql', import.meta.url))
    await db.query(unwrapMigrationTransaction(schema))
    const owner = { principalId: actorId, dbSessionUser: operator.operator, providerSubject: operator.operator }
    const plan = { ...command, contractVersion: 'orgmaster.administration-owner-plan.v1', owner }
    delete plan.operation
    const planHash = (await db.query('SELECT orgmaster_core.administration_sha256_v1($1::jsonb) hash', [plan])).rows[0].hash
    await db.query(`INSERT INTO orgmaster_core.workload_principal_bindings
      (principal_id,owner,purpose,provider_issuer,provider_subject,db_session_user,binding_version,enabled,
       bound_command_id,bound_plan_sha256,bound_target_principal_id,bound_target_employee_id,bound_environment_key)
      VALUES ($1,'orgmaster','administration-initialize','urn:jenfu:local-postgres-owner',SESSION_USER,SESSION_USER,1,true,
        $2,$3,$4,$5,current_database())`, [actorId, command.commandId, planHash, principalId, employeeId])
    const ownerPackage = { command: { ...command, previewHash: preview.hash }, planHash, verifiedAt: new Date().toISOString() }
    const { authenticatedAt, assuranceLevel } = proof.rows[0].actor
    const prepared = await db.query('SELECT orgmaster_core.prepare_administration_identity_owner_v1($1::jsonb) AS receipt',
      [{ ...ownerPackage, nativeFacts: { ...facts, authenticatedAt, assuranceLevel } }])
    assert.equal(prepared.rows[0].receipt.result, 'reused')
    const { rows: [result] } = await db.query('SELECT orgmaster_core.initialize_administration_owner_v1($1::jsonb) AS receipt', [ownerPackage])
    assert.ok(result.receipt.commandId === command.commandId && result.receipt.grantIds.length === 2 && result.receipt.result === 'applied')
    const rootVisible = (await db.query(`SELECT EXISTS (SELECT FROM orgmaster_contract.v_platform_administrator_grants_v1
      WHERE principal_id=$1 AND employee_id=$2) visible`, [principalId, employeeId])).rows[0].visible
    await db.query(commit ? 'COMMIT' : 'ROLLBACK')
    return { status: commit ? 'committed' : 'rolled_back', commandId: command.commandId, activation: result.receipt.activation, rootVisible }
  } catch (error) { await db.query('ROLLBACK').catch(() => {}); throw error }
}

async function verifyDatabaseTarget(db, generation) {
  const { rows: [row] } = await db.query(`SELECT current_database() AS db, host(inet_server_addr()) AS host, inet_server_port() AS port,
    shobj_description(oid,'pg_database') AS marker,
    to_regclass('orgmaster_core.administrative_command_receipts_v1') IS NOT NULL AS writer,
    to_regprocedure('orgmaster_core.full_access_definition_v1(text,jsonb)') IS NOT NULL AS full_access
    FROM pg_database WHERE datname=current_database()`)
  assert.ok(row.db === databaseName && row.host === '127.0.0.1' && row.port === 51870 &&
    row.marker === 'jenfu.local-principal-bootstrap.v1:shared-daily:' + generation, 'unexpected database')
  return { writer: row.writer, fullAccess: row.full_access }
}

async function preflight(db, generation) {
  const readiness = await verifyDatabaseTarget(db, generation)
  const account = await db.query(`SELECT DISTINCT principal_id,employee_id,principal_issuer,principal_subject,account_type,employee_status
    FROM orgmaster_contract.v_active_principal_accounts_v1 WHERE principal_id=$1 OR (principal_issuer=$2 AND principal_subject=$1)`, [principalId, issuer])
  assert.ok(account.rowCount === 1 && account.rows[0].employee_id === employeeId && account.rows[0].principal_id === principalId &&
    account.rows[0].principal_issuer === issuer && account.rows[0].principal_subject === principalId &&
    account.rows[0].account_type === 'human_personal' && account.rows[0].employee_status === 'active', 'native account mismatch')
  return readiness
}

async function sendEvent(profile, claim = null) {
  const pathname = '/api/local-sandbox/administration-lifecycle'
  const rawBody = JSON.stringify({ generation: profile.generation, eventId: claim?.event_id ?? null, snapshotHash: claim?.snapshot_hash ?? null })
  const nonce = randomUUID().replaceAll('-', ''), timestamp = Date.now()
  const auth = { clientId: 'orgmaster', audience: portal, nonce }
  const signature = signLocalRequest({ ...auth, timestamp, path: pathname, method: 'POST', rawBody }, profile.key)
  const response = await fetch(portal + pathname, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: { 'content-type': 'application/json', 'x-jenfu-local-client': 'orgmaster', 'x-jenfu-local-nonce': nonce,
      'x-jenfu-local-timestamp': String(timestamp), authorization: 'JenfuLocal ' + signature }, body: rawBody })
  const rawResponse = await response.text()
  verifyLocalResponse({ ...auth, rawBody: rawResponse }, profile.key, response.headers.get('x-jenfu-local-response-signature'))
  const result = JSON.parse(rawResponse)
  assert.equal(response.status, 200, '1000: ' + (result.code || response.status))
  return result
}

async function deliver(db, profile, commandId) {
  const lease = randomUUID()
  const { rows: [actor] } = await db.query('SELECT orgmaster_core.assert_lifecycle_executor_v2(NULL) AS id')
  await db.query('BEGIN')
  let claim
  try {
    const { rows } = await db.query('SELECT * FROM orgmaster_core.claim_administration_lifecycle_v1($1,$2,1)', [actor.id, lease])
    assert.ok(rows.length === 1 && rows[0].operation_id === commandId + ':administration', 'expected command is not available for delivery')
    claim = rows[0]
    await db.query('COMMIT')
  } catch (error) { await db.query('ROLLBACK'); throw error }
  const reply = await sendEvent(profile, claim)
  assert.ok(reply.eventId === claim.event_id && reply.snapshotHash === claim.snapshot_hash && reply.sourceRevision === claim.source_revision &&
    reply.operationId === claim.operation_id && reply.deliveryPrincipalId === actor.id, 'receipt mismatch')
  await db.query('SELECT orgmaster_core.complete_principal_lifecycle_v2($1,$2,$3,$4,$5)',
    [actor.id, lease, claim.event_id, claim.lease_generation, reply.receiptId])
  return reply.receiptId
}

const transfers = [
  ['local-assignment-active-orgmaster-role-orgmaster-admin','orgmaster','local-active'],
  ['assignment-shared-daily-local-active-ai-pdm-pdm-admin','ai-pdm','local-active'],
  ['local-assignment-catalog-pdm-admin-ai-pdm-role-pdm-admin','ai-pdm','local-catalog-pdm-admin'],
  ['local-assignment-catalog-system-admin-ai-pdm-role-system-admin','ai-pdm','local-catalog-system-admin'],
  ['local-assignment-active-financial-management-system-role-owner','financial-management-system','local-active'],
]

async function api(client, route, method = 'GET', data) {
  const response = await client.fetch(origin + '/api/orgmaster/governance' + route,
    { method, data, headers: { origin }, maxRedirects: 0, timeout: 30000 })
  const body = await response.json()
  if (!response.ok()) throw new Error([method, route, response.status(), body.code, body.issues?.[0]?.code].filter(Boolean).join(' '))
  return body
}

async function checkDraft(owner, appointment) {
  const { rows: [result] } = await owner.query(`WITH doc AS (
    SELECT payload->'draft' AS draft, orgmaster_core.read_administration_publication_v1()->'policy' AS policy,
      orgmaster_core.read_administration_organization_snapshot_v1()->>'workspaceVersionId' AS version
    FROM orgmaster_core.persistence_artifacts a JOIN orgmaster_core.persistence_authority b ON b.active_batch_id=a.batch_id
    WHERE a.artifact_key='orgmaster-governance.v3.json')
    SELECT version, (draft-'basePolicyVersionId'-'updatedAt'-'roleAssignments')=(policy-'roleAssignments') AND
      jsonb_array_length(draft->'roleAssignments')=jsonb_array_length(policy->'roleAssignments') AND NOT EXISTS (
        SELECT FROM jsonb_array_elements(draft->'roleAssignments') d WHERE NOT EXISTS (
          SELECT FROM jsonb_array_elements(policy->'roleAssignments') p WHERE d=p OR
          (p->>'id'=$1 AND d=jsonb_set(p,'{status}','"revoked"')))) AS clean FROM doc`,[appointment])
  assert.ok(result?.clean && result.version, 'draft has changes outside this legacy appointment')
  return result.version
}

async function retire(client, owner, row, workspace) {
  const reason = '本機 1010 已核對同帳號與系統的全權管理員生效，撤銷重複舊任用'
  const version = await checkDraft(owner, row.appointment)
  if (row.role === 'role-system-admin') {
    const route = '/privileged-assignments'
    const w = await api(client, route + '?applicationId=ai-pdm&stableRoleId=role-system-admin')
    const {catalogVersion,catalogPayloadHash,governanceRevision,organizationRevision} = w
    const base = { contractVersion:'orgmaster.privileged-assignment-operation.v1',operation:'revoke_system_admin',
      applicationId:'ai-pdm',stableRoleId:row.role,payload:{assignmentId:row.appointment},
      expected:{catalogVersion,catalogPayloadHash,governanceRevision,organizationRevision}, reason }
    const preview = await api(client,route+'/preview','POST',{...base,phase:'preview'})
    await api(client,route+'/publish','POST',{...base,phase:'publish', commandId:randomUUID(),
      requestHash:preview.requestHash, preview:{previewHash:preview.preview.previewHash}})
  } else if (row.role === 'role-owner') {
    const route='/applications/financial-management-system/role-assignments'
    const w=await api(client,route)
    const old=w.assignments.find(item=>item.assignmentId===row.appointment)
    assert.ok(old && old.employeeId===row.employee && old.stableRoleId===row.role && old.status==='active')
    const body={operation:'revoke',assignmentId:row.appointment,employeeId:row.employee,stableRoleId:row.role,
      scope:old.scope,validFrom:old.validFrom,validUntil:old.validUntil,reason,expectedCatalogVersion:w.catalogBinding.catalogVersion,
      expectedCatalogPayloadHash:w.catalogBinding.catalogSha256,expectedGovernanceRevision:w.governanceRevision,expectedOrganizationRevision:w.organizationRevision}
    const preview=await api(client,route+'/preview','POST',body)
    await api(client,route+'/publish','POST',{...body,commandId:randomUUID(),requestHash:preview.requestHash,previewHash:preview.previewHash})
  } else {
    const snapshot = await api(client,'/')
    assert.equal(snapshot.revision, workspace.governanceRevision)
    const catalog=snapshot.catalogs.find(c=>c.applicationId==='ai-pdm')
    const expectedCatalog=catalog && ['dynamic-policy-v1','dynamic-policy-v2'].includes(catalog.publicationFormat)
      ? {catalogVersion:catalog.catalogVersion,catalogSha256:catalog.catalogSha256??catalog.payloadHash}:undefined
    const common={expectedOrganizationRevision:workspace.organizationRevision,expectedCatalog}
    const old=snapshot.document.draft.roleAssignments.find(item=>item.id===row.appointment)
    assert.ok(old && old.employeeId===row.employee && old.applicationId===row.application && old.roleId===row.role)
    const patched=old.status==='revoked'?snapshot:await api(client,'/draft','PATCH',{...common,expectedRevision:snapshot.revision,
      command:{type:'REVOKE_ROLE_ASSIGNMENT',commandId:randomUUID(),reason,id:row.appointment}})
    await checkDraft(owner,row.appointment)
    await api(client,'/versions','POST',{...common,expectedRevision:patched.revision,commandId:randomUUID(),reason,organizationVersionId:version})
  }
}

async function transfer(client, db, owner, profile, ids) {
  for (const [id,app,principal] of transfers.filter(([key])=>!ids.length || ids.includes(key))) {
    const find=async()=>(await readLegacyPlan(owner)).find(row=>row.appointment===id)
    const row=await find()
    if (!row) {
      const retired = (await readLegacyPlan(owner, true)).find(item => item.appointment === id)
      assert.ok(retired?.legacy_status === 'revoked' && retired.replacement_effective && retired.application === app)
      assert.deepEqual(retired.principals, [principal])
      continue
    }
    assert.deepEqual(row.principals,[principal])
    assert.ok(row.application===app && row.employee==='employee-'+principal && row.expiry===null)
    await login(client)
    let w=await api(client,'/administrators')
    assert.ok(w.initialized && w.admission.mutate)
    if (!row.replacement_effective) {
      const command={contractVersion:'orgmaster.administration-command.v1',commandId:randomUUID(),operation:'grant_application_administrator',
        target:{principalId:principal,employeeId:row.employee,applicationId:app,validFrom:new Date().toISOString(),validTo:row.expiry},
        grantId:null,reason:'本機 1010 承接舊任用 '+id,expected:{governanceRevision:w.governanceRevision,
          organizationRevision:w.organizationRevision,administrationVersion:w.administrationVersion},catalogBindings:w.catalogBindings}
      const preview=await api(client,'/administrators/preview','POST',command)
      console.log({id,commandId:command.commandId})
      const granted=await api(client,'/administrators/commands','POST',{...command,previewHash:preview.previewHash})
      assert.equal(granted.commandId,command.commandId)
      if(granted.activation==='pending') await deliver(db,profile,command.commandId)
      await login(client)
      w=await api(client,'/administrators')
    }
    assert.ok((await find())?.replacement_effective, 'replacement not yet effective')
    await retire(client,owner,row,w)
    const verify=await owner.query(`SELECT item->>'status' status FROM jsonb_array_elements(orgmaster_core.read_administration_publication_v1()#>'{policy,roleAssignments}') item WHERE item->>'id'=$1`,[id])
    assert.deepEqual(verify.rows,[{status:'revoked'}])
    console.log({id,status:'revoked'})
  }
}

async function main() {
  const [action, ...extra] = process.argv.slice(2)
  const recovering = action === 'deliver' && extra.length === 1 && /^[0-9a-f-]{36}$/.test(extra[0])
  assert.ok(recovering || action==='transfer' && extra.every(id=>transfers.some(([key])=>key===id)) || ['check-user-directory', 'install-user-directory', 'check-change-log', 'install-change-log', 'verify-session-policy', 'check-session-policy', 'install-session-policy', 'check-grease-trap', 'install-grease-trap', 'status', 'audit', 'verify-transfer', 'plan', 'relay-status', 'install-event-reader', 'install-root-entry', 'schema-status', 'verify-definition', 'install-definition', 'verify', 'initialize'].includes(action) && !extra.length)
  const { config, target, profile } = await readTarget()
  const client = await request.newContext({ timeout: 30000 })
  const db = new pg.Client({ connectionString: config.databaseUrl })
  try {
    await db.connect()
    if (action === 'check-user-directory' || action === 'install-user-directory') {
      console.log(await withOwner(target, profile, owner => installUserDirectory(owner, action.startsWith('check-'))))
      return
    }
    if (action === 'verify-session-policy') {
      console.log(await withOwner(target, profile, verifySessionPolicy))
      return
    }
    if (['check-session-policy','install-session-policy','check-change-log','install-change-log'].includes(action)) {
      console.log(await withOwner(target, profile, owner => installGovernanceMigration(owner, action.startsWith('check-'), action.endsWith('change-log'))))
      return
    }
    if (action === 'check-grease-trap' || action === 'install-grease-trap') {
      await withOwner(target, profile, owner => installGreaseTrap(owner, action === 'check-grease-trap'))
      return
    }
    if (action === 'audit') {
      console.log(await withOwner(target, profile, async owner => ({
        pending:(await owner.query(`SELECT e.reason_code,e.operation_id,d.status, e.event_id FROM orgmaster_core.principal_lifecycle_events_v2 e JOIN orgmaster_core.principal_lifecycle_delivery_v2 d USING(event_id) WHERE d.status<>'completed' ORDER BY e.created_at DESC LIMIT 12`)).rows,
        root: (await owner.query('SELECT principal_id,employee_id FROM orgmaster_contract.v_platform_administrator_grants_v1')).rows,
        publishedApplications: (await owner.query(`SELECT a->>'id' id,a->>'status' status FROM jsonb_array_elements(
          orgmaster_core.read_administration_publication_v1()#>'{policy,applications}') a`)).rows,
        fmsExplicitAssignmentOperators: (await owner.query(`WITH grants AS (SELECT g FROM jsonb_array_elements(
          orgmaster_core.read_administration_publication_v1()#>'{policy,managementGrants}') g
          WHERE g->>'applicationId'='financial-management-system' AND g->>'status'='active' AND (g->>'validFrom')::timestamptz<=now()
          AND (g->>'validTo' IS NULL OR (g->>'validTo')::timestamptz>now())
          AND g->>'capability' IN ('financial-management-system.role_assignment.manage','financial-management-system.role_assignment.publish'))
          SELECT g->>'principalId' principal FROM grants GROUP BY g->>'principalId' HAVING count(DISTINCT g->>'capability')=2`)).rows,
        legacy: (await readLegacyPlan(owner, true)).filter(row => transfers.some(([id]) => id === row.appointment)),
      })))
      return
    }
    if (action === 'install-event-reader' || action === 'install-root-entry') {
      await withOwner(target, profile, async owner => {
        const filename=action==='install-root-entry'?'050_dev070_1010_root_entry.sql':'049_dev070_1010_event_targets.sql'
        const sql = await readFile(new URL('../db/migrations/local/'+filename, import.meta.url), 'utf8')
        await owner.query(sql)
      })
      return
    }
    if (recovering) { console.log(await deliver(db, profile, extra[0])); return }
    if (action === 'relay-status') { console.log(await sendEvent(profile)); return }
    let readiness = await preflight(db, profile.generation)
    if (action==='transfer') return await withOwner(target,profile,owner=>transfer(client,db,owner,profile,extra))
    await login(client)
    const response = await client.get(origin + '/api/orgmaster/governance/administrators', { maxRedirects: 0 })
    if (response.status() !== 200) throw new Error('1010 administrators: ' + response.status() + ' ' + (await response.json()).code)
    const workspace = await response.json()
    if (action === 'verify-transfer') {
      assert.ok(workspace.initialized && workspace.admission.mutate)
      const financial = await api(client, '/applications/financial-management-system/role-assignments')
      assert.ok(financial.allowedOperations.preview && financial.allowedOperations.publish)
      const audit = await withOwner(target, profile, async owner => {
        const rootGrants = await owner.query('SELECT principal_id,employee_id FROM orgmaster_contract.v_platform_administrator_grants_v1')
        assert.deepEqual(rootGrants.rows, [{ principal_id: 'local-active', employee_id: 'employee-local-active' }])
        const rows = await readLegacyPlan(owner, true)
        return transfers.map(([id, application, principal]) => {
          const row = rows.find(item => item.appointment === id)
          assert.ok(row?.legacy_status === 'revoked' && row.application === application && row.replacement_effective)
          assert.deepEqual(row.principals, [principal])
          return { application, principal, replacement: 'effective', previous: 'revoked' }
        })
      })
      console.log({ root: 'local-active', financialRoleAssignments: financial.allowedOperations, transfers: audit })
      return
    }
    if (action === 'plan') console.log(JSON.stringify(await withOwner(target, profile, readLegacyPlan), null, 2))
    if (['verify', 'initialize'].includes(action)) {
      const jar = await client.storageState()
      const session = jar.cookies.filter(cookie => cookie.domain === 'localhost' && cookie.name === 'orgmaster_local_session_shared-daily_integrated')
      assert.equal(session.length, 1)
      const hash = createHash('sha256').update(profile.key).update('\0').update(session[0].value).digest('hex')
      if (action === 'initialize' && !workspace.initialized) {
        // An acknowledged delivery releases the native session admission fence.
        // Never initialize against an offline receiver and strand the first administrator.
        assert.ok((await sendEvent(profile)).ready)
        await db.query('SELECT orgmaster_core.assert_lifecycle_executor_v2(NULL)')
      }
      const result = await withOwner(target, profile, owner => initialize(owner, profile, hash, workspace, action === 'initialize'))
      console.log(result)
      if (result.status === 'committed') console.log({ receiptId: await deliver(db, profile, result.commandId) })
    }
    if (action === 'schema-status') console.log(await withOwner(target, profile, inspectSchema))
    if (['verify-definition', 'install-definition'].includes(action)) {
      console.log(await withOwner(target, profile, owner => installFullAccess(owner, action === 'verify-definition')))
      if (action === 'install-definition') {
        readiness = await preflight(db, profile.generation)
        assert.ok(readiness.fullAccess)
      }
    }
    if (action !== 'initialize') console.log(JSON.stringify({ origin, principalId, employeeId, readiness, initialized: workspace.initialized, version: workspace.administrationVersion }))
  } finally {
    await db.end()
    await client.dispose()
  }
}

main().catch(error => {
  const brief = String(error.message).split(/\r?\n/)[0].replace(/https?:\/\/\S+/g, '[local request]')
  const localFrame = String(error.stack ?? '').match(/dev070-1010-initialize\.mjs:(\d+):\d+/)
  console.error(brief, localFrame ? 'line ' + localFrame[1] : '')
  process.exitCode = 1
})
