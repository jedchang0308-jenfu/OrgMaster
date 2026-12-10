#!/usr/bin/env node
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import { OAuth2Client } from 'google-auth-library'
import { canonicalize, sha256 } from './lib/dev012-production-migration-runner.mjs'
import { assertDev014ConsumerEvidenceBytes } from './lib/dev014-consumer-conformance.mjs'

export const STAGING_ORGMASTER_ADMISSION_TARGET = Object.freeze({
  projectId: 'jenfu-platform-nonprod', region: 'asia-east1', instance: 'jenfu-platform-nonprod-pg',
  database: 'jenfu_stg', postgresVersionNum: 170010,
  marker: 'JENFU_ENVIRONMENT=staging;DEV=DEV-010;SLICE=N1C',
  sessionUser: 'dev010-stg-orgmaster-migrator@jenfu-platform-nonprod.iam',
})
const TARGET = STAGING_ORGMASTER_ADMISSION_TARGET
export const STAGING_ORGMASTER_ADMISSION_AUDIENCE = 'https://run.googleapis.com/dev024-staging-orgmaster-admission-owner'
const OWNER_EMAIL = TARGET.sessionUser + '.gserviceaccount.com'
const OWNER_SUBJECT = '106752914849273100296'
const CONNECTION = `${TARGET.projectId}:${TARGET.region}:${TARGET.instance}`
const BUCKET = 'jenfu-platform-nonprod-erp-restore-20261209-ec2b'
const REQUIRED = Object.freeze(['ai-pdm', 'orgmaster', 'platform'])
const SERVICES = Object.freeze({ 'ai-pdm': 'ai-pdm-stg', orgmaster: 'orgmaster-stg', platform: 'jenfu-platform-stg' })
const H40 = /^[a-f0-9]{40}$/u, H64 = /^[a-f0-9]{64}$/u
const POSITIVE = /^[1-9][0-9]*$/u, NONNEGATIVE = /^(?:0|[1-9][0-9]*)$/u
const PREFIX = 'DEV024_STAGING_ORGMASTER_ADMISSION_'
const fail = code => { throw Object.assign(new Error(PREFIX + code), { code: PREFIX + code }) }
const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value)
  && canonicalize(Object.keys(value).sort()) === canonicalize([...keys].sort())
const decimal = (value, positive = false) => typeof value === 'string' && (positive ? POSITIVE : NONNEGATIVE).test(value)
function freeze(value) {
  if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value) }
  return value
}
function bytesFor(base64) {
  if (typeof base64 !== 'string' || base64.length > 1024 * 1024 || !/^[A-Za-z0-9+/]+={0,2}$/u.test(base64)) fail('BYTES_INVALID')
  const bytes = Buffer.from(base64, 'base64')
  if (bytes.length > 512 * 1024 || bytes.toString('base64') !== base64) fail('BYTES_INVALID')
  return bytes
}
function reference(ref) {
  if (!exact(ref, ['uri', 'generation', 'sha256']) || !decimal(ref.generation, true) || !H64.test(ref.sha256 ?? '')
    || !new RegExp(`^gs://${BUCKET}/[A-Za-z0-9._/-]+\\.json$`, 'u').test(ref.uri ?? '') || ref.uri.includes('..')) fail('EVIDENCE_REF_INVALID')
  return ref
}
export function stagingOrgMasterSupportEvidenceRef(consumer) {
  const ref = reference(consumer.originEvidenceRef)
  return `${ref.uri}#generation=${ref.generation}&sha256=${ref.sha256}`
}
export function assertStagingOrgMasterOwnerIdentity(claims, now = Date.now()) {
  if (claims?.iss !== 'https://accounts.google.com' || claims.aud !== STAGING_ORGMASTER_ADMISSION_AUDIENCE
    || claims.email !== OWNER_EMAIL || claims.email_verified !== true || claims.sub !== OWNER_SUBJECT
    || !Number.isSafeInteger(claims.iat) || !Number.isSafeInteger(claims.exp)
    || claims.exp * 1000 <= now || claims.iat * 1000 > now + 30_000 || now - claims.iat * 1000 > 300_000) fail('OWNER_IDENTITY_INVALID')
  return Object.freeze({ serviceAccountEmail: claims.email, providerSubject: claims.sub, sessionUser: TARGET.sessionUser })
}

