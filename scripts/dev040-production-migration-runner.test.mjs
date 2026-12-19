import {LOGIN_PERFORMANCE_MODE,LOGIN_PERFORMANCE_ENTRY} from './lib/dev057-login-performance-migration.mjs'
import {LOGIN_PERFORMANCE_TARGET} from './dev040-production-migration-runner.mjs'
import {GOVERNANCE_READ_MODE,GOVERNANCE_READ_ENTRY} from './lib/dev057-governance-read-migration.mjs'
import {GOVERNANCE_READ_TARGET} from './dev040-production-migration-runner.mjs'
import { EMPLOYEE_DEADLINE_MODE } from './lib/dev057-projet-signin-migration.mjs'
import { EMPLOYEE_DEADLINE_TARGET } from './dev040-production-migration-runner.mjs'
import { UNIFIED_PDM_MODE } from './lib/dev057-unified-pdm-migration.mjs'
import { UNIFIED_PDM_TARGET } from './dev040-production-migration-runner.mjs'
import { ERP_EXPENSE_MODE, ERP_EXPENSE_ENTRY, ERP_EXPENSE_ENTRIES } from './lib/dev057-erp-expense-migration.mjs'
import { ERP_EXPENSE_TARGET } from './dev040-production-migration-runner.mjs'
import {EMPLOYEE_LINK_MODE} from './lib/dev057-projed-employee-link-migration.mjs'
import {EMPLOYEE_LINK_TARGET} from './dev040-production-migration-runner.mjs'
import {GOVERNANCE_UPDATE_TARGET} from './dev040-production-migration-runner.mjs'
import {APP_ADMIN_FULL_TARGET} from './dev040-production-migration-runner.mjs'
import {APP_ADMIN_FULL_MODE} from './lib/dev070-app-admin-full-migration.mjs'
import {CENTRAL_EMPLOYEE_MODE} from './lib/dev057-central-employee-migration.mjs'
import {CENTRAL_EMPLOYEE_TARGET} from './dev040-production-migration-runner.mjs'
import {GOVERNANCE_UPDATE_MODE} from './lib/dev070-governance-update-migration.mjs'
import {GREASE_ADMIN_TARGET} from './dev040-production-migration-runner.mjs'
import {GREASE_ADMIN_MODE} from './lib/dev038-grease-admin-migration.mjs'
import { DEV057_USERS_TARGET } from './dev040-production-migration-runner.mjs'
import { CANONICAL_WRITE_TARGET, FULL_ACCESS_TARGET, GREASE_TRAP_TARGET, ADMIN_SCOPE_TARGET } from './dev040-production-migration-runner.mjs'
import { FULL_ACCESS_MODE, GREASE_TRAP_MODE, ADMIN_SCOPE_MODE } from './lib/dev070-fms-projection-current-migration.mjs'
import { CANONICAL_WRITE_MODE } from './lib/dev070-canonical-write-migration.mjs'
import { DEV057_USERS_RELEASE_MODE } from './lib/dev057-projed-users-migration.mjs'
import { DEV057_EXTERNAL_TARGET } from './dev040-production-migration-runner.mjs'
import { DEV057_EXTERNAL_RELEASE_MODE } from './lib/dev057-projed-external-migration.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  assertMigrationBundle,
  assertRunnerTarget,
  canonicalize,
  crc32cBase64,
  executeProductionMigration,
  parseGsUri,
  parseRunnerArgs,
  planMigration,
  sha256,
} from './lib/dev012-production-migration-runner.mjs'
import { DEV057_PROJED_TARGET, DEV060_TARGET, DEV070_TARGET, TARGET, parseOrgmasterRunnerArgs, runMain } from './dev040-production-migration-runner.mjs'
import { DEV057_PROJED_RELEASE_MODE } from './lib/dev057-projed-principal-migration.mjs'
import {DEV070_RELEASE_MODE,DEV070_MIGRATION_ENTRY_COUNT,DEV070_ACCEPTED_LEDGER_COUNTS} from './lib/dev070-administration-migration.mjs'
import { DEV060_RELEASE_MODE } from './lib/dev060-fms-catalog-activation-migration.mjs'
import { buildOrgmasterPackage } from './dev010-n1c-orgmaster-package.mjs'
import { buildDev040MigrationBundle } from './lib/dev040-orgmaster-independent-release.mjs'

const repositoryRoot = fileURLToPath(new URL('../', import.meta.url))

function dockerCopyDestinations(dockerfile) {
  const destinations = new Set()
  for (const line of dockerfile.split(/\r?\n/u)) {
    const parts = line.trim().split(/\s+/u)
    if (parts[0] !== 'COPY') continue
    const sources = parts.slice(1, -1)
    const target = parts.at(-1)
    const targetIsDirectory = sources.length > 1 || target === '.' || target === './' || target.endsWith('/')
    for (const source of sources) {
      destinations.add(targetIsDirectory ? path.posix.join(target, path.posix.basename(source)) : target)
    }
  }
  return destinations
}

function localStaticImports(source) {
  const imports = []
  const pattern = /^\s*(?:import|export)\s+(?:[^'";]*?\s+from\s*)?(['"])([^'"]+)\1/gmu
  for (const match of source.matchAll(pattern)) imports.push(match[2])
  return imports.filter((specifier) => specifier.startsWith('./') || specifier.startsWith('../'))
}

const H40 = 'a'.repeat(40)
const environment = {
  OWNER_APPLICATION_ID: TARGET.ownerApplicationId,
  RELEASE_BUCKET: TARGET.releaseBucket,
  GOOGLE_CLOUD_PROJECT: 'jenfu-platform-prod',
  GOOGLE_CLOUD_REGION: 'asia-east1',
  CLOUD_SQL_INSTANCE_CONNECTION_NAME: 'jenfu-platform-prod:asia-east1:jenfu-platform-prod-pg',
  POSTGRES_DATABASE: 'jenfu_prod',
  POSTGRES_IAM_LOGIN: TARGET.login,
  POSTGRES_SOCKET: '/cloudsql/jenfu-platform-prod:asia-east1:jenfu-platform-prod-pg',
  CLOUD_RUN_JOB: TARGET.job,
}

