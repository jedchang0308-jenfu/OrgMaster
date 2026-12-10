import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const TARGET = Object.freeze({
  projectId: 'jenfu-platform-nonprod',
  instanceId: 'cloud-pg17-1210-ec2b',
  database: 'jenfu_stg',
  postgresVersionNum: 170010,
  marker: 'JENFU_ENVIRONMENT=staging;DEV=DEV-010;SLICE=N1C',
  migrator: 'dev010-stg-orgmaster-migrator@jenfu-platform-nonprod.iam',
  employeeId: '01a25e0a-061b-7a5f-abe0-56a5b4be3576',
  employeeName: '[鉦富]張仕杰 Jed',
  uid: '3KzBnuTeg0YMncpKMNZOeI5QJTw2',
  googleUserId: '104834514587057685806',
  email: 'jedchang0308@jenfu.com.tw',
  customerId: 'C015t4buc',
  issuer: 'https://securetoken.google.com/jenfu-platform-nonprod',
})

function assertDisposableTarget(target) {
  if (!target || target.targetClass !== 'cloud-disposable' || target.projectId !== TARGET.projectId ||
      target.instanceId !== TARGET.instanceId || target.database !== TARGET.database ||
      typeof target.sourceSnapshotRef !== 'string' || !target.sourceSnapshotRef.startsWith('gs://')) {
    throw new Error('DEV024_EMPLOYEE_QC_DISPOSABLE_TARGET_INVALID')
  }
}

async function readTarget(client, expectedSessionUser) {
  const row = (await client.query(`SELECT current_database() AS database, SESSION_USER::text AS "sessionUser",
    current_setting('server_version_num')::integer AS "postgresVersionNum",
    shobj_description((SELECT oid FROM pg_catalog.pg_database WHERE datname=current_database()), 'pg_database') AS marker`)).rows?.[0]
  assert.equal(row?.database, TARGET.database)
  if (expectedSessionUser !== null) assert.equal(row?.sessionUser, expectedSessionUser)
  else assert.equal(typeof row?.sessionUser, 'string')
  assert.equal(Number(row?.postgresVersionNum), TARGET.postgresVersionNum)
  assert.equal(row?.marker, TARGET.marker)
}

async function readWorkspace(client) {
  const rows = (await client.query(`SELECT artifact.payload,
      trim(artifact.canonical_sha256) AS revision,
      manifest.payload->>'currentVersionId' AS version_id
    FROM orgmaster_core.persistence_authority authority
    JOIN orgmaster_core.persistence_batches batch ON batch.id=authority.active_batch_id AND batch.status='active'
    JOIN orgmaster_core.persistence_artifacts manifest ON manifest.batch_id=batch.id
      AND manifest.artifact_key='orgmaster-workspace.v1.json'
    JOIN orgmaster_core.persistence_artifacts artifact ON artifact.batch_id=batch.id
      AND artifact.artifact_key='orgmaster-versions/'||(manifest.payload->>'currentVersionId')||'.json'
    WHERE authority.singleton AND artifact.artifact_kind='workspace-version'`)).rows ?? []
  assert.equal(rows.length, 1, 'active workspace must resolve to one version artifact')
  const workspace = rows[0]
  assert.ok(Array.isArray(workspace.payload?.state?.employees))
  assert.match(workspace.revision, /^[a-f0-9]{64}$/u)
  return workspace
}