/** The coordinator provider-verifies immutable objects and injects their bytes.
 * This parser uses the existing native conformance validator. It neither creates
 * conformance records nor treats a ref string as proof that HTTP revocation ran.
 * Package keys: schemaVersion/action/operationId/sourceRevision/target/expected/
 * consumers/deadlineAt/manifestSha256. Each consumer adds expectedSupportRevision
 * to the Platform staging package's source/artifact/originEvidenceRef/evidenceBase64/
 * providerReadback fields. All three consumers are mandatory for attest/enable.
 */
export function parseStagingOrgMasterAdmissionOperation(base64, inputSha256, { sourceRevision, now = Date.now() } = {}) {
  const bytes = bytesFor(base64)
  if (!H64.test(inputSha256 ?? '') || sha256(bytes) !== inputSha256) fail('OPERATION_HASH_INVALID')
  let operation
  try { operation = JSON.parse(bytes.toString('utf8')) } catch { fail('OPERATION_INVALID') }
  if (!exact(operation, ['schemaVersion', 'action', 'operationId', 'sourceRevision', 'target', 'expected', 'consumers', 'deadlineAt', 'manifestSha256'])
    || operation.schemaVersion !== 'orgmaster.dev024-staging-admission-operation.v1' || !['plan', 'attest', 'enable'].includes(operation.action)
    || !/^[A-Z0-9][A-Z0-9-]{7,127}$/u.test(operation.operationId ?? '') || !H40.test(sourceRevision ?? '')
    || operation.sourceRevision !== sourceRevision || canonicalize(operation.target) !== canonicalize(TARGET)
    || !Number.isFinite(Date.parse(operation.deadlineAt)) || Date.parse(operation.deadlineAt) <= now) fail('OPERATION_INVALID')
  const { manifestSha256, ...core } = operation
  if (!H64.test(manifestSha256 ?? '') || sha256(canonicalize(core)) !== manifestSha256) fail('MANIFEST_INVALID')
  if (operation.action === 'plan' ? operation.expected !== null :
    !exact(operation.expected, ['enabled', 'admissionRevision']) || operation.expected.enabled !== false
      || !decimal(operation.expected.admissionRevision, true)) fail('EXPECTED_INVALID')
  if (!Array.isArray(operation.consumers)) fail('CONSUMER_SET_INVALID')
  const emptyPlan = operation.action === 'plan' && operation.consumers.length === 0
  if (!emptyPlan && canonicalize(operation.consumers.map(row => row?.applicationId)) !== canonicalize(REQUIRED)) fail('CONSUMER_SET_INVALID')
  for (const consumer of operation.consumers) {
    if (!exact(consumer, ['applicationId', 'expectedSupportRevision', 'sourceRevision', 'artifactDigest', 'originEvidenceRef', 'evidenceBase64', 'providerReadback'])
      || !decimal(consumer.expectedSupportRevision, true) || !H40.test(consumer.sourceRevision ?? '')
      || !/^sha256:[a-f0-9]{64}$/u.test(consumer.artifactDigest ?? '')) fail('CONSUMER_INVALID')
    reference(consumer.originEvidenceRef)
    const receipt = assertDev014ConsumerEvidenceBytes({ ...consumer, evidenceSha256: consumer.originEvidenceRef.sha256 }, bytesFor(consumer.evidenceBase64))
    if (!new RegExp(`^gs://${BUCKET}/[A-Za-z0-9._/-]+\\.json#sha256=[a-f0-9]{64}$`, 'u').test(receipt.failSeekingEvidenceRef)
      || receipt.failSeekingEvidenceRef.includes('..') || Date.parse(receipt.verifiedAt) > now + 30_000) fail('FAIL_SEEKING_REF_INVALID')
    const readback = consumer.providerReadback
    if (!exact(readback, ['projectId', 'region', 'serviceName', 'revisionName', 'origin', 'sourceRevision', 'artifactDigest', 'observedAt', 'reference'])
      || readback.projectId !== TARGET.projectId || readback.region !== TARGET.region || readback.serviceName !== SERVICES[consumer.applicationId]
      || typeof readback.revisionName !== 'string' || !readback.revisionName.startsWith(readback.serviceName + '-')
      || readback.origin !== `https://${readback.serviceName}-1055054506544.asia-east1.run.app`
      || readback.sourceRevision !== consumer.sourceRevision || readback.artifactDigest !== consumer.artifactDigest
      || !Number.isFinite(Date.parse(readback.observedAt)) || Date.parse(readback.observedAt) > now + 30_000
      || now - Date.parse(readback.observedAt) > 300_000) fail('CURRENT_ARTIFACT_REQUIRED')
    reference(readback.reference)
  }
  return freeze({ operation, inputSha256, inputBase64: base64 })
}

