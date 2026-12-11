import { createHash } from 'node:crypto'

export const STAGING_PDM_CONTROL = Object.freeze({
  projectId: 'jenfu-platform-nonprod', database: 'jenfu_stg', version: 170010,
  marker: 'JENFU_ENVIRONMENT=staging;DEV=DEV-010;SLICE=N1C',
  login: 'dev010-stg-orgmaster-migrator@jenfu-platform-nonprod.iam',
  audience: 'https://run.googleapis.com/dev024-staging-orgmaster-pdm-publication-owner',
  runtimeSource: '872a5e2075442fb2cd2392e2d3461c077612ba18',
  runtimeImage: 'sha256:4d97abd5aee233051c57d39d79aa57dc64216242ee16836e313136e480d77e46',
  originalOperation: '427b9342-9a0f-40e2-a835-738d47f8df87',
  originalCommand: 'e806d2ae-86f3-4a07-914b-8f80ac11573b',
})
const target = STAGING_PDM_CONTROL
const ledger = [
  { version: 'dev057-orgmaster-056', checksum: 'b3b20950b25d8960a491b8dae2601b5d252909b0a39cef901eedd458b199cb32' },
  { version: 'dev057-orgmaster-057', checksum: 'cf6483689047ff30b37ce60f91e3a3f75914794597d7bdf274a5ffe830e3571a' },
]
const core = { operation: 'DEV024-STAGING-PDM-ENABLE-1211-EC2B', target, expectedRevision: '0', enabled: true }
export const stagingPdmOperationSha256 = createHash('sha256').update(JSON.stringify(core)).digest('hex')
const fail = code => { throw Object.assign(new Error(code), { code }) }

/** Owner-only test configuration. The existing native transition owns locking,
 * pending-delivery refusal and CAS; this operator never rewrites queue rows. */
export async function configureStagingPdmPublication({ database, projectId, sourceRevision, ownerClaims,
  deadlineAt, action = 'plan', now = Date.now() }) {
  if (projectId !== target.projectId || sourceRevision !== target.runtimeSource || !['plan', 'enable'].includes(action)
    || !Number.isFinite(Date.parse(deadlineAt)) || Date.parse(deadlineAt) <= now || Date.parse(deadlineAt) > now + 300_000) fail('STAGING_PDM_CONTROL_INPUT_INVALID')
  if (ownerClaims?.iss !== 'https://accounts.google.com' || ownerClaims.aud !== target.audience
    || ownerClaims.sub !== '106752914849273100296' || ownerClaims.email !== target.login + '.gserviceaccount.com'
    || ownerClaims.email_verified !== true || !Number.isSafeInteger(ownerClaims.iat) || !Number.isSafeInteger(ownerClaims.exp)
    || ownerClaims.iat * 1000 > now + 30_000 || now - ownerClaims.iat * 1000 > 300_000 || ownerClaims.exp * 1000 <= now) fail('STAGING_PDM_CONTROL_OWNER_INVALID')
  await database.query(action === 'plan' ? 'BEGIN READ ONLY' : 'BEGIN ISOLATION LEVEL SERIALIZABLE')
  try {
    const identity = (await database.query(`SELECT current_database() db, SESSION_USER::text login,
      current_setting('server_version_num')::int version,
      shobj_description((SELECT oid FROM pg_database WHERE datname=current_database()),'pg_database') marker,
      pg_has_role(SESSION_USER,'jenfu_orgmaster_migrator','MEMBER') migrator,
      pg_has_role(SESSION_USER,'jenfu_orgmaster_runtime','MEMBER') runtime`)).rows[0]
    if (identity?.db !== target.database || identity.login !== target.login || identity.version !== target.version
      || identity.marker !== target.marker || identity.migrator !== true || identity.runtime !== false) fail('STAGING_PDM_CONTROL_TARGET_INVALID')
    await database.query('SET LOCAL ROLE jenfu_orgmaster_migrator')
    await database.query("SET LOCAL lock_timeout = '5s'")
    const history = (await database.query(`SELECT version,trim(checksum_sha256) checksum FROM orgmaster_core.schema_migrations
      WHERE version=ANY($1::text[]) ORDER BY version`, [ledger.map(row => row.version)])).rows
    if (JSON.stringify(history) !== JSON.stringify(ledger)) fail('STAGING_PDM_CONTROL_LEDGER_INVALID')
    const original = (await database.query(`SELECT decision,terminal_receipt IS NOT NULL terminal_received
      FROM orgmaster_core.pdm_session_publication_v1 WHERE operation_id=$1::uuid AND command_key=$2`,
    [target.originalOperation, target.originalCommand])).rows
    if (original.length !== 1 || original[0].decision !== 'cancelled' || original[0].terminal_received !== true) fail('STAGING_PDM_CONTROL_ORIGINAL_NOT_TERMINAL')
    const administration = async () => (await database.query('SELECT * FROM orgmaster_contract.read_administration_state_v1()')).rows
    const before = await administration()
    if (before.length !== 1 || String(before[0].effective_root_count) !== '1' || String(before[0].administration_version) !== '2'
      || before[0].recovery_required !== false) fail('STAGING_PDM_CONTROL_ADMINISTRATION_DRIFT')
    const read = async () => (await database.query(`SELECT enabled,revision::text,trim(operation_sha256) operation_sha256
      FROM orgmaster_core.pdm_session_publication_control_v1 WHERE singleton`)).rows[0]
    let state = await read()
    const present = state?.enabled === true && state.revision === '1' && state.operation_sha256 === stagingPdmOperationSha256
    if (!present) {
      if (state?.enabled !== false || state.revision !== '0' || state.operation_sha256 !== null) fail('STAGING_PDM_CONTROL_REVISION_CONFLICT')
      const pending = (await database.query(`SELECT count(*)::text pending FROM orgmaster_core.pdm_session_publication_v1
        WHERE cardinality(principal_ids)>0 AND terminal_receipt IS NULL`)).rows[0]
      if (pending?.pending !== '0') fail('STAGING_PDM_CONTROL_PENDING_DELIVERY')
      if (action === 'enable') {
        const changed = (await database.query('SELECT orgmaster_core.transition_pdm_session_publication_v1($1::bigint,$2::boolean,$3::text,$4::timestamptz) state',
          ['0', true, stagingPdmOperationSha256, deadlineAt])).rows[0]?.state
        state = await read()
        if (changed?.enabled !== true || changed.revision !== '1' || changed.operationSha256 !== stagingPdmOperationSha256
          || state?.enabled !== true || state.revision !== '1' || state.operation_sha256 !== stagingPdmOperationSha256) fail('STAGING_PDM_CONTROL_READBACK_INVALID')
      }
    }
    if (JSON.stringify(await administration()) !== JSON.stringify(before)) fail('STAGING_PDM_CONTROL_ADMINISTRATION_CHANGED')
    await database.query(action === 'plan' ? 'ROLLBACK' : 'COMMIT')
    return { status: present ? 'PRESENT' : action === 'plan' ? 'READY' : 'ENABLED', operationSha256: stagingPdmOperationSha256,
      sourceRevision, target: { projectId, database: target.database }, control: state, administrationPreserved: true, directQueueWrites: 0 }
  } catch (error) { await database.query('ROLLBACK').catch(() => undefined); throw error }
}
