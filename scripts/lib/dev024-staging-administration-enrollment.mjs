import { createHash, randomUUID } from 'node:crypto'

export const DEV024_STAGING_ENROLLMENT_TARGET = Object.freeze({
  projectId: 'jenfu-platform-nonprod',
  database: 'jenfu_stg',
  postgresVersionNum: 170010,
  marker: 'JENFU_ENVIRONMENT=staging;DEV=DEV-010;SLICE=N1C',
  sessionUser: 'dev010-stg-orgmaster-migrator@jenfu-platform-nonprod.iam',
  sourceBucket: 'jenfu-platform-nonprod-erp-restore-20261209-ec2b',
  sourcePrefix: 'source/staging-administration-enrollment/',
  providerReadback: Object.freeze({
    schemaVersion: 'orgmaster.dev024-staging-provider-readback.v1',
    sourceType: 'verified-cloud-run-runtime-job',
    operation: 'DEV024_STAGING_BOOTSTRAP_PROVIDER_READBACK_V1',
    jobName: 'erp-bootstrap-facts-1210-ec2b',
    executionNamePrefix: 'erp-bootstrap-facts-1210-ec2b-',
    namespace: '1055054506544',
    runtimeServiceAccount: 'dev010-stg-orgmaster-runtime@jenfu-platform-nonprod.iam.gserviceaccount.com',
    directoryServiceAccount: 'dev069-orgmaster-directory@jenfu-platform-nonprod.iam.gserviceaccount.com',
    metadataCodeRefPath: 'output/erp-hcm-pilot/20261210/bootstrap-provider-readonly.mjs',
    metadataCodeRefSha256: '698b17712fd2e07aa45182775ac69e9b4b92646d379a81c591af1c33e3d46dfc',
    metadataCodeRefNormalization: 'utf8-lf',
    maxAgeMs: 300_000,
    maxFutureSkewMs: 30_000,
  }),
  identityIssuer: 'https://securetoken.google.com/jenfu-platform-nonprod',
  firebaseUid: '3KzBnuTeg0YMncpKMNZOeI5QJTw2',
  googleUserId: '104834514587057685806',
  email: 'jedchang0308@jenfu.com.tw',
  directoryCustomerId: 'C015t4buc',
  employeeId: '01a25e0a-061b-7a5f-abe0-56a5b4be3576',
  ownerPrincipalId: 'principal-workload:orgmaster-administration-initialize',
  ownerProviderSubject: '106752914849273100296',
  maxIntentTtlMs: 15 * 60_000,
  planIntentTtlMs: 10 * 60_000,
})

const H40 = /^[a-f0-9]{40}$/u
const H64 = /^[a-f0-9]{64}$/u
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/iu
const MAX_OPERATION_BYTES = 64 * 1024
const MAX_PROVIDER_READBACK_BYTES = 24 * 1024
const OPERATION_SCHEMA = 'orgmaster.dev024-staging-administration-enrollment-operation.v1'

function fail(code) { throw new Error(code) }
function exact(value, keys) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).sort().join(',') === [...keys].sort().join(',')
}

export function parseStagingAdministrationEnrollmentRef(value) {
  const match = /^(gs:\/\/([^/]+)\/(.+))#sha256=([a-f0-9]{64})$/u.exec(value ?? '')
  const target = DEV024_STAGING_ENROLLMENT_TARGET
  if (!match || match[2] !== target.sourceBucket || !match[3].startsWith(target.sourcePrefix) || match[3].includes('..')) {
    fail('DEV024_STAGING_ENROLLMENT_SOURCE_REF_INVALID')
  }
  return Object.freeze({ uri: match[1], object: match[3], sha256: match[4] })
}

