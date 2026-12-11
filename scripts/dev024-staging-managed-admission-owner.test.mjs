import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { canonicalize, sha256 } from './lib/dev012-production-migration-runner.mjs'
import { buildDev014ConsumerConformance } from './lib/dev014-consumer-conformance.mjs'
import { STAGING_ORGMASTER_ADMISSION_TARGET as TARGET, STAGING_ORGMASTER_ADMISSION_AUDIENCE,
  parseStagingOrgMasterAdmissionOperation, stagingOrgMasterSupportEvidenceRef,
  assertStagingOrgMasterOwnerIdentity, stagingOrgMasterAdmissionDatabaseOptions,
  createStagingOrgMasterAdmissionOwner, runMain } from './dev024-staging-managed-admission-owner.mjs'

const NOW = Date.parse('2026-12-10T18:00:00Z'), SOURCE = 'a'.repeat(40)
const IDS = ['ai-pdm', 'orgmaster', 'platform'], BUCKET = 'gs://jenfu-platform-nonprod-erp-restore-20261209-ec2b'
const claims = () => ({ iss: 'https://accounts.google.com', aud: STAGING_ORGMASTER_ADMISSION_AUDIENCE,
  email: TARGET.sessionUser + '.gserviceaccount.com', email_verified: true, sub: '106752914849273100296', iat: NOW / 1000, exp: NOW / 1000 + 3600 })
