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

export const AI_ACCESS_MODE = 'DEV075_AI_ACCESS_APPEND'
export const AI_ACCESS_SLICE = '075-AI-ACCESS'
// A sealed 143+144 pair may be reconstructed for recovery and comparison.
// It is not an executable migration mode in this generation.
export const AI_ACCESS_BASE_MODE = 'DEV075_AI_ACCESS_SEALED'
export const AI_ACCESS_BASE_ENTRIES = Object.freeze([
  Object.freeze({ order: 141, version: 'dev057-orgmaster-143', name: 'dev057_principal_login_eligibility',
    path: 'db/migrations/143_dev057_principal_login_eligibility.sql',
    sourceSha256: 'fb3a6a7b017d8c53fbc2e0cea53908c20e81888ce442c865fa14c4b6c68f15a0',
    appliedSha256: '631cbcf6114918b70cc99341e65566030bbda5bfd6050539478afb1205286174' }),
  Object.freeze({ order: 142, version: 'dev075-orgmaster-144', name: 'dev075_projed_withdrawal_receipt',
    path: 'db/migrations/144_dev075_projed_withdrawal_receipt.sql',
    sourceSha256: '683cfeccf71ad7adb4ed5c2dc264029d035f6dfc309456061bf165da8f7ab74f',
    appliedSha256: '488330249d8aa43e7f96538af068a434d9f7f3146fc20751d0d843bacefe348b' }),
  Object.freeze({ order: 143, version: 'dev075-orgmaster-145', name: 'dev075_scoped_login_eligibility',
    path: 'db/migrations/145_dev075_scoped_login_eligibility.sql',
    sourceSha256: 'cdfadcca1297ffc58394dc7ebf7987b3e66a8e908a43e86c133ee4693f1ffdc0',
    appliedSha256: '00363d7db8d60c3c924ba9fe7b0ab35f22f9251d5a94b723d8f60bd1236bd9f3' }),
])
export const AI_ACCESS_PENDING = Object.freeze([
  Object.freeze({ order: 144, version: 'dev075-orgmaster-146', name: 'dev075_batch_relationship_fence',
    path: 'db/migrations/146_dev075_batch_relationship_fence.sql',
    sourceSha256: 'ba15eecda691becf0ea6b45fbd934d55360a7cb465fbfeeedc08b616ecb83a58',
    appliedSha256: 'ff32861dcf8eaab3ad2c82ee4f98adedd3f4161358b6f8dd80ab0fa3019d8ee7' }),
])
export const AI_ACCESS_ENTRIES = Object.freeze([...AI_ACCESS_BASE_ENTRIES,...AI_ACCESS_PENDING])
export const AI_ACCESS_REMEDIATION = Object.freeze({ kind: 'AI_ACCESS', migrationEntries: AI_ACCESS_PENDING })
export const assertAiAccessEntries = entries => assertAccessPrefix(entries,AI_ACCESS_ENTRIES)
export const assertAiAccessBaseline = entries => assertAccessPrefix(entries,AI_ACCESS_BASE_ENTRIES)
function assertAccessPrefix(entries, expected) {
  if (entries?.length !== expected.at(-1).order) throw Error('AI_ACCESS_APPEND_DRIFT')
  assertEffectiveEntries(entries.slice(0, EFFECTIVE_ENTRY.order))
  for (const entry of expected) {
    const { sqlBase64, ...identity } = entries[entry.order - 1]
    if (canonicalize(identity) !== canonicalize(entry) ||
        sha256(Buffer.from(sqlBase64,'base64')) !== entry.appliedSha256) throw Error('AI_ACCESS_APPEND_DRIFT')
  }
}

export function noticeAuthority(readiness, authorization, intent) {
  const aiAccess = readiness?.devId === 'DEV-075'
  const effective = readiness?.slice === EFFECTIVE_SLICE
  const remediation = aiAccess ? AI_ACCESS_REMEDIATION : effective ? EFFECTIVE_REMEDIATION : NOTICE_REMEDIATION
  const deny = () => { throw Error('NOTICE_AUTHORITY_INVALID') }
  if (readiness?.schemaVersion !== 'orgmaster.routine-release-readiness.v1' ||
      authorization?.schemaVersion !== 'orgmaster.routine-release-authorization.v1' ||
      authorization.authorizationBasis !== 'OPERATOR_INVOKED_DEPLOY_PRODUCTION' ||
      !intent?.baselineIntentRef || intent.dbFreeMaintenance || intent.principalOnlyRecovery) deny()
  for (const row of [readiness, authorization]) {
    const ref = row.toolRotationRef
    if (row.devId !== (aiAccess ? 'DEV-075' : 'DEV-025') || row.slice !== (aiAccess ? AI_ACCESS_SLICE : effective ? EFFECTIVE_SLICE : NOTICE_SLICE) || row.ownerApplicationId !== 'orgmaster' ||
        row.sourceRevision !== intent.sourceRevision || row.releaseId !== intent.releaseId ||
        canonicalize(row.remediation) !== canonicalize(remediation) || row.appArtifactReuse ||
        canonicalize(row.baselineIntentRef) !== canonicalize(intent.baselineIntentRef) ||
        !/^[a-f0-9]{64}$/u.test(ref?.sha256 ?? '') || Object.keys(ref).sort().join(',') !== 'sha256,uri' ||
        ref.uri !== 'gs://jenfu-platform-prod-orgmaster-release/receipts/tool-rotations/' + intent.sourceRevision + '/app-infra.json' ||
        canonicalize(ref) !== canonicalize(intent.infraReceiptRef)) deny()
  }
  return { releaseMode: aiAccess ? AI_ACCESS_MODE : effective ? EFFECTIVE_MODE : NOTICE_MODE, remediation }
}
