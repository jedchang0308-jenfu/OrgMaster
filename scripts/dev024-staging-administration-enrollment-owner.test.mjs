import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { parseArgs, readOwnerSubjectFromMetadataToken } from './dev024-staging-administration-enrollment-owner.mjs'
import {
  assertPreparedStagingEnrollmentIntent,
  assertStagingAdministrationEnrollmentAction,
  assertStagingEnrollmentProviderFacts,
  createStagingAdministrationEnrollmentOwner,
  createStagingAdministrationProviderPorts,
  DEV024_STAGING_ENROLLMENT_TARGET as TARGET,
  parseStagingAdministrationEnrollmentRef,
  parseStagingAdministrationEnrollmentOperation,
  parseStagingAdministrationProviderReadback,
} from './lib/dev024-staging-administration-enrollment.mjs'

const now = Date.parse('2026-12-10T03:00:00.000Z')
const sourceRevision = 'a'.repeat(40)
const providerSubject = TARGET.ownerProviderSubject
const identity = { issuer: TARGET.identityIssuer, subject: TARGET.firebaseUid, signInProvider: 'google.com',
  email: TARGET.email, emailVerified: true, disabled: false, googleUserId: TARGET.googleUserId }
const user = { customerId: TARGET.directoryCustomerId, userId: TARGET.googleUserId, primaryEmail: TARGET.email, directoryState: 'present' }
const sourceRef = { uri: `gs://${TARGET.sourceBucket}/${TARGET.sourcePrefix}intent/plan.json`, sha256: 'e'.repeat(64) }

function sealOperation(overrides = {}) {
  const value = { schemaVersion: 'orgmaster.dev024-staging-administration-enrollment-operation.v1', action: 'plan',
    sourceRevision, sourceRef, commandId: '12345678-1234-4234-8234-123456789abc',
    reason: 'DEV-024 已核准 staging 首位管理者登入前置', intent: null, ...overrides }
  const bytes = Buffer.from(JSON.stringify(value))
  return { value, base64: bytes.toString('base64'), sha256: createHash('sha256').update(bytes).digest('hex') }
}

function makeProviderReadback({ observedAt = new Date(now).toISOString(), ...overrides } = {}) {
  return {
    schemaVersion: TARGET.providerReadback.schemaVersion,
    sourceType: TARGET.providerReadback.sourceType,
    operation: TARGET.providerReadback.operation,
    status: 'PASS',
    jobName: TARGET.providerReadback.jobName,
    executionName: `${TARGET.providerReadback.executionNamePrefix}2b8rd`,
    namespace: TARGET.providerReadback.namespace,
    runtimeServiceAccount: TARGET.providerReadback.runtimeServiceAccount,
    directoryServiceAccount: TARGET.providerReadback.directoryServiceAccount,
    metadataCodeRef: { path: TARGET.providerReadback.metadataCodeRefPath,
      sha256: TARGET.providerReadback.metadataCodeRefSha256, normalization: TARGET.providerReadback.metadataCodeRefNormalization },
    succeededCount: 1, failedCount: 0,
    observedAt, workspaceWrites: 0, secretReads: 0, humanLoginProven: false, exactDirectoryMatch: true,
    identity: { issuer: TARGET.identityIssuer, subject: TARGET.firebaseUid, signInProvider: 'google.com', email: TARGET.email,
      emailVerified: true, googleUserId: TARGET.googleUserId, disabled: false },
    directoryObservation: { ok: true, observedAt, user: { customerId: TARGET.directoryCustomerId,
      userId: TARGET.googleUserId, primaryEmail: TARGET.email, directoryState: 'present', sourceEtag: 'etag-1' } },
    ...overrides,
  }
}

function sealProviderReadback(readback = makeProviderReadback()) {
  const bytes = Buffer.from(JSON.stringify(readback))
  return { readback, base64: bytes.toString('base64'), sha256: createHash('sha256').update(bytes).digest('hex') }
}

