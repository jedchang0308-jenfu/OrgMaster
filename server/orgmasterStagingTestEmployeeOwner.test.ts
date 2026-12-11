import { beforeEach, describe, expect, it, vi } from 'vitest'
import { assertStagingTestEmployeeIdentity, createStagingTestEmployeeOwner, STAGING_TEST_EMPLOYEE_TARGET } from './orgmasterStagingTestEmployeeOwner.ts'
import { isUuidV7 } from '../src/employeeIdentity'

it('uses the normal canonical Employee UUIDv7 contract for the approved test person', () => {
  expect(isUuidV7(STAGING_TEST_EMPLOYEE_TARGET.employeeId)).toBe(true)
})

const now = '2026-12-10T04:00:00.000Z'
const identity = { issuer: 'https://securetoken.google.com/jenfu-platform-nonprod', subject: STAGING_TEST_EMPLOYEE_TARGET.firebaseUid,
  signInProvider: 'google.com', email: STAGING_TEST_EMPLOYEE_TARGET.email, emailVerified: true,
  googleUserId: STAGING_TEST_EMPLOYEE_TARGET.googleUserId, disabled: false }
const user = { customerId: STAGING_TEST_EMPLOYEE_TARGET.customerId, userId: STAGING_TEST_EMPLOYEE_TARGET.googleUserId,
  primaryEmail: STAGING_TEST_EMPLOYEE_TARGET.email, directoryState: 'present' as const, sourceEtag: 'directory-etag' }
const receipt = { contractVersion: 'orgmaster.staging-test-employee-bootstrap.v1', commandId: '12345678-1234-4234-8234-123456789abc',
  employeeId: STAGING_TEST_EMPLOYEE_TARGET.employeeId, employeeName: STAGING_TEST_EMPLOYEE_TARGET.name,
  status: 'active', workspaceRevision: 'a'.repeat(64), employeePayloadSha256: 'b'.repeat(64),
  verifiedPrincipalSubject: STAGING_TEST_EMPLOYEE_TARGET.firebaseUid, directoryUserId: STAGING_TEST_EMPLOYEE_TARGET.googleUserId,
  identityBasis: 'firebase_admin_metadata_and_google_directory', humanLoginProven: false, testOnly: true, replayed: false }

function makeFixture() {
  const calls: Array<{ sql: string; values?: unknown[] }> = []
  let prior: unknown = null
  const database = { query: vi.fn(async (sql: string, values?: unknown[]) => {
    calls.push({ sql, values })
    if (sql.includes('current_database() AS')) return { rows: [{ database: 'jenfu_stg', sessionUser: STAGING_TEST_EMPLOYEE_TARGET.sessionUser,
      postgresVersionNum: 170010, marker: STAGING_TEST_EMPLOYEE_TARGET.marker }] }
    if (sql.includes('FROM orgmaster_core.staging_schema_migrations')) return { rows: [{ version: 'dev024-staging-orgmaster-001',
      name: '001_dev024_first_admin_employee.sql', sourceSha256: 'c'.repeat(64) }] }
    if (sql.includes('read_staging_test_employee_bootstrap_receipt_v1')) return { rows: [{ result: prior }] }
    if (sql.includes('FROM orgmaster_core.persistence_authority')) return { rows: [{ payload: {}, workspaceRevision: 'a'.repeat(64), employeeCount: 1, receiptCount: 0 }] }
    if (sql.includes('stage_approved_staging_test_employee_v1')) { prior = receipt; return { rows: [{ result: receipt }] } }
    throw new Error('unexpected SQL')
  }) }
  const directory = { mode: 'google-admin-readonly' as const, writeOperations: 0 as const,
    findExactCandidate: vi.fn(), readByDirectoryKey: vi.fn(async () => ({ ok: true as const, user, observedAt: now })) }
  const identityProvider = { verifyIdToken: vi.fn(), readAccountMetadata: vi.fn(async subject => {
    expect(subject).toBe(STAGING_TEST_EMPLOYEE_TARGET.firebaseUid); return identity
  }) }
  const owner = createStagingTestEmployeeOwner({ database, directory, identityProvider, googleCloudProject: 'jenfu-platform-nonprod',
    expectedIssuer: identity.issuer, migrationSourceSha256: 'c'.repeat(64), now: () => now })
  return { owner, database, directory, identityProvider, calls }
}

