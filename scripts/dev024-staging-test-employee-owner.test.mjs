import assert from 'node:assert/strict'
import test from 'node:test'
import { applyStagingTestEmployeeMigration, assertStagingTestEmployeeTarget, STAGING_TEST_EMPLOYEE_MIGRATION } from './dev024-staging-test-employee-migration.mjs'

const target = { projectId: 'jenfu-platform-nonprod', database: 'jenfu_stg', postgresVersionNum: 170010,
  marker: 'JENFU_ENVIRONMENT=staging;DEV=DEV-010;SLICE=N1C', sessionUser: 'dev010-stg-orgmaster-migrator@jenfu-platform-nonprod.iam' }
function fakeDatabase({ tableExists = false, producerExists = false, ledger = [] } = {}) {
  const calls = []
  let currentLedger = ledger
  return { calls, async query(sql, values) {
    calls.push({ sql, values })
    if (sql.includes('current_database() AS')) return { rows: [target] }
    if (sql.includes("to_regclass('orgmaster_core.staging_schema_migrations')")) return { rows: [{ ledger: tableExists ? 'orgmaster_core.staging_schema_migrations' : null, producer: producerExists ? 'stage_approved_staging_test_employee_v1(jsonb)' : null }] }
    if (sql.includes('FROM orgmaster_core.staging_schema_migrations WHERE version=$1')) return { rows: currentLedger }
    if (sql.startsWith('INSERT INTO orgmaster_core.staging_schema_migrations')) {
      currentLedger = [{ version: values[0], name: values[1], source_sha256: values[2], source_revision: values[3] }]
      return { rows: [] }
    }
    if (sql.includes('CREATE TABLE orgmaster_core.staging_schema_migrations')) return { rows: [] }
    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] }
    throw new Error('unexpected SQL')
  } }
}

test('staging employee migration guard pins project, DB, PG 17.10, marker and exact migrator', () => {
  assert.deepEqual(assertStagingTestEmployeeTarget(target), STAGING_TEST_EMPLOYEE_MIGRATION.target)
  for (const change of [{ projectId: 'jenfu-platform-prod' }, { database: 'jenfu_prod' }, { postgresVersionNum: 180000 },
    { marker: 'JENFU_ENVIRONMENT=production' }, { sessionUser: 'runtime' }]) {
    assert.throws(() => assertStagingTestEmployeeTarget({ ...target, ...change }), /STAGING_TEST_EMPLOYEE_TARGET_INVALID/)
  }
})

test('migration applies transactionally once and seals the exact SQL hash in the staging owner ledger', async () => {
  const db = fakeDatabase()
  const result = await applyStagingTestEmployeeMigration({ database: db, projectId: target.projectId, sourceRevision: 'a'.repeat(40) })
  assert.equal(result.status, 'APPLIED')
  assert.match(db.calls[0].sql, /current_database\(\).*SESSION_USER/su)
  const begin = db.calls.findIndex(call => call.sql === 'BEGIN'), ddl = db.calls.findIndex(call => call.sql.includes('CREATE TABLE orgmaster_core.staging_schema_migrations'))
  const record = db.calls.find(call => call.sql.startsWith('INSERT INTO orgmaster_core.staging_schema_migrations'))
  assert.ok(begin >= 0 && ddl > begin && record && db.calls.at(-1).sql === 'COMMIT')
  assert.deepEqual(record.values.slice(0, 2), [STAGING_TEST_EMPLOYEE_MIGRATION.version, STAGING_TEST_EMPLOYEE_MIGRATION.name])
  assert.match(record.values[2], /^[a-f0-9]{64}$/u)
  assert.equal(record.values[3], 'a'.repeat(40))
})

test('migration refuses partial installations, mismatched receipts and non-40-hex source', async () => {
  await assert.rejects(applyStagingTestEmployeeMigration({ database: fakeDatabase(), projectId: target.projectId, sourceRevision: 'bad' }), /STAGING_TEST_EMPLOYEE_SOURCE_REVISION_INVALID/)
  await assert.rejects(applyStagingTestEmployeeMigration({ database: fakeDatabase({ tableExists: true }), projectId: target.projectId, sourceRevision: 'a'.repeat(40) }), /STAGING_TEST_EMPLOYEE_MIGRATION_PARTIAL/)
  await assert.rejects(applyStagingTestEmployeeMigration({ database: fakeDatabase({ tableExists: true, producerExists: true, ledger: [{ version: STAGING_TEST_EMPLOYEE_MIGRATION.version, name: STAGING_TEST_EMPLOYEE_MIGRATION.name, source_sha256: '0'.repeat(64), source_revision: 'a'.repeat(40) }] }), projectId: target.projectId, sourceRevision: 'a'.repeat(40) }), /STAGING_TEST_EMPLOYEE_MIGRATION_LEDGER_MISMATCH/)
})