const reference = (name, hash = 'b'.repeat(64)) => ({ uri: `${BUCKET}/admission/${name}.json`, generation: '123', sha256: hash })
function operation(overrides = {}) {
  const consumers = overrides.consumers ?? IDS.map((applicationId, index) => {
    const sourceRevision = String(index + 1).repeat(40), artifactDigest = `sha256:${String(index + 1).repeat(64)}`
    const receipt = buildDev014ConsumerConformance({ appId: applicationId, sourceRevision, artifactDigest,
      failSeekingEvidenceRef: `${BUCKET}/admission/${applicationId}-fail.json#sha256=${'f'.repeat(64)}`, verifiedAt: new Date(NOW).toISOString() })
    const bytes = Buffer.from(JSON.stringify(receipt)), serviceName = { 'ai-pdm': 'ai-pdm-stg', orgmaster: 'orgmaster-stg', platform: 'jenfu-platform-stg' }[applicationId]
    return { applicationId, expectedSupportRevision: '1', sourceRevision, artifactDigest,
      originEvidenceRef: reference(applicationId, sha256(bytes)), evidenceBase64: bytes.toString('base64'),
      providerReadback: { projectId: TARGET.projectId, region: TARGET.region, serviceName, revisionName: `${serviceName}-00001-abc`,
        origin: `https://${serviceName}-1055054506544.asia-east1.run.app`, sourceRevision, artifactDigest,
        observedAt: new Date(NOW).toISOString(), reference: reference(`${applicationId}-provider`) } }
  })
  const core = { schemaVersion: 'orgmaster.dev024-staging-admission-operation.v1', action: 'attest', operationId: 'DEV024-STG-ORG-ATTEST-001',
    sourceRevision: SOURCE, target: { ...TARGET }, expected: { enabled: false, admissionRevision: '1' },
    consumers, deadlineAt: new Date(NOW + 600_000).toISOString(), ...overrides }
  delete core.manifestSha256
  return { ...core, manifestSha256: sha256(canonicalize(core)) }
}
function wire(value) { const bytes = Buffer.from(JSON.stringify(value)); return { base64: bytes.toString('base64'), hash: sha256(bytes) } }
function seal(value = operation(), now = NOW) {
  const input = wire(value)
  return parseStagingOrgMasterAdmissionOperation(input.base64, input.hash, { sourceRevision: SOURCE, now })
}
class Database {
  constructor(config = {}) {
    this.authority = { admission_enabled: false, revision: '1', updated_by: 'migration', reason_code: 'migration_default_off', ...config.authority }
    this.applications = IDS.map(application_id => ({ application_id, status: 'active', support_state: 'pending', support_revision: '1',
      support_evidence_ref: null, support_verified_by: null }))
    this.target = { database: TARGET.database, sessionUser: TARGET.sessionUser, postgresVersionNum: 170010,
      marker: TARGET.marker, migrator: true, runtime: false, ...config.target }
    this.controls = { pdm: false, fms: false, ...config.controls }
    this.pending = config.pending ?? '0'; this.commands = []; this.config = config
  }
  async query(sql, values = []) {
    const text = sql.trim().replace(/\s+/gu, ' ')
    this.commands.push({ text, values })
    if (text.startsWith('BEGIN')) { this.snapshot = structuredClone({ authority: this.authority, applications: this.applications }); return { rows: [] } }
    if (text === 'ROLLBACK') { Object.assign(this, this.snapshot); return { rows: [] } }
    if (text === 'COMMIT' || text.startsWith('SET LOCAL ROLE')) return { rows: [] }
    if (text.startsWith('SELECT current_database')) return { rows: [this.target] }
    if (text.startsWith('SELECT admission_enabled,revision')) return { rows: [{ ...this.authority }] }
    if (text.startsWith('SELECT application_id,status')) return { rows: structuredClone(this.applications) }
    if (text.includes('read_managed_identity_activation_preflight_v1')) return { rows: [{
      active_application_count: this.applications.filter(row => row.status === 'active').length,
      verified_application_count: this.applications.filter(row => row.support_state === 'verified').length,
      eligible_identity_count: 0, pending_invalidation_count: this.pending }] }
    if (text.includes('read_managed_login_readiness_v1')) {
      if (this.config.missingReadiness) throw Object.assign(new Error('undefined_function'), { code: '42883' })
      const required = [...new Set(['orgmaster', 'platform', ...this.applications.filter(row => row.status === 'active').map(row => row.application_id)])].sort()
      return { rows: [{ contract_version: 'orgmaster.managed-login-readiness.v1', admission_enabled: this.authority.admission_enabled,
        admission_revision: this.authority.revision, required_consumer_ids: required,
        unverified_consumer_ids: required.filter(id => !this.applications.some(row => row.application_id === id && row.status === 'active' && row.support_state === 'verified')),
        pending_invalidation_count: this.pending, ...this.config.readiness }] }
    }
    if (text.includes('pdm_session_publication_enabled_v1')) return { rows: [this.controls] }
    if (text.includes('attest_managed_identity_invalidation_support_v1')) {
      const [id, expected, evidence, actor] = values, row = this.applications.find(item => item.application_id === id)
      if (row.support_revision !== expected || this.config.nativeAttestError) throw new Error(this.config.nativeAttestError ?? 'REVISION_CONFLICT')
      if (!(row.support_state === 'verified' && row.support_evidence_ref === evidence)) {
        Object.assign(row, { support_revision: (BigInt(expected) + 1n).toString(), support_state: 'verified', support_evidence_ref: evidence, support_verified_by: actor })
      }
      return { rows: [{ application_id: id, support_revision: this.config.badAttestReadback ? '999' : row.support_revision, support_state: row.support_state }] }
    }
    if (text.includes('set_managed_identity_admission_v1')) {
      const [expected, enabled, actor, reason] = values
      if (expected !== this.authority.revision || this.config.nativeEnableError) throw new Error(this.config.nativeEnableError ?? 'REVISION_CONFLICT')
      assert.equal(enabled, true); assert.equal(this.controls.pdm, false); assert.equal(this.controls.fms, false); assert.equal(this.pending, '0')
      const revision = this.config.enableRevision ?? '17'
      this.authority = { admission_enabled: true, revision, updated_by: this.config.badEnableReadback ? 'untrusted' : actor, reason_code: reason }
      return { rows: [{ revision, admission_enabled: true, affected_identity_count: 0, outbox_count: 0 }] }
    }
    throw new Error(`UNEXPECTED_SQL:${text}`)
  }
}
const owner = (db, options = {}) => createStagingOrgMasterAdmissionOwner({ database: db, ownerClaims: claims(), sourceRevision: SOURCE, now: () => NOW, ...options })
const writes = db => db.commands.filter(row => /(?:FROM orgmaster_core\.(?:attest_managed_identity_invalidation_support|set_managed_identity_admission)_v1|^(?:UPDATE|INSERT|DELETE))/u.test(row.text))
async function attested() {
  const db = new Database(), input = operation()
  await owner(db).execute(seal(input))
  const enable = operation({ action: 'enable', operationId: 'DEV024-STG-ORG-ENABLE-001',
    consumers: input.consumers.map(row => ({ ...row, expectedSupportRevision: '2' })) })
  return { db, input, enable }
}
function environment() {
  const connection = `${TARGET.projectId}:${TARGET.region}:${TARGET.instance}`
  return { GOOGLE_CLOUD_PROJECT: TARGET.projectId, GOOGLE_CLOUD_REGION: TARGET.region, CLOUD_SQL_INSTANCE: TARGET.instance,
    CLOUD_SQL_INSTANCE_CONNECTION_NAME: connection, DEV024_STAGING_SOURCE_REVISION: SOURCE,
    DATABASE_URL: `postgresql://${encodeURIComponent(TARGET.sessionUser)}@127.0.0.1:5432/jenfu_stg?sslmode=disable` }
}