function makeFixture({ target = {}, initialReceipt = null, state = {} } = {}) {
  const calls = []
  let stored = initialReceipt
  let admissionWrites = 0
  let revocationWrites = 0
  const currentState = { administration_version: 0, initialized_by_command_id: null, effective_root_count: 0, ...state }
  const database = { query: async (sql, values = []) => {
    calls.push({ sql, values })
    if (sql.includes('current_database() AS')) return { rows: [{ database: TARGET.database, sessionUser: TARGET.sessionUser,
      postgresVersionNum: TARGET.postgresVersionNum, marker: TARGET.marker, migrator: true, runtime: false, ...target }] }
    if (sql.includes('read_administration_state_v1')) return { rows: [currentState] }
    if (sql.includes('trim(artifact.canonical_sha256) AS "governanceRevision"')) return { rows: [{
      governanceRevision: 'b'.repeat(64), organizationRevision: 'c'.repeat(64), globalAdmissionEnabled: false,
    }] }
    if (sql.includes('read_administration_enrollment_intent_owner_v1')) return { rows: [{ result: stored }] }
    if (sql.includes('admit_administration_enrollment_intent_v1')) {
      admissionWrites += 1
      const intent = JSON.parse(values[0])
      stored = { intent: { contractVersion: 'orgmaster.administration-enrollment-intent-receipt.v1',
        intentHash: 'd'.repeat(64), intent, admittedAt: new Date(now).toISOString() }, revoked: false, receipt: null }
      return { rows: [{ result: stored.intent }] }
    }
    if (sql.includes('revoke_administration_enrollment_intent_v1')) {
      revocationWrites += 1
      stored = { ...stored, revoked: true }
      return { rows: [{ result: stored }] }
    }
    throw new Error(`unexpected query: ${sql}`)
  } }
  const providerReadback = makeProviderReadback()
  const owner = createStagingAdministrationEnrollmentOwner({ database, providerReadback,
    providerSubject, sourceRevision, now: () => now })
  return { owner, database, get providerReadback() { return providerReadback }, calls, get stored() { return stored },
    get admissionWrites() { return admissionWrites }, get revocationWrites() { return revocationWrites }, currentState }
}

test('pins the only staging source bucket/prefix and ref hash without inheriting the retired reader deadline', () => {
  const uri = `gs://${TARGET.sourceBucket}/${TARGET.sourcePrefix}command/plan.json#sha256=${'e'.repeat(64)}`
  assert.deepEqual(parseStagingAdministrationEnrollmentRef(uri), {
    uri: uri.split('#')[0], object: `${TARGET.sourcePrefix}command/plan.json`, sha256: 'e'.repeat(64),
  })
  const late = sealOperation({ sourceRef: { uri: uri.split('#')[0], sha256: 'e'.repeat(64) } })
  assert.equal(parseStagingAdministrationEnrollmentOperation(late.base64, late.sha256,
    Date.parse('2026-12-10T07:00:00.000Z')).operation.action, 'plan')
  for (const invalid of [
    `gs://wrong/${TARGET.sourcePrefix}x.json#sha256=${'e'.repeat(64)}`,
    `gs://${TARGET.sourceBucket}/source/other/x.json#sha256=${'e'.repeat(64)}`,
    `gs://${TARGET.sourceBucket}/${TARGET.sourcePrefix}../x.json#sha256=${'e'.repeat(64)}`,
    `gs://${TARGET.sourceBucket}/${TARGET.sourcePrefix}x.json#sha256=bad`,
  ]) assert.throws(() => parseStagingAdministrationEnrollmentRef(invalid), /SOURCE_REF_INVALID/)
})

test('accepts only a bounded hash-bound operation matching the CLI action and exact immutable source ref', () => {
  const sealed = sealOperation()
  const afterFormerDeadline = Date.parse('2026-12-10T07:00:00.000Z')
  assert.equal(parseStagingAdministrationEnrollmentOperation(sealed.base64, sealed.sha256, afterFormerDeadline).operation.action, 'plan')
  const provider = sealProviderReadback()
  assert.deepEqual(parseArgs(['--action', 'plan', '--operation-base64', sealed.base64, '--operation-sha256', sealed.sha256,
    '--provider-readback-base64', provider.base64, '--provider-readback-sha256', provider.sha256]), {
    action: 'plan', operationBase64: sealed.base64, operationSha256: sealed.sha256,
    providerReadbackBase64: provider.base64, providerReadbackSha256: provider.sha256,
  })
  const statusOperation = sealOperation({ action: 'status', reason: null })
  assert.equal(parseArgs(['--action', 'status', '--operation-base64', statusOperation.base64,
    '--operation-sha256', statusOperation.sha256]).providerReadbackBase64, undefined)
  assert.throws(() => parseArgs(['--action', 'plan', '--operation-base64', sealed.base64, '--operation-sha256', sealed.sha256]), /ARGUMENT_INVALID/)
  assert.throws(() => parseArgs(['--action', 'status', '--operation-base64', statusOperation.base64, '--operation-sha256', statusOperation.sha256,
    '--provider-readback-base64', provider.base64, '--provider-readback-sha256', provider.sha256]), /ARGUMENT_INVALID/)
  const parsed = parseStagingAdministrationEnrollmentOperation(sealed.base64, sealed.sha256, now)
  assert.throws(() => assertStagingAdministrationEnrollmentAction(parsed.operation, 'admit'), /ACTION_MISMATCH/)
  assert.throws(() => parseStagingAdministrationEnrollmentOperation(`${sealed.base64.slice(0, -4)}AAAA`, sealed.sha256, now), /OPERATION/)
  assert.throws(() => parseStagingAdministrationEnrollmentOperation(sealed.base64, 'f'.repeat(64), now), /OPERATION/)
  assert.throws(() => parseArgs(['--action', 'plan', '--action', 'admit', '--operation-base64', sealed.base64, '--operation-sha256', sealed.sha256]), /ARGUMENT_INVALID/)
  const forgedRef = sealOperation({ sourceRef: { uri: 'gs://foreign-bucket/x', sha256: 'e'.repeat(64) } })
  assert.throws(() => parseStagingAdministrationEnrollmentOperation(forgedRef.base64, forgedRef.sha256, now), /SOURCE_REF_INVALID/)
})