function fixture({loginPerformance=false,governanceRead=false,erpExpense=false,employeeDeadline=false,unifiedPdm=false,centralEmployee=false,employeeLink=false,administration=false, projed=false, external=false, users=false, scoped=false, greaseTrap=false, fullAccess=false, canonicalWrite=false, greaseAdmin=false,governanceUpdate=false,appAdminFull=false}={}) {
  const profile = JSON.parse(readFileSync(new URL('../config/release/dev040-orgmaster-independent-production-v3.json', import.meta.url), 'utf8'))
  const n1c = JSON.parse(readFileSync(new URL('../config/dev-010/n1c-orgmaster.json', import.meta.url), 'utf8'))
  const files = new Map([...profile.migrations.entries,...(erpExpense?ERP_EXPENSE_ENTRIES:[])].map((entry) => [entry.path, readFileSync(path.join(repositoryRoot, entry.path))]))
  const complete=buildDev040MigrationBundle(profile, buildOrgmasterPackage(n1c), files, H40, loginPerformance ? {releaseMode:LOGIN_PERFORMANCE_MODE,executionMode:"full_release"} : governanceRead ? {releaseMode:GOVERNANCE_READ_MODE,executionMode:"full_release"} : erpExpense ? {releaseMode:ERP_EXPENSE_MODE,executionMode:"full_release"} : {})
  if (loginPerformance || governanceRead) return repackBundle(complete.bundle)
  if (employeeDeadline) return repackBundle({...complete.bundle,entries:complete.bundle.entries.slice(0,90)})
  if (unifiedPdm) return repackBundle({...complete.bundle,entries:complete.bundle.entries.slice(0,88)})
  if (erpExpense) return repackBundle(complete.bundle)
  if (centralEmployee) return repackBundle({...complete.bundle,entries:complete.bundle.entries.slice(0,87)})
  if (appAdminFull) return repackBundle({...complete.bundle,entries:complete.bundle.entries.slice(0,85)})
  if (employeeLink) return repackBundle({...complete.bundle,entries:complete.bundle.entries.slice(0,79)})
  if (governanceUpdate) return repackBundle({...complete.bundle,entries:complete.bundle.entries.slice(0,78)})
  if (greaseAdmin) return repackBundle({...complete.bundle,entries:complete.bundle.entries.slice(0,76)})
  if (canonicalWrite) return repackBundle({...complete.bundle,entries:complete.bundle.entries.slice(0,75)})
  if (fullAccess) return repackBundle({...complete.bundle,entries:complete.bundle.entries.slice(0,74)})
  if (greaseTrap) return repackBundle({...complete.bundle,entries:complete.bundle.entries.slice(0,73)})
  if (scoped) return repackBundle({...complete.bundle,entries:complete.bundle.entries.slice(0,72)})
  return repackBundle({...complete.bundle,entries:complete.bundle.entries.slice(0,users ? 70 : external ? 65 : projed ? 64 : administration ? DEV070_MIGRATION_ENTRY_COUNT : TARGET.entryCount)})
}

function ledgerFor(bundle, count, { sourceRevision = 'prior' } = {}) {
  return bundle.entries.slice(0, count).map((entry) => ({ version: entry.version, name: entry.name, checksum_sha256: entry.appliedSha256, source_revision: sourceRevision }))
}

function repackBundle(bundle) {
  const core = { ...bundle }
  delete core.manifestSha256
  const value = { ...core, manifestSha256: sha256(canonicalize(core)) }
  const bytes = Buffer.from(`${canonicalize(value)}\n`, 'utf8')
  return { bundle: value, bytes, bundleSha256: sha256(bytes) }
}

async function assertRunnerRejectsBundle(input, pattern, migrationMode = null) {
  let clientConstructed = false
  class Client {
    constructor() {
      clientConstructed = true
      throw new Error('database connection must not be attempted')
    }
  }
  const fetchImpl = async (url) => {
    if (String(url).startsWith('http://metadata.google.internal/')) return Response.json({ access_token: 'x'.repeat(30), expires_in: 3600 })
    return String(url).includes('alt=media')
      ? new Response(input.bytes)
      : Response.json({ generation: '1', crc32c: crc32cBase64(input.bytes) })
  }
  const argv = ['--bundle-ref', `gs://${TARGET.releaseBucket}/source/migration-bundles/a.json`, '--bundle-sha256', input.bundleSha256, '--source-revision', H40, '--output-ref', `gs://${TARGET.releaseBucket}/receipts/schema.json`]
  if (migrationMode) argv.push('--migration-mode', migrationMode)
  await assert.rejects(() => runMain({ argv, environment, Client, fetchImpl }), pattern)
  assert.equal(clientConstructed, false, 'invalid bundle must be rejected before database construction')
}

function fakeDatabase(ledger, statements, { missingLedger = false } = {}) {
  return {
    async query(sql, values) {
      statements.push(sql)
      if (sql.startsWith('SELECT current_database')) return { rows: [{ database: 'jenfu_prod', user: TARGET.login, postgresMajor: 17, migratorMember: true, runtimeCanCreateCore: false }] }
      if (sql.includes('unnest(')) return { rows: TARGET.siblingCoreSchemas.map((schema_name) => ({ schema_name, can_use: false })) }
      if (sql.includes('ORDER BY applied_at')) {
        if (missingLedger) throw Object.assign(new Error('missing relation'), { code: '42P01' })
        return { rows: ledger.map((row) => ({ ...row })) }
      }
      if (sql.startsWith('INSERT INTO')) ledger.push({ version: values[0], name: values[1], checksum_sha256: values[2], source_revision: values[3] })
      return { rows: [] }
    },
  }
}

const writesStarted = (statements) => statements.some((sql) => /^\s*(?:BEGIN\b|CREATE\b|ALTER\b|DROP\b|INSERT\b|UPDATE\b|DELETE\b|GRANT\b|REVOKE\b)/imu.test(sql))

test('ProJED fixed runner resumes only the exact 60-to-64 prefix and refuses older or corrupted ledgers before writes', async () => {
  const input = fixture({projed: true})
  for (const count of [60, 61, 62, 63, 64]) {
    const ledger = ledgerFor(input.bundle, count), statements = []
    const receipt = await executeProductionMigration({bundle: input.bundle, database: fakeDatabase(ledger, statements), target: DEV057_PROJED_TARGET, sourceRevision: H40, denyDatabaseConnect: async () => true})
    assert.equal(receipt.ledgerCount, 64)
    assert.equal(receipt.applied, 64 - count)
  }
  for (const count of [10, 31, 39, 59, 65]) {
    const ledger = ledgerFor(input.bundle, Math.min(count, 64)), statements = []
    if (count === 65) ledger.push({...ledger.at(-1), version: 'unknown'})
    await assert.rejects(() => executeProductionMigration({bundle: input.bundle, database: fakeDatabase(ledger, statements), target: DEV057_PROJED_TARGET, sourceRevision: H40, denyDatabaseConnect: async () => true}), /MIGRATION_EXISTING_LEDGER_COUNT_INVALID/)
    assert.equal(writesStarted(statements), false)
  }
  const ledger = ledgerFor(input.bundle, 61), statements = []
  ledger[60].checksum_sha256 = 'f'.repeat(64)
  await assert.rejects(() => executeProductionMigration({bundle: input.bundle, database: fakeDatabase(ledger, statements), target: DEV057_PROJED_TARGET, sourceRevision: H40, denyDatabaseConnect: async () => true}), /MIGRATION_LEDGER_PREFIX_MISMATCH/)
  assert.equal(writesStarted(statements), false)
})