test('empty-evidence CLI plan is pure read and reports actual support revisions, root-independent native preflight and controls', async () => {
  const db = new Database(), calls = [], value = operation({ action: 'plan', expected: null, consumers: [] }), input = wire(value)
  db.connect = async () => calls.push('connect'); db.end = async () => calls.push('end')
  class Client { constructor() { return db } }
  const result = await runMain({ argv: ['--action', 'plan', '--operation-base64', input.base64, '--operation-sha256', input.hash],
    environment: environment(), Client, now: () => NOW, verifyMetadataIdentity: async () => claims() })
  assert.equal(result.status, 'PLANNED'); assert.equal(result.before.authority.admissionRevision, '1')
  assert.equal(result.before.applications.length, 3); assert.equal(result.preflight.eligibleIdentityCount, '0')
  assert.deepEqual(result.publicationControls, { pdm: false, fms: false }); assert.equal(result.humanLoginProven, false)
  assert.equal(db.commands[0].text, 'BEGIN READ ONLY'); assert.equal(db.commands.at(-1).text, 'ROLLBACK')
  assert.equal(writes(db).length, 0); assert.deepEqual(calls, ['connect', 'end'])
  assert.throws(() => seal(operation({ action: 'attest', consumers: [] })), /CONSUMER_SET_INVALID/u)
  assert.throws(() => seal(operation({ action: 'enable', expected: null, consumers: [] })), /EXPECTED_INVALID/u)
})

test('native support revision CAS attests all three with exact immutable evidence, actual owner actor, then replays without writes', async () => {
  const db = new Database(), input = operation(), api = owner(db)
  const result = await api.execute(seal(input))
  assert.equal(result.status, 'ATTESTED'); assert.equal(result.disposition, 'APPLIED')
  assert.equal(result.after.authority.enabled, false); assert.equal(result.after.authority.admissionRevision, '1')
  assert.equal(result.afterPreflight.verifiedApplicationCount, '3')
  assert.deepEqual(result.afterReadiness.unverifiedConsumerIds, []); assert.equal(result.afterReadiness.admissionEnabled, false)
  assert.equal(writes(db).length, 3)
  for (const consumer of input.consumers) {
    const row = db.applications.find(item => item.application_id === consumer.applicationId)
    assert.equal(row.support_revision, '2'); assert.equal(row.support_verified_by, TARGET.sessionUser)
    assert.equal(row.support_evidence_ref, stagingOrgMasterSupportEvidenceRef(consumer))
  }
  const replay = await api.execute(seal(input))
  assert.equal(replay.disposition, 'REPLAY'); assert.equal(writes(db).length, 3)
  assert.equal(db.commands.at(-1).text, 'COMMIT')
})

test('enable only consumes already verified supports, fresh preflight and readiness, native admission CAS and readback/replay', async () => {
  const { db, enable } = await attested(), start = db.commands.length
  const result = await owner(db).execute(seal(enable))
  assert.equal(result.status, 'ENABLED'); assert.equal(result.after.authority.admissionRevision, '17')
  assert.equal(result.affectedIdentityCount, 0); assert.equal(result.outboxCount, 0); assert.equal(result.humanLoginProven, false)
  const commands = db.commands.slice(start), calls = writes({ commands })
  assert.equal(calls.length, 1); assert.ok(calls[0].text.includes('set_managed_identity_admission_v1'))
  assert.deepEqual(calls[0].values, ['1', true, TARGET.sessionUser, `dev024-staging-enable:${enable.operationId}`])
  const nativeCall = commands.indexOf(calls[0])
  assert.ok(commands.findIndex(row => row.text.includes('read_managed_identity_activation_preflight_v1')) < nativeCall)
  assert.ok(commands.findIndex(row => row.text.includes('read_managed_login_readiness_v1')) < nativeCall)
  const replay = await owner(db).execute(seal(enable))
  assert.equal(replay.disposition, 'REPLAY'); assert.equal(writes(db).length, 4)
})