export async function runStagingTestEmployeePostgresCases({ admin, ownerClient, disposableTarget }) {
  assertDisposableTarget(disposableTarget)
  await readTarget(admin, null)
  await readTarget(ownerClient, TARGET.migrator)

  const applied = (await ownerClient.query(`SELECT version,name,trim(source_sha256) AS source_sha256
    FROM orgmaster_core.staging_schema_migrations
    WHERE version IN ('dev024-staging-orgmaster-001','dev024-staging-erp-admin-002','dev024-staging-lifecycle-003','dev024-staging-relationship-fence-004','dev024-staging-managed-readiness-005')
    ORDER BY version`)).rows ?? []
  const expectedMigrations = [
    ['dev024-staging-erp-admin-002', '002_dev024_erp_administration_catalog.sql'],
    ['dev024-staging-lifecycle-003', '003_dev024_staging_lifecycle_workloads.sql'],
    ['dev024-staging-orgmaster-001', '001_dev024_first_admin_employee.sql'],
    ['dev024-staging-relationship-fence-004', '004_dev024_projed_relationship_statement_fence.sql'],
    ['dev024-staging-managed-readiness-005', '005_dev024_staging_managed_readiness.sql'],
  ]
  assert.ok(applied.some(row => row.version === 'dev024-staging-orgmaster-001'), 'Employee bootstrap requires its own 001 migration')
  for (const row of applied) assert.ok(expectedMigrations.some(([version, name]) => row.version === version && row.name === name), 'unexpected staging ledger entry')
  for (const row of applied) assert.match(row.source_sha256, /^[a-f0-9]{64}$/u)

  const before = await readWorkspace(ownerClient)
  const initialEmployees = before.payload.state.employees
  assert.equal(initialEmployees.length, 1, 'fixture must begin with the old single synthetic Employee')
  const originalEmployeeId = initialEmployees[0]?.id ?? initialEmployees[0]?.employeeId
  assert.equal(typeof originalEmployeeId, 'string')

  const baseline = (await admin.query(`SELECT
      (SELECT count(*)::integer FROM orgmaster_core.v_current_workspace_employees_v1) AS employees,
      (SELECT admission_enabled FROM orgmaster_core.managed_identity_admission_authority WHERE singleton) AS admission_enabled,
      (SELECT count(*)::integer FROM orgmaster_contract.v_platform_administrator_grants_v1) AS root_grants,
      (SELECT count(*)::integer FROM orgmaster_core.administrative_command_receipts_v1
        WHERE operation='initialize_platform_administrator') AS root_initializations`)).rows?.[0]
  assert.equal(Number(baseline?.employees), 1)
  assert.equal(baseline?.admission_enabled, false)
  assert.equal(Number(baseline?.root_grants), 0)
  assert.equal(Number(baseline?.root_initializations), 0)

  const commandId = randomUUID()
  const request = {
    contractVersion: 'orgmaster.staging-test-employee-bootstrap.v1',
    commandId,
    expectedWorkspaceRevision: before.revision,
    observedAt: new Date().toISOString(),
    identity: { issuer: TARGET.issuer, subject: TARGET.uid, signInProvider: 'google.com', email: TARGET.email,
      emailVerified: true, googleUserId: TARGET.googleUserId, disabled: false },
    directory: { customerId: TARGET.customerId, userId: TARGET.googleUserId, primaryEmail: TARGET.email,
      directoryState: 'present', sourceEtag: 'synthetic-disposable-fixture' },
  }
  const call = value => ownerClient.query('SELECT orgmaster_core.stage_approved_staging_test_employee_v1($1::jsonb) AS result', [JSON.stringify(value)])

  await assert.rejects(call({ ...request, expectedWorkspaceRevision: '0'.repeat(64) }), /ORGANIZATION_REVISION_CONFLICT/)
  await assert.rejects(call({ ...request, identity: { ...request.identity, issuer: 'https://securetoken.google.com/foreign-project' } }), /STAGING_TEST_EMPLOYEE_IDENTITY_INVALID/)
  await assert.rejects(call({ ...request, identity: { ...request.identity, subject: 'foreign-uid' } }), /STAGING_TEST_EMPLOYEE_IDENTITY_INVALID/)

  const created = (await call(request)).rows?.[0]?.result
  assert.deepEqual({ employeeId: created?.employeeId, employeeName: created?.employeeName,
    testOnly: created?.testOnly, replayed: created?.replayed, humanLoginProven: created?.humanLoginProven },
  { employeeId: TARGET.employeeId, employeeName: TARGET.employeeName, testOnly: true, replayed: false, humanLoginProven: false })
  const replayed = (await call(request)).rows?.[0]?.result
  assert.equal(replayed?.replayed, true)

  const after = await readWorkspace(ownerClient)
  const employees = (await ownerClient.query(`SELECT employee_id,employee_status
    FROM orgmaster_core.v_current_workspace_employees_v1 ORDER BY employee_id`)).rows ?? []
  assert.equal(employees.length, 2)
  assert.ok(employees.some(row => row.employee_id === originalEmployeeId))
  assert.ok(employees.some(row => row.employee_id === TARGET.employeeId && row.employee_status === 'active'))
  assert.ok(after.payload.state.employees.some(employee => (employee.id ?? employee.employeeId) === originalEmployeeId))
  assert.ok(after.payload.state.employees.some(employee => (employee.id ?? employee.employeeId) === TARGET.employeeId))
  assert.equal(Number((await ownerClient.query(`SELECT count(*)::integer n
    FROM orgmaster_core.staging_test_employee_bootstrap_receipts`)).rows?.[0]?.n), 1)

  const finalState = (await admin.query(`SELECT
      (SELECT admission_enabled FROM orgmaster_core.managed_identity_admission_authority WHERE singleton) AS admission_enabled,
      (SELECT count(*)::integer FROM orgmaster_contract.v_platform_administrator_grants_v1) AS root_grants,
      (SELECT count(*)::integer FROM orgmaster_core.administrative_command_receipts_v1
        WHERE operation='initialize_platform_administrator') AS root_initializations`)).rows?.[0]
  assert.equal(finalState?.admission_enabled, false)
  assert.equal(Number(finalState?.root_grants), 0)
  assert.equal(Number(finalState?.root_initializations), 0)

  return Object.freeze({ status: 'PASS', targetClass: disposableTarget.targetClass,
    sourceSnapshotRef: disposableTarget.sourceSnapshotRef, migrations: applied.map(row => row.version),
    employeesBefore: 1, employeesAfter: 2, originalEmployeePreserved: true,
    testEmployeeId: TARGET.employeeId, receiptCount: 1, replayed: true,
    foreignIssuerRejected: true, foreignUidRejected: true, staleRevisionRejected: true,
    rootGrants: 0, rootInitializations: 0, admissionEnabled: false, humanLoginProven: false })
}