test('DEV-058/059/060 runner entry count matches the controlled production profile and real bundle', () => {
  const profile = JSON.parse(readFileSync(new URL('../config/release/dev040-orgmaster-independent-production-v3.json', import.meta.url), 'utf8'))
  assert.equal(DEV057_PROJED_TARGET.entryCount,64)
  assert.equal(DEV070_TARGET.entryCount,60)
  assert.deepEqual(DEV057_PROJED_TARGET.allowedExistingLedgerCounts, [60, 61, 62, 63, 64])
  assert.equal(TARGET.entryCount, 39)
  assert.equal(profile.migrations.baselineCount, 10)
  assert.deepEqual(TARGET.allowedExistingLedgerCounts, [31, 32, 33, 34, 35, 36, 37, 38, 39])
  assert.deepEqual(DEV060_TARGET.allowedExistingLedgerCounts, [38, 39])
  assert.deepEqual(profile.migrations.entries.slice(31,TARGET.entryCount).map((entry) => entry.version), ['dev058-orgmaster-034', 'dev058-orgmaster-035', 'dev058-orgmaster-036', 'dev058-orgmaster-037', 'dev059-orgmaster-038', 'dev065-orgmaster-039', 'dev065-orgmaster-040', 'dev060-orgmaster-041'])
  const input = fixture()
  assertMigrationBundle(input.bundle, { target: TARGET, sourceRevision: H40, bundleSha256: input.bundleSha256, bytes: input.bytes })
  assert.deepEqual(input.bundle.entries.slice(31).map(({ order, version, path, sourceSha256, appliedSha256 }) => ({ order, version, path, sourceSha256, appliedSha256 })), profile.migrations.entries.slice(31,TARGET.entryCount))
})

test('S1B-21 OrgMaster runner accepts only exact production target and refs', () => {
  assert.equal(assertRunnerTarget(environment, TARGET).database, 'jenfu_prod')
  assert.throws(() => assertRunnerTarget({ ...environment, POSTGRES_DATABASE: 'jenfu_stg' }, TARGET), /TARGET_MISMATCH/)
  assert.equal(parseGsUri(`gs://${TARGET.releaseBucket}/source/migration-bundles/a.json`, TARGET.releaseBucket, 'source/migration-bundles').object, 'source/migration-bundles/a.json')
  assert.throws(() => parseGsUri('gs://jenfu-platform-prod-aipdm-release/source/migration-bundles/a.json', TARGET.releaseBucket, 'source/migration-bundles'), /GCS_REF_INVALID/)
  const args = ['--bundle-ref', `gs://${TARGET.releaseBucket}/source/migration-bundles/a.json`, '--bundle-sha256', 'b'.repeat(64), '--source-revision', H40, '--output-ref', `gs://${TARGET.releaseBucket}/receipts/r/migrate.json`, '--data-ref', `gs://${TARGET.releaseBucket}/source/production-data/REL-001/data.json`, '--data-sha256', 'c'.repeat(64), '--bootstrap-ref', `gs://${TARGET.releaseBucket}/receipts/releases/REL-001/first-principal-bootstrap.json`, '--bootstrap-sha256', 'd'.repeat(64)]
  assert.equal(parseRunnerArgs(args.slice(0, 8)).sourceRevision, H40)
  assert.equal(parseOrgmasterRunnerArgs([...args.slice(0, 8), '--migration-mode', DEV060_RELEASE_MODE]).migrationMode, DEV060_RELEASE_MODE)
  assert.equal(parseOrgmasterRunnerArgs([...args.slice(0,8),'--migration-mode',DEV070_RELEASE_MODE]).migrationMode,DEV070_RELEASE_MODE)
  assert.throws(() => parseRunnerArgs(args.slice(0, 6)), /MIGRATION_ARGUMENT_INVALID/)
  assert.throws(() => parseRunnerArgs(args), /MIGRATION_ARGUMENT_INVALID/)
  assert.throws(() => parseOrgmasterRunnerArgs([...args.slice(0, 8), '--migration-mode', 'DEV059_FMS_AUTHORITY_APPEND']), /MIGRATION_ARGUMENT_INVALID/)
  assert.throws(() => parseOrgmasterRunnerArgs([...args.slice(0, 8), '--migration-mode', DEV060_RELEASE_MODE, '--migration-mode', DEV060_RELEASE_MODE]), /MIGRATION_ARGUMENT_INVALID/)
  assert.equal(crc32cBase64(Buffer.from('123456789')), '4waSgw==')
})

test('OrgMaster runner applies the full DEV-058/059/060 suffix and resumes only verified 31-39 row prefixes', async () => {
  const input = fixture()
  for (const count of TARGET.allowedExistingLedgerCounts) {
    const ledger = ledgerFor(input.bundle, count)
    assert.deepEqual(planMigration(input.bundle, ledger).map((entry) => entry.version), input.bundle.entries.slice(count).map((entry) => entry.version))
    const statements = []
    const receipt = await executeProductionMigration({ bundle: input.bundle, database: fakeDatabase(ledger, statements), target: TARGET, sourceRevision: H40, denyDatabaseConnect: async () => true, now: () => '2026-09-08T00:00:00.000Z' })
    assert.equal(receipt.status, 'PASS')
    assert.equal(receipt.applied, TARGET.entryCount - count)
    assert.equal(receipt.replayed, count)
    assert.equal(receipt.ledgerCount, TARGET.entryCount)
    assert.equal(ledger.length, TARGET.entryCount)
    assert.equal(statements.filter((value) => value === 'BEGIN').length, TARGET.entryCount - count)
  }
  const missing = ledgerFor(input.bundle, TARGET.entryCount).slice(1)
  assert.throws(() => planMigration(input.bundle, missing), /LEDGER_PREFIX_MISMATCH|BASELINE_INCOMPLETE/)
})