test('all support revisions and active set are checked before first native attestation; stale/extra/inactive refuse', async () => {
  for (const mutate of [db => { db.applications[2].support_revision = '9' },
    db => { db.applications.push({ ...db.applications[0], application_id: 'erp-hcm' }) },
    db => { db.applications[0].status = 'inactive' }, db => { db.authority.revision = '7' }]) {
    const db = new Database(); mutate(db)
    await assert.rejects(owner(db).execute(seal()), /(?:SUPPORT_REVISION_MISMATCH|ACTIVE_CONSUMER_SET_MISMATCH|ADMISSION_PRECONDITION_MISMATCH)/u)
    assert.equal(writes(db).length, 0); assert.equal(db.commands.at(-1).text, 'ROLLBACK')
  }
})

test('native first sequence value may equal initial authority revision; exact state readback and replay remain valid', async () => {
  const { db, enable } = await attested()
  db.config.enableRevision = '1'
  const result = await owner(db).execute(seal(enable))
  assert.equal(result.status, 'ENABLED'); assert.equal(result.before.authority.admissionRevision, '1')
  assert.equal(result.after.authority.admissionRevision, '1'); assert.equal(result.after.authority.enabled, true)
  const count = writes(db).length
  assert.equal((await owner(db).execute(seal(enable))).disposition, 'REPLAY')
  assert.equal(writes(db).length, count)
})

test('native attestation failure/readback corruption rolls back without altering support or authority', async () => {
  for (const config of [{ nativeAttestError: 'REVISION_CONFLICT' }, { badAttestReadback: true }]) {
    const db = new Database(config), original = structuredClone(db.applications)
    await assert.rejects(owner(db).execute(seal()), /(?:REVISION_CONFLICT|SUPPORT_ATTESTATION_FAILED)/u)
    assert.deepEqual(db.applications, original); assert.equal(db.authority.admission_enabled, false)
    assert.equal(db.commands.at(-1).text, 'ROLLBACK')
  }
})

test('enable rejects pending/wrong evidence/revision, fresh outbox, contract drift and publication flags without native writes', async () => {
  for (const mutate of [db => { db.applications[0].support_state = 'pending' },
    db => { db.applications[0].support_evidence_ref = 'different' }, db => { db.applications[0].support_revision = '3' },
    db => { db.pending = '1' }, db => { db.config.readiness = { contract_version: 'unexpected.v2' } },
    db => { db.config.readiness = { unverified_consumer_ids: ['platform'] } },
    db => { db.controls.pdm = true }, db => { db.controls.fms = true }]) {
    const { db, enable } = await attested(); mutate(db); const count = writes(db).length
    await assert.rejects(owner(db).execute(seal(enable)), /(?:SUPPORT_NOT_VERIFIED|PREFLIGHT_NOT_READY|READINESS_INVALID|PUBLICATION_COORDINATION_REQUIRED)/u)
    assert.equal(writes(db).length, count); assert.equal(db.authority.admission_enabled, false)
    assert.equal(db.commands.at(-1).text, 'ROLLBACK')
  }
})

test('native continuity/CAS errors and bad admission readback remain failures, not synthesized success', async () => {
  for (const config of [{ nativeEnableError: 'LAST_PLATFORM_ADMIN' }, { nativeEnableError: 'REVISION_CONFLICT' }, { badEnableReadback: true }]) {
    const { db, enable } = await attested(); Object.assign(db.config, config)
    await assert.rejects(owner(db).execute(seal(enable)), /(?:LAST_PLATFORM_ADMIN|REVISION_CONFLICT|ENABLE_READBACK_MISMATCH)/u)
    assert.equal(db.authority.admission_enabled, false); assert.equal(db.authority.revision, '1')
    assert.equal(db.commands.at(-1).text, 'ROLLBACK')
  }
})

test('sealed evidence rejects wrong raw hash/source/artifact/provider target/ref and expired evidence', () => {
  const value = operation(), input = wire(value)
  assert.throws(() => parseStagingOrgMasterAdmissionOperation(input.base64, '0'.repeat(64), { sourceRevision: SOURCE, now: NOW }), /OPERATION_HASH_INVALID/u)
  assert.throws(() => seal(operation({ target: { ...TARGET, database: 'jenfu_prod' } })), /OPERATION_INVALID/u)
  assert.throws(() => seal(operation({ sourceRevision: 'f'.repeat(40) })), /OPERATION_INVALID/u)
  assert.throws(() => seal({ ...value, manifestSha256: '0'.repeat(64) }), /MANIFEST_INVALID/u)
  for (const mutate of [row => { row.sourceRevision = 'f'.repeat(40) }, row => { row.artifactDigest = `sha256:${'f'.repeat(64)}` },
    row => { row.evidenceBase64 = Buffer.from('{}').toString('base64') },
    row => { row.originEvidenceRef.uri = 'gs://jenfu-platform-prod-orgmaster-release/receipts/a.json' },
    row => { row.providerReadback.sourceRevision = 'f'.repeat(40) }, row => { row.providerReadback.origin = 'https://wrong.run.app' },
    row => { row.providerReadback.observedAt = new Date(NOW - 301_000).toISOString() }]) {
    const changed = operation(); mutate(changed.consumers[0])
    assert.throws(() => seal(operation(changed)), /DEV0(?:14|24)_/u)
  }
})

