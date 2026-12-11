import { canonicalize, sha256 } from './dev012-production-migration-runner.mjs'
import { assertCurrentOrgmasterMigrationEntries } from './dev057-projet-signin-migration.mjs'

export const GOVERNANCE_READ_MODE = 'DEV057_GOVERNANCE_READ_APPEND'
export const GOVERNANCE_READ_SLICE = '057-GOVERNANCE-READ'
// Exact reviewed governance readers only. ERP 094/095 belongs to a separate release.
export const GOVERNANCE_READ_ENTRIES = Object.freeze([
  {
    "order": 91,
    "version": "dev057-orgmaster-096",
    "path": "db/migrations/096_dev057_target_login_readers.sql",
    "sourceSha256": "79d6c73d308005528a19a53869ee6c2bb0670e1967f94573786012157e552454",
    "appliedSha256": "c393f2a9d4d0d73a6d5a1789b01ba897c7dd6def8c7e2b253207d0c3d4d64382"
  },
  {
    "order": 92,
    "version": "dev057-orgmaster-097",
    "path": "db/migrations/097_dev057_scoped_user_directory.sql",
    "sourceSha256": "74f1566cf96b1138a374307ee89d1f5b6ee58d8357c4bb7f4298ae23717a4278",
    "appliedSha256": "b23531397613c18aa16e3a7f15df1264e1b67e2e72431735ceb12e6c458d94b7"
  },
  {
    "order": 93,
    "version": "dev057-orgmaster-098",
    "path": "db/migrations/098_dev020_workspace_summary.sql",
    "sourceSha256": "0c6c0a6270c9b286df7b0d5623b11de42da224732b824d5e8e97ab69c96adb8b",
    "appliedSha256": "71f86eaab3618f36940da1ea06f846d17048555c65210ef5983582da8da5a788"
  },
  {
    "order": 94,
    "version": "dev057-orgmaster-099",
    "path": "db/migrations/099_dev057_managed_refresh_impact.sql",
    "sourceSha256": "6035b28a41563106f62723f8f21c498f1907e4bf31f4845dbd3e748fb6af53c7",
    "appliedSha256": "19af4e9177daa1eae95f289c4c039f634e5933b58958d51282d2abfa674215bd"
  },
  {
    "order": 95,
    "version": "dev057-orgmaster-100",
    "path": "db/migrations/100_dev057_confirmed_employee_point_lookup.sql",
    "sourceSha256": "d4c5137b06d043abe88ae0b974ea9b07362cef0b5de97ea55d3653a20c0ef58e",
    "appliedSha256": "91aef6ad2970046b4490dd9031e50b842f68125bdeb334ada0b45762dc97f4ab"
  },
  {
    "order": 96,
    "version": "dev057-orgmaster-101",
    "path": "db/migrations/101_dev057_session_admission_snapshot.sql",
    "sourceSha256": "1879f8987b76116b5258fef76226c092e9a70efadf7f652749b2fa1b70cda4a4",
    "appliedSha256": "d90798245e5e13ecb8dbd8bb747b746bc91a8e12ef23d304b6c2b06b713f0766"
  },
  {
    "order": 97,
    "version": "dev038-orgmaster-102",
    "path": "db/migrations/102_dev038_scoped_grease_trap_grants.sql",
    "sourceSha256": "5b8131d58f7e52e87df0c7d10d145ce9997d6682d72f6db92250063ab7645dc5",
    "appliedSha256": "cfb24bde0832da053dbec460edb15b381db28faf1df9b29c91796f82b962d4d0"
  },
  {
    "order": 98,
    "version": "dev057-orgmaster-103",
    "path": "db/migrations/103_dev057_managed_refresh_relationship_fence.sql",
    "sourceSha256": "d55d94ac529bf672634a4e994d252cde794f59f94b5dae474d61e64fd679451d",
    "appliedSha256": "a103353536a240a6816d5b2519539bf531e59d44e95432501aeeb149096ad4bf"
  },
  {
    "order": 99,
    "version": "dev057-orgmaster-104",
    "path": "db/migrations/104_dev057_principal_portal_visibility.sql",
    "sourceSha256": "546111fb8ace799658a31e12f4f590f7bf9146e277d95c016310a7b67d3bff3d",
    "appliedSha256": "408ebd82b6970c20b5da1ea5e826715863403065be91097ad0e7b55413eba172"
  },
  {
    "order": 100,
    "version": "dev070-orgmaster-105",
    "path": "db/migrations/105_dev070_scoped_pdm_manager_accounts.sql",
    "sourceSha256": "b328b4baa4f2ce77ad036606376a6ca447007c2876586164bf1ad83814759195",
    "appliedSha256": "7f6b582f3eaa2833136656eb2207b8d7751fdaef484dee24e5ac7401607d1fb0"
  },
  {
    "order": 101,
    "version": "dev070-orgmaster-106",
    "path": "db/migrations/106_dev070_scoped_administration_identity.sql",
    "sourceSha256": "088cb96269dfaf4ca80cbcb22024b1b73c11f2892bd7edf770ffc430cc773a3d",
    "appliedSha256": "064eae4adfff3a838c2b9b50a1b365bc5c4775528f3c9d6f19ad4f2068f14c5f"
  },
  {
    "order": 102,
    "version": "dev057-orgmaster-107",
    "path": "db/migrations/107_dev057_scoped_deferred_administration_fences.sql",
    "sourceSha256": "c97854a884168884bbbc9066795a9b098aaf0d27a581d73b7ac1be9681d67285",
    "appliedSha256": "c77bc9da414c836947f62ec58b229e0cd086363b2a324eaca2da94ba8b7d6bfa"
  },
  {
    "order": 103,
    "version": "dev057-orgmaster-108",
    "path": "db/migrations/108_dev057_bulk_pdm_mapping_cardinality.sql",
    "sourceSha256": "d9c1c9a53c29fe5fd0a94f84a1438f5f6c904fabeffebd7f51b0d5b21881f794",
    "appliedSha256": "1f8c3a6d1ec56924b83098b1cf5605e04bbdcf176b5bb14674f033226c48e81c"
  },
  {
    "order": 104,
    "version": "dev057-orgmaster-109",
    "path": "db/migrations/109_dev057_accounts_function_plan_cache.sql",
    "sourceSha256": "2e309cd6009aaeba311c2e2573c68a1365ccae650bd41805f61653b97ff32d97",
    "appliedSha256": "df2d420db7227093bbc60af7241577a4e5da16896c956bb9ee1d4724537c826c"
  },
  {
    "order": 105,
    "version": "dev057-orgmaster-110",
    "path": "db/migrations/110_dev057_directory_display_metadata.sql",
    "sourceSha256": "168047cbbef063d9fc0d6b17e85171fd7ce3272dc7932465948a8d77a4b1a507",
    "appliedSha256": "a7f5fc6e06852ff8cbc43fec253b2c140fe475e07d808fd18f0f6e23a98f3219"
  }
].map(Object.freeze))
export const GOVERNANCE_READ_ENTRY = GOVERNANCE_READ_ENTRIES.at(-1)
export const GOVERNANCE_READ_REMEDIATION = Object.freeze({
  kind: 'GOVERNANCE_READ_PERFORMANCE', migrationEntries: GOVERNANCE_READ_ENTRIES,
  contractVersion: 'orgmaster.governance-read.v1',
})
const fail = code => { throw Object.assign(new Error(code), { code }) }
const same = (a,b) => canonicalize(a) === canonicalize(b)
const identity = ({order,version,path,sourceSha256,appliedSha256}) => ({order,version,path,sourceSha256,appliedSha256})