test('OrgMaster pre-write ledger guard rejects 030/010/029/040 and invalid prefix fields', async () => {
  const input = fixture()
  for (const count of [30, 10, 29, 40]) {
    const ledger = ledgerFor(input.bundle, Math.min(count, TARGET.entryCount))
    if (count === 40) ledger.push({ version: 'unexpected-extra', name: 'unexpected', checksum_sha256: 'f'.repeat(64), source_revision: 'prior' })
    const statements = []
    await assert.rejects(() => executeProductionMigration({ bundle: input.bundle, database: fakeDatabase(ledger, statements), target: TARGET, sourceRevision: H40, denyDatabaseConnect: async () => true }), /MIGRATION_EXISTING_LEDGER_COUNT_INVALID/)
    assert.equal(writesStarted(statements), false, `count ${count} must be rejected before any write`)
  }
  const missingStatements = []
  await assert.rejects(() => executeProductionMigration({ bundle: input.bundle, database: fakeDatabase([], missingStatements, { missingLedger: true }), target: TARGET, sourceRevision: H40, denyDatabaseConnect: async () => true }), /MIGRATION_BASELINE_MISSING/)
  assert.equal(writesStarted(missingStatements), false)
  for (const field of ['version', 'name', 'checksum_sha256']) {
    const corrupt = ledgerFor(input.bundle, 38)
    corrupt[37][field] = field === 'checksum_sha256' ? 'f'.repeat(64) : `wrong-${field}`
    const corruptStatements = []
    await assert.rejects(() => executeProductionMigration({ bundle: input.bundle, database: fakeDatabase(corrupt, corruptStatements), target: TARGET, sourceRevision: H40, denyDatabaseConnect: async () => true }), /MIGRATION_LEDGER_PREFIX_MISMATCH/)
    assert.equal(writesStarted(corruptStatements), false, `${field} drift must fail before append SQL or ledger insert`)
  }
})

test('DEV-060 fixed runner mode applies only 38-to-39 and safely replays full 39', async () => {
  const input = fixture()
  for (const count of DEV060_TARGET.allowedExistingLedgerCounts) {
    const ledger = ledgerFor(input.bundle, count)
    const statements = []
    const receipt = await executeProductionMigration({ bundle: input.bundle, database: fakeDatabase(ledger, statements), target: DEV060_TARGET, sourceRevision: H40, denyDatabaseConnect: async () => true })
    assert.equal(receipt.ledgerCount, 39)
    assert.equal(receipt.applied, 39 - count)
    assert.equal(receipt.replayed, count)
    assert.equal(statements.filter(sql => sql === 'BEGIN').length, 39 - count)
  }
})

test('DEV-060 fixed runner rejects 37 rows, foreign prefix and checksum drift before SQL', async () => {
  const input = fixture()
  const cases = []
  cases.push(ledgerFor(input.bundle, 37))
  const foreign = ledgerFor(input.bundle, 38)
  foreign[37].version = 'foreign-version'
  cases.push(foreign)
  const checksum = ledgerFor(input.bundle, 38)
  checksum[37].checksum_sha256 = 'f'.repeat(64)
  cases.push(checksum)
  for (const ledger of cases) {
    const statements = []
    await assert.rejects(() => executeProductionMigration({ bundle: input.bundle, database: fakeDatabase(ledger, statements), target: DEV060_TARGET, sourceRevision: H40, denyDatabaseConnect: async () => true }), /MIGRATION_EXISTING_LEDGER_COUNT_INVALID|MIGRATION_LEDGER_PREFIX_MISMATCH/u)
    assert.equal(writesStarted(statements), false)
  }
})

test('DEV-060 Job entrypoint selects the fixed 38-or-39 target', async () => {
  const input = fixture()
  const ledger = ledgerFor(input.bundle, 37)
  const statements = []
  const database = fakeDatabase(ledger, statements)
  class Client {
    async connect() {}
    async end() {}
    async query(sql, values) { return database.query(sql, values) }
  }
  let published = false
  const fetchImpl = async (url, options = {}) => {
    if (String(url).startsWith('http://metadata.google.internal/')) return Response.json({ access_token: 'x'.repeat(30), expires_in: 3600 })
    if (options.method === 'POST') { published = true; return Response.json({ generation: '2' }) }
    return String(url).includes('alt=media') ? new Response(input.bytes) : Response.json({ generation: '1', crc32c: crc32cBase64(input.bytes) })
  }
  const argv = ['--bundle-ref', `gs://${TARGET.releaseBucket}/source/migration-bundles/a.json`, '--bundle-sha256', input.bundleSha256, '--source-revision', H40, '--output-ref', `gs://${TARGET.releaseBucket}/receipts/schema.json`, '--migration-mode', DEV060_RELEASE_MODE]
  await assert.rejects(() => runMain({ argv, environment, Client, fetchImpl }), /MIGRATION_EXISTING_LEDGER_COUNT_INVALID/u)
  assert.equal(writesStarted(statements), false)
  assert.equal(published, false)
})

test('runner rejects rehashed prefix or 034-041 tampering before database construction', async () => {
  const input = fixture()
  const prefixEntries = input.bundle.entries.map((entry) => ({ ...entry }))
  const prefixSql = Buffer.concat([Buffer.from(prefixEntries[30].sqlBase64, 'base64'), Buffer.from('\n-- prefix tamper\n')])
  prefixEntries[30] = { ...prefixEntries[30], sqlBase64: prefixSql.toString('base64'), sourceSha256: sha256(prefixSql), appliedSha256: sha256(prefixSql) }
  await assertRunnerRejectsBundle(repackBundle({ ...input.bundle, entries: prefixEntries }), /MIGRATION_PREFIX_001_031_DRIFT/)
  for (const index of [31, 32, 33, 34]) {
    const entries = input.bundle.entries.map((entry) => ({ ...entry }))
    const sql = Buffer.concat([Buffer.from(entries[index].sqlBase64, 'base64'), Buffer.from(`\n-- suffix ${index + 1} tamper\n` )])
    entries[index] = { ...entries[index], path: entries[index].path.replace('.sql', '-tampered.sql'), sqlBase64: sql.toString('base64'), sourceSha256: sha256(sql), appliedSha256: sha256(sql) }
    await assertRunnerRejectsBundle(repackBundle({ ...input.bundle, entries }), /DEV058_MIGRATION_APPEND_INVALID/)
  }
  for (const index of [35, 36, 37, 38]) {
    const entries = input.bundle.entries.map((entry) => ({ ...entry }))
    const sql = Buffer.concat([Buffer.from(entries[index].sqlBase64, 'base64'), Buffer.from(`\n-- suffix ${index + 1} tamper\n`)])
    entries[index] = { ...entries[index], path: entries[index].path.replace('.sql', '-tampered.sql'), sqlBase64: sql.toString('base64'), sourceSha256: sha256(sql), appliedSha256: sha256(sql) }
    await assertRunnerRejectsBundle(repackBundle({ ...input.bundle, entries }), /DEV059_MIGRATION_APPEND_INVALID/)
  }
  const projedInput = fixture({projed: true})
  for (const index of [60, 61, 62, 63]) {
    const entries = projedInput.bundle.entries.map((entry) => ({ ...entry }))
    const sql = Buffer.concat([Buffer.from(entries[index].sqlBase64, 'base64'), Buffer.from(`\n-- suffix ${index + 1} tamper\n`)])
    entries[index] = { ...entries[index], path: entries[index].path.replace('.sql', '-tampered.sql'), sqlBase64: sql.toString('base64'), sourceSha256: sha256(sql), appliedSha256: sha256(sql) }
    await assertRunnerRejectsBundle(repackBundle({ ...projedInput.bundle, entries }), /DEV057_PROJED_MIGRATION_APPEND_INVALID/, DEV057_PROJED_RELEASE_MODE)
  }
  const unknownSuffix = projedInput.bundle.entries.map((entry) => ({ ...entry }))
  unknownSuffix.push({ ...unknownSuffix.at(-1), order: 65, version: 'dev057-orgmaster-069', name: 'unknown_migration', path: 'db/migrations/069_unknown_migration.sql' })
  await assertRunnerRejectsBundle(repackBundle({ ...projedInput.bundle, entries: unknownSuffix }), /MIGRATION_SET_DRIFT/, DEV057_PROJED_RELEASE_MODE)
  for (const index of [0, 30, 31, 32, 33, 34]) {
    const entries = input.bundle.entries.map(entry => ({ ...entry }))
    entries[index].name = 'wrong-ledger-name'
    await assertRunnerRejectsBundle(repackBundle({ ...input.bundle, entries }), /DEV058_MIGRATION_NAME_INVALID/)
  }
  for (const index of [35, 36, 37, 38]) {
    const entries = input.bundle.entries.map(entry => ({ ...entry }))
    entries[index].name = 'wrong-ledger-name'
    await assertRunnerRejectsBundle(repackBundle({ ...input.bundle, entries }), /DEV059_MIGRATION_NAME_INVALID/)
  }
  for (const index of [60, 61, 62, 63]) {
    const entries = projedInput.bundle.entries.map(entry => ({ ...entry }))
    entries[index].name = 'wrong-ledger-name'
    await assertRunnerRejectsBundle(repackBundle({ ...projedInput.bundle, entries }), /DEV057_PROJED_MIGRATION_NAME_INVALID/, DEV057_PROJED_RELEASE_MODE)
  }
})

