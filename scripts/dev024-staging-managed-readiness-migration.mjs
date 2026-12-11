import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { assertStagingTestEmployeeTarget } from './dev024-staging-test-employee-migration.mjs'

export const STAGING_MANAGED_READINESS_MIGRATION = Object.freeze({
  version: 'dev024-staging-managed-readiness-005',
  name: '005_dev024_staging_managed_readiness.sql',
  path: 'db/migrations/staging/005_dev024_staging_managed_readiness.sql',
})

const PREDECESSORS = Object.freeze([
  ['dev024-staging-orgmaster-001', '001_dev024_first_admin_employee.sql'],
  ['dev024-staging-erp-admin-002', '002_dev024_erp_administration_catalog.sql'],
  ['dev024-staging-lifecycle-003', '003_dev024_staging_lifecycle_workloads.sql'],
  ['dev024-staging-relationship-fence-004', '004_dev024_projed_relationship_statement_fence.sql'],
])
const fail = code => { throw Object.assign(new Error(code), { code }) }

export async function applyStagingManagedReadinessMigration({ database, projectId, sourceRevision, sourceRoot = new URL('../', import.meta.url) }) {
  if (!/^[a-f0-9]{40}$/u.test(sourceRevision ?? '')) fail('STAGING_MANAGED_READINESS_SOURCE_REVISION_INVALID')
  const sql = await readFile(new URL(STAGING_MANAGED_READINESS_MIGRATION.path, sourceRoot))
  const sourceSha256 = createHash('sha256').update(sql).digest('hex')
  const target = (await database.query(`SELECT current_database() AS database, SESSION_USER::text AS "sessionUser",
    current_setting('server_version_num')::integer AS "postgresVersionNum",
    shobj_description((SELECT oid FROM pg_database WHERE datname=current_database()), 'pg_database') AS marker`)).rows?.[0]
  assertStagingTestEmployeeTarget({ projectId, ...target })

  await database.query('BEGIN')
  try {
    await database.query("SELECT pg_advisory_xact_lock(hashtext('dev024-staging-managed-readiness'),hashtext(current_database()))")
    const rows = (await database.query(`SELECT version,name,trim(source_sha256) AS source_sha256,
      trim(source_revision) AS source_revision FROM orgmaster_core.staging_schema_migrations ORDER BY version`)).rows
    const expectedVersions = [...PREDECESSORS.map(([version]) => version), STAGING_MANAGED_READINESS_MIGRATION.version]
    if (rows.length < PREDECESSORS.length || rows.length > expectedVersions.length ||
        PREDECESSORS.some(([version, name]) => rows.filter(row => row.version === version && row.name === name).length !== 1) ||
        rows.some(row => !expectedVersions.includes(row.version)) ||
        rows.some(row => !/^[a-f0-9]{64}$/u.test(row.source_sha256 ?? '') || !/^[a-f0-9]{40}$/u.test(row.source_revision ?? ''))) {
      fail('STAGING_MANAGED_READINESS_PREDECESSOR_LEDGER_INVALID')
    }

    const prior = rows.filter(row => row.version === STAGING_MANAGED_READINESS_MIGRATION.version)
    if (prior.length) {
      if (rows.length !== expectedVersions.length || prior.length !== 1 ||
          prior[0].name !== STAGING_MANAGED_READINESS_MIGRATION.name ||
          prior[0].source_sha256 !== sourceSha256 || prior[0].source_revision !== sourceRevision) {
        fail('STAGING_MANAGED_READINESS_LEDGER_MISMATCH')
      }
      await database.query('COMMIT')
      return { status: 'PRESENT', ...STAGING_MANAGED_READINESS_MIGRATION, sourceSha256 }
    }

    if (rows.length !== PREDECESSORS.length) fail('STAGING_MANAGED_READINESS_PREDECESSOR_LEDGER_INVALID')
    await database.query(sql.toString('utf8'))
    await database.query(`INSERT INTO orgmaster_core.staging_schema_migrations(version,name,source_sha256,source_revision)
      VALUES($1,$2,$3,$4)`, [STAGING_MANAGED_READINESS_MIGRATION.version, STAGING_MANAGED_READINESS_MIGRATION.name, sourceSha256, sourceRevision])
    const readback = (await database.query(`SELECT version,name,trim(source_sha256) AS source_sha256,
      trim(source_revision) AS source_revision FROM orgmaster_core.staging_schema_migrations WHERE version=$1`,
    [STAGING_MANAGED_READINESS_MIGRATION.version])).rows
    if (readback.length !== 1 || readback[0].name !== STAGING_MANAGED_READINESS_MIGRATION.name ||
        readback[0].source_sha256 !== sourceSha256 || readback[0].source_revision !== sourceRevision) {
      fail('STAGING_MANAGED_READINESS_READBACK_FAILED')
    }
    await database.query('COMMIT')
    return { status: 'APPLIED', ...STAGING_MANAGED_READINESS_MIGRATION, sourceSha256 }
  } catch (error) {
    await database.query('ROLLBACK').catch(() => {})
    throw error
  }
}