export function parseStagingAdministrationEnrollmentOperation(operationBase64, expectedSha256, now = Date.now()) {
  if (typeof operationBase64 !== 'string' || operationBase64.length < 4 || operationBase64.length > Math.ceil(MAX_OPERATION_BYTES * 4 / 3) + 4 ||
      !/^[A-Za-z0-9+/]+={0,2}$/u.test(operationBase64) || !H64.test(expectedSha256 ?? '')) fail('DEV024_STAGING_ENROLLMENT_OPERATION_INVALID')
  const bytes = Buffer.from(operationBase64, 'base64')
  if (bytes.length === 0 || bytes.length > MAX_OPERATION_BYTES || bytes.toString('base64') !== operationBase64 ||
      createHash('sha256').update(bytes).digest('hex') !== expectedSha256) fail('DEV024_STAGING_ENROLLMENT_OPERATION_HASH_INVALID')
  let operation
  try { operation = JSON.parse(bytes.toString('utf8')) } catch { fail('DEV024_STAGING_ENROLLMENT_OPERATION_INVALID') }
  if (!exact(operation, ['schemaVersion', 'action', 'sourceRevision', 'sourceRef', 'commandId', 'reason', 'intent']) ||
      operation.schemaVersion !== OPERATION_SCHEMA || !['plan', 'admit', 'status', 'revoke'].includes(operation.action) ||
      !H40.test(operation.sourceRevision ?? '') || !exact(operation.sourceRef, ['uri', 'sha256']) ||
      !H64.test(operation.sourceRef.sha256 ?? '') ||
      parseStagingAdministrationEnrollmentRef(`${operation.sourceRef.uri}#sha256=${operation.sourceRef.sha256}`).sha256 !== operation.sourceRef.sha256) {
    fail('DEV024_STAGING_ENROLLMENT_OPERATION_INVALID')
  }
  if (!UUID.test(operation.commandId ?? '') ||
      (operation.action === 'plan' && (operation.intent !== null || typeof operation.reason !== 'string')) ||
      (operation.action === 'admit' && (operation.reason !== null || !operation.intent || operation.intent.commandId !== operation.commandId)) ||
      (['status', 'revoke'].includes(operation.action) && (operation.reason !== null || operation.intent !== null))) {
    fail('DEV024_STAGING_ENROLLMENT_OPERATION_INVALID')
  }
  if (operation.action === 'admit') assertPreparedStagingEnrollmentIntent(operation.intent, { now, sourceRevision: operation.sourceRevision })
  return Object.freeze({ operation, inputSha256: expectedSha256, sourceRef: operation.sourceRef })
}

export function parseStagingAdministrationProviderReadback(readbackBase64, expectedSha256, now = Date.now()) {
  if (typeof readbackBase64 !== 'string' || readbackBase64.length < 4 ||
      readbackBase64.length > Math.ceil(MAX_PROVIDER_READBACK_BYTES * 4 / 3) + 4 ||
      !/^[A-Za-z0-9+/]+={0,2}$/u.test(readbackBase64) || !H64.test(expectedSha256 ?? '')) {
    fail('DEV024_STAGING_ENROLLMENT_PROVIDER_READBACK_INVALID')
  }
  const bytes = Buffer.from(readbackBase64, 'base64')
  if (bytes.length === 0 || bytes.length > MAX_PROVIDER_READBACK_BYTES || bytes.toString('base64') !== readbackBase64 ||
      createHash('sha256').update(bytes).digest('hex') !== expectedSha256) {
    fail('DEV024_STAGING_ENROLLMENT_PROVIDER_READBACK_HASH_INVALID')
  }
  let readback
  try { readback = JSON.parse(bytes.toString('utf8')) } catch { fail('DEV024_STAGING_ENROLLMENT_PROVIDER_READBACK_INVALID') }
  assertStagingAdministrationProviderReadback(readback, { now })
  return Object.freeze({ readback, inputSha256: expectedSha256 })
}