test('generic migration callers without the optional exact-count policy keep baseline behavior', async () => {
  const input = fixture()
  const target = { ...TARGET, allowedExistingLedgerCounts: undefined }
  const ledger = input.bundle.entries.slice(0, target.baselineCount).map((entry) => ({ version: entry.version, name: entry.name, checksum_sha256: entry.appliedSha256, source_revision: 'prior' }))
  const statements = []
  const receipt = await executeProductionMigration({ bundle: input.bundle, database: fakeDatabase(ledger, statements), target, sourceRevision: H40, denyDatabaseConnect: async () => true })
  assert.equal(receipt.applied, TARGET.entryCount - TARGET.baselineCount)
  assert.equal(receipt.ledgerCount, TARGET.entryCount)
})

test('OrgMaster Job entrypoint forwards the exact-count policy and blocks a ten-row catch-up before publication', async () => {
  const input = fixture()
  const ledger = input.bundle.entries.slice(0, 10).map((entry) => ({ version: entry.version, name: entry.name, checksum_sha256: entry.appliedSha256, source_revision: 'prior' }))
  const statements = []
  const database = fakeDatabase(ledger, statements)
  class Client {
    async connect() {}
    async end() {}
    async query(sql, values) { return database.query(sql, values) }
  }
  let published = false
  const fetchImpl = async (url, options = {}) => {
    if (String(url).startsWith('http://metadata.google.internal/')) return Response.json({ access_token: 'x'.repeat(30), expires_in: 3600 })
    if (options.method === 'POST') { published = true; return Response.json({ generation: '2' }) }
    const bytes = input.bytes
    return String(url).includes('alt=media') ? new Response(bytes) : Response.json({ generation: '1', crc32c: crc32cBase64(bytes) })
  }
  const argv = ['--bundle-ref', `gs://${TARGET.releaseBucket}/source/migration-bundles/a.json`, '--bundle-sha256', input.bundleSha256, '--source-revision', H40, '--output-ref', `gs://${TARGET.releaseBucket}/receipts/schema.json`]
  await assert.rejects(() => runMain({ argv, environment, Client, fetchImpl }), /MIGRATION_EXISTING_LEDGER_COUNT_INVALID/)
  assert.equal(writesStarted(statements), false)
  assert.equal(published, false)
})

test('S1B-21 OrgMaster schema runner rejects an empty or changed baseline without writes', async () => {
  const input = fixture()
  let ledger = []
  const statements = []
  const database = {
    async query(sql, values) {
      statements.push(sql)
      if (sql.startsWith('SELECT current_database')) return { rows: [{ database: 'jenfu_prod', user: TARGET.login, postgresMajor: 17, migratorMember: true, runtimeCanCreateCore: false }] }
      if (sql.includes('unnest(')) return { rows: TARGET.siblingCoreSchemas.map((schema_name) => ({ schema_name, can_use: false })) }
      if (sql.includes('ORDER BY applied_at')) return { rows: ledger.map((row) => ({ ...row })) }
      if (sql.startsWith('INSERT INTO')) ledger.push({ version: values[0], name: values[1], checksum_sha256: values[2], source_revision: values[3] })
      return { rows: [] }
    },
  }
  const genericTarget = { ...TARGET, allowedExistingLedgerCounts: undefined }
  const execute = () => executeProductionMigration({ bundle: input.bundle, database, target: genericTarget, sourceRevision: H40, denyDatabaseConnect: async () => true })
  await assert.rejects(execute, /MIGRATION_BASELINE_INCOMPLETE/)
  ledger = ledgerFor(input.bundle, 31)
  ledger[0].checksum_sha256 = 'f'.repeat(64)
  await assert.rejects(execute, /MIGRATION_LEDGER_PREFIX_MISMATCH/)
  database.query = async (sql) => {
    statements.push(sql)
    if (sql.startsWith('SELECT current_database')) return { rows: [{ database: 'jenfu_prod', user: TARGET.login, postgresMajor: 17, migratorMember: true, runtimeCanCreateCore: false }] }
    if (sql.includes('ORDER BY applied_at')) throw Object.assign(new Error('missing relation'), { code: '42P01' })
    return { rows: [] }
  }
  await assert.rejects(execute, /MIGRATION_BASELINE_MISSING/)
  assert.equal(statements.some((sql) => /^(BEGIN|CREATE|ALTER|INSERT|UPDATE|DELETE|REVOKE)/u.test(sql)), false)
})

