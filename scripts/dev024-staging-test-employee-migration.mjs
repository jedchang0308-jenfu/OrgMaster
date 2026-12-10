import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import pg from 'pg'

export const STAGING_TEST_EMPLOYEE_MIGRATION = Object.freeze({
  version: 'dev024-staging-orgmaster-001',
  name: '001_dev024_first_admin_employee.sql',
  path: 'db/migrations/staging/001_dev024_first_admin_employee.sql',
  target: Object.freeze({
    projectId: 'jenfu-platform-nonprod', database: 'jenfu_stg', postgresVersionNum: 170010,
    marker: 'JENFU_ENVIRONMENT=staging;DEV=DEV-010;SLICE=N1C',
    sessionUser: 'dev010-stg-orgmaster-migrator@jenfu-platform-nonprod.iam',
  }),
})

const fail = code => { throw Object.assign(new Error(code), { code }) }
const exactKeys = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).sort().join(',') === [...keys].sort().join(',')

export function assertStagingTestEmployeeTarget(value) {
  if (!exactKeys(value, ['projectId', 'database', 'postgresVersionNum', 'marker', 'sessionUser']) ||
      value.projectId !== STAGING_TEST_EMPLOYEE_MIGRATION.target.projectId ||
      value.database !== STAGING_TEST_EMPLOYEE_MIGRATION.target.database ||
      Number(value.postgresVersionNum) !== STAGING_TEST_EMPLOYEE_MIGRATION.target.postgresVersionNum ||
      value.marker !== STAGING_TEST_EMPLOYEE_MIGRATION.target.marker ||
      value.sessionUser !== STAGING_TEST_EMPLOYEE_MIGRATION.target.sessionUser) fail('STAGING_TEST_EMPLOYEE_TARGET_INVALID')
  return STAGING_TEST_EMPLOYEE_MIGRATION.target
}

export async function loadStagingTestEmployeeMigration(sourceRoot = new URL('../', import.meta.url)) {
  const path = new URL(STAGING_TEST_EMPLOYEE_MIGRATION.path, sourceRoot)
  const sql = await readFile(path)
  return { sql, sourceSha256: createHash('sha256').update(sql).digest('hex') }
}

export async function applyStagingTestEmployeeMigration({ database, projectId, sourceRevision, sourceRoot = new URL('../', import.meta.url) }) {
  if (!/^[a-f0-9]{40}$/u.test(sourceRevision ?? '')) fail('STAGING_TEST_EMPLOYEE_SOURCE_REVISION_INVALID')
  const migration = await loadStagingTestEmployeeMigration(sourceRoot)
  const target = (await database.query(`SELECT current_database() AS database, SESSION_USER::text AS "sessionUser",
    current_setting('server_version_num')::integer AS "postgresVersionNum",
    shobj_description((SELECT oid FROM pg_database WHERE datname=current_database()), 'pg_database') AS marker`)).rows?.[0]
  assertStagingTestEmployeeTarget({ projectId, ...target })
  await database.query('BEGIN')
  try {
    const state = (await database.query(`SELECT to_regclass('orgmaster_core.staging_schema_migrations') AS ledger,
      to_regprocedure('orgmaster_core.stage_approved_staging_test_employee_v1(jsonb)') AS producer`)).rows[0]
    if (state.ledger) {
      if (!state.producer) fail('STAGING_TEST_EMPLOYEE_MIGRATION_PARTIAL')
      const existing = (await database.query('SELECT version,name,trim(source_sha256) AS source_sha256,trim(source_revision) AS source_revision FROM orgmaster_core.staging_schema_migrations WHERE version=$1', [STAGING_TEST_EMPLOYEE_MIGRATION.version])).rows
      if (existing.length !== 1 || existing[0].version !== STAGING_TEST_EMPLOYEE_MIGRATION.version ||
          existing[0].name !== STAGING_TEST_EMPLOYEE_MIGRATION.name || existing[0].source_sha256 !== migration.sourceSha256) fail('STAGING_TEST_EMPLOYEE_MIGRATION_LEDGER_MISMATCH')
      await database.query('COMMIT')
      return { status: 'PRESENT', ...STAGING_TEST_EMPLOYEE_MIGRATION, sourceSha256: migration.sourceSha256, appliedSourceRevision: existing[0].source_revision }
    }
    if (state.producer) fail('STAGING_TEST_EMPLOYEE_MIGRATION_PARTIAL')
    await database.query(migration.sql.toString('utf8'))
    await database.query(`INSERT INTO orgmaster_core.staging_schema_migrations(version,name,source_sha256,source_revision)
      VALUES($1,$2,$3,$4)`, [STAGING_TEST_EMPLOYEE_MIGRATION.version, STAGING_TEST_EMPLOYEE_MIGRATION.name, migration.sourceSha256, sourceRevision])
    const ledger = (await database.query('SELECT version,name,trim(source_sha256) AS source_sha256,trim(source_revision) AS source_revision FROM orgmaster_core.staging_schema_migrations WHERE version=$1', [STAGING_TEST_EMPLOYEE_MIGRATION.version])).rows
    if (ledger.length !== 1 || ledger[0].version !== STAGING_TEST_EMPLOYEE_MIGRATION.version ||
        ledger[0].name !== STAGING_TEST_EMPLOYEE_MIGRATION.name || ledger[0].source_sha256 !== migration.sourceSha256 ||
        ledger[0].source_revision !== sourceRevision) fail('STAGING_TEST_EMPLOYEE_MIGRATION_READBACK_FAILED')
    await database.query('COMMIT')
    return { status: 'APPLIED', ...STAGING_TEST_EMPLOYEE_MIGRATION, sourceSha256: migration.sourceSha256 }
  } catch (error) {
    await database.query('ROLLBACK').catch(() => {})
    throw error
  }
}