describe('staging first-admin test Employee owner', () => {
  it('accepts only the fixed verified Google/Firebase identity and read-only Directory result', () => {
    expect(assertStagingTestEmployeeIdentity(identity, makeFixture().directory, identity.issuer)).toBe(true)
    for (const change of [
      { issuer: 'https://securetoken.google.com/jenfu-test' }, { subject: 'someone-else' }, { signInProvider: 'password' }, { emailVerified: false },
      { googleUserId: 'other-directory-id' }, { disabled: true },
    ]) expect(() => assertStagingTestEmployeeIdentity({ ...identity, ...change }, makeFixture().directory, identity.issuer)).toThrow('STAGING_TEST_EMPLOYEE_IDENTITY_INVALID')
    expect(() => assertStagingTestEmployeeIdentity(identity, { ...makeFixture().directory, mode: 'local-deterministic' }, identity.issuer)).toThrow('STAGING_TEST_EMPLOYEE_IDENTITY_INVALID')
  })

  it('plans a single active Employee and stages only after provider and Directory checks', async () => {
    const fixture = makeFixture(), commandId = receipt.commandId
    const plan = await fixture.owner.plan(commandId)
    expect(plan).toMatchObject({ expectedWorkspaceRevision: 'a'.repeat(64), employeeCountBefore: 1, employeeId: STAGING_TEST_EMPLOYEE_TARGET.employeeId, testOnly: true })
    const actual = await fixture.owner.stage(commandId)
    expect(actual).toEqual(receipt)
    expect(fixture.directory.readByDirectoryKey).toHaveBeenCalledWith(STAGING_TEST_EMPLOYEE_TARGET.customerId, STAGING_TEST_EMPLOYEE_TARGET.googleUserId)
    const write = fixture.calls.find(call => call.sql.includes('stage_approved_staging_test_employee_v1'))
    expect(write).toBeTruthy()
    expect(JSON.parse(String(write?.values?.[0]))).toMatchObject({ contractVersion: 'orgmaster.staging-test-employee-bootstrap.v1',
      commandId, expectedWorkspaceRevision: 'a'.repeat(64), identity: { subject: STAGING_TEST_EMPLOYEE_TARGET.firebaseUid },
      directory: { userId: STAGING_TEST_EMPLOYEE_TARGET.googleUserId, directoryState: 'present' } })
    expect(JSON.parse(String(write?.values?.[0]))).toMatchObject({ identity: { disabled: false } })
    expect(actual.humanLoginProven).toBe(false)
  })

  it('returns the immutable receipt before repeating provider metadata or Directory reads on replay', async () => {
    const fixture = makeFixture()
    fixture.database.query.mockImplementation(async (sql: string) => {
      fixture.calls.push({ sql })
      if (sql.includes('current_database() AS')) return { rows: [{ database: 'jenfu_stg', sessionUser: STAGING_TEST_EMPLOYEE_TARGET.sessionUser, postgresVersionNum: 170010, marker: STAGING_TEST_EMPLOYEE_TARGET.marker }] }
      if (sql.includes('FROM orgmaster_core.staging_schema_migrations')) return { rows: [{ version: 'dev024-staging-orgmaster-001', name: '001_dev024_first_admin_employee.sql', sourceSha256: 'c'.repeat(64) }] }
      if (sql.includes('read_staging_test_employee_bootstrap_receipt_v1')) return { rows: [{ result: receipt }] }
      throw new Error('unexpected SQL')
    })
    expect(await fixture.owner.stage(receipt.commandId)).toEqual(receipt)
    expect(fixture.identityProvider.readAccountMetadata).not.toHaveBeenCalled()
    expect(fixture.directory.readByDirectoryKey).not.toHaveBeenCalled()
  })

  it('rejects wrong DB identity, an unverified Directory tuple and a different Google subject before write', async () => {
    const target = makeFixture()
    target.database.query.mockImplementation(async (sql: string) => sql.includes('current_database() AS')
      ? { rows: [{ database: 'jenfu_prod', sessionUser: STAGING_TEST_EMPLOYEE_TARGET.sessionUser, postgresVersionNum: 170010, marker: STAGING_TEST_EMPLOYEE_TARGET.marker }] }
      : { rows: [] })
    await expect(target.owner.plan(receipt.commandId)).rejects.toThrow('STAGING_TEST_EMPLOYEE_TARGET_INVALID')
    expect(target.database.query).toHaveBeenCalledTimes(1)

    const mismatch = makeFixture()
    mismatch.directory.readByDirectoryKey.mockResolvedValue({ ok: true, user: { ...user, userId: 'other' }, observedAt: now })
    await expect(mismatch.owner.stage(receipt.commandId)).rejects.toThrow('STAGING_TEST_EMPLOYEE_DIRECTORY_INVALID')
    expect(mismatch.calls.some(call => call.sql.includes('stage_approved_staging_test_employee_v1'))).toBe(false)
  })
})