test('schema runner rejects bootstrap arguments before credential, network or database access', async () => {
  await assert.rejects(() => runMain({ argv: ['--bootstrap-ref', 'gs://irrelevant'], fetchImpl: () => assert.fail('must not fetch credentials'), Client: class { constructor() { assert.fail('must not connect') } } }), /MIGRATION_ARGUMENT_INVALID/)
})

for(const mode of ['legacy', 'administration', 'projed', 'external', 'users', 'scoped', 'grease-trap', 'full-access', 'canonical-write', 'grease-admin', 'governance-update','app-admin-full','employee-link','central-employee','unified-pdm','employee-deadline','erp-expense','erp-expense-replay','governance-read','governance-read-resume','governance-read-replay','login-performance','login-performance-resume','login-performance-replay'])test(`${mode} schema runner entrypoint migrates and publishes without business data`, async () => {
  const loginPerformance = mode.startsWith('login-performance')
  const governanceRead = mode.startsWith('governance-read')
  const employeeDeadline = mode === 'employee-deadline'
  const unifiedPdm = mode === 'unified-pdm'
  const erpExpense = mode === 'erp-expense' || mode === 'erp-expense-replay'
  const centralEmployee = mode === 'central-employee'
  const appAdminFull = mode === 'app-admin-full'
  const employeeLink = mode === 'employee-link'
  const governanceUpdate = mode === 'governance-update'
  const greaseAdmin = mode === 'grease-admin'
  const canonicalWrite = mode === 'canonical-write'
  const fullAccess = mode === 'full-access'
  const greaseTrap = mode === 'grease-trap'
  const users = mode === 'users'
  const external = mode === 'external'
  const administration = mode === 'administration'
  const projed = mode === 'projed'
  const scoped = mode === 'scoped'
  const target=loginPerformance ? LOGIN_PERFORMANCE_TARGET : governanceRead ? GOVERNANCE_READ_TARGET : erpExpense ? ERP_EXPENSE_TARGET : employeeDeadline ? EMPLOYEE_DEADLINE_TARGET : unifiedPdm ? UNIFIED_PDM_TARGET : centralEmployee ? CENTRAL_EMPLOYEE_TARGET : employeeLink ? EMPLOYEE_LINK_TARGET : appAdminFull ? APP_ADMIN_FULL_TARGET : governanceUpdate ? GOVERNANCE_UPDATE_TARGET : greaseAdmin ? GREASE_ADMIN_TARGET : canonicalWrite ? CANONICAL_WRITE_TARGET : fullAccess ? FULL_ACCESS_TARGET : greaseTrap ? GREASE_TRAP_TARGET : scoped ? ADMIN_SCOPE_TARGET : users ? DEV057_USERS_TARGET : external ? DEV057_EXTERNAL_TARGET : projed ? DEV057_PROJED_TARGET : administration?DEV070_TARGET:TARGET
  const baselineCount = loginPerformance ? (mode.endsWith('-replay') ? LOGIN_PERFORMANCE_ENTRY.order : LOGIN_PERFORMANCE_TARGET.allowedExistingLedgerCounts[0]) : governanceRead ? (mode.endsWith('-replay') ? GOVERNANCE_READ_ENTRY.order : mode.endsWith('-resume') ? 92 : 90) : mode === 'erp-expense-replay' ? 133 : erpExpense ? 124 : employeeDeadline ? 89 : unifiedPdm ? 87 : centralEmployee ? 86 : appAdminFull ? 79 : employeeLink ? 78 : governanceUpdate ? 76 : greaseAdmin ? 75 : canonicalWrite ? 74 : fullAccess ? 73 : greaseTrap ? 72 : scoped ? 71 : users ? 65 : external ? 64 : projed ? 60 : 31
  const input = fixture({loginPerformance,governanceRead,erpExpense,employeeDeadline,unifiedPdm,centralEmployee,employeeLink,administration, projed, external, users, scoped, greaseTrap, fullAccess, canonicalWrite, greaseAdmin, governanceUpdate,appAdminFull})
  const requests = [], statements = []
  const ledger = ledgerFor(input.bundle, baselineCount)
  let published
  class Client {
    constructor(options) { this.options = options }
    async connect() { if (this.options.database !== 'jenfu_prod') throw new Error('denied') }
    async end() {}
    async query(sql, values) {
      statements.push(sql)
      if (sql.startsWith('SELECT current_database')) return { rows: [{ database: 'jenfu_prod', user: TARGET.login, postgresMajor: 17, migratorMember: true, runtimeCanCreateCore: false }] }
      if (sql.includes('unnest(')) return { rows: TARGET.siblingCoreSchemas.map((schema_name) => ({ schema_name, can_use: false })) }
      if (sql.includes('ORDER BY applied_at')) return { rows: ledger.map((row) => ({ ...row })) }
      if (sql.startsWith('INSERT INTO')) ledger.push({ version: values[0], name: values[1], checksum_sha256: values[2] })
      return { rows: [] }
    }
  }
  const fetchImpl = async (url, options = {}) => {
    requests.push(String(url))
    if (String(url).startsWith('http://metadata.google.internal/')) return Response.json({ access_token: 'x'.repeat(30), expires_in: 3600 })
    if (options.method === 'POST') { published = Buffer.from(options.body); return Response.json({ generation: '2' }) }
    const bytes = String(url).includes('migration-bundles') ? input.bytes : published
    assert.ok(bytes, 'only bundle and published receipt may be requested')
    return String(url).includes('alt=media') ? new Response(bytes) : Response.json({ generation: bytes === input.bytes ? '1' : '2', crc32c: crc32cBase64(bytes) })
  }
  const argv = ['--bundle-ref', `gs://${TARGET.releaseBucket}/source/migration-bundles/a.json`, '--bundle-sha256', input.bundleSha256, '--source-revision', H40, '--output-ref', `gs://${TARGET.releaseBucket}/receipts/schema.json`]
  if(administration)argv.push('--migration-mode',DEV070_RELEASE_MODE)
  if(users)argv.push('--migration-mode',DEV057_USERS_RELEASE_MODE)
  if(scoped)argv.push('--migration-mode',ADMIN_SCOPE_MODE)
  if(fullAccess)argv.push('--migration-mode',FULL_ACCESS_MODE)
  if(employeeLink)argv.push('--migration-mode',EMPLOYEE_LINK_MODE)
  if(loginPerformance)argv.push('--migration-mode',LOGIN_PERFORMANCE_MODE)
  if(governanceRead)argv.push('--migration-mode',GOVERNANCE_READ_MODE)
  if(erpExpense)argv.push('--migration-mode',ERP_EXPENSE_MODE)
  if(employeeDeadline)argv.push('--migration-mode',EMPLOYEE_DEADLINE_MODE)
  if(unifiedPdm)argv.push('--migration-mode',UNIFIED_PDM_MODE)
  if(centralEmployee)argv.push('--migration-mode',CENTRAL_EMPLOYEE_MODE)
  if(governanceUpdate)argv.push('--migration-mode',GOVERNANCE_UPDATE_MODE)
  if(appAdminFull)argv.push('--migration-mode',APP_ADMIN_FULL_MODE)
  if(greaseAdmin)argv.push('--migration-mode',GREASE_ADMIN_MODE)
  if(canonicalWrite)argv.push('--migration-mode',CANONICAL_WRITE_MODE)
  if(greaseTrap)argv.push('--migration-mode',GREASE_TRAP_MODE)
  if(external)argv.push('--migration-mode',DEV057_EXTERNAL_RELEASE_MODE)
  if(projed)argv.push('--migration-mode',DEV057_PROJED_RELEASE_MODE)
  const result = await runMain({ argv, environment, Client, fetchImpl })
  assert.equal(result.applied, target.entryCount - baselineCount)
  assert.equal(result.productionData, undefined)
  assert.equal(result.ledgerBootstrap, undefined)
  assert.equal(requests.some((url) => /production-data|bootstrap/u.test(url)), false)
  assert.equal(statements.filter((sql) => sql.startsWith('INSERT INTO')).length, target.entryCount - baselineCount)
  assert.equal(ledger.length, target.entryCount)
  const businessReads = statements.filter((sql) => {
    const statement = sql.trimStart()
    return /^SELECT\b/iu.test(statement) &&
      !/^SELECT current_database\b/u.test(statement) &&
      !/^SELECT pg_advisory_(?:un)?lock\b/u.test(statement) &&
      !statement.includes('unnest(') &&
      !statement.includes('ORDER BY applied_at')
  })
  assert.deepEqual(businessReads, [])
})

