import { canonicalize, createMigrationBundle, sha256 } from './dev012-production-migration-runner.mjs'
import { assertUnifiedRootEntries } from './dev070-unified-root-migration.mjs'
import { sourceSha256, unwrapMigrationTransaction } from './dev040-orgmaster-independent-release.mjs'

// An isolated input contract. This does not register a release mode or grant apply authority.
const prefix = '9ffda4511563e02c82793bae1dfc7813d8f8e1771d5d854690c92fc890045c78'
const owner = { ownerApplicationId: 'orgmaster', ledger: 'orgmaster_core.schema_migrations', baselineCount: 10 }
export const RELEASE_NOTICE_ENTRY = Object.freeze({
  order: 139, version: 'dev025-orgmaster-142', name: 'release_notice_v1', path: 'db/migrations/142_release_notice_v1.sql',
  sourceSha256: '4d1f0f89a4296d005852ceb5c82211d9aaf323a500b3f28a1c6289211b9c85cf',
  appliedSha256: 'b73e60b8b6af323ea09aaf8a8bd1f0bbdd8e8fbb4436ea53fe0308e3c9bf0600',
})

export function releaseNoticeEntry(bytes) {
  if (!Buffer.isBuffer(bytes) || sourceSha256(bytes) !== RELEASE_NOTICE_ENTRY.sourceSha256) throw Error('NOTICE_SOURCE_DRIFT')
  const sql = unwrapMigrationTransaction(bytes)
  if (sha256(sql) !== RELEASE_NOTICE_ENTRY.appliedSha256) throw Error('NOTICE_SQL_DRIFT')
  return { ...RELEASE_NOTICE_ENTRY, sqlBase64: Buffer.from(sql).toString('base64') }
}

export function assertReleaseNoticeAppend(before, after, sourceRevision, bytes) {
  assertUnifiedRootEntries(before?.entries)
  if (sha256(canonicalize(before.entries)) !== prefix ||
      canonicalize(before) !== canonicalize(createMigrationBundle({ target: owner, sourceRevision: before.sourceRevision,
        entries: before.entries }).bundle)) throw Error('NOTICE_BASELINE_DRIFT')
  const expected = createMigrationBundle({ target: owner, sourceRevision, entries: [...before.entries, releaseNoticeEntry(bytes)] })
  if (canonicalize(after) !== canonicalize(expected.bundle)) throw Error('NOTICE_APPEND_DRIFT')
  const { sourceRevision: revision, manifestSha256, ...body } = after
  return { migrationDisposition: 'FORWARD_APPLY', pendingMigrationCount: 1, migrationInputsSha256: sha256(canonicalize(body)) }
}
