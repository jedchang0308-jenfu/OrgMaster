import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { applyStagingManagedReadinessMigration, STAGING_MANAGED_READINESS_MIGRATION as migration } from './dev024-staging-managed-readiness-migration.mjs'
import { STAGING_TEST_EMPLOYEE_MIGRATION } from './dev024-staging-test-employee-migration.mjs'

const sql = await readFile(new URL('../' + migration.path, import.meta.url), 'utf8')
const sourceRevision = 'a'.repeat(40)
const sourceSha256 = createHash('sha256').update(sql).digest('hex')
const predecessors = [
  ['dev024-staging-orgmaster-001', '001_dev024_first_admin_employee.sql'],
  ['dev024-staging-erp-admin-002', '002_dev024_erp_administration_catalog.sql'],
  ['dev024-staging-lifecycle-003', '003_dev024_staging_lifecycle_workloads.sql'],
  ['dev024-staging-relationship-fence-004', '004_dev024_projed_relationship_statement_fence.sql'],
].map(([version, name]) => ({ version, name, source_sha256: 'b'.repeat(64), source_revision: 'c'.repeat(40) }))
const receipt = { version: migration.version, name: migration.name, source_sha256: sourceSha256, source_revision: sourceRevision }

function setup({ target = STAGING_TEST_EMPLOYEE_MIGRATION.target, ledger = predecessors, applyError, badReadback = false } = {}) {
  ledger = ledger.map(row => ({ ...row }))
  const calls = []
  const database = { async query(text, values) {
    calls.push({ text, values })
    if (text.startsWith('SELECT current_database()')) { const { projectId, ...row } = target; return { rows: [row] } }
    if (text.startsWith('SELECT version,name,trim(source_sha256)')) {
      if (text.includes('WHERE version=$1')) return { rows: badReadback ? [] : ledger.filter(row => row.version === values[0]) }
      return { rows: ledger }
    }
    if (text === sql && applyError) throw new Error(applyError)
    if (text.startsWith('INSERT INTO')) { ledger.push(receipt); return { rows: [] } }
    return { rows: [] }
  } }
  return { calls, ledger, run: overrides => applyStagingManagedReadinessMigration({ database, projectId: target.projectId, sourceRevision, ...overrides }) }
}

test('005 is an additive staging contract over native readiness inputs with exact function ACL', () => {
  assert.match(sql, /read_managed_identity_activation_preflight_v1\(\)/u)
  assert.match(sql, /'platform'::text\s+AS application_id/u)
  assert.match(sql, /UNION SELECT 'orgmaster'::text/u)
  assert.match(sql, /WHERE status='active'/u)
  assert.match(sql, /support_state='verified'/u)
  assert.match(sql, /pending_invalidation_count::bigint/u)
  assert.match(sql, /SECURITY DEFINER SET search_path=pg_catalog/u)
  assert.match(sql, /ALTER FUNCTION orgmaster_contract\.read_managed_login_readiness_v1\(\) OWNER TO jenfu_orgmaster_migrator/u)
  assert.match(sql, /REVOKE ALL ON FUNCTION .* FROM PUBLIC,jenfu_orgmaster_runtime,jenfu_platform_runtime,jenfu_ai_pdm_runtime/u)
  assert.match(sql, /GRANT EXECUTE ON FUNCTION .* TO jenfu_orgmaster_migrator,jenfu_platform_migrator/u)
  assert.match(sql, /staging_migration_name_pair_v5/u)
  assert.doesNotMatch(sql, /orgmaster_core\.schema_migrations/u)
  assert.doesNotMatch(sql, /orgmaster_prod|jenfu_prod|jenfu-platform-prod/u)
})

test('005 refuses wrong target before transaction', async () => {
  for (const change of [{ projectId: 'jenfu-platform-prod' }, { database: 'jenfu_prod' },
    { postgresVersionNum: 180000 }, { marker: 'JENFU_ENVIRONMENT=production' },
    { sessionUser: 'other-migrator@project.iam' }]) {
    const fixture = setup({ target: { ...STAGING_TEST_EMPLOYEE_MIGRATION.target, ...change } })
    await assert.rejects(fixture.run(), /STAGING_TEST_EMPLOYEE_TARGET_INVALID/u)
    assert.equal(fixture.calls.some(call => call.text === 'BEGIN'), false)
  }
})

test('005 requires exact 001-004 ledger and accepts predecessor source revisions independently', async () => {
  const fixture = setup()
  const result = await fixture.run()
  assert.equal(result.status, 'APPLIED')
  assert.equal(fixture.calls.filter(call => call.text === sql).length, 1)
  assert.deepEqual(fixture.calls.find(call => call.text.startsWith('INSERT INTO')).values,
    [migration.version, migration.name, sourceSha256, sourceRevision])
  assert.deepEqual(fixture.ledger.map(row => row.version).sort(), [...predecessors.map(row => row.version), receipt.version].sort())

  for (const ledger of [predecessors.slice(1), [...predecessors, { ...predecessors[0], version: 'unknown' }],
    [...predecessors, { ...predecessors[0], version: predecessors[0].version, name: 'forged.sql' }]]) {
    const invalid = setup({ ledger: [...ledger] })
    await assert.rejects(invalid.run(), /STAGING_MANAGED_READINESS_PREDECESSOR_LEDGER_INVALID/u)
    assert.equal(invalid.calls.at(-1).text, 'ROLLBACK')
  }
})

test('005 is idempotent only for exact source receipt and rolls back source or readback drift', async () => {
  const replay = setup({ ledger: [...predecessors, receipt] })
  assert.equal((await replay.run()).status, 'PRESENT')
  assert.equal(replay.calls.some(call => call.text === sql), false)

  const mismatch = setup({ ledger: [...predecessors, { ...receipt, source_sha256: '0'.repeat(64) }] })
  await assert.rejects(mismatch.run(), /STAGING_MANAGED_READINESS_LEDGER_MISMATCH/u)
  assert.equal(mismatch.calls.at(-1).text, 'ROLLBACK')

  const badReadback = setup({ badReadback: true })
  await assert.rejects(badReadback.run(), /STAGING_MANAGED_READINESS_READBACK_FAILED/u)
  assert.equal(badReadback.calls.at(-1).text, 'ROLLBACK')

  const sqlFailure = setup({ applyError: 'STAGING_MANAGED_READINESS_TARGET_INVALID' })
  await assert.rejects(sqlFailure.run(), /STAGING_MANAGED_READINESS_TARGET_INVALID/u)
  assert.equal(sqlFailure.calls.at(-1).text, 'ROLLBACK')
})

test('005 stays outside the production migration profile and preserves all staging predecessor pairs', async () => {
  const profile = JSON.parse(await readFile(new URL('../config/release/dev040-orgmaster-independent-production-v3.json', import.meta.url), 'utf8'))
  assert.equal(profile.migrations.entries.some(entry => entry.path === migration.path), false)
  for (const { name } of predecessors) assert.match(sql, new RegExp(name.replaceAll('.', '\\.'), 'u'))
})
