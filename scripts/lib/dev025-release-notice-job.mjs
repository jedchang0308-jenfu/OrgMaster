import { assertRunnerTarget, metadataAccessToken, publishGcsJson, readDatabaseBoundary, readGcsObject, sha256 } from './dev012-production-migration-runner.mjs'
import { databaseOptions } from './orgmaster-production-database.mjs'
import { changeNotice, noticeGeneration } from './release-notice-owner.mjs'
import { RELEASE_NOTICE_ENTRY } from './dev025-release-notice-contract.mjs'

export function parseNoticeCommand(argv) {
  const [flag, mode, releaseId, digest, action, counter, eventId, scope, startsAt, expiresAt] = argv
  if (flag !== '--operation-mode' || mode !== 'DEV025_NOTICE' ||
      !/^ORGMASTER-REL-[0-9]{17}-[A-F0-9]{7}$/u.test(releaseId) || !/^[a-f0-9]{64}$/u.test(digest) ||
      !['read','schedule','reschedule','cancel'].includes(action) ||
      argv.length !== (action === 'read' ? 5 : action === 'cancel' ? 7 : 10) ||
      (action !== 'read' && !/^(0|[1-9][0-9]{0,15})$/u.test(counter))) throw Error('NOTICE_ARGUMENT_INVALID')
  return { releaseId, digest, action, change: action === 'read' ? null : { action, generation: Number(counter), eventId,
    ...(action === 'cancel' ? {} : { scope, startsAt, expiresAt }) } }
}

export function verifyNoticeIntent({releaseId,digest,change}, bytes, now = Date.now()) {
  if (sha256(bytes) !== digest) throw Error('NOTICE_INTENT_DIGEST_INVALID')
  const intent = JSON.parse(bytes.toString('utf8'))
  if (intent.schemaVersion !== 'jenfu.dev040.orgmaster-release-intent.v2' ||
      intent.ownerApplicationId !== 'orgmaster' || intent.releaseId !== releaseId ||
      !/^[a-f0-9]{40}$/u.test(intent.sourceRevision) || !releaseId.endsWith('-' + intent.sourceRevision.slice(0,7).toUpperCase()) ||
      !Number.isFinite(Date.parse(intent.deadlineAt))) throw Error('NOTICE_INTENT_INVALID')
  if (change?.startsAt && (!(Date.parse(change.startsAt) > now) ||
      !(Date.parse(change.expiresAt) <= Date.parse(intent.deadlineAt)))) throw Error('NOTICE_WINDOW_INVALID')
}

export async function applyNoticeCommand(database, { change, digest }) {
  await database.query(change ? 'BEGIN' : 'BEGIN READ ONLY')
  try {
    await database.query('SET LOCAL ROLE jenfu_orgmaster_migrator')
    const generation = change ? await changeNotice(database, digest, change) : await noticeGeneration(database)
    const row = (await database.query(`SELECT generation::text, owner_ref = $1 AS owned, event_id AS "eventId",
      starts_at AS "startsAt", expires_at AS "expiresAt", scope FROM orgmaster_core.release_notice_v1 WHERE singleton`, [digest])).rows[0]
    if (row?.generation !== String(generation) || (change && (change.action === 'cancel'
      ? row.eventId !== null || row.owned !== null
      : !row.owned || row.eventId !== change.eventId || row.scope !== change.scope ||
        +row.startsAt !== Date.parse(change.startsAt) || +row.expiresAt !== Date.parse(change.expiresAt))))
      throw Error('NOTICE_READBACK_FAILED')
    await database.query('COMMIT')
    return row
  } catch (error) {
    await database.query('ROLLBACK').catch(() => {})
    throw error
  }
}

export async function runNoticeJob({ argv, environment, fetchImpl, Client, target }) {
  const command = parseNoticeCommand(argv)
  assertRunnerTarget(environment, target)
  const execution = environment.CLOUD_RUN_EXECUTION
  if (!/^orgmaster-prod-migration-runner-[a-z0-9]{5,16}$/u.test(execution)) throw Error('NOTICE_EXECUTION_INVALID')
  const token = await metadataAccessToken(fetchImpl)
  const access = { token, fetchImpl, expectedBucket: target.releaseBucket, expectedPrefix: 'receipts' }
  const prefix = 'gs://' + target.releaseBucket + '/receipts/releases/' + command.releaseId
  const { bytes } = await readGcsObject({ ...access, uri: prefix + '/release-intent.json' })
  verifyNoticeIntent(command,bytes)
  const database = new Client(databaseOptions(environment, token))
  await database.connect()
  try {
    await readDatabaseBoundary(database, target)
    const ledger = await database.query('SELECT btrim(checksum_sha256) AS checksum FROM orgmaster_core.schema_migrations WHERE version=$1', [RELEASE_NOTICE_ENTRY.version])
    if (ledger.rowCount !== 1 || ledger.rows[0].checksum !== RELEASE_NOTICE_ENTRY.appliedSha256) throw Error('NOTICE_LEDGER_INVALID')
    const result = await applyNoticeCommand(database,command)
    const value = { version: 1, execution, releaseId: command.releaseId, digest: command.digest, action: command.action, ...result }
    const uri = prefix + '/' + command.digest + '/notice-' + execution + '.json'
    await publishGcsJson({ ...access, uri, value: JSON.parse(JSON.stringify(value)) })
    return { ...value, uri }
  } finally { await database.end() }
}