test('migration runner Docker copies the migration and lifecycle readback static import closures', () => {
  const dockerfile = readFileSync(new URL('../infra/google-cloud/dev-040-production-release/migration-runner.Dockerfile', import.meta.url), 'utf8')
  const copiedDestinations = dockerCopyDestinations(dockerfile)
  const visited = new Set()

  const visit = (modulePath) => {
    const normalizedPath = path.posix.normalize(modulePath)
    if (visited.has(normalizedPath)) return
    visited.add(normalizedPath)
    assert.ok(copiedDestinations.has(normalizedPath), `Dockerfile must copy ${normalizedPath} to its import path`)
    const absolutePath = path.join(repositoryRoot, ...normalizedPath.split('/'))
    assert.ok(existsSync(absolutePath), `repository module must exist: ${normalizedPath}`)
    const source = readFileSync(absolutePath, 'utf8')
    for (const specifier of localStaticImports(source)) {
      const dependency = path.posix.normalize(path.posix.join(path.posix.dirname(normalizedPath), specifier))
      assert.ok(!dependency.startsWith('../'), `local import must stay inside repository: ${normalizedPath} -> ${specifier}`)
      visit(dependency)
    }
  }

  visit('scripts/dev040-production-migration-runner.mjs')
  visit('scripts/dev014-production-lifecycle-readback.mjs')
  visit('scripts/dev070-production-enrollment-intent-runner.mjs')
  assert.match(readFileSync(new URL('./dev040-production-migration-runner.mjs', import.meta.url), 'utf8'), /export const TARGET\s*=\s*Object\.freeze/u)
})


test('DEV070 runner resumes only known ledger prefixes and refuses unknown ledger rows before writes',async()=>{
 const input=fixture({administration:true})
 for(const count of DEV070_ACCEPTED_LEDGER_COUNTS){
  const ledger=ledgerFor(input.bundle,count),statements=[]
  const receipt=await executeProductionMigration({bundle:input.bundle,database:fakeDatabase(ledger,statements),target:DEV070_TARGET,sourceRevision:H40,denyDatabaseConnect:async()=>true})
  assert.equal(receipt.ledgerCount,DEV070_MIGRATION_ENTRY_COUNT);assert.equal(receipt.applied,DEV070_MIGRATION_ENTRY_COUNT-count);assert.equal(receipt.replayed,count)
 }
 for(const mutate of[rows=>rows.splice(30),rows=>rows.push({version:'unknown-046',name:'unrelated',checksum_sha256:'0'.repeat(64),source_revision:'old'}),rows=>{rows[31].checksum_sha256='0'.repeat(64)},rows=>{rows[39].name='other'},rows=>{[rows[0],rows[1]]=[rows[1],rows[0]]}]){
  const ledger=ledgerFor(input.bundle,46),statements=[];mutate(ledger)
  await assert.rejects(executeProductionMigration({bundle:input.bundle,database:fakeDatabase(ledger,statements),target:DEV070_TARGET,sourceRevision:H40,denyDatabaseConnect:async()=>true}),/MIGRATION_EXISTING_LEDGER_COUNT_INVALID|MIGRATION_LEDGER_PREFIX_MISMATCH|MIGRATION_CHECKSUM_MISMATCH/)
  assert.equal(writesStarted(statements),false)
 }
})


test('external fixed runner applies only 64-to-65 or verified replay and rejects unknown prefixes before writes', async () => {
 const input=fixture({external:true})
 assert.deepEqual(DEV057_EXTERNAL_TARGET.allowedExistingLedgerCounts,[64,65])
 for(const count of[64,65]){
  const statements=[],ledger=ledgerFor(input.bundle,count)
  const result=await executeProductionMigration({bundle:input.bundle,database:fakeDatabase(ledger,statements),target:DEV057_EXTERNAL_TARGET,sourceRevision:H40,denyDatabaseConnect:async()=>true})
  assert.equal(result.ledgerCount,65);assert.equal(result.applied,65-count)
 }
 for(const count of[0,31,60,63,66]){
  const statements=[],ledger=ledgerFor(input.bundle,Math.min(count,65))
  if(count===66)ledger.push({...ledger[64],version:'unknown'})
  await assert.rejects(()=>executeProductionMigration({bundle:input.bundle,database:fakeDatabase(ledger,statements),target:DEV057_EXTERNAL_TARGET,sourceRevision:H40,denyDatabaseConnect:async()=>true}),/MIGRATION_EXISTING_LEDGER_COUNT_INVALID/)
  assert.equal(statements.some(sql=>/^(BEGIN|CREATE|ALTER|INSERT|UPDATE|DELETE)/u.test(sql)),false)
 }
})