export function stagingOrgMasterAdmissionDatabaseOptions(env) {
  if (env.GOOGLE_CLOUD_PROJECT !== TARGET.projectId || env.GOOGLE_CLOUD_REGION !== TARGET.region
    || env.CLOUD_SQL_INSTANCE !== TARGET.instance || env.CLOUD_SQL_INSTANCE_CONNECTION_NAME !== CONNECTION
    || !H40.test(env.DEV024_STAGING_SOURCE_REVISION ?? '')) fail('ENVIRONMENT_INVALID')
  const match = /^postgresql:\/\/([^:/?#]+)@127\.0\.0\.1:5432\/jenfu_stg\?sslmode=disable$/u.exec(env.DATABASE_URL ?? '')
  let username
  try { username = match && decodeURIComponent(match[1]) } catch { /* reject malformed encoding */ }
  if (username !== TARGET.sessionUser) fail('CONNECTION_INVALID')
  return { host: '127.0.0.1', port: 5432, database: TARGET.database, user: TARGET.sessionUser,
    // Prevent node-postgres falling back to process.env.PGPASSWORD.
    password: async () => '', ssl: false, application_name: 'dev024-staging-orgmaster-admission-owner',
    connectionTimeoutMillis: 10_000, statement_timeout: 30_000, query_timeout: 35_000 }
}
function authority(row) {
  if (!row || typeof row.admission_enabled !== 'boolean' || !decimal(String(row.revision), true)) fail('AUTHORITY_INVALID')
  return { enabled: row.admission_enabled, admissionRevision: String(row.revision), updatedBy: row.updated_by, reasonCode: row.reason_code }
}
function support(row) {
  if (!row || typeof row.application_id !== 'string' || !['active', 'inactive'].includes(row.status)
    || !['pending', 'verified'].includes(row.support_state) || !decimal(String(row.support_revision), true)) fail('SUPPORT_STATE_INVALID')
  return { applicationId: row.application_id, status: row.status, supportState: row.support_state,
    supportRevision: String(row.support_revision), supportEvidenceRef: row.support_evidence_ref, supportVerifiedBy: row.support_verified_by }
}

export function createStagingOrgMasterAdmissionOwner({ database, ownerClaims, sourceRevision, now = () => Date.now() }) {
  const identity = () => assertStagingOrgMasterOwnerIdentity(ownerClaims, now())
  async function target() {
    const row = (await database.query(`SELECT current_database() AS database, SESSION_USER::text AS "sessionUser",
      current_setting('server_version_num')::integer AS "postgresVersionNum",
      shobj_description((SELECT oid FROM pg_database WHERE datname=current_database()),'pg_database') AS marker,
      pg_has_role(SESSION_USER,'jenfu_orgmaster_migrator','MEMBER') AS migrator,
      pg_has_role(SESSION_USER,'jenfu_orgmaster_runtime','MEMBER') AS runtime`)).rows?.[0]
    if (!row || row.database !== TARGET.database || row.sessionUser !== TARGET.sessionUser
      || Number(row.postgresVersionNum) !== TARGET.postgresVersionNum || row.marker !== TARGET.marker
      || row.migrator !== true || row.runtime !== false) fail('DATABASE_TARGET_INVALID')
  }
  async function state(lock = false) {
    const authorities = (await database.query(`SELECT admission_enabled,revision::text,updated_by,reason_code
      FROM orgmaster_core.managed_identity_admission_authority WHERE singleton=true${lock ? ' FOR UPDATE' : ''}`)).rows
    if (authorities.length !== 1) fail('AUTHORITY_INVALID')
    const applications = (await database.query(`SELECT application_id,status,support_state,support_revision::text,support_evidence_ref,support_verified_by
      FROM orgmaster_core.managed_identity_invalidation_applications ORDER BY application_id${lock ? ' FOR UPDATE' : ''}`)).rows.map(support)
    const requiredConsumerIds = [...new Set(['orgmaster', 'platform', ...applications.filter(row => row.status === 'active').map(row => row.applicationId)])].sort()
    return { authority: authority(authorities[0]), applications, requiredConsumerIds }
  }
  async function preflight() {
    const rows = (await database.query('SELECT * FROM orgmaster_core.read_managed_identity_activation_preflight_v1()')).rows
    const row = rows?.[0]
    if (rows.length !== 1 || !['active_application_count', 'verified_application_count', 'eligible_identity_count', 'pending_invalidation_count']
      .every(key => NONNEGATIVE.test(String(row?.[key])))) fail('PREFLIGHT_INVALID')
    return { activeApplicationCount: String(row.active_application_count), verifiedApplicationCount: String(row.verified_application_count),
      eligibleIdentityCount: String(row.eligible_identity_count), pendingInvalidationCount: String(row.pending_invalidation_count) }
  }
  async function readiness() {
    const rows = (await database.query('SELECT * FROM orgmaster_contract.read_managed_login_readiness_v1()')).rows
    const row = rows?.[0]
    if (rows.length !== 1 || row.contract_version !== 'orgmaster.managed-login-readiness.v1'
      || typeof row.admission_enabled !== 'boolean' || !decimal(String(row.admission_revision), true)
      || !Array.isArray(row.required_consumer_ids) || !Array.isArray(row.unverified_consumer_ids)
      || !NONNEGATIVE.test(String(row.pending_invalidation_count))) fail('READINESS_INVALID')
    return { contractVersion: row.contract_version, admissionEnabled: row.admission_enabled, admissionRevision: String(row.admission_revision),
      requiredConsumerIds: [...row.required_consumer_ids].sort(), unverifiedConsumerIds: [...row.unverified_consumer_ids].sort(),
      pendingInvalidationCount: String(row.pending_invalidation_count) }
  }
  async function publicationControls() {
    const row = (await database.query(`SELECT orgmaster_core.pdm_session_publication_enabled_v1() AS pdm,
      orgmaster_core.fms_session_publication_enabled_v1() AS fms`)).rows?.[0]
    if (!row || typeof row.pdm !== 'boolean' || typeof row.fms !== 'boolean') fail('PUBLICATION_CONTROL_INVALID')
    return row
  }
  function exactActive(current) {
    if (canonicalize(current.requiredConsumerIds) !== canonicalize(REQUIRED)
      || canonicalize(current.applications.filter(row => row.status === 'active').map(row => row.applicationId)) !== canonicalize(REQUIRED)) fail('ACTIVE_CONSUMER_SET_MISMATCH')
  }
  function expected(current, operation) {
    if (current.authority.enabled !== operation.expected.enabled || current.authority.admissionRevision !== operation.expected.admissionRevision) fail('ADMISSION_PRECONDITION_MISMATCH')
  }
  const supportsFor = (current, operation) => operation.consumers.map(consumer => ({ consumer,
    observed: current.applications.find(row => row.applicationId === consumer.applicationId) }))
  function verified(observed, consumer) {
    return observed?.status === 'active' && observed.supportState === 'verified'
      && observed.supportEvidenceRef === stagingOrgMasterSupportEvidenceRef(consumer)
      && observed.supportVerifiedBy === TARGET.sessionUser
  }
  async function transaction(readOnly, work) {
    await database.query(readOnly ? 'BEGIN READ ONLY' : 'BEGIN ISOLATION LEVEL SERIALIZABLE')
    try {
      await database.query('SET LOCAL ROLE jenfu_orgmaster_migrator')
      await target()
      const result = await work()
      await database.query(readOnly ? 'ROLLBACK' : 'COMMIT')
      return result
    } catch (error) { await database.query('ROLLBACK').catch(() => {}); throw error }
  }
  async function execute(sealed) {
    const owner = identity()
    const { operation, inputSha256 } = parseStagingOrgMasterAdmissionOperation(sealed?.inputBase64, sealed?.inputSha256, { sourceRevision, now: now() })
    return transaction(operation.action === 'plan', async () => {
      const before = await state(operation.action !== 'plan')
      const freshPreflight = await preflight(), freshReadiness = await readiness(), controls = await publicationControls()
      const result = extra => ({ schemaVersion: 'orgmaster.dev024-staging-admission-receipt.v1', action: operation.action,
        operationId: operation.operationId, operationSha256: inputSha256, sourceRevision, target: TARGET, owner,
        before, preflight: freshPreflight, readiness: freshReadiness, publicationControls: controls,
        humanLoginProven: false, verificationScope: 'OWNER_ADMISSION_CAS_ONLY', ...extra })
      if (operation.action === 'plan') return result({ status: 'PLANNED', businessWrites: 0 })
      exactActive(before)
      if (operation.action === 'attest') {
        expected(before, operation)
        // Validate every prior revision before the first native CAS. Exact prior
        // success may be read back on retry, but stale/different proof is denied.
        const pairs = supportsFor(before, operation)
        for (const { observed, consumer } of pairs) {
          if (observed.supportRevision !== consumer.expectedSupportRevision
            && !(verified(observed, consumer) && BigInt(observed.supportRevision) === BigInt(consumer.expectedSupportRevision) + 1n)) fail('SUPPORT_REVISION_MISMATCH')
        }
        const supports = []
        for (const { observed, consumer } of pairs) {
          if (verified(observed, consumer)) { supports.push({ ...observed, disposition: 'REPLAY' }); continue }
          // Native 012 function and its ACL are unchanged. Actor is the actual
          // verified workload SESSION_USER, never an injected operator label.
          const rows = (await database.query(`SELECT application_id,support_revision::text,support_state
            FROM orgmaster_core.attest_managed_identity_invalidation_support_v1($1,$2::bigint,$3,$4)`,
          [consumer.applicationId, consumer.expectedSupportRevision, stagingOrgMasterSupportEvidenceRef(consumer), TARGET.sessionUser])).rows
          if (rows.length !== 1 || rows[0].application_id !== consumer.applicationId || rows[0].support_state !== 'verified'
            || String(rows[0].support_revision) !== (BigInt(consumer.expectedSupportRevision) + 1n).toString()) fail('SUPPORT_ATTESTATION_FAILED')
          supports.push({ applicationId: consumer.applicationId, supportRevision: String(rows[0].support_revision), supportState: rows[0].support_state, disposition: 'APPLIED' })
        }
        const after = await state(true)
        const afterPreflight = await preflight(), afterReadiness = await readiness()
        exactActive(after)
        if (canonicalize(after.authority) !== canonicalize(before.authority)
          || supportsFor(after, operation).some(({ observed, consumer }) => !verified(observed, consumer))
          || canonicalize(afterReadiness.requiredConsumerIds) !== canonicalize(REQUIRED) || afterReadiness.unverifiedConsumerIds.length !== 0
          || afterReadiness.admissionEnabled !== after.authority.enabled
          || afterReadiness.admissionRevision !== after.authority.admissionRevision) fail('SUPPORT_READBACK_MISMATCH')
        return result({ status: 'ATTESTED', disposition: supports.every(row => row.disposition === 'REPLAY') ? 'REPLAY' : 'APPLIED',
          supports, after, afterPreflight, afterReadiness })
      }
      // No attestation is performed by enable: all three current support rows
      // must already exactly match the source/artifact-bound sealed evidence.
      if (supportsFor(before, operation).some(({ observed, consumer }) => !verified(observed, consumer)
        || observed.supportRevision !== consumer.expectedSupportRevision)) fail('SUPPORT_NOT_VERIFIED')
      if (freshPreflight.activeApplicationCount !== '3' || BigInt(freshPreflight.verifiedApplicationCount) < 3n
        || freshPreflight.pendingInvalidationCount !== '0' || canonicalize(freshReadiness.requiredConsumerIds) !== canonicalize(REQUIRED)
        || freshReadiness.unverifiedConsumerIds.length !== 0 || freshReadiness.pendingInvalidationCount !== '0'
        || freshReadiness.admissionEnabled !== before.authority.enabled
        || freshReadiness.admissionRevision !== before.authority.admissionRevision) fail('PREFLIGHT_NOT_READY')
      // 057/061 publication guards remain authoritative; this narrowly scoped
      // admission tool never writes coordinated GUCs or changes those flags.
      if (controls.pdm || controls.fms) fail('PUBLICATION_COORDINATION_REQUIRED')
      const reason = `dev024-staging-enable:${operation.operationId}`
      if (before.authority.enabled && before.authority.updatedBy === TARGET.sessionUser && before.authority.reasonCode === reason
        && BigInt(before.authority.admissionRevision) >= BigInt(operation.expected.admissionRevision)) {
        return result({ status: 'ENABLED', disposition: 'REPLAY', after: before, affectedIdentityCount: 0, outboxCount: 0 })
      }
      expected(before, operation)
      // Retain native 017 CAS, 045 continuity, 057/061 fences and future hooks.
      const rows = (await database.query(`SELECT revision::text,admission_enabled,affected_identity_count,outbox_count
        FROM orgmaster_core.set_managed_identity_admission_v1($1::bigint,$2,$3,$4)`,
      [operation.expected.admissionRevision, true, TARGET.sessionUser, reason])).rows
      if (rows.length !== 1 || rows[0].admission_enabled !== true || !decimal(String(rows[0].revision), true)
        // Native sequence may initially return 1, equal to the authority's
        // default revision 1. Preserve that native result; do not invent +1.
        || BigInt(rows[0].revision) < BigInt(operation.expected.admissionRevision)
        || !NONNEGATIVE.test(String(rows[0].affected_identity_count)) || String(rows[0].outbox_count) !== '0') fail('ENABLE_FAILED')
      const after = await state(true), afterPreflight = await preflight(), afterReadiness = await readiness()
      if (!after.authority.enabled || after.authority.admissionRevision !== String(rows[0].revision)
        || after.authority.updatedBy !== TARGET.sessionUser || after.authority.reasonCode !== reason
        || afterPreflight.pendingInvalidationCount !== '0' || !afterReadiness.admissionEnabled
        || afterReadiness.admissionRevision !== after.authority.admissionRevision
        || afterReadiness.unverifiedConsumerIds.length !== 0 || afterReadiness.pendingInvalidationCount !== '0'
        || supportsFor(after, operation).some(({ observed, consumer }) => !verified(observed, consumer)
          || observed.supportRevision !== consumer.expectedSupportRevision)) fail('ENABLE_READBACK_MISMATCH')
      exactActive(after)
      return result({ status: 'ENABLED', disposition: 'APPLIED', after, afterPreflight, afterReadiness,
        affectedIdentityCount: Number(rows[0].affected_identity_count), outboxCount: Number(rows[0].outbox_count) })
    })
  }
  return { execute }
}

async function verifiedMetadataIdentity(fetchImpl) {
  const response = await fetchImpl(`http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience=${encodeURIComponent(STAGING_ORGMASTER_ADMISSION_AUDIENCE)}&format=full`, {
    headers: { 'Metadata-Flavor': 'Google' }, signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) fail('METADATA_UNAVAILABLE')
  const ticket = await new OAuth2Client().verifyIdToken({ idToken: await response.text(), audience: STAGING_ORGMASTER_ADMISSION_AUDIENCE })
  return ticket.getPayload()
}
export async function runMain({ argv = process.argv.slice(2), environment = process.env, Client = pg.Client,
  fetchImpl = fetch, verifyMetadataIdentity = verifiedMetadataIdentity, now = () => Date.now() } = {}) {
  const args = {}, allowed = ['--action', '--operation-base64', '--operation-sha256']
  for (let index = 0; index < argv.length; index += 2) {
    if (!allowed.includes(argv[index]) || !argv[index + 1] || args[argv[index]]) fail('ARGUMENT_INVALID')
    args[argv[index]] = argv[index + 1]
  }
  if (Object.keys(args).length !== 3 || !['plan', 'attest', 'enable'].includes(args['--action'])) fail('ARGUMENT_INVALID')
  const options = stagingOrgMasterAdmissionDatabaseOptions(environment), sourceRevision = environment.DEV024_STAGING_SOURCE_REVISION
  const sealed = parseStagingOrgMasterAdmissionOperation(args['--operation-base64'], args['--operation-sha256'], { sourceRevision, now: now() })
  if (sealed.operation.action !== args['--action']) fail('ACTION_MISMATCH')
  const ownerClaims = await verifyMetadataIdentity(fetchImpl)
  assertStagingOrgMasterOwnerIdentity(ownerClaims, now())
  const database = new Client(options)
  try {
    await database.connect()
    const owner = createStagingOrgMasterAdmissionOwner({ database, ownerClaims, sourceRevision, now })
    return { ...await owner.execute(sealed), completedAt: new Date(now()).toISOString() }
  } finally { await database.end().catch(() => {}) }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runMain().then(value => process.stdout.write(`${JSON.stringify(value)}\n`)).catch(error => {
    const code = typeof error?.code === 'string' && /^[A-Z0-9_]+$/u.test(error.code) ? error.code :
      typeof error?.message === 'string' && /^[A-Z0-9_]+$/u.test(error.message) ? error.message : PREFIX + 'FAILED'
    process.stderr.write(`${code}\n`)
    process.exitCode = 1
  })
}
