import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { withAdministrationPostgresFixture } from './lib/dev070-administration-postgres-fixture.mjs'
import { applyStagingTestEmployeeMigration } from './dev024-staging-test-employee-migration.mjs'

const TARGET_DB = 'jenfu_stg'
const LOGIN = 'dev010-stg-orgmaster-migrator@jenfu-platform-nonprod.iam'
const MARKER = 'JENFU_ENVIRONMENT=staging;DEV=DEV-010;SLICE=N1C'
const SOURCE_REVISION = 'a'.repeat(40)
const F = '3KzBnuTeg0YMncpKMNZOeI5QJTw2', G = '104834514587057685806', E = 'jedchang0308@jenfu.com.tw'

await withAdministrationPostgresFixture(async fixture => {
  if (fixture.handle.host !== '127.0.0.1') throw new Error('DEV024_TEST_FIXTURE_MUST_BE_LOOPBACK')
  const version = Number((await fixture.admin.query("SELECT current_setting('server_version_num')::integer version")).rows[0].version)
  if (version !== 170010) throw new Error('DEV024_TEST_FIXTURE_MUST_BE_POSTGRES_17_10')

  // Clone only inside this fixture's disposable local cluster. Never connect this harness to Cloud SQL.
  await fixture.admin.end()
  const admin = new pg.Client({ host: fixture.handle.host, port: fixture.handle.port, database: 'postgres', user: 'postgres', ssl: false })
  await admin.connect()
  try {
    await admin.query(`CREATE DATABASE "${TARGET_DB}" TEMPLATE "${fixture.handle.databaseName}"`)
    await admin.query(`COMMENT ON DATABASE "${TARGET_DB}" IS '${MARKER}'`)
    await admin.query(`CREATE ROLE "${LOGIN}" LOGIN; GRANT jenfu_orgmaster_migrator TO "${LOGIN}"`)
  } finally { await admin.end() }

  const database = new pg.Client({ host: fixture.handle.host, port: fixture.handle.port, database: TARGET_DB, user: LOGIN, ssl: false })
  await database.connect()
  try {
    const before = (await database.query(`SELECT artifact.payload,trim(artifact.canonical_sha256) revision,
      manifest.payload->>'currentVersionId' version_id
      FROM orgmaster_core.persistence_authority authority
      JOIN orgmaster_core.persistence_batches batch ON batch.id=authority.active_batch_id AND batch.status='active'
      JOIN orgmaster_core.persistence_artifacts manifest ON manifest.batch_id=batch.id AND manifest.artifact_key='orgmaster-workspace.v1.json'
      JOIN orgmaster_core.persistence_artifacts artifact ON artifact.batch_id=batch.id
        AND artifact.artifact_key='orgmaster-versions/'||(manifest.payload->>'currentVersionId')||'.json'
      WHERE authority.singleton AND artifact.artifact_kind='workspace-version'`)).rows[0]
    if (!before || !Array.isArray(before.payload?.state?.employees) || !before.payload.state.employees.length) throw new Error('DEV024_TEST_WORKSPACE_FIXTURE_INVALID')
    const originalEmployee = before.payload.state.employees[0]
    const oneEmployee = { ...before.payload, state: { ...before.payload.state, employees: [originalEmployee] } }
    const seedAdmin = new pg.Client({ host: fixture.handle.host, port: fixture.handle.port, database: TARGET_DB, user: 'postgres', ssl: false })
    await seedAdmin.connect()
    try {
      await seedAdmin.query(`UPDATE orgmaster_core.persistence_artifacts artifact SET payload=$1::jsonb,
        canonical_sha256=orgmaster_core.administration_sha256_v1($1::jsonb)
        FROM orgmaster_core.persistence_authority authority
        WHERE authority.singleton AND artifact.batch_id=authority.active_batch_id
          AND artifact.artifact_key=$2`, [JSON.stringify(oneEmployee), `orgmaster-versions/${before.version_id}.json`])
    } finally { await seedAdmin.end() }

    const migration = await applyStagingTestEmployeeMigration({ database, projectId: 'jenfu-platform-nonprod', sourceRevision: SOURCE_REVISION })
    assert.equal(migration.status, 'APPLIED')
    const expected = (await database.query(`SELECT trim(artifact.canonical_sha256) revision
      FROM orgmaster_core.persistence_authority authority
      JOIN orgmaster_core.persistence_artifacts manifest ON manifest.batch_id=authority.active_batch_id AND manifest.artifact_key='orgmaster-workspace.v1.json'
      JOIN orgmaster_core.persistence_artifacts artifact ON artifact.batch_id=authority.active_batch_id
        AND artifact.artifact_key='orgmaster-versions/'||(manifest.payload->>'currentVersionId')||'.json'
      WHERE authority.singleton`)).rows[0].revision
    const now = new Date().toISOString(), commandId = randomUUID()
    const request = { contractVersion: 'orgmaster.staging-test-employee-bootstrap.v1', commandId, expectedWorkspaceRevision: expected,
      observedAt: now, identity: { issuer: 'https://securetoken.google.com/isolated-test-project', subject: F,
        signInProvider: 'google.com', email: E, emailVerified: true, googleUserId: G, disabled: false },
      directory: { customerId: 'C015t4buc', userId: G, primaryEmail: E, directoryState: 'present', sourceEtag: 'fixture-etag' } }

    await assert.rejects(database.query('SELECT orgmaster_core.stage_approved_staging_test_employee_v1($1::jsonb)', [JSON.stringify({ ...request, expectedWorkspaceRevision: '0'.repeat(64) })]), /ORGANIZATION_REVISION_CONFLICT/)
    await assert.rejects(database.query('SELECT orgmaster_core.stage_approved_staging_test_employee_v1($1::jsonb)', [JSON.stringify({ ...request, identity: { ...request.identity, subject: 'not-jed' } })]), /STAGING_TEST_EMPLOYEE_IDENTITY_INVALID/)
    const first = (await database.query('SELECT orgmaster_core.stage_approved_staging_test_employee_v1($1::jsonb) result', [JSON.stringify(request)])).rows[0].result
    assert.deepEqual({ employeeId: first.employeeId, employeeName: first.employeeName, testOnly: first.testOnly, replayed: first.replayed },
      { employeeId: '01a25e0a-061b-7a5f-abe0-56a5b4be3576', employeeName: '[鉦富]張仕杰 Jed', testOnly: true, replayed: false })
    assert.equal(first.humanLoginProven, false)
    const replay = (await database.query('SELECT orgmaster_core.stage_approved_staging_test_employee_v1($1::jsonb) result', [JSON.stringify(request)])).rows[0].result
    assert.equal(replay.replayed, true)
    assert.equal((await database.query('SELECT count(*)::integer n FROM orgmaster_core.staging_test_employee_bootstrap_receipts')).rows[0].n, 1)
    const employees = (await database.query('SELECT employee_id,employee_status FROM orgmaster_core.v_current_workspace_employees_v1 ORDER BY employee_id')).rows
    assert.equal(employees.length, 2)
    assert.ok(employees.some(row => row.employee_id === originalEmployee.id))
    assert.ok(employees.some(row => row.employee_id === '01a25e0a-061b-7a5f-abe0-56a5b4be3576' && row.employee_status === 'active'))
    assert.equal((await database.query('SELECT admission_enabled FROM orgmaster_core.managed_identity_admission_authority WHERE singleton')).rows[0].admission_enabled, false)
    assert.equal((await database.query('SELECT count(*)::integer n FROM orgmaster_core.administrative_command_receipts_v1 WHERE operation = $1', ['initialize_platform_administrator'])).rows[0].n, 0)
    console.log(JSON.stringify({ status: 'PASS', scope: 'local-disposable-postgres17.10-only', migration: migration.version,
      employeesBefore: 1, employeesAfter: 2, originalPreserved: true, receiptCount: 1, replay: replay.replayed,
      rootGranted: false, admissionEnabled: false }))
  } finally { await database.end() }
})