test('unified PDM runner accepts the exact production 86/87 prefixes and replay, rejecting other ledgers before writes',async()=>{
 const input=fixture({unifiedPdm:true})
 for(const count of [86,87,88]){
  const statements=[],ledger=ledgerFor(input.bundle,count)
  const receipt=await executeProductionMigration({bundle:input.bundle,database:fakeDatabase(ledger,statements),target:UNIFIED_PDM_TARGET,sourceRevision:H40,denyDatabaseConnect:async()=>true})
  assert.equal(receipt.ledgerCount,88);assert.equal(receipt.applied,88-count);assert.equal(receipt.replayed,count)
 }
 for(const count of [0,85,89]){
  const statements=[],ledger=ledgerFor(input.bundle,Math.min(count,88))
  if(count===89)ledger.push({...ledger[87],version:'unknown'})
  await assert.rejects(executeProductionMigration({bundle:input.bundle,database:fakeDatabase(ledger,statements),target:UNIFIED_PDM_TARGET,sourceRevision:H40,denyDatabaseConnect:async()=>true}),/MIGRATION_EXISTING_LEDGER_COUNT_INVALID/)
  assert.equal(writesStarted(statements),false)
 }
 const statements=[],ledger=ledgerFor(input.bundle,86)
 ledger[85].checksum_sha256='0'.repeat(64)
 await assert.rejects(executeProductionMigration({bundle:input.bundle,database:fakeDatabase(ledger,statements),target:UNIFIED_PDM_TARGET,sourceRevision:H40,denyDatabaseConnect:async()=>true}),/MIGRATION_LEDGER_PREFIX_MISMATCH/)
 assert.equal(writesStarted(statements),false)
})

test('user-directory fixed runner accepts only exact 65/66/67/68/69-to-70 and replay',async()=>{
 const input=fixture({users:true});assert.deepEqual(DEV057_USERS_TARGET.allowedExistingLedgerCounts,[65,66,67,68,69,70]);
 for(const count of [65,66,67,68,69,70]){const statements=[],ledger=ledgerFor(input.bundle,count);const result=await executeProductionMigration({bundle:input.bundle,database:fakeDatabase(ledger,statements),target:DEV057_USERS_TARGET,sourceRevision:H40,denyDatabaseConnect:async()=>true});assert.equal(result.ledgerCount,70);assert.equal(result.applied,70-count)}
 for(const count of [0,31,60,64,71]){const statements=[],ledger=ledgerFor(input.bundle,Math.min(count,70));if(count===71)ledger.push({...ledger[66],version:'unknown'});await assert.rejects(executeProductionMigration({bundle:input.bundle,database:fakeDatabase(ledger,statements),target:DEV057_USERS_TARGET,sourceRevision:H40,denyDatabaseConnect:async()=>true}),/MIGRATION_EXISTING_LEDGER_COUNT_INVALID/);assert.equal(writesStarted(statements),false)}
})

test('ERP late install resumes only from exact reviewed prefixes, never from the live pre-login ledger',async()=>{
 const {bundle}=fixture({erpExpense:true})
 const run=(ledger,statements)=>executeProductionMigration({bundle,database:fakeDatabase(ledger,statements),target:ERP_EXPENSE_TARGET,sourceRevision:H40,denyDatabaseConnect:async()=>true})
 for(const count of [124,125,126,127,128,129,130,131,132,133]){
   const result=await run(ledgerFor(bundle,count),[])
   assert.equal(result.ledgerCount,133)
   assert.equal(result.applied,133-count)
   assert.equal(result.replayed,count)
 }
 for(const count of [90,109,115,118,119,120,121,122,123,124,125,126,127,128,129,130,131,132,133]){
   const ledger=ledgerFor(bundle,count), statements=[]
   if(count>=118)ledger[count-1].checksum_sha256='0'.repeat(64)
   await assert.rejects(run(ledger,statements),/MIGRATION_(EXISTING_LEDGER_COUNT_INVALID|LEDGER_PREFIX_MISMATCH)/)
   assert.equal(writesStarted(statements),false)
 }
})

test('governance runner rejects missing baseline, ERP ledger and checksum drift before writes',async()=>{
 const input=fixture({governanceRead:true})
 const erp=fixture({erpExpense:true})
 for(const ledger of [ledgerFor(input.bundle,89),[...ledgerFor(erp.bundle,90),...ledgerFor(erp.bundle,121).slice(-2)],ledgerFor(erp.bundle,123),ledgerFor(input.bundle,92).map((row,index)=>index===91?{...row,checksum_sha256:'0'.repeat(64)}:row)]) {
   const statements=[]
   await assert.rejects(executeProductionMigration({bundle:input.bundle,database:fakeDatabase(ledger,statements),target:GOVERNANCE_READ_TARGET,sourceRevision:H40,denyDatabaseConnect:async()=>true}),/MIGRATION_(EXISTING_LEDGER_COUNT_INVALID|LEDGER_PREFIX_MISMATCH)/)
   assert.equal(writesStarted(statements),false)
 }
})

test('login performance fixed runner accepts only verified current append prefixes and refuses drift before writes',async()=>{
 const input=fixture({loginPerformance:true})
 assert.equal(input.bundle.entries.length,LOGIN_PERFORMANCE_ENTRY.order)
 for(const count of LOGIN_PERFORMANCE_TARGET.allowedExistingLedgerCounts) {
  const ledger=ledgerFor(input.bundle,count),statements=[]
  const receipt=await executeProductionMigration({bundle:input.bundle,database:fakeDatabase(ledger,statements),target:LOGIN_PERFORMANCE_TARGET,sourceRevision:H40,denyDatabaseConnect:async()=>true})
  assert.equal(receipt.ledgerCount,LOGIN_PERFORMANCE_ENTRY.order);assert.equal(receipt.applied,LOGIN_PERFORMANCE_ENTRY.order-count);assert.equal(receipt.replayed,count)
 }
 for(const kind of ['short','unknown','old-hash','new-hash']) {
  const ledger=ledgerFor(input.bundle,kind==='short'?106:kind==='new-hash'?LOGIN_PERFORMANCE_ENTRY.order:LOGIN_PERFORMANCE_TARGET.allowedExistingLedgerCounts[0]),statements=[]
  if(kind==='unknown')ledger.push({...ledger.at(-1),version:'unreviewed'})
  if(kind==='old-hash')ledger[104].checksum_sha256='0'.repeat(64)
  if(kind==='new-hash')ledger.at(-1).checksum_sha256='0'.repeat(64)
  await assert.rejects(executeProductionMigration({bundle:input.bundle,database:fakeDatabase(ledger,statements),target:LOGIN_PERFORMANCE_TARGET,sourceRevision:H40,denyDatabaseConnect:async()=>true}),/MIGRATION_(?:EXISTING_LEDGER_COUNT_INVALID|LEDGER_PREFIX_MISMATCH)/)
  assert.equal(writesStarted(statements),false)
 }
})
