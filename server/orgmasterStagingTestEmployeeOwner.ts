import type { FirebaseAccountMetadata, FirebaseIdentityProvider } from './orgmasterFirebaseIdentityProvider.ts'
import type { ManagedDirectoryPortV1 } from './orgmasterManagedDirectoryPort.ts'

export const STAGING_TEST_EMPLOYEE_TARGET = Object.freeze({
  projectId: 'jenfu-platform-nonprod', database: 'jenfu_stg', postgresVersionNum: 170010,
  marker: 'JENFU_ENVIRONMENT=staging;DEV=DEV-010;SLICE=N1C',
  sessionUser: 'dev010-stg-orgmaster-migrator@jenfu-platform-nonprod.iam',
  customerId: 'C015t4buc', googleUserId: '104834514587057685806',
  firebaseUid: '3KzBnuTeg0YMncpKMNZOeI5QJTw2', email: 'jedchang0308@jenfu.com.tw',
  name: '[鉦富]張仕杰 Jed', employeeId: '01a25e0a-061b-7a5f-abe0-56a5b4be3576',
})

type QueryResult = { rows: Array<Record<string, unknown>>; rowCount?: number | null }
type Database = { query(sql: string, values?: unknown[]): Promise<QueryResult> }
type BootstrapReceipt = { contractVersion: string; commandId: string; employeeId: string; employeeName: string; status: string; workspaceRevision: string; employeePayloadSha256: string; verifiedPrincipalSubject: string; directoryUserId: string; identityBasis: string; humanLoginProven: false; testOnly: true; replayed: boolean }

export class StagingTestEmployeeOwnerError extends Error {
  constructor(public readonly code: string) { super(code) }
}

function fail(code: string): never { throw new StagingTestEmployeeOwnerError(code) }
function exact(value: unknown, keys: string[]) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).sort().join(',') === [...keys].sort().join(','))
}
export function assertStagingTestEmployeeIdentity(identity: FirebaseAccountMetadata, directory: ManagedDirectoryPortV1, expectedIssuer: string) {
  if (directory.mode !== 'google-admin-readonly' || directory.writeOperations !== 0 ||
      expectedIssuer !== 'https://securetoken.google.com/jenfu-platform-nonprod' || identity.issuer !== expectedIssuer ||
      identity.subject !== STAGING_TEST_EMPLOYEE_TARGET.firebaseUid || identity.signInProvider !== 'google.com' ||
      identity.email?.trim().toLowerCase() !== STAGING_TEST_EMPLOYEE_TARGET.email || identity.emailVerified !== true ||
      identity.disabled !== false || identity.googleUserId !== STAGING_TEST_EMPLOYEE_TARGET.googleUserId) {
    fail('STAGING_TEST_EMPLOYEE_IDENTITY_INVALID')
  }
  return true
}