export function assertStagingAdministrationProviderReadback(readback, { now = Date.now() } = {}) {
  const target = DEV024_STAGING_ENROLLMENT_TARGET
  const provenance = target.providerReadback
  const keys = ['schemaVersion', 'sourceType', 'operation', 'status', 'jobName', 'executionName', 'namespace',
    'runtimeServiceAccount', 'directoryServiceAccount', 'metadataCodeRef', 'succeededCount', 'failedCount',
    'observedAt', 'workspaceWrites', 'secretReads', 'humanLoginProven', 'exactDirectoryMatch', 'identity', 'directoryObservation']
  const identityKeys = ['issuer', 'subject', 'signInProvider', 'email', 'emailVerified', 'googleUserId', 'disabled']
  const directoryKeys = ['ok', 'observedAt', 'user']
  const directoryUserKeys = ['customerId', 'userId', 'primaryEmail', 'directoryState', 'sourceEtag']
  const metadataCodeKeys = ['path', 'sha256', 'normalization']
  const observedAt = typeof readback?.observedAt === 'string' ? Date.parse(readback.observedAt) : NaN
  if (!exact(readback, keys) || readback.schemaVersion !== provenance.schemaVersion ||
      readback.sourceType !== provenance.sourceType || readback.operation !== provenance.operation || readback.status !== 'PASS' ||
      readback.jobName !== provenance.jobName ||
      !new RegExp(`^${provenance.executionNamePrefix}[a-z0-9]+$`, 'u').test(readback.executionName ?? '') ||
      readback.namespace !== provenance.namespace || readback.runtimeServiceAccount !== provenance.runtimeServiceAccount ||
      readback.directoryServiceAccount !== provenance.directoryServiceAccount || !exact(readback.metadataCodeRef, metadataCodeKeys) ||
      readback.metadataCodeRef.path !== provenance.metadataCodeRefPath || readback.metadataCodeRef.sha256 !== provenance.metadataCodeRefSha256 ||
      readback.metadataCodeRef.normalization !== provenance.metadataCodeRefNormalization ||
      readback.succeededCount !== 1 || readback.failedCount !== 0 ||
      !Number.isFinite(observedAt) || new Date(observedAt).toISOString() !== readback.observedAt ||
      observedAt > now + provenance.maxFutureSkewMs || now - observedAt > provenance.maxAgeMs ||
      readback.workspaceWrites !== 0 || readback.secretReads !== 0 || readback.humanLoginProven !== false ||
      readback.exactDirectoryMatch !== true || !exact(readback.identity, identityKeys) ||
      readback.identity.issuer !== target.identityIssuer || readback.identity.subject !== target.firebaseUid ||
      readback.identity.signInProvider !== 'google.com' || readback.identity.email !== target.email ||
      readback.identity.emailVerified !== true || readback.identity.googleUserId !== target.googleUserId ||
      readback.identity.disabled !== false || !exact(readback.directoryObservation, directoryKeys) ||
      readback.directoryObservation.ok !== true || readback.directoryObservation.observedAt !== readback.observedAt ||
      !exact(readback.directoryObservation.user, directoryUserKeys) ||
      readback.directoryObservation.user.customerId !== target.directoryCustomerId ||
      readback.directoryObservation.user.userId !== target.googleUserId ||
      readback.directoryObservation.user.primaryEmail !== target.email ||
      readback.directoryObservation.user.directoryState !== 'present' ||
      (readback.directoryObservation.user.sourceEtag !== null && typeof readback.directoryObservation.user.sourceEtag !== 'string')) {
    fail('DEV024_STAGING_ENROLLMENT_PROVIDER_READBACK_INVALID')
  }
  return readback
}

export function createStagingAdministrationProviderPorts(readback) {
  const target = DEV024_STAGING_ENROLLMENT_TARGET
  const identity = readback.identity
  const directoryUser = readback.directoryObservation.user
  return Object.freeze({
    identityProvider: Object.freeze({ async readAccountMetadata(subject) {
      if (subject !== target.firebaseUid) fail('DEV024_STAGING_ENROLLMENT_PROVIDER_IDENTITY_NOT_FOUND')
      return { ...identity }
    } }),
    directory: Object.freeze({ mode: 'receipt-backed-readonly', writeOperations: 0,
      async readByDirectoryKey(customerId, userId) {
        if (customerId !== target.directoryCustomerId || userId !== target.googleUserId) {
          return { ok: false, kind: 'not_found', code: 'DEV024_PROVIDER_RECEIPT_KEY_NOT_FOUND', observedAt: readback.observedAt }
        }
        return { ok: true, observedAt: readback.observedAt, user: { ...directoryUser } }
      } }),
  })
}

export function assertStagingAdministrationEnrollmentAction(operation, requestedAction) {
  if (!['plan', 'admit', 'status', 'revoke'].includes(requestedAction) || operation?.action !== requestedAction) {
    fail('DEV024_STAGING_ENROLLMENT_ACTION_MISMATCH')
  }
  return operation
}