export function assertGovernanceReadEntries(entries) {
  if (!Array.isArray(entries) || entries.length !== GOVERNANCE_READ_ENTRY.order) fail('MIGRATION_SET_DRIFT')
  assertCurrentOrgmasterMigrationEntries(entries.slice(0,90))
  if (!same(entries.slice(90).map(identity), GOVERNANCE_READ_ENTRIES) || entries.slice(90).some(entry =>
      entry.name != null && entry.name !== entry.path.split('/').at(-1).replace(/^\d{3}_/u,'').replace(/\.sql$/u,''))) fail('GOVERNANCE_READ_MIGRATION_SET_INVALID')
  return entries
}
export function assertGovernanceReadAppend(before,after) {
  assertCurrentOrgmasterMigrationEntries(before?.entries)
  assertGovernanceReadEntries(after?.entries)
  const inputs = ({sourceRevision,manifestSha256,entries,...rest}) => rest
  if (before.baselineCount !== 10 || !same(inputs(before),inputs(after)) ||
      !same(before.entries,after.entries.slice(0,90))) fail('GOVERNANCE_READ_APPEND_INVALID')
  const {sourceRevision,manifestSha256,...body}=after
  return {migrationDisposition:'FORWARD_APPLY',pendingMigrationCount:GOVERNANCE_READ_ENTRIES.length,migrationInputsSha256:sha256(canonicalize(body))}
}
export function assertGovernanceReadReleaseAuthority(readiness,authorization,intent=null) {
  const deny=()=>fail('GOVERNANCE_READ_AUTHORITY_INVALID')
  if (readiness?.schemaVersion !== 'orgmaster.routine-release-readiness.v1' ||
      authorization?.schemaVersion !== 'orgmaster.routine-release-authorization.v1' ||
      authorization.authorizationBasis !== 'OPERATOR_INVOKED_DEPLOY_PRODUCTION') deny()
  for (const row of [readiness,authorization]) {
    if (row.ownerApplicationId !== 'orgmaster' || row.devId !== 'DEV-057' || row.slice !== GOVERNANCE_READ_SLICE ||
        !same(row.remediation,GOVERNANCE_READ_REMEDIATION) || row.appArtifactReuse) deny()
    if (intent && (row.sourceRevision !== intent.sourceRevision || row.releaseId !== intent.releaseId ||
        !intent.baselineIntentRef || !same(row.baselineIntentRef,intent.baselineIntentRef))) deny()
  }
  const tool=readiness.toolRotationRef??null
  if (!same(tool,authorization.toolRotationRef??null)) deny()
  if (tool && (!intent || !same(tool,intent.infraReceiptRef) || Object.keys(tool).sort().join(',') !== 'sha256,uri' ||
      !/^gs:\/\/jenfu-platform-prod-orgmaster-release\/receipts\/tool-rotations\/[a-f0-9]{40}\/app-infra\.json$/u.test(tool.uri??'') ||
      !/^[a-f0-9]{64}$/u.test(tool.sha256??''))) deny()
  return {releaseMode:GOVERNANCE_READ_MODE,remediation:GOVERNANCE_READ_REMEDIATION}
}
