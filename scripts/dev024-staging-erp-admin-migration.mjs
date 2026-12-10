import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { assertStagingTestEmployeeTarget } from './dev024-staging-test-employee-migration.mjs'

export const STAGING_ERP_ADMIN_MIGRATION = Object.freeze({
  version: 'dev024-staging-erp-admin-002', name: '002_dev024_erp_administration_catalog.sql',
  path: 'db/migrations/staging/002_dev024_erp_administration_catalog.sql',
})
const fail = code => { throw Object.assign(new Error(code), { code }) }

export async function applyStagingErpAdminMigration({ database, projectId, sourceRevision, sourceRoot = new URL('../', import.meta.url) }) {
  if (!/^[a-f0-9]{40}$/u.test(sourceRevision ?? '')) fail('STAGING_ERP_ADMIN_SOURCE_REVISION_INVALID')
  const sql = await readFile(new URL(STAGING_ERP_ADMIN_MIGRATION.path, sourceRoot))
  const sourceSha256 = createHash('sha256').update(sql).digest('hex')
  const target = (await database.query(`SELECT current_database() AS database, SESSION_USER::text AS "sessionUser",
    current_setting('server_version_num')::integer AS "postgresVersionNum",
    shobj_description((SELECT oid FROM pg_database WHERE datname=current_database()), 'pg_database') AS marker`)).rows?.[0]
  assertStagingTestEmployeeTarget({ projectId, ...target })
  await database.query('BEGIN')
  try {
    await database.query("SELECT pg_advisory_xact_lock(hashtext('dev024-staging-erp-admin-002'),hashtext(current_database()))")
    const ledger = await database.query(`SELECT version,name,trim(source_sha256) AS source_sha256,trim(source_revision) AS source_revision
      FROM orgmaster_core.staging_schema_migrations WHERE version=$1`, [STAGING_ERP_ADMIN_MIGRATION.version])
    if (ledger.rows.length) {
      const row = ledger.rows[0]
      if (ledger.rows.length !== 1 || row.name !== STAGING_ERP_ADMIN_MIGRATION.name || row.source_sha256 !== sourceSha256 ||
          row.source_revision !== sourceRevision) fail('STAGING_ERP_ADMIN_MIGRATION_LEDGER_MISMATCH')
      await database.query('COMMIT')
      return { status: 'PRESENT', ...STAGING_ERP_ADMIN_MIGRATION, sourceSha256 }
    }
    await database.query(sql.toString('utf8'))
    await database.query(`INSERT INTO orgmaster_core.staging_schema_migrations(version,name,source_sha256,source_revision)
      VALUES($1,$2,$3,$4)`, [STAGING_ERP_ADMIN_MIGRATION.version, STAGING_ERP_ADMIN_MIGRATION.name, sourceSha256, sourceRevision])
    const readback = (await database.query(`SELECT name,trim(source_sha256) AS source_sha256,trim(source_revision) AS source_revision
      FROM orgmaster_core.staging_schema_migrations WHERE version=$1`, [STAGING_ERP_ADMIN_MIGRATION.version])).rows
    if (readback.length !== 1 || readback[0].name !== STAGING_ERP_ADMIN_MIGRATION.name ||
        readback[0].source_sha256 !== sourceSha256 || readback[0].source_revision !== sourceRevision) fail('STAGING_ERP_ADMIN_MIGRATION_READBACK_FAILED')
    await database.query('COMMIT')
    return { status: 'APPLIED', ...STAGING_ERP_ADMIN_MIGRATION, sourceSha256 }
  } catch (error) {
    await database.query('ROLLBACK').catch(() => {})
    throw error
  }
}