test('owner and actual database guard reject human/wrong subject/audience/stale metadata, role/session/PG/marker drift', async () => {
  assert.equal(assertStagingOrgMasterOwnerIdentity(claims(), NOW).sessionUser, TARGET.sessionUser)
  for (const change of [{ email: 'human@jenfu.com.tw' }, { sub: '115705907875929824238' }, { aud: 'other' }, { email_verified: false }, { iat: NOW / 1000 - 301 }]) {
    assert.throws(() => assertStagingOrgMasterOwnerIdentity({ ...claims(), ...change }, NOW), /OWNER_IDENTITY_INVALID/u)
  }
  for (const target of [{ database: 'jenfu_prod' }, { sessionUser: 'other' }, { postgresVersionNum: 170009 }, { marker: 'production' }, { runtime: true }, { migrator: false }]) {
    const db = new Database({ target })
    await assert.rejects(owner(db).execute(seal()), /DATABASE_TARGET_INVALID/u); assert.equal(writes(db).length, 0)
  }
})

test('exact passwordless proxy/env and closed CLI reject credentials, host/port/query/target overrides before connection', async () => {
  const env = environment(), options = stagingOrgMasterAdmissionDatabaseOptions(env)
  assert.equal(options.host, '127.0.0.1'); assert.equal(options.port, 5432); assert.equal(options.user, TARGET.sessionUser)
  assert.equal(options.ssl, false); assert.equal(await options.password(), '')
  for (const url of [env.DATABASE_URL.replace('127.0.0.1', 'localhost'), env.DATABASE_URL.replace('127.0.0.1', '127.1'),
    env.DATABASE_URL.replace(':5432/', ':5433/'), env.DATABASE_URL.replace('jenfu_stg?', 'jenfu_prod?'),
    env.DATABASE_URL.replace('@127.', ':secret@127.'), env.DATABASE_URL.replace('@127.', ':@127.'), env.DATABASE_URL + '#hash',
    env.DATABASE_URL + '&options=-csearch_path=public', env.DATABASE_URL.replace('sslmode=disable', 'sslmode=require')]) {
    assert.throws(() => stagingOrgMasterAdmissionDatabaseOptions({ ...env, DATABASE_URL: url }), /CONNECTION_INVALID/u)
  }
  for (const change of [{ GOOGLE_CLOUD_PROJECT: 'jenfu-platform-prod' }, { CLOUD_SQL_INSTANCE: 'wrong' }, { CLOUD_SQL_INSTANCE_CONNECTION_NAME: 'wrong' }]) {
    assert.throws(() => stagingOrgMasterAdmissionDatabaseOptions({ ...env, ...change }), /ENVIRONMENT_INVALID/u)
  }
  let called = false
  await assert.rejects(runMain({ argv: ['--target', 'production'], environment: env,
    verifyMetadataIdentity: async () => { called = true; return claims() } }), /ARGUMENT_INVALID/u)
  assert.equal(called, false)
})

test('execution revalidates original sealed bytes and fresh evidence, and does not bypass production/publication guards', async () => {
  const db = new Database(), input = seal()
  await assert.rejects(owner(db).execute({ ...input, inputSha256: '0'.repeat(64) }), /OPERATION_HASH_INVALID/u)
  const later = owner(db, { now: () => NOW + 301_000, ownerClaims: { ...claims(), iat: NOW / 1000 + 301 } })
  await assert.rejects(later.execute(input), /CURRENT_ARTIFACT_REQUIRED/u); assert.equal(db.commands.length, 0)
  const source = readFileSync(new URL('./dev024-staging-managed-admission-owner.mjs', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /(?:platform|ai_pdm)_core/u)
  assert.doesNotMatch(source, /SET LOCAL orgmaster\.(?:pdm|fms)_/u)
  assert.doesNotMatch(source, /UPDATE\s+orgmaster_core/u)
  assert.match(source, /verifyIdToken/u)
  const production = readFileSync(new URL('./lib/orgmaster-production-database.mjs', import.meta.url), 'utf8')
  assert.match(production, /jenfu_prod/u); assert.match(production, /jenfu-platform-prod/u)
})
