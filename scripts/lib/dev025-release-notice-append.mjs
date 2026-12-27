import { canonicalize, createMigrationBundle, sha256 } from './dev012-production-migration-runner.mjs'
import { AI_ACCESS_MODE, AI_ACCESS_PENDING, assertAiAccessEntries, AI_ACCESS_ENTRIES, assertEffectiveEntries, EFFECTIVE_ENTRY, RELEASE_NOTICE_ENTRY, assertNoticeEntries } from './dev025-release-notice-contract.mjs'
import { sourceSha256, unwrapMigrationTransaction } from './dev040-orgmaster-independent-release.mjs'

export { RELEASE_NOTICE_ENTRY }
const owner = { ownerApplicationId: 'orgmaster', ledger: 'orgmaster_core.schema_migrations', baselineCount: 10 }

export function releaseNoticeEntry(bytes) {
  if (!Buffer.isBuffer(bytes) || sourceSha256(bytes) !== RELEASE_NOTICE_ENTRY.sourceSha256) throw Error('NOTICE_SOURCE_DRIFT')
  const sql = unwrapMigrationTransaction(bytes)
  if (sha256(sql) !== RELEASE_NOTICE_ENTRY.appliedSha256) throw Error('NOTICE_SQL_DRIFT')
  return { ...RELEASE_NOTICE_ENTRY, sqlBase64: Buffer.from(sql).toString('base64') }
}

export function assertReleaseNoticeAppend(before, after, sourceRevision, bytes, effective = false) {
  const aiAccess = effective === AI_ACCESS_MODE
  const pending = aiAccess ? AI_ACCESS_PENDING.length : 1
  const order = aiAccess ? AI_ACCESS_ENTRIES.at(-1).order : effective ? EFFECTIVE_ENTRY.order : RELEASE_NOTICE_ENTRY.order
  if (after.entries?.length !== order || canonicalize(before.entries) !== canonicalize(after.entries.slice(0,order-pending))) throw Error('NOTICE_APPEND_DRIFT')
  if (aiAccess) assertAiAccessEntries(after.entries)
  else if (effective) assertEffectiveEntries(after.entries)
  else assertNoticeEntries(after.entries)
  if (before.entries.length !== order-pending ||
      canonicalize(before) !== canonicalize(createMigrationBundle({ target: owner, sourceRevision: before.sourceRevision,
        entries: before.entries }).bundle)) throw Error('NOTICE_BASELINE_DRIFT')
  const expected = createMigrationBundle({ target: owner, sourceRevision, entries: [...before.entries, ...(bytes ? [releaseNoticeEntry(bytes)] : after.entries.slice(order-pending))] })
  if (canonicalize(after) !== canonicalize(expected.bundle)) throw Error('NOTICE_APPEND_DRIFT')
  const { sourceRevision: revision, manifestSha256, ...body } = after
  return { migrationDisposition: 'FORWARD_APPLY', pendingMigrationCount: pending, migrationInputsSha256: sha256(canonicalize(body)) }
}