test('reads only the exact short-lived Cloud Run owner identity subject from metadata token claims', () => {
  const claims = { iss: 'https://accounts.google.com', aud: 'https://run.googleapis.com/dev024-staging-administration-enrollment',
    email: 'dev010-stg-orgmaster-migrator@jenfu-platform-nonprod.iam.gserviceaccount.com', email_verified: true,
    sub: providerSubject, iat: Math.floor(now / 1000), exp: Math.floor(now / 1000) + 300 }
  const token = `header.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.signature`
  assert.equal(readOwnerSubjectFromMetadataToken(token, { now }), providerSubject)
  for (const altered of [{ ...claims, aud: 'wrong' }, { ...claims, email: 'foreign@example.com' },
    { ...claims, sub: '106752914849273100297' }, { ...claims, exp: Math.floor(now / 1000) - 1 }]) {
    const badToken = `header.${Buffer.from(JSON.stringify(altered)).toString('base64url')}.signature`
    assert.throws(() => readOwnerSubjectFromMetadataToken(badToken, { now }), /OWNER_IDENTITY_INVALID/)
  }
})

test('accepts only a fresh, successful, source-bound OrgRuntime provider readback', async () => {
  const sealed = sealProviderReadback()
  const parsed = parseStagingAdministrationProviderReadback(sealed.base64, sealed.sha256, now)
  assert.equal(parsed.readback.humanLoginProven, false)
  assert.equal(parsed.readback.runtimeServiceAccount, TARGET.providerReadback.runtimeServiceAccount)
  const ports = createStagingAdministrationProviderPorts(parsed.readback)
  assert.equal(ports.directory.mode, 'receipt-backed-readonly')
  assert.equal(ports.directory.writeOperations, 0)
  assert.deepEqual(await ports.identityProvider.readAccountMetadata(TARGET.firebaseUid), identity)
  assert.equal((await ports.directory.readByDirectoryKey(TARGET.directoryCustomerId, TARGET.googleUserId)).ok, true)
  assert.equal((await ports.directory.readByDirectoryKey('wrong-customer', TARGET.googleUserId)).ok, false)

  const invalid = [
    makeProviderReadback({ jobName: 'foreign-job' }),
    makeProviderReadback({ sourceType: 'unverified-json' }),
    makeProviderReadback({ namespace: '999999999' }),
    makeProviderReadback({ runtimeServiceAccount: 'foreign@serviceaccount.com' }),
    makeProviderReadback({ succeededCount: 0 }),
    makeProviderReadback({ failedCount: 1 }),
    makeProviderReadback({ humanLoginProven: true }),
    makeProviderReadback({ metadataCodeRef: { path: TARGET.providerReadback.metadataCodeRefPath,
      sha256: 'f'.repeat(64), normalization: TARGET.providerReadback.metadataCodeRefNormalization } }),
    makeProviderReadback({ identity: { ...identity, subject: 'foreign-uid' } }),
    makeProviderReadback({ directoryObservation: { ...makeProviderReadback().directoryObservation, observedAt: '2026-12-10T02:59:00.000Z' } }),
    makeProviderReadback({ observedAt: new Date(now - 300_001).toISOString() }),
    makeProviderReadback({ observedAt: new Date(now + 30_001).toISOString() }),
  ]
  for (const readback of invalid) {
    const candidate = sealProviderReadback(readback)
    assert.throws(() => parseStagingAdministrationProviderReadback(candidate.base64, candidate.sha256, now), /PROVIDER_READBACK_INVALID/)
  }
  assert.throws(() => parseStagingAdministrationProviderReadback(sealed.base64, 'f'.repeat(64), now), /PROVIDER_READBACK/)
})

