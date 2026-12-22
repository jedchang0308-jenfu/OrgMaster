import { canonicalize, sha256 } from './dev012-production-migration-runner.mjs'
import { assertUnifiedRootEntries } from './dev070-unified-root-migration.mjs'

export const NOTICE_MODE = 'DEV025_NOTICE_APPEND'
export const NOTICE_SLICE = '025-RELEASE-NOTICE'
export const EFFECTIVE_MODE = 'DEV025_EFFECTIVE_GOVERNANCE_APPEND'
export const EFFECTIVE_SLICE = '025-EFFECTIVE-GOVERNANCE'
export const EFFECTIVE_ENTRY = Object.freeze({
  order: 140, version: 'dev025-orgmaster-143', name: 'dev025_effective_governance', path: 'db/migrations/143_dev025_effective_governance.sql',
  sourceSha256: '1d6186446c432c39dfbeb760ad1e16cce1c1214e983293ea862691850ed1462c',
  appliedSha256: 'da94e9611d6f3b9da2850cca84ab816827ce3ed4d9a2511cf0047a58e0dd6e05',
})
export const EFFECTIVE_REMEDIATION = Object.freeze({ kind: 'EFFECTIVE_GOVERNANCE', migrationEntry: EFFECTIVE_ENTRY })
export function assertEffectiveEntries(entries) {
  assertNoticeEntries(entries?.slice(0, 139))
  if (entries.length !== EFFECTIVE_ENTRY.order) throw Error('EFFECTIVE_APPEND_DRIFT')
  const { sqlBase64, ...identity } = entries[139]
  if (canonicalize(identity) !== canonicalize(EFFECTIVE_ENTRY) ||
      sha256(Buffer.from(sqlBase64,'base64')) !== identity.appliedSha256) throw Error('EFFECTIVE_APPEND_DRIFT')
}
const prefix = '9ffda4511563e02c82793bae1dfc7813d8f8e1771d5d854690c92fc890045c78'
export const RELEASE_NOTICE_ENTRY = Object.freeze({
  order: 139, version: 'dev025-orgmaster-142', name: 'release_notice_v1', path: 'db/migrations/142_release_notice_v1.sql',
  sourceSha256: '4d1f0f89a4296d005852ceb5c82211d9aaf323a500b3f28a1c6289211b9c85cf',
  appliedSha256: 'b73e60b8b6af323ea09aaf8a8bd1f0bbdd8e8fbb4436ea53fe0308e3c9bf0600',
})

export const NOTICE_REMEDIATION = Object.freeze({ kind: 'RELEASE_NOTICE', migrationEntry: RELEASE_NOTICE_ENTRY })

export function assertNoticeEntries(entries) {
  const prior = entries?.slice(0, 138)
  assertUnifiedRootEntries(prior)
  if (entries.length !== 139 || sha256(canonicalize(prior)) !== prefix) throw Error('NOTICE_BASELINE_DRIFT')
  const { sqlBase64, ...identity } = entries[138]
  if (canonicalize(identity) !== canonicalize(RELEASE_NOTICE_ENTRY) ||
      sha256(Buffer.from(sqlBase64,'base64')) !== identity.appliedSha256) throw Error('NOTICE_APPEND_DRIFT')
}

export function noticeAuthority(readiness, authorization, intent) {
  const effective = readiness?.slice === EFFECTIVE_SLICE
  const remediation = effective ? EFFECTIVE_REMEDIATION : NOTICE_REMEDIATION
  const deny = () => { throw Error('NOTICE_AUTHORITY_INVALID') }
  if (readiness?.schemaVersion !== 'orgmaster.routine-release-readiness.v1' ||
      authorization?.schemaVersion !== 'orgmaster.routine-release-authorization.v1' ||
      authorization.authorizationBasis !== 'OPERATOR_INVOKED_DEPLOY_PRODUCTION' ||
      !intent?.baselineIntentRef || intent.dbFreeMaintenance || intent.principalOnlyRecovery) deny()
  for (const row of [readiness, authorization]) {
    const ref = row.toolRotationRef
    if (row.devId !== 'DEV-025' || row.slice !== (effective ? EFFECTIVE_SLICE : NOTICE_SLICE) || row.ownerApplicationId !== 'orgmaster' ||
        row.sourceRevision !== intent.sourceRevision || row.releaseId !== intent.releaseId ||
        canonicalize(row.remediation) !== canonicalize(remediation) || row.appArtifactReuse ||
        canonicalize(row.baselineIntentRef) !== canonicalize(intent.baselineIntentRef) ||
        !/^[a-f0-9]{64}$/u.test(ref?.sha256 ?? '') || Object.keys(ref).sort().join(',') !== 'sha256,uri' ||
        ref.uri !== 'gs://jenfu-platform-prod-orgmaster-release/receipts/tool-rotations/' + intent.sourceRevision + '/app-infra.json' ||
        canonicalize(ref) !== canonicalize(intent.infraReceiptRef)) deny()
  }
  return { releaseMode: effective ? EFFECTIVE_MODE : NOTICE_MODE, remediation }
}
