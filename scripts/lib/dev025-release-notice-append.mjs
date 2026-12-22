import { canonicalize, createMigrationBundle, sha256 } from './dev012-production-migration-runner.mjs'
import { RELEASE_NOTICE_ENTRY, assertNoticeEntries } from './dev025-release-notice-contract.mjs'
import { sourceSha256, unwrapMigrationTransaction } from './dev040-orgmaster-independent-release.mjs'

export { RELEASE_NOTICE_ENTRY }
const owner = { ownerApplicationId: 'orgmaster', ledger: 'orgmaster_core.schema_migrations', baselineCount: 10 }

export function releaseNoticeEntry(bytes) {
  if (!Buffer.isBuffer(bytes) || sourceSha256(bytes) !== RELEASE_NOTICE_ENTRY.sourceSha256) throw Error('NOTICE_SOURCE_DRIFT')
  const sql = unwrapMigrationTransaction(bytes)
  if (sha256(sql) !== RELEASE_NOTICE_ENTRY.appliedSha256) throw Error('NOTICE_SQL_DRIFT')
  return { ...RELEASE_NOTICE_ENTRY, sqlBase64: Buffer.from(sql).toString('base64') }
}

export function assertReleaseNoticeAppend(before, after, sourceRevision, bytes) {
  if (after.entries?.length !== 139 || canonicalize(before.entries) !== canonicalize(after.entries.slice(0,138))) throw Error('NOTICE_APPEND_DRIFT')
  assertNoticeEntries(after.entries)
  if (before.entries.length !== 138 ||
      canonicalize(before) !== canonicalize(createMigrationBundle({ target: owner, sourceRevision: before.sourceRevision,
        entries: before.entries }).bundle)) throw Error('NOTICE_BASELINE_DRIFT')
  const expected = createMigrationBundle({ target: owner, sourceRevision, entries: [...before.entries, bytes ? releaseNoticeEntry(bytes) : after.entries[138]] })
  if (canonicalize(after) !== canonicalize(expected.bundle)) throw Error('NOTICE_APPEND_DRIFT')
  const { sourceRevision: revision, manifestSha256, ...body } = after
  return { migrationDisposition: 'FORWARD_APPLY', pendingMigrationCount: 1, migrationInputsSha256: sha256(canonicalize(body)) }
}