test('accepts only the exact sealed Firebase metadata, Directory tuple, and owner subject', () => {
  assert.equal(assertStagingEnrollmentProviderFacts(identity, { mode: 'receipt-backed-readonly', writeOperations: 0, user }, providerSubject), true)
  for (const altered of [
    { identity: { ...identity, issuer: 'https://securetoken.google.com/other' } },
    { identity: { ...identity, subject: 'foreign-uid' } },
    { identity: { ...identity, emailVerified: false } },
    { identity: { ...identity, googleUserId: 'foreign-user' } },
    { identity: { ...identity, disabled: true } },
    { directory: { mode: 'receipt-backed-readonly', writeOperations: 1, user } },
    { directory: { mode: 'google-admin-readonly', writeOperations: 0, user } },
    { directory: { mode: 'receipt-backed-readonly', writeOperations: 0, user: { ...user, userId: 'foreign-user' } } },
  ]) assert.throws(() => assertStagingEnrollmentProviderFacts(altered.identity ?? identity,
    altered.directory ?? { mode: 'receipt-backed-readonly', writeOperations: 0, user }, providerSubject), /PROVIDER_FACTS_INVALID/)
  assert.throws(() => assertStagingEnrollmentProviderFacts(identity, { mode: 'receipt-backed-readonly', writeOperations: 0, user }, 'not-numeric'), /PROVIDER_FACTS_INVALID/)
})

test('plan is read-only, pins workspace/governance CAS and does not switch admission or create an administrator', async () => {
  const fixture = makeFixture()
  const result = await fixture.owner.plan({ commandId: '12345678-1234-4234-8234-123456789abc' })
  assert.equal(result.status, 'PLANNED')
  assert.deepEqual(result.intent.expected, { governanceRevision: 'b'.repeat(64), organizationRevision: 'c'.repeat(64), administrationVersion: 0 })
  assert.equal(result.intent.environmentKey, 'jenfu_stg')
  assert.equal(result.intent.employeeId, TARGET.employeeId)
  assert.equal(result.intent.principalId, null)
  assert.equal(result.intent.admittingWorkload.dbSessionUser, TARGET.sessionUser)
  assert.equal(result.intent.admittingWorkload.providerSubject, providerSubject)
  assert.equal(result.readiness.globalAdmissionEnabled, false)
  assert.equal(result.readiness.globalAdmissionWillNotBeChanged, true)
  assert.equal(result.humanLoginProven, false)
  assert.equal(result.rootGrantCreated, false)
  assert.equal(fixture.admissionWrites, 0)
  assert.equal(fixture.calls.some(call => /\b(INSERT|UPDATE|DELETE)\b/iu.test(call.sql)), false)
})

test('rejects wrong staging DB/session/PG marker, initialized administration, identity drift, or Directory drift before admission', async () => {
  for (const target of [
    { database: 'jenfu_prod' }, { sessionUser: 'someone-else' }, { postgresVersionNum: 170000 }, { marker: 'production' },
    { runtime: true },
  ]) {
    const fixture = makeFixture({ target })
    await assert.rejects(fixture.owner.plan({ commandId: '12345678-1234-4234-8234-123456789abc' }), /TARGET_INVALID/)
    assert.equal(fixture.admissionWrites, 0)
  }
  const initialized = makeFixture({ state: { administration_version: 1, initialized_by_command_id: 'already-initialized', effective_root_count: 1 } })
  await assert.rejects(initialized.owner.plan({ commandId: '12345678-1234-4234-8234-123456789abc' }), /ALREADY_INITIALIZED/)
  const wrongIdentity = makeFixture()
  wrongIdentity.providerReadback.identity = { ...wrongIdentity.providerReadback.identity, subject: 'wrong' }
  await assert.rejects(wrongIdentity.owner.plan({ commandId: '12345678-1234-4234-8234-123456789abc' }), /PROVIDER_READBACK_INVALID/)
  const wrongDirectory = makeFixture()
  wrongDirectory.providerReadback.directoryObservation.user = { ...wrongDirectory.providerReadback.directoryObservation.user, userId: 'wrong' }
  await assert.rejects(wrongDirectory.owner.plan({ commandId: '12345678-1234-4234-8234-123456789abc' }), /PROVIDER_READBACK_INVALID/)
})