export function canonicalEnrollmentOperation(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalEnrollmentOperation).join(',')}]`
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalEnrollmentOperation(value[key])}`).join(',')}}`
}

export function assertStagingEnrollmentProviderFacts(identity, directory, providerSubject) {
  const target = DEV024_STAGING_ENROLLMENT_TARGET
  if (!identity || identity.issuer !== target.identityIssuer || identity.subject !== target.firebaseUid ||
      identity.signInProvider !== 'google.com' || identity.email?.trim().toLowerCase() !== target.email ||
      identity.emailVerified !== true || identity.disabled !== false || identity.googleUserId !== target.googleUserId ||
      directory?.mode !== 'receipt-backed-readonly' || directory?.writeOperations !== 0 ||
      directory?.user?.directoryState !== 'present' || directory.user.customerId !== target.directoryCustomerId ||
      directory.user.userId !== target.googleUserId || directory.user.primaryEmail?.trim().toLowerCase() !== target.email ||
      providerSubject !== target.ownerProviderSubject) fail('DEV024_STAGING_ENROLLMENT_PROVIDER_FACTS_INVALID')
  return true
}

export function assertPreparedStagingEnrollmentIntent(intent, { now = Date.now(), sourceRevision } = {}) {
  const target = DEV024_STAGING_ENROLLMENT_TARGET
  const keys = ['contractVersion', 'commandId', 'environmentKey', 'sourceRevision', 'employeeId', 'directoryKey',
    'principalId', 'expiresAt', 'expected', 'reason', 'admittingWorkload']
  const expectedKeys = ['governanceRevision', 'organizationRevision', 'administrationVersion']
  const workloadKeys = ['principalId', 'dbSessionUser', 'providerSubject']
  const expiry = typeof intent?.expiresAt === 'string' ? Date.parse(intent.expiresAt) : NaN
  if (!exact(intent, keys) || intent.contractVersion !== 'orgmaster.administration-enrollment-intent.v1' ||
      !UUID.test(intent.commandId) || intent.environmentKey !== target.database ||
      !H40.test(intent.sourceRevision ?? '') || sourceRevision && intent.sourceRevision !== sourceRevision ||
      intent.employeeId !== target.employeeId || !exact(intent.directoryKey, ['customerId', 'userId']) ||
      intent.directoryKey.customerId !== target.directoryCustomerId || intent.directoryKey.userId !== target.googleUserId ||
      intent.principalId !== null || !Number.isFinite(expiry) || new Date(expiry).toISOString() !== intent.expiresAt ||
      expiry <= now || expiry - now > target.maxIntentTtlMs || typeof intent.reason !== 'string' ||
      !intent.reason.trim() || intent.reason.length > 240 || intent.reason.trim().normalize('NFC') !== intent.reason ||
      !exact(intent.expected, expectedKeys) || !H64.test(intent.expected.governanceRevision ?? '') ||
      !H64.test(intent.expected.organizationRevision ?? '') || intent.expected.administrationVersion !== 0 ||
      !exact(intent.admittingWorkload, workloadKeys) || intent.admittingWorkload.principalId !== target.ownerPrincipalId ||
      intent.admittingWorkload.dbSessionUser !== target.sessionUser || intent.admittingWorkload.providerSubject !== target.ownerProviderSubject) {
    fail('DEV024_STAGING_ENROLLMENT_INTENT_INVALID')
  }
  return intent
}

export function createStagingAdministrationEnrollmentOwner({ database, providerReadback, providerSubject,
  sourceRevision, now = () => Date.now() }) {
  const target = DEV024_STAGING_ENROLLMENT_TARGET
  if (!H40.test(sourceRevision ?? '')) fail('DEV024_STAGING_ENROLLMENT_SOURCE_REVISION_INVALID')

  async function assertTarget() {
    const row = (await database.query(`SELECT current_database() AS database, SESSION_USER::text AS "sessionUser",
      current_setting('server_version_num')::integer AS "postgresVersionNum",
      shobj_description((SELECT oid FROM pg_catalog.pg_database WHERE datname=current_database()), 'pg_database') AS marker,
      pg_has_role(SESSION_USER,'jenfu_orgmaster_migrator','MEMBER') AS migrator,
      pg_has_role(SESSION_USER,'jenfu_orgmaster_runtime','MEMBER') AS runtime`)).rows?.[0]
    if (!row || row.database !== target.database || row.sessionUser !== target.sessionUser ||
        Number(row.postgresVersionNum) !== target.postgresVersionNum || row.marker !== target.marker ||
        row.migrator !== true || row.runtime !== false) fail('DEV024_STAGING_ENROLLMENT_TARGET_INVALID')
    return row
  }

  async function assertMetadata() {
    const verifiedReadback = assertStagingAdministrationProviderReadback(providerReadback, { now: now() })
    const { directory, identityProvider } = createStagingAdministrationProviderPorts(verifiedReadback)
    const identity = await identityProvider.readAccountMetadata(target.firebaseUid)
    const observed = await directory.readByDirectoryKey(target.directoryCustomerId, target.googleUserId)
    if (!observed?.ok) fail('DEV024_STAGING_ENROLLMENT_DIRECTORY_UNAVAILABLE')
    const user = observed.user
    if (user.directoryState !== 'present' || user.customerId !== target.directoryCustomerId ||
        user.userId !== target.googleUserId || user.primaryEmail?.trim().toLowerCase() !== target.email) {
      fail('DEV024_STAGING_ENROLLMENT_DIRECTORY_INVALID')
    }
    assertStagingEnrollmentProviderFacts(identity, { ...directory, user }, providerSubject)
    return { identity, user }
  }

  async function readReceipt(commandId) {
    await assertTarget()
    if (!UUID.test(commandId ?? '')) fail('DEV024_STAGING_ENROLLMENT_COMMAND_INVALID')
    return (await database.query('SELECT orgmaster_core.read_administration_enrollment_intent_owner_v1($1::uuid) AS result', [commandId])).rows?.[0]?.result ?? null
  }

  async function readInitialState() {
    const rows = (await database.query(`SELECT trim(artifact.canonical_sha256) AS "governanceRevision",
        employee.workspace_revision AS "organizationRevision",
        authority.admission_enabled AS "globalAdmissionEnabled"
      FROM orgmaster_core.persistence_authority persistence
      JOIN orgmaster_core.persistence_artifacts artifact ON artifact.batch_id=persistence.active_batch_id
        AND artifact.artifact_key='orgmaster-governance.v3.json' AND artifact.artifact_kind='governance'
      JOIN orgmaster_core.v_current_workspace_employees_v1 employee
        ON employee.employee_id=$1 AND employee.employee_status='active'
      CROSS JOIN orgmaster_core.managed_identity_admission_authority authority
      WHERE persistence.singleton AND authority.singleton`, [target.employeeId])).rows ?? []
    const state = (await database.query('SELECT * FROM orgmaster_contract.read_administration_state_v1()')).rows?.[0]
    if (rows.length !== 1 || !H64.test(rows[0].governanceRevision ?? '') || !H64.test(rows[0].organizationRevision ?? '') ||
        !state || Number(state.administration_version) !== 0 || state.initialized_by_command_id !== null) {
      fail('DEV024_STAGING_ENROLLMENT_PLAN_NOT_READY')
    }
    return { ...rows[0], administrationVersion: 0 }
  }

  async function assertNoRootGrant() {
    const state = (await database.query('SELECT * FROM orgmaster_contract.read_administration_state_v1()')).rows?.[0]
    if (!state || Number(state.administration_version) !== 0 || state.initialized_by_command_id !== null ||
        Number(state.effective_root_count) !== 0) fail('DEV024_STAGING_ENROLLMENT_ALREADY_INITIALIZED')
  }

  async function plan({ commandId = randomUUID(), reason = 'DEV-024 已核准 staging 首位管理者登入前置', ttlMs = target.planIntentTtlMs } = {}) {
    await assertTarget()
    if (!UUID.test(commandId) || !Number.isSafeInteger(ttlMs) || ttlMs < 60_000 || ttlMs > target.maxIntentTtlMs) fail('DEV024_STAGING_ENROLLMENT_COMMAND_INVALID')
    await assertNoRootGrant()
    const prior = await readReceipt(commandId)
    if (prior) fail('DEV024_STAGING_ENROLLMENT_COMMAND_CONFLICT')
    const [metadata, state] = await Promise.all([assertMetadata(), readInitialState()])
    const createdAt = now()
    const intent = assertPreparedStagingEnrollmentIntent({
      contractVersion: 'orgmaster.administration-enrollment-intent.v1',
      commandId, environmentKey: target.database, sourceRevision,
      employeeId: target.employeeId, directoryKey: { customerId: target.directoryCustomerId, userId: target.googleUserId },
      principalId: null, expiresAt: new Date(createdAt + ttlMs).toISOString(),
      expected: { governanceRevision: state.governanceRevision, organizationRevision: state.organizationRevision, administrationVersion: 0 },
      reason, admittingWorkload: { principalId: target.ownerPrincipalId, dbSessionUser: target.sessionUser, providerSubject },
    }, { now: createdAt, sourceRevision })
    return { status: 'PLANNED', intent, identityMetadata: { issuer: metadata.identity.issuer,
      subject: metadata.identity.subject, email: metadata.identity.email, emailVerified: metadata.identity.emailVerified,
      googleUserId: metadata.identity.googleUserId, disabled: metadata.identity.disabled },
      directoryMetadata: { customerId: metadata.user.customerId, userId: metadata.user.userId,
        primaryEmail: metadata.user.primaryEmail, directoryState: metadata.user.directoryState },
      readiness: { globalAdmissionEnabled: state.globalAdmissionEnabled, globalAdmissionWillNotBeChanged: true },
      humanLoginProven: false, rootGrantCreated: false }
  }

  async function admit(intent) {
    await assertTarget()
    assertPreparedStagingEnrollmentIntent(intent, { now: now(), sourceRevision })
    await assertNoRootGrant()
    await assertMetadata()
    const prior = await readReceipt(intent.commandId)
    if (prior) {
      if (prior.revoked || prior.intent?.intentHash == null || prior.intent?.intent?.commandId !== intent.commandId ||
          canonicalEnrollmentOperation(prior.intent.intent) !== canonicalEnrollmentOperation(intent)) fail('DEV024_STAGING_ENROLLMENT_COMMAND_CONFLICT')
      return { status: 'ADMITTED', replayed: true, receipt: prior.intent, revoked: false,
        humanLoginProven: false, rootGrantCreated: false }
    }
    const result = (await database.query('SELECT orgmaster_core.admit_administration_enrollment_intent_v1($1::jsonb) AS result',
      [JSON.stringify(intent)])).rows?.[0]?.result
    if (!result || result.intentHash == null || canonicalEnrollmentOperation(result.intent) !== canonicalEnrollmentOperation(intent)) fail('DEV024_STAGING_ENROLLMENT_RECEIPT_INVALID')
    const readback = await readReceipt(intent.commandId)
    if (!readback || readback.revoked || canonicalEnrollmentOperation(readback.intent?.intent) !== canonicalEnrollmentOperation(intent)) fail('DEV024_STAGING_ENROLLMENT_READBACK_INVALID')
    await assertNoRootGrant()
    return { status: 'ADMITTED', replayed: false, receipt: readback.intent, revoked: false,
      humanLoginProven: false, rootGrantCreated: false }
  }

  async function status(commandId) {
    const receipt = await readReceipt(commandId)
    return { status: receipt ? (receipt.revoked ? 'REVOKED' : receipt.receipt ? 'INITIALIZED' : 'PENDING') : 'NOT_FOUND',
      receipt, humanLoginProven: false, rootGrantCreated: Boolean(receipt?.receipt) }
  }

  async function revoke(commandId) {
    await assertTarget()
    const current = await readReceipt(commandId)
    if (!current || current.revoked) return { status: current?.revoked ? 'REVOKED' : 'NOT_FOUND', receipt: current,
      humanLoginProven: false, rootGrantCreated: Boolean(current?.receipt) }
    if (current.receipt) fail('DEV024_STAGING_ENROLLMENT_ALREADY_INITIALIZED')
    await database.query('SELECT orgmaster_core.revoke_administration_enrollment_intent_v1($1::uuid) AS result', [commandId])
    const readback = await readReceipt(commandId)
    if (!readback?.revoked) fail('DEV024_STAGING_ENROLLMENT_READBACK_INVALID')
    return { status: 'REVOKED', receipt: readback, humanLoginProven: false, rootGrantCreated: false }
  }

  return Object.freeze({ plan, admit, status, revoke, readReceipt })
}