export function readStagingTestEmployeeTargetEnvironment(env = process.env) {
  return {
    projectId: env.GOOGLE_CLOUD_PROJECT,
    database: env.ORGMASTER_POSTGRES_DATABASE,
    postgresVersionNum: Number(env.ORGMASTER_EXPECTED_POSTGRES_VERSION_NUM),
    marker: env.ORGMASTER_DATABASE_ENVIRONMENT_MARKER,
    sessionUser: env.ORGMASTER_POSTGRES_IAM_LOGIN,
  }
}

function parseArgs(argv) {
  const values = new Set(argv)
  if (values.size !== argv.length || argv.some(value => value !== '--plan' && value !== '--execute') ||
      values.has('--plan') === values.has('--execute')) fail('STAGING_TEST_EMPLOYEE_MIGRATION_ARGUMENT_INVALID')
  return { execute: values.has('--execute') }
}

async function main() {
  const options = parseArgs(process.argv.slice(2)), env = process.env, target = readStagingTestEmployeeTargetEnvironment(env)
  assertStagingTestEmployeeTarget(target)
  if (env.ORGMASTER_DEPLOYMENT_ENV !== 'staging' || !env.DEV024_STAGING_TEST_EMPLOYEE_POSTGRES_URL ||
      !/^[a-f0-9]{40}$/u.test(env.DEV024_STAGING_SOURCE_REVISION ?? '')) fail('STAGING_TEST_EMPLOYEE_TARGET_INVALID')
  const database = new pg.Client({ connectionString: env.DEV024_STAGING_TEST_EMPLOYEE_POSTGRES_URL,
    application_name: 'orgmaster-dev024-staging-test-employee-migration', connectionTimeoutMillis: 5000,
    statement_timeout: 15_000, query_timeout: 20_000 })
  try {
    await database.connect()
    if (!options.execute) {
      const migration = await loadStagingTestEmployeeMigration()
      process.stdout.write(JSON.stringify({ status: 'PLAN', ...STAGING_TEST_EMPLOYEE_MIGRATION, sourceSha256: migration.sourceSha256 }) + '\n')
      return
    }
    const receipt = await applyStagingTestEmployeeMigration({ database, projectId: target.projectId, sourceRevision: env.DEV024_STAGING_SOURCE_REVISION })
    process.stdout.write(JSON.stringify(receipt) + '\n')
  } finally { await database.end().catch(() => {}) }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (!process.execArgv.includes('--experimental-transform-types')) {
    const child = spawnSync(process.execPath, ['--experimental-transform-types', fileURLToPath(import.meta.url), ...process.argv.slice(2)], { stdio: 'inherit', windowsHide: true })
    process.exit(child.status ?? 1)
  }
  main().catch(error => { process.stderr.write(`${error?.code ?? error?.message ?? 'STAGING_TEST_EMPLOYEE_MIGRATION_FAILED'}\n`); process.exitCode = 1 })
}
