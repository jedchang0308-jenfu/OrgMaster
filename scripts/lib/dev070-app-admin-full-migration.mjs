import { canonicalize, sha256 } from './dev012-production-migration-runner.mjs'
import { assertGovernanceUpdateEntries } from './dev070-governance-update-migration.mjs'

export const APP_ADMIN_FULL_ENTRIES = Object.freeze([
  {
    "order": 79,
    "version": "dev070-orgmaster-082",
    "path": "db/migrations/082_dev070_application_admin_full_compatibility.sql",
    "sourceSha256": "f50f930e2c5b9b30968b636b5e25f9495c7b7a72016cff4457c63742dcfaeadb",
    "appliedSha256": "b47a7662c3d2c6706f74fc07d33c57d383ba34b0f58982951f497ea53b86dd1e"
  },
  {
    "order": 80,
    "version": "dev070-orgmaster-083",
    "path": "db/migrations/083_dev070_scoped_administration_admission.sql",
    "sourceSha256": "fc284ea7f4d2e9c7118aac736b7c969c3bee83c2c2f80c4c8f3e3e6608c7fced",
    "appliedSha256": "8affeb7b4e6336f07f4cb8946ee00ceeb183729aac02247bec7458e0e4797337"
  },
  {
    "order": 81,
    "version": "dev070-orgmaster-084",
    "path": "db/migrations/084_dev070_fms_scoped_lifecycle_targets.sql",
    "sourceSha256": "281208fd1de838f270fcdae0174d4fa7dbe775ac40d849110d884aa559a3b938",
    "appliedSha256": "cd8c535155244b588e1acc431b86d3752176dace00680013fd514faf4fa99bdc"
  },
  {
    "order": 82,
    "version": "dev070-orgmaster-085",
    "path": "db/migrations/085_dev070_platform_scoped_identity_reader_acl.sql",
    "sourceSha256": "9e2294548345f4eabf2d42f1bdc5386db0303a415f195ed20574754a91d0c264",
    "appliedSha256": "a891fc9dbafa2a0134684b09ccf70140e156d95c0472d5ca569fa8a32c9f8d02"
  },
  {
    "order": 83,
    "version": "dev070-orgmaster-086",
    "path": "db/migrations/086_dev070_grease_admin_qualification_writer.sql",
    "sourceSha256": "94d4a2bbd318d6a429a078383dd05b635a93f51147d479ccbec74a8782bbdc33",
    "appliedSha256": "d087ae91a28d3cf94b27780fd9894d5e8928d401cbaead5940e9e3bd08790220"
  },
  {
    "order": 84,
    "version": "dev070-orgmaster-087",
    "path": "db/migrations/087_dev070_projed_owner_admission.sql",
    "sourceSha256": "2d89efc159065e7e7169398a955cfadca8c3cd91840e959cc1f14715e6abb693",
    "appliedSha256": "11074cbc4635e270041a223daeb09f557dffba353a2f90bb73a78b34d38c423d"
  }
])
export const APP_ADMIN_FULL_MODE = 'DEV070_APP_ADMIN_FULL_APPEND'
export const APP_ADMIN_FULL_SLICE = '070-APP-ADMIN-FULL'
export const APP_ADMIN_FULL_REMEDIATION = Object.freeze({
  kind: 'APP_ADMIN_FULL',
  migrationEntries: APP_ADMIN_FULL_ENTRIES,
  contractVersion: 'orgmaster.administration-manifest.v4',
})
const fail = code => { throw Object.assign(new Error(code), { code }) }
const identity = ({ order, version, path, sourceSha256, appliedSha256 }) =>
  ({ order, version, path, sourceSha256, appliedSha256 })

export function assertAppAdminFullEntries(entries) {
  if (entries?.length !== 78 + APP_ADMIN_FULL_ENTRIES.length) fail('MIGRATION_SET_DRIFT')
  assertGovernanceUpdateEntries(entries.slice(0, -APP_ADMIN_FULL_ENTRIES.length))
  if (canonicalize(entries.slice(-APP_ADMIN_FULL_ENTRIES.length).map(identity)) !== canonicalize(APP_ADMIN_FULL_ENTRIES))
    fail('APP_ADMIN_FULL_MIGRATION_SET_INVALID')
  return entries
}

export function assertAppAdminFullAppend(before, after) {
  assertGovernanceUpdateEntries(before?.entries)
  assertAppAdminFullEntries(after?.entries)
  const inputs = ({ sourceRevision, manifestSha256, entries, ...rest }) => rest
  if (before.baselineCount !== 10 || canonicalize(inputs(before)) !== canonicalize(inputs(after))
    || canonicalize(before.entries) !== canonicalize(after.entries.slice(0, -APP_ADMIN_FULL_ENTRIES.length)))
    fail('APP_ADMIN_FULL_APPEND_INVALID')
  const { sourceRevision, manifestSha256, ...body } = after
  return { migrationDisposition: 'FORWARD_APPLY', pendingMigrationCount: APP_ADMIN_FULL_ENTRIES.length,
    migrationInputsSha256: sha256(canonicalize(body)) }
}

export function assertAppAdminFullReleaseAuthority(readiness, authorization, intent = null) {
  const same = (a, b) => canonicalize(a) === canonicalize(b)
  if (readiness?.schemaVersion !== 'orgmaster.routine-release-readiness.v1'
    || authorization?.schemaVersion !== 'orgmaster.routine-release-authorization.v1'
    || authorization.authorizationBasis !== 'OPERATOR_INVOKED_DEPLOY_PRODUCTION'
    || [readiness, authorization].some(row => row.ownerApplicationId !== 'orgmaster'
      || row.devId !== 'DEV-070' || row.slice !== APP_ADMIN_FULL_SLICE
      || !same(row.remediation, APP_ADMIN_FULL_REMEDIATION) || row.appArtifactReuse
      || (intent && (row.sourceRevision !== intent.sourceRevision || row.releaseId !== intent.releaseId
        || !intent.baselineIntentRef || !same(row.baselineIntentRef, intent.baselineIntentRef)))))
    fail('APP_ADMIN_FULL_AUTHORITY_INVALID')
  const toolRef = readiness.toolRotationRef ?? null
  if (!same(toolRef, authorization.toolRotationRef ?? null)
    || (toolRef && (!intent || !same(toolRef, intent.infraReceiptRef)
      || Object.keys(toolRef).sort().join(',') !== 'sha256,uri'
      || !/^gs:\/\/jenfu-platform-prod-orgmaster-release\/receipts\/tool-rotations\/[a-f0-9]{40}\/app-infra\.json$/u.test(toolRef.uri ?? '')
      || !/^[a-f0-9]{64}$/u.test(toolRef.sha256 ?? '')))) fail('APP_ADMIN_FULL_AUTHORITY_INVALID')
  return { releaseMode: APP_ADMIN_FULL_MODE, remediation: APP_ADMIN_FULL_REMEDIATION }
}