test('prepared intent remains fresh after the retired source-reader cutoff and stays within native fifteen-minute TTL', () => {
  const afterFormerDeadline = Date.parse('2026-12-10T07:00:00.000Z')
  const intent = {
    contractVersion: 'orgmaster.administration-enrollment-intent.v1', commandId: '12345678-1234-4234-8234-123456789abc',
    environmentKey: TARGET.database, sourceRevision, employeeId: TARGET.employeeId,
    directoryKey: { customerId: TARGET.directoryCustomerId, userId: TARGET.googleUserId }, principalId: null,
    expiresAt: new Date(afterFormerDeadline + TARGET.planIntentTtlMs).toISOString(),
    expected: { governanceRevision: 'b'.repeat(64), organizationRevision: 'c'.repeat(64), administrationVersion: 0 },
    reason: 'DEV-024 已核准 staging 首位管理者登入前置',
    admittingWorkload: { principalId: TARGET.ownerPrincipalId, dbSessionUser: TARGET.sessionUser, providerSubject },
  }
  assert.equal(assertPreparedStagingEnrollmentIntent(intent, { now: afterFormerDeadline, sourceRevision }), intent)
  for (const altered of [
    { ...intent, sourceRevision: 'f'.repeat(40) },
    { ...intent, environmentKey: 'jenfu_prod' },
    { ...intent, employeeId: 'employee-other' },
    { ...intent, expiresAt: new Date(now - 1).toISOString() },
    { ...intent, expiresAt: new Date(now + TARGET.maxIntentTtlMs + 1).toISOString() },
    { ...intent, admittingWorkload: { ...intent.admittingWorkload, dbSessionUser: 'prod-login' } },
    { ...intent, admittingWorkload: { ...intent.admittingWorkload, providerSubject: '106752914849273100297' } },
  ]) assert.throws(() => assertPreparedStagingEnrollmentIntent(altered, { now: afterFormerDeadline, sourceRevision }), /INTENT_INVALID/)
})

test('admit uses native short-lived intent only, reads it back before replay and leaves root/admission untouched', async () => {
  const fixture = makeFixture()
  const plan = await fixture.owner.plan({ commandId: '12345678-1234-4234-8234-123456789abc' })
  const admitted = await fixture.owner.admit(plan.intent)
  assert.equal(admitted.status, 'ADMITTED')
  assert.equal(admitted.replayed, false)
  assert.equal(admitted.humanLoginProven, false)
  assert.equal(admitted.rootGrantCreated, false)
  assert.equal(fixture.admissionWrites, 1)
  const repeated = await fixture.owner.admit(plan.intent)
  assert.equal(repeated.replayed, true)
  assert.equal(fixture.admissionWrites, 1)
  assert.equal(fixture.currentState.administration_version, 0)
  assert.equal(fixture.currentState.effective_root_count, 0)
  assert.equal(fixture.calls.some(call => call.sql.includes('set_managed_identity_admission_v1')), false)
  assert.equal(fixture.calls.some(call => call.sql.includes('submit_administration_command')), false)
})

test('status is owner-only readback and revoke is idempotent without inventing human proof', async () => {
  const fixture = makeFixture()
  const readbacklessOwner = createStagingAdministrationEnrollmentOwner({ database: fixture.database,
    providerSubject, sourceRevision, now: () => now })
  assert.equal((await readbacklessOwner.status('12345678-1234-4234-8234-123456789abc')).status, 'NOT_FOUND')
  const plan = await fixture.owner.plan({ commandId: '12345678-1234-4234-8234-123456789abc' })
  await fixture.owner.admit(plan.intent)
  assert.equal((await readbacklessOwner.status(plan.intent.commandId)).status, 'PENDING')
  const revoked = await readbacklessOwner.revoke(plan.intent.commandId)
  assert.equal(revoked.status, 'REVOKED')
  assert.equal(revoked.humanLoginProven, false)
  assert.equal(fixture.revocationWrites, 1)
  assert.equal((await readbacklessOwner.revoke(plan.intent.commandId)).status, 'REVOKED')
  assert.equal(fixture.revocationWrites, 1)
})