export function createStagingTestEmployeeOwner(input: {
  database: Database; directory: ManagedDirectoryPortV1; identityProvider: FirebaseIdentityProvider;
  googleCloudProject: string; expectedIssuer: string; migrationSourceSha256: string; now?: () => string;
}) {
  const now = input.now ?? (() => new Date().toISOString())
  async function assertTarget() {
    if (input.googleCloudProject !== STAGING_TEST_EMPLOYEE_TARGET.projectId || !/^[a-f0-9]{64}$/u.test(input.migrationSourceSha256)) fail('STAGING_TEST_EMPLOYEE_TARGET_INVALID')
    const row = (await input.database.query(`SELECT current_database() AS database, SESSION_USER::text AS "sessionUser",
      current_setting('server_version_num')::integer AS "postgresVersionNum",
      shobj_description((SELECT oid FROM pg_catalog.pg_database WHERE datname=current_database()), 'pg_database') AS marker`)).rows[0]
    if (!row || row.database !== STAGING_TEST_EMPLOYEE_TARGET.database || row.sessionUser !== STAGING_TEST_EMPLOYEE_TARGET.sessionUser ||
        Number(row.postgresVersionNum) !== STAGING_TEST_EMPLOYEE_TARGET.postgresVersionNum || row.marker !== STAGING_TEST_EMPLOYEE_TARGET.marker) fail('STAGING_TEST_EMPLOYEE_TARGET_INVALID')
    const migration = (await input.database.query(`SELECT version,name,trim(source_sha256) AS "sourceSha256"
      FROM orgmaster_core.staging_schema_migrations WHERE version=$1`, ['dev024-staging-orgmaster-001'])).rows
    if (migration.length !== 1 || migration[0].version !== 'dev024-staging-orgmaster-001' ||
        migration[0].name !== '001_dev024_first_admin_employee.sql' || migration[0].sourceSha256 !== input.migrationSourceSha256) fail('STAGING_TEST_EMPLOYEE_MIGRATION_NOT_READY')
  }
  async function readReceipt(commandId: string): Promise<BootstrapReceipt | null> {
    await assertTarget()
    const row = (await input.database.query('SELECT orgmaster_core.read_staging_test_employee_bootstrap_receipt_v1($1::uuid) AS result', [commandId])).rows[0]
    return row?.result ? row.result as BootstrapReceipt : null
  }
  async function plan(commandId: string) {
    await assertTarget()
    if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u.test(commandId)) fail('STAGING_TEST_EMPLOYEE_COMMAND_INVALID')
    const rows = (await input.database.query(`SELECT artifact.payload, trim(artifact.canonical_sha256) AS "workspaceRevision",
      (SELECT count(*)::integer FROM orgmaster_core.v_current_workspace_employees_v1) AS "employeeCount",
      (SELECT count(*)::integer FROM orgmaster_core.staging_test_employee_bootstrap_receipts) AS "receiptCount"
      FROM orgmaster_core.persistence_authority authority
      JOIN orgmaster_core.persistence_batches batch ON batch.id=authority.active_batch_id AND batch.status='active'
      JOIN orgmaster_core.persistence_artifacts manifest ON manifest.batch_id=batch.id AND manifest.artifact_key='orgmaster-workspace.v1.json'
      JOIN orgmaster_core.persistence_artifacts artifact ON artifact.batch_id=batch.id
        AND artifact.artifact_key='orgmaster-versions/'||(manifest.payload->>'currentVersionId')||'.json'
      WHERE authority.singleton AND artifact.artifact_kind='workspace-version'`)).rows
    if (rows.length !== 1 || Number(rows[0].employeeCount) !== 1 || Number(rows[0].receiptCount) > 1 ||
        !/^[a-f0-9]{64}$/u.test(String(rows[0].workspaceRevision))) fail('STAGING_TEST_EMPLOYEE_BASELINE_INVALID')
    return { contractVersion: 'orgmaster.staging-test-employee-bootstrap.v1', commandId,
      expectedWorkspaceRevision: String(rows[0].workspaceRevision), employeeCountBefore: 1,
      employeeId: STAGING_TEST_EMPLOYEE_TARGET.employeeId, testOnly: true as const }
  }
  async function stage(commandId: string) {
    const prior = await readReceipt(commandId)
    if (prior) return prior
    if (!input.identityProvider.readAccountMetadata) fail('STAGING_TEST_EMPLOYEE_IDENTITY_PROVIDER_INVALID')
    const identity = await input.identityProvider.readAccountMetadata(STAGING_TEST_EMPLOYEE_TARGET.firebaseUid)
    const observed = await input.directory.readByDirectoryKey(STAGING_TEST_EMPLOYEE_TARGET.customerId, STAGING_TEST_EMPLOYEE_TARGET.googleUserId)
    if (!observed.ok || observed.user.customerId !== STAGING_TEST_EMPLOYEE_TARGET.customerId ||
        observed.user.userId !== STAGING_TEST_EMPLOYEE_TARGET.googleUserId || observed.user.primaryEmail.toLowerCase() !== STAGING_TEST_EMPLOYEE_TARGET.email ||
        observed.user.directoryState !== 'present') fail('STAGING_TEST_EMPLOYEE_DIRECTORY_INVALID')
    const at = now()
    assertStagingTestEmployeeIdentity(identity, input.directory, input.expectedIssuer)
    const current = await plan(commandId)
    const request = { contractVersion: current.contractVersion, commandId: current.commandId,
      expectedWorkspaceRevision: current.expectedWorkspaceRevision, observedAt: at,
      identity: { issuer: identity.issuer, subject: identity.subject, signInProvider: identity.signInProvider,
        email: identity.email, emailVerified: identity.emailVerified, googleUserId: identity.googleUserId, disabled: identity.disabled },
      directory: { customerId: observed.user.customerId, userId: observed.user.userId,
        primaryEmail: observed.user.primaryEmail, directoryState: observed.user.directoryState, sourceEtag: observed.user.sourceEtag } }
    const row = (await input.database.query('SELECT orgmaster_core.stage_approved_staging_test_employee_v1($1::jsonb) AS result', [JSON.stringify(request)])).rows[0]
    if (!row?.result || row.result.employeeId !== STAGING_TEST_EMPLOYEE_TARGET.employeeId ||
        row.result.verifiedPrincipalSubject !== STAGING_TEST_EMPLOYEE_TARGET.firebaseUid || row.result.humanLoginProven !== false || row.result.testOnly !== true) fail('STAGING_TEST_EMPLOYEE_RECEIPT_INVALID')
    return row.result as BootstrapReceipt
  }
  return { plan, stage, readReceipt }
}
