import { assertReleaseNoticeAppend } from './dev025-release-notice-append.mjs'
import { AI_ACCESS_MODE, EFFECTIVE_MODE, NOTICE_MODE, noticeAuthority } from './dev025-release-notice-contract.mjs'
import { AI_CONNECTION_MODE, AI_CONNECTION_SLICE, AI_PRODUCTION_ENV, assertAiConnectionAppend, assertAiRuntimeAppend } from './dev074-ai-connection-migration.mjs'
import { verifyPairedAuthority, assertProjetNameDeploymentAuthority, assertAiDeploymentAuthority } from './dev074-smoke-continuation.mjs'
import { LOGIN_PERFORMANCE_ENTRIES, LOGIN_PERFORMANCE_ENTRY, LOGIN_PERFORMANCE_MODE, LOGIN_PERFORMANCE_SLICE, assertLoginPerformanceEntries, assertLoginPerformanceAppend, assertLoginPerformanceReleaseAuthority } from './dev057-login-performance-migration.mjs'
import { GOVERNANCE_READ_MODE, GOVERNANCE_READ_SLICE, assertGovernanceReadAppend, assertGovernanceReadReleaseAuthority } from './dev057-governance-read-migration.mjs'
import { ERP_EXPENSE_MODE, ERP_EXPENSE_SLICE, assertErpExpenseAppend, assertErpExpenseReleaseAuthority } from './dev057-erp-expense-migration.mjs'
import { UNIFIED_ROOT_MODE, UNIFIED_ROOT_SLICE, assertUnifiedRootAppend, assertUnifiedRootReleaseAuthority } from './dev070-unified-root-migration.mjs'
import { PROJET_NAME_MODE, PROJET_NAME_SLICE, assertProjetNameAppend } from './dev057-projet-name-migration.mjs'
import { EMPLOYEE_DEADLINE_MODE, EMPLOYEE_DEADLINE_SLICE, assertCurrentOrgmasterMigrationEntries, assertEmployeeDeadlineAppend, assertEmployeeDeadlineReleaseAuthority, PROJET_SIGNIN_MODE, PROJET_SIGNIN_SLICE, assertProjetSigninAppend, assertProjetSigninReleaseAuthority } from './dev057-projet-signin-migration.mjs'
import { UNIFIED_PDM_MODE, UNIFIED_PDM_SLICE, assertUnifiedPdmAppend, assertUnifiedPdmReleaseAuthority } from './dev057-unified-pdm-migration.mjs'
import { CENTRAL_EMPLOYEE_MODE, CENTRAL_EMPLOYEE_SLICE, assertCentralEmployeeAppend, assertCentralEmployeeReleaseAuthority } from "./dev057-central-employee-migration.mjs"
import { APP_ADMIN_FULL_ENTRIES, APP_ADMIN_FULL_MODE, APP_ADMIN_FULL_SLICE, APP_ADMIN_FULL_REMEDIATION, assertAppAdminFullEntries, assertAppAdminFullAppend, assertAppAdminFullReleaseAuthority } from './dev070-app-admin-full-migration.mjs'
import { EMPLOYEE_LINK_MODE, EMPLOYEE_LINK_SLICE, assertEmployeeLinkAppend, assertEmployeeLinkReleaseAuthority } from './dev057-projed-employee-link-migration.mjs'
import { GOVERNANCE_UPDATE_ENTRIES, GOVERNANCE_UPDATE_MODE, GOVERNANCE_UPDATE_SLICE, GOVERNANCE_UPDATE_REMEDIATION, assertGovernanceUpdateEntries, assertGovernanceUpdateAppend, assertGovernanceUpdateReleaseAuthority } from './dev070-governance-update-migration.mjs'
import { GREASE_ADMIN_ENTRY, GREASE_ADMIN_MODE, GREASE_ADMIN_SLICE, GREASE_ADMIN_REMEDIATION, assertGreaseAdminEntries, assertGreaseAdminAppend, assertGreaseAdminReleaseAuthority } from './dev038-grease-admin-migration.mjs'
import { verifyDbFreeMaintenance } from './dev038-db-free-release.mjs'
import {FULL_ACCESS_MODE,FULL_ACCESS_SLICE,assertFullAccessAppend,assertFullAccessReleaseAuthority,GREASE_TRAP_MODE,GREASE_TRAP_SLICE,assertGreaseTrapAppend,assertGreaseTrapReleaseAuthority,ADMIN_SCOPE_MODE,ADMIN_SCOPE_SLICE,assertAdminScopeAppend,assertAdminScopeReleaseAuthority,FMS_PROJECTION_CURRENT_RELEASE_MODE,assertFmsProjectionCurrentAppend,assertFmsProjectionCurrentReleaseAuthority} from './dev070-fms-projection-current-migration.mjs'
import { CANONICAL_WRITE_MODE, CANONICAL_WRITE_SLICE, assertCanonicalWriteAppend, assertCanonicalWriteReleaseAuthority } from './dev070-canonical-write-migration.mjs'
import { DEV057_USERS_RELEASE_MODE, assertDev057UsersAppend, assertDev057UsersReleaseAuthority } from './dev057-projed-users-migration.mjs'
import { dev057PreCallerRuntimeProfile, isDev057CallerEnvironmentAppend } from './dev057-projed-caller-profile.mjs'
import { DEV057_EXTERNAL_RELEASE_MODE, assertDev057ExternalAppend, assertDev057ExternalReleaseAuthority, assertDev057SchemaPredecessorRef } from './dev057-projed-external-migration.mjs'
import { assertSmokeRotationContinuation, assertSmokeInfraReuseContinuation, assertSmokeWorkflowContractCorrectionContinuation, SMOKE_WORKFLOW_CONTRACT_CORRECTION_PROFILE, readReleaseSourceFile, readSmokeReuseInfrastructureTree } from './dev057-smoke-rotation-continuation.mjs'
import { readPrincipalOnlyRepairBaseline } from './dev057-principal-forward-repair.mjs'
import { principalOnlyRollbackRevision } from './dev057-principal-only-release.mjs'
import { spawnSync } from 'node:child_process'
import {normalizeCatalogPackagingResourceTree} from './dev070-catalog-packaging-inputs.mjs'
import { DEV057_PRINCIPAL_SMOKE_BLOBS, DEV057_PRINCIPAL_SMOKE_RECIPE, isDev057PrincipalSmokeBlobTransition } from './dev057-principal-smoke-transition.mjs'
import { assertOrdinaryToolRotation, assertToolInfrastructureTransition,
  isExactPrincipalSmokeWorkflowUpdate } from './dev040-tool-image-rotation.mjs'
import { assertImmutableRef, assertRuntimeConfig, buildRuntimeConfig, canonicalize, releasePaths, resolvePlainEnvironment, sha256 } from './dev012-owner-release-runtime.mjs'
import { assertMigrationBundle } from './dev012-production-migration-runner.mjs'
import { assertDev040ReleaseIntent } from './dev040-orgmaster-independent-release.mjs'
import { assertAppArtifactReuse } from './dev040-app-artifact-reuse.mjs'
import { DEV058_RELEASE_MODE, assertDev058RolePolicyAppend, assertDev058RolePolicyAuthority } from './dev058-role-policy-migration.mjs'
import { DEV059_RELEASE_MODE, assertDev059FmsAuthorityAppend, assertDev059FmsAuthorityReleaseAuthority } from './dev059-fms-authority-migration.mjs'
import { DEV057_PROJED_RELEASE_MODE, assertDev057ProjedAppend, assertDev057ProjedReleaseAuthority } from './dev057-projed-principal-migration.mjs'
import {DEV070_RELEASE_MODE,ORGMASTER_FMS_DELIVERY_FLAG,assertDev070AdministrationAppend,assertDev070AdministrationReleaseAuthority,isFmsDeliveryAppend} from './dev070-administration-migration.mjs'
import { DEV060_RELEASE_MODE, assertDev060FmsCatalogActivationAppend, assertDev060FmsCatalogActivationReleaseAuthority } from './dev060-fms-catalog-activation-migration.mjs'
import { assertDev013L4Predecessor, dev013L4SequenceStep } from './dev013-l4-transition-sequence.mjs'
import { DEV057_CUTOVER_SOURCE_REMEDIATION, DEV057_EMPLOYEE_NUMBER_COMMAND_RECEIPT_V2_REMEDIATION, DEV057_PRINCIPAL_CONTRACT_REMEDIATION, DEV057_PRINCIPAL_GRANTS_V3_REMEDIATION, DEV057_PRINCIPAL_GRANTS_V4_REMEDIATION } from './dev057-principal-contract-release.mjs'

import { DEV014_LIFECYCLE_RUNTIME_TARGET, DEV014_PRINCIPAL_LIFECYCLE_V2_REMEDIATION, assertDev014PrincipalLifecycleV2Append, assertDev014PrincipalLifecycleV2Remediation, assertDev014PrincipalLifecycleRuntimeGuard, assertDev014PrincipalLifecycleEnablement } from './dev014-principal-lifecycle-release.mjs'

function fail(code) { throw Object.assign(new Error(code), { code }) }
const same = (a, b) => canonicalize(a) === canonicalize(b)
const H40 = /^[a-f0-9]{40}$/u
const H64 = /^[a-f0-9]{64}$/u

const CONTROLLED_IMAGE_ROTATION_SOURCE_PATHS = new Set([
  'infra/google-cloud/dev-040-production-release/migration-runner.Dockerfile',
])

// The DEV-057 cutover added two one-off, read-only operator images, one
// receipt-prefix IAM member, and the affected candidate smoke probe. Bind
// this exception to the exact reviewed blobs;
// omitting storage.tf from the fingerprint without checking its bytes would
// also admit an unrelated IAM change.
const DEV057_CUTOVER_INFRA_BLOBS = Object.freeze({
  'infra/google-cloud/dev-040-production-release/candidate-smoke.tf': { before: '93582ccdfea8cd5859adf59c57c1b17b13d1b586', after: '1add0e6508568d591faa190cabf64e2470fb620c' },
  'infra/google-cloud/dev-040-production-release/dev057-principal-pair-diagnostic.Dockerfile': { before: null, after: '8f97afa62dfb83c3ceac7a4869cd2c36feccb795' },
  'infra/google-cloud/dev-040-production-release/dev057-v4-catalog-readback.Dockerfile': { before: null, after: '66cebdc6bbd1e44fa611acfcc004ace459c1f37e' },
  'infra/google-cloud/dev-040-production-release/storage.tf': { before: '72b1eb0638c8bec9fc4229c7ad6553f41c4c0bc5', after: '6ba14e13e89780db2ae2f172e78f1f0a352b901f' },
})

export function filterControlledInfrastructureTree(bytes, additionalExcludedPaths = []) {
  const entries = normalizeCatalogPackagingResourceTree(bytes).toString('utf8').split('\0').filter(Boolean)
  if (!entries.length) fail('ROUTINE_BASELINE_SOURCE_MISSING')
  const excludedPaths = new Set([...CONTROLLED_IMAGE_ROTATION_SOURCE_PATHS, ...additionalExcludedPaths])
  const filtered = entries.filter((entry) => {
    const path = entry.split('\t').at(-1)
    return !excludedPaths.has(path)
  })
  return Buffer.from(`${filtered.join('\0')}\0`)
}

const DEV014_MANAGED_DIRECTORY_FIELDS = Object.freeze([
  'ORGMASTER_MANAGED_IDENTITY_ENABLED',
  'ORGMASTER_GOOGLE_DIRECTORY_CUSTOMER_ID',
  'ORGMASTER_GOOGLE_DIRECTORY_DOMAIN',
  'ORGMASTER_GOOGLE_DIRECTORY_DELEGATED_SUBJECT',
  'ORGMASTER_GOOGLE_DIRECTORY_DWD_SERVICE_ACCOUNT_EMAIL',
  'ORGMASTER_PLATFORM_LOGIN_CALLER_EMAIL',
  'ORGMASTER_PLATFORM_LOGIN_CALLER_SUBJECT',
])

export function assertDev013PredecessorReceipt(value, ref, profile, observedAt, currentStep) {
  return assertDev013L4Predecessor({ value, ref, profile, observedAt, currentStep })
}

// Only infrastructure/configuration inputs are reusable, not the application build or smoke results.
export function routineInfrastructureFingerprint(root, revision, appliedMigrationTail = []) {
  if (!/^[a-f0-9]{40}$/u.test(revision)) fail('ROUTINE_SOURCE_INVALID')
  const result = spawnSync('git', ['ls-tree', '-r', '-z', revision, '--',
    'infra/google-cloud/dev-040-production-release', 'config/dev-010/n1c-orgmaster.json',
  ], { cwd: root, encoding: null, windowsHide: true })
  if (result.status !== 0 || !result.stdout?.length) fail('ROUTINE_BASELINE_SOURCE_MISSING')
  const config = spawnSync('git', ['show', `${revision}:config/release/dev040-orgmaster-independent-production-v3.json`], { cwd: root, encoding: 'utf8', windowsHide: true })
  if (config.status !== 0) fail('ROUTINE_BASELINE_SOURCE_MISSING')
  const inputs = releaseInfrastructureInputs(JSON.parse(config.stdout))
  for (const { order, version, path, sourceSha256, appliedSha256 } of appliedMigrationTail) {
    inputs.migrations.entries.push({ order, version, path, sourceSha256, appliedSha256 })
  }
  return sha256(Buffer.concat([normalizeCatalogPackagingResourceTree(result.stdout), Buffer.from(canonicalize(inputs))]))
}

// Historical initialization metadata is not a provisioned infrastructure input.
// Every other profile field remains covered, including unknown future fields.
export function releaseInfrastructureInputs({ productionData, ...profile }) { return profile }

function dev013NeutralInfrastructureInputs(profile) {
  const value = structuredClone(releaseInfrastructureInputs(profile))
  delete value.migrations
  const required = value.environment?.requiredPlainEnvironmentNames ?? []
  value.environment.requiredPlainEnvironmentNames = required.filter((name) => !['ORGMASTER_JENFU_SSO_HANDOFF_MODE', 'ORGMASTER_JENFU_SSO_BROKER_ORIGIN'].includes(name))
  delete value.environment?.fixedValues?.ORGMASTER_JENFU_SSO_BROKER_ORIGIN
  delete value.environment?.controlledValues?.ORGMASTER_JENFU_SSO_HANDOFF_MODE
  if (value.environment?.controlledValues && Object.keys(value.environment.controlledValues).length === 0) delete value.environment.controlledValues
  return value
}

export function dev014PrincipalLifecycleInfrastructureInputs(profile) {
  const value = dev013NeutralInfrastructureInputs(profile)
  const field = 'ORGMASTER_PRINCIPAL_LIFECYCLE_ENABLED'
  value.environment.requiredPlainEnvironmentNames = value.environment.requiredPlainEnvironmentNames.filter(name => name !== field && !Object.hasOwn(DEV014_LIFECYCLE_RUNTIME_TARGET,name))
  for (const name of Object.keys(DEV014_LIFECYCLE_RUNTIME_TARGET)) delete value.environment.fixedValues[name]
  delete value.environment?.controlledValues?.[field]
  if (value.environment?.controlledValues && Object.keys(value.environment.controlledValues).length === 0) delete value.environment.controlledValues
  return value
}

export function controlledInfrastructureFingerprint(root, revision, additionalExcludedPaths = [], normalizeProfile = dev013NeutralInfrastructureInputs) {
  if (!/^[a-f0-9]{40}$/u.test(revision)) fail('ROUTINE_SOURCE_INVALID')
  const result = spawnSync('git', ['ls-tree', '-r', '-z', revision, '--',
    'infra/google-cloud/dev-040-production-release', 'config/dev-010/n1c-orgmaster.json',
  ], { cwd: root, encoding: null, windowsHide: true })
  if (result.status !== 0 || !result.stdout?.length) fail('ROUTINE_BASELINE_SOURCE_MISSING')
  const config = spawnSync('git', ['show', `${revision}:config/release/dev040-orgmaster-independent-production-v3.json`], { cwd: root, encoding: 'utf8', windowsHide: true })
  if (config.status !== 0) fail('ROUTINE_BASELINE_SOURCE_MISSING')
  const stableInfrastructureTree = filterControlledInfrastructureTree(result.stdout, additionalExcludedPaths)
  return sha256(Buffer.concat([stableInfrastructureTree, Buffer.from(canonicalize(normalizeProfile(JSON.parse(config.stdout))))]))
}

function revisionBlob(root, revision, file) {
  if (!/^[a-f0-9]{40}$/u.test(revision)) fail('ROUTINE_SOURCE_INVALID')
  const result = spawnSync('git', ['rev-parse', '--verify', `${revision}:${file}`], { cwd: root, encoding: 'utf8', windowsHide: true })
  return result.status === 0 ? result.stdout.trim() : null
}

export function assertSessionEmployeeProbeDelta(root, before, after) {
  const file = DEV057_PRINCIPAL_SMOKE_RECIPE
  if (revisionBlob(root, before, file) !== DEV057_PRINCIPAL_SMOKE_BLOBS.callback90s ||
      revisionBlob(root, after, file) !== DEV057_PRINCIPAL_SMOKE_BLOBS.sessionEmployee) fail('ROUTINE_INFRA_CHANGED')
  const changed = spawnSync('git', ['diff', '--no-renames', '--name-only', '-z', before, after, '--',
    'infra/google-cloud/dev-040-production-release', 'config/dev-010/n1c-orgmaster.json',
    'config/release/dev040-orgmaster-independent-production-v3.json'], { cwd: root, encoding: 'utf8', windowsHide: true })
  if (changed.status !== 0 || changed.stdout !== file + '\0') fail('ROUTINE_INFRA_CHANGED')
}

export function assertDev057CutoverInfraTransition(root, baselineRevision, sourceRevision) {
  const excludedPaths = Object.keys(DEV057_CUTOVER_INFRA_BLOBS)
  for (const [file, expected] of Object.entries(DEV057_CUTOVER_INFRA_BLOBS)) {
    if (revisionBlob(root, baselineRevision, file) !== expected.before || revisionBlob(root, sourceRevision, file) !== expected.after) fail('DEV057_CUTOVER_INFRA_DELTA_INVALID')
  }
  const before = controlledInfrastructureFingerprint(root, baselineRevision, excludedPaths)
  const after = controlledInfrastructureFingerprint(root, sourceRevision, excludedPaths)
  if (before !== after) fail('DEV057_CUTOVER_INFRA_DELTA_INVALID')
  return after
}

// Exact Principal SSO smoke/profile transition. Remaining infrastructure stays immutable.
export function assertDev057PrincipalSmokeProfileTransition(before, after) {
  const keys = ['sessionPath', 'candidateSmokeMode', 'sessionMode', 'brokerOrigin']
  const select = (profile) => Object.fromEntries(keys.filter((key) => Object.hasOwn(profile.verification, key)).map((key) => [key, profile.verification[key]]))
  if (!same(select(before), { sessionPath: '/api/auth/firebase/session', candidateSmokeMode: 'WORKFLOWS_INTERNAL_OIDC_V1' })
    || !same(select(after), { candidateSmokeMode: 'WORKFLOWS_INTERNAL_OIDC_V2_PRINCIPAL_SSO', sessionMode: 'PLATFORM_SSO_V2', brokerOrigin: 'https://jenfu-platform-prod-9536592944.asia-east1.run.app' })) fail('DEV057_PRINCIPAL_SMOKE_INFRA_DELTA_INVALID')
  if (!same(principalSmokeInfrastructureInputs(before), principalSmokeInfrastructureInputs(after))) fail('DEV057_PRINCIPAL_SMOKE_INFRA_DELTA_INVALID')
}

function principalSmokeInfrastructureInputs(profile) {
  const value = dev013NeutralInfrastructureInputs(profile)
  for (const key of ['sessionPath', 'candidateSmokeMode', 'sessionMode', 'brokerOrigin']) delete value.verification[key]
  return value
}

// Sealed historical transition, cookie-contract correction, and the managed
// login-intent correction required by the current Platform session contract.
export function assertDev057PrincipalSmokeBlobTransition(before, after) {
  if (!isDev057PrincipalSmokeBlobTransition(before, after)) fail('DEV057_PRINCIPAL_SMOKE_INFRA_DELTA_INVALID')
}

// This read-only operator recipe correction changes only the packaged pinned
// consumer catalog; it does not change any provisioned resource or runner.
export function assertDev057CatalogReadbackPackagingTransition(before, after) {
  if (before !== '66cebdc6bbd1e44fa611acfcc004ace459c1f37e'
    || after !== '464590365d2e0607f46eeadee8b819b01116748a') {
    fail('DEV057_CATALOG_PACKAGING_DELTA_INVALID')
  }
}
export function assertDev057PrincipalSmokeInfraTransition(root, baselineRevision, sourceRevision) {
  const file = 'infra/google-cloud/dev-040-production-release/candidate-smoke.tf'
  const beforeBlob = revisionBlob(root, baselineRevision, file)
  const afterBlob = revisionBlob(root, sourceRevision, file)
  assertDev057PrincipalSmokeBlobTransition(beforeBlob, afterBlob)
  const readProfile = (revision) => {
    const result = spawnSync('git', ['show', revision + ':config/release/dev040-orgmaster-independent-production-v3.json'], { cwd: root, encoding: 'utf8', windowsHide: true })
    if (result.status !== 0) fail('ROUTINE_BASELINE_SOURCE_MISSING')
    return JSON.parse(result.stdout)
  }
  if (beforeBlob === 'b8d6b8a92a044bcd59e11efd8a6c0f7f2e319b55') {
    if (!same(readProfile(baselineRevision), readProfile(sourceRevision))) fail('DEV057_PRINCIPAL_SMOKE_INFRA_DELTA_INVALID')
  } else {
    assertDev057PrincipalSmokeProfileTransition(readProfile(baselineRevision), readProfile(sourceRevision))
  }
  const recoveryFile = 'infra/google-cloud/dev-040-production-release/principal-only-recovery.Dockerfile'
  const excludedPaths = [file]
  const beforeRecovery = revisionBlob(root, baselineRevision, recoveryFile)
  const afterRecovery = revisionBlob(root, sourceRevision, recoveryFile)
  if (beforeRecovery !== afterRecovery) {
    if (beforeRecovery !== null || afterRecovery !== '89230d38d497ddd10057bb916273897a7b8324d2') fail('DEV057_PRINCIPAL_SMOKE_INFRA_DELTA_INVALID')
    excludedPaths.push(recoveryFile)
  }
  const catalogRecipe = 'infra/google-cloud/dev-040-production-release/dev057-v4-catalog-readback.Dockerfile'
  const beforeCatalogRecipe = revisionBlob(root, baselineRevision, catalogRecipe)
  const afterCatalogRecipe = revisionBlob(root, sourceRevision, catalogRecipe)
  if (beforeCatalogRecipe !== afterCatalogRecipe) {
    assertDev057CatalogReadbackPackagingTransition(beforeCatalogRecipe, afterCatalogRecipe)
    excludedPaths.push(catalogRecipe)
  }
  const before = controlledInfrastructureFingerprint(root, baselineRevision, excludedPaths, principalSmokeInfrastructureInputs)
  const after = controlledInfrastructureFingerprint(root, sourceRevision, excludedPaths, principalSmokeInfrastructureInputs)
  if (before !== after) fail('DEV057_PRINCIPAL_SMOKE_INFRA_DELTA_INVALID')
  return after
}

function assertSealedStage(value, profile, intent, stage) {
  const { receiptSha256, ...core } = value ?? {}
  if (value?.schemaVersion !== 'jenfu.dev012.stage-receipt.v1' || value.ownerApplicationId !== profile.application.id || value.releaseId !== intent.releaseId || value.sourceRevision !== intent.sourceRevision || value.stage !== stage || value.status !== 'PASS' || receiptSha256 !== sha256(canonicalize(core))) fail('ROUTINE_BASELINE_RECEIPT_INVALID')
}

export function assertRoutineMigrationUnchanged(before, after) {
  const stable = ({ sourceRevision, manifestSha256, ...inputs }) => inputs
  if (!same(stable(before), stable(after))) fail('ROUTINE_MIGRATION_CHANGED')
  return sha256(canonicalize(stable(after)))
}

// The 093 migration-only run left control/active at the 090 application.
// This checkpoint applies only to that immutable RELEASED intent. Subsequent
// application baselines carry their own migration evidence as usual.
const releaseBucket = 'gs://jenfu-platform-prod-orgmaster-release'
const applied093Source = '4c6423d231a2893aad79a985b0e20309fa89ce62'
const applied093Manifest = 'c0914a6b067474732eeb18160bacac9a1d2bbfd71fec2fc54b578448327a407f'
const released090Ref = {
  uri: releaseBucket + '/receipts/releases/ORGMASTER-REL-20261210071625000-19DCBDE/release-intent.json',
  sha256: 'd888d37dac09cc2b171f8562cbffde1863653250cf973391122b49eb6dcf5fe1',
}
const applied093ReceiptRef = {
  uri: releaseBucket + '/receipts/releases/ORGMASTER-REL-20261211054130811-4C6423D/5cdb41fac0614315c408bd4541bc53f38dba9bf9fdf4c2074a013b66671020c3/migrate.json',
  sha256: '1e740abaf02f2341951f2c4e8e2975a232dd57cfcc70000e4de7126665906031',
}
const applied093BundleRef = {
  uri: releaseBucket + '/source/migration-bundles/' + applied093Source + '/' + applied093Manifest + '.json',
  sha256: '35004280b6f36f7413b8a69bbb8dcc36426d1b7da9c48cee85b85138c6c7376f',
}

export async function readRoutineAppliedSchema({ profile, transport, baselineIntentRef, releasedBundle }) {
  if (!same(baselineIntentRef, released090Ref)) return null
  const bucket = profile.artifact.releaseBucket
  const [receipt, bundle] = await Promise.all([
    transport.readJson(applied093ReceiptRef, bucket, ['receipts']),
    transport.readJson(applied093BundleRef, bucket, [profile.artifact.migrationBundlePrefix]),
  ])
  const { assertMigrationReceipt } = await import('./dev012-owner-stage-executor.mjs')
  assertMigrationReceipt(receipt.value, profile, { sourceRevision: applied093Source, migrationManifestSha256: applied093Manifest },
    { allowForward: true, forwardPlan: { releaseMode: EMPLOYEE_DEADLINE_MODE, pendingMigrationCount: 1 } })
  assertMigrationBundle(bundle.value, { sourceRevision: applied093Source, bytes: bundle.bytes, bundleSha256: applied093BundleRef.sha256,
    target: { ownerApplicationId: profile.application.id, ledger: profile.migrations.ledger, baselineCount: profile.migrations.baselineCount } })
  if (bundle.value.manifestSha256 !== receipt.value.manifestSha256) fail('ROUTINE_BASELINE_MIGRATION_INVALID')
  assertCurrentOrgmasterMigrationEntries(bundle.value.entries)
  // The RELEASED prefix must match in full, including SQL bytes and both hashes.
  assertRoutineMigrationUnchanged(releasedBundle, { ...bundle.value, entries: bundle.value.entries.slice(0, -2) })
  return { bundle: bundle.value, migrationReceiptRef: receipt.ref, migrationBundleRef: bundle.ref }
}

export function assertDev013ControlledMigrationAppend(before, after) {
  const staticInputs = ({ sourceRevision, manifestSha256, entries, ...inputs }) => inputs
  const migrationInputs = ({ sourceRevision, manifestSha256, ...inputs }) => inputs
  if (!same(staticInputs(before), staticInputs(after)) || before.baselineCount !== 10 || before.entries?.length !== 11 || after.entries?.length !== 15) fail('DEV013_MIGRATION_APPEND_INVALID')
  if (!same(before.entries, after.entries.slice(0, before.entries.length))) fail('DEV013_MIGRATION_APPEND_INVALID')
  const expected = [
    ['dev047-orgmaster-012', 'db/migrations/012_dev047_managed_identity_bridge.sql', '87d49746d4c34fafadb877225f43f568256023f6572095696399b927c2af6dff', '892b7429dec215f859ef5eecb34d515d05559077a1a49324c3af1e9f4e5865d6'],
    ['dev049-orgmaster-013', 'db/migrations/013_dev049_existing_google_primary_account_link.sql', '0518b9d594457fde706cfc007dfa3538b2827256c753dce8ba5f994139716319', 'a13198ec053e928e82ebe3450d07bd46b351b5e6c950eb6deeb4d653d24fbf21'],
    ['dev050-orgmaster-014', 'db/migrations/014_dev050_orgmaster_session_admission.sql', '11d6f93916f7668890dc6e17fab27244ed87f35353bb9957374702725fd52bfd', '29bcd05fae8f9ac97e1927359c3aec2f3b4dcda574cdc25baa68662fc2241a84'],
    ['dev013-orgmaster-015', 'db/migrations/015_dev013_restore_runtime_session_dml.sql', 'd3a17f752b89138f4d636d1b21ae5a69a5ae29dc64960c61307398d7a234cc08', 'a5860ee157e87c87b9654e0151c156d9ddd0b06f3f46cf4380f5ddb8a6126b7f'],
  ]
  const appended = after.entries.slice(before.entries.length)
  if (!same(appended.map((entry) => [entry.version, entry.path, entry.sourceSha256, entry.appliedSha256]), expected)) fail('DEV013_MIGRATION_APPEND_INVALID')
  return { migrationDisposition: 'FORWARD_APPLY', pendingMigrationCount: appended.length, migrationInputsSha256: sha256(canonicalize(migrationInputs(after))) }
}

export function assertDev014ContractMigrationAppend(before, after) {
  const staticInputs = ({ sourceRevision, manifestSha256, entries, ...inputs }) => inputs
  const migrationInputs = ({ sourceRevision, manifestSha256, ...inputs }) => inputs
  if (!same(staticInputs(before), staticInputs(after)) || before.baselineCount !== 10 || before.entries?.length !== 15 || after.entries?.length !== 16) fail('DEV014_CONTRACT_MIGRATION_APPEND_INVALID')
  if (!same(before.entries, after.entries.slice(0, before.entries.length))) fail('DEV014_CONTRACT_MIGRATION_APPEND_INVALID')
  const appended = after.entries[15]
  const expected = [
    'dev014-orgmaster-016',
    'db/migrations/016_dev014_managed_identity_lifecycle_contract.sql',
    '447acb8ce030495cae20ac1d22be005ea265be75893676d165502c409c3db185',
    'a25aae3dd8c86af2ec5cfb5f943d97dd47d4d4934a230bc8838ebe1365065790',
  ]
  if (!same([appended.version, appended.path, appended.sourceSha256, appended.appliedSha256], expected)) fail('DEV014_CONTRACT_MIGRATION_APPEND_INVALID')
  return { migrationDisposition: 'FORWARD_APPLY', pendingMigrationCount: 1, migrationInputsSha256: sha256(canonicalize(migrationInputs(after))) }
}

export function assertDev014ApplicationRegistrationAppend(before, after) {
  const staticInputs = ({ sourceRevision, manifestSha256, entries, ...inputs }) => inputs
  const migrationInputs = ({ sourceRevision, manifestSha256, ...inputs }) => inputs
  if (!same(staticInputs(before), staticInputs(after)) || before.baselineCount !== 10 || before.entries?.length !== 16 || after.entries?.length !== 17) fail('DEV014_APPLICATION_REGISTRATION_APPEND_INVALID')
  if (!same(before.entries, after.entries.slice(0, before.entries.length))) fail('DEV014_APPLICATION_REGISTRATION_APPEND_INVALID')
  const appended = after.entries[16]
  const expected = [
    'dev014-orgmaster-017',
    'db/migrations/017_dev014_invalidation_application_registration.sql',
    '9d34f7047b536251a3125ddf77a1fd6d9c47b24868e13f4cbebed6b89d676643',
    '26a9c6a272e23390b65580a63d92d23fe4d005b88539c06cb4a650bb15a17efe',
  ]
  if (!same([appended.version, appended.path, appended.sourceSha256, appended.appliedSha256], expected)) fail('DEV014_APPLICATION_REGISTRATION_APPEND_INVALID')
  return { migrationDisposition: 'FORWARD_APPLY', pendingMigrationCount: 1, migrationInputsSha256: sha256(canonicalize(migrationInputs(after))) }
}

export function assertDev014ActivationContractAppend(before, after) {
  const staticInputs = ({ sourceRevision, manifestSha256, entries, ...inputs }) => inputs
  const migrationInputs = ({ sourceRevision, manifestSha256, ...inputs }) => inputs
  if (!same(staticInputs(before), staticInputs(after)) || before.baselineCount !== 10 || before.entries?.length !== 18 || after.entries?.length !== 19) fail('DEV014_ACTIVATION_CONTRACT_APPEND_INVALID')
  if (!same(before.entries, after.entries.slice(0, before.entries.length))) fail('DEV014_ACTIVATION_CONTRACT_APPEND_INVALID')
  const appended = after.entries[18]
  const expected = [
    'dev014-orgmaster-019',
    'db/migrations/019_dev014_workspace_revision_contract.sql',
    'ac8c9e04edf208613e2291ab227a5e13b5ecdcc386820b75a31afdef1e3a8ede',
    'ff5d792916d0b1576e0c8ed9db35d4943c1352b57897d57c38853f2e41d8af36',
  ]
  if (!same([appended.version, appended.path, appended.sourceSha256, appended.appliedSha256], expected)) fail('DEV014_ACTIVATION_CONTRACT_APPEND_INVALID')
  return { migrationDisposition: 'FORWARD_APPLY', pendingMigrationCount: 1, migrationInputsSha256: sha256(canonicalize(migrationInputs(after))) }
}

export function assertDev014ProjectionContractAppend(before, after) {
  const staticInputs = ({ sourceRevision, manifestSha256, entries, ...inputs }) => inputs
  const migrationInputs = ({ sourceRevision, manifestSha256, ...inputs }) => inputs
  if (!same(staticInputs(before), staticInputs(after)) || before.baselineCount !== 10 || before.entries?.length !== 19 || after.entries?.length !== 20) fail('DEV014_PROJECTION_CONTRACT_APPEND_INVALID')
  if (!same(before.entries, after.entries.slice(0, before.entries.length))) fail('DEV014_PROJECTION_CONTRACT_APPEND_INVALID')
  const appended = after.entries[19]
  const expected = [
    'dev014-orgmaster-020',
    'db/migrations/020_dev014_current_projection_contract.sql',
    '8bcf7f1528e581e281436efe509c26f845657be2d1767c500460f56ccd538d82',
    'b42426e7da0589012e6d4496a029524842dbd92e0e8314e67ecb8e655d191aa5',
  ]
  if (!same([appended.version, appended.path, appended.sourceSha256, appended.appliedSha256], expected)) fail('DEV014_PROJECTION_CONTRACT_APPEND_INVALID')
  return { migrationDisposition: 'FORWARD_APPLY', pendingMigrationCount: 1, migrationInputsSha256: sha256(canonicalize(migrationInputs(after))) }
}

export function assertDev057WriterFenceAppend(before, after) {
  const staticInputs = ({ sourceRevision, manifestSha256, entries, ...inputs }) => inputs
  const migrationInputs = ({ sourceRevision, manifestSha256, ...inputs }) => inputs
  if (!same(staticInputs(before), staticInputs(after)) || before.baselineCount !== 10 || before.entries?.length !== 20 || after.entries?.length !== 21) fail('DEV057_WRITER_FENCE_APPEND_INVALID')
  if (!same(before.entries, after.entries.slice(0, before.entries.length))) fail('DEV057_WRITER_FENCE_APPEND_INVALID')
  const appended = after.entries[20]
  const expected = [
    'dev057-orgmaster-021',
    'db/migrations/021_dev057_identity_grant_writer_fence.sql',
    '9c925bd36b357ef2d3997eb362cbbef566fbd4308acd22e647b72d1f2adb3d5e',
    'c8d9b2aa02988a6b0094795b392532548f3bb7e7b51112e752355fd616334a22',
  ]
  if (!same([appended.version, appended.path, appended.sourceSha256, appended.appliedSha256], expected)) fail('DEV057_WRITER_FENCE_APPEND_INVALID')
  return { migrationDisposition: 'FORWARD_APPLY', pendingMigrationCount: 1, migrationInputsSha256: sha256(canonicalize(migrationInputs(after))) }
}

export function assertDev057PrincipalContractAppend(before, after) {
  const staticInputs = ({ sourceRevision, manifestSha256, entries, ...inputs }) => inputs
  const migrationInputs = ({ sourceRevision, manifestSha256, ...inputs }) => inputs
  if (!same(staticInputs(before), staticInputs(after)) || before.baselineCount !== 10 || before.entries?.length !== 21 || after.entries?.length !== 26) fail('DEV057_PRINCIPAL_CONTRACT_APPEND_INVALID')
  if (!same(before.entries, after.entries.slice(0, before.entries.length))) fail('DEV057_PRINCIPAL_CONTRACT_APPEND_INVALID')
  const expected = [
    ['dev014-orgmaster-022', 'db/migrations/022_dev014_managed_login_session_admission.sql', 'af32dce7cac09c5319823b727b131ea23e84d6c0cd52250d93d7b93d9996b5c2', '0aa3e42451e362ee3ceab2dd0dfadb34769484c1cc7b4f58a312721e0392d1f1'],
    ['dev014-orgmaster-023', 'db/migrations/023_dev014_authority_principal_projection_contract.sql', '0a4ade661d396d93fda7a37e4020bda5454199d505d674d3e1e49cccd5aa5b83', '930732039941c6633382cbf5703d28f8cceef0d1c004a0f8a26ab7df4dbbd5c3'],
    ['dev057-orgmaster-024', 'db/migrations/024_dev057_principal_identity_invariants.sql', '4fdd1dea344ecbe593c8cd009445e0bd2f43d21b08764929424fb9b81e2f7879', '449760cf1e633d823a8245d238deaea3f24371ec2e3e4f1fe3075984ecb87102'],
    ['dev057-orgmaster-025', 'db/migrations/025_dev057_ai_pdm_principal_effective_grants_v2.sql', '0a7e3c317398fb73f1388b8d863ef2ed994a9e92839ef94e88ff256292b60061', '36176113c000bea1d0a44d2b4330786d18bbed853b41a5070992272a21c5f1f7'],
    ['dev057-orgmaster-026', 'db/migrations/026_dev057_session_principal_policy_path.sql', '8c212f32da3350f0e81b6fd0b9c19c19abbea793bda789ff1d4fa3dc60538322', 'e618dda50720dff23a4bd1aeb9a463cf323ff924637407f89ad75a8f26ff9fde'],
  ]
  const appended = after.entries.slice(before.entries.length)
  if (!same(appended.map((entry) => [entry.version, entry.path, entry.sourceSha256, entry.appliedSha256]), expected)) fail('DEV057_PRINCIPAL_CONTRACT_APPEND_INVALID')
  return { migrationDisposition: 'FORWARD_APPLY', pendingMigrationCount: 5, migrationInputsSha256: sha256(canonicalize(migrationInputs(after))) }
}

export function assertDev057CutoverSourceAppend(before, after) {
  const staticInputs = ({ sourceRevision, manifestSha256, entries, ...inputs }) => inputs
  const migrationInputs = ({ sourceRevision, manifestSha256, ...inputs }) => inputs
  if (!same(staticInputs(before), staticInputs(after)) || before.baselineCount !== 10 || before.entries?.length !== 26 || after.entries?.length !== 27) fail('DEV057_CUTOVER_SOURCE_APPEND_INVALID')
  if (!same(before.entries, after.entries.slice(0, 26))) fail('DEV057_CUTOVER_SOURCE_APPEND_INVALID')
  const expected = ['dev057-orgmaster-027', 'db/migrations/027_dev057_principal_cutover_source_manifest.sql', '7f42789257264e3a1587e9648e04319f3963fe0c02f6c914555175c53373728a', 'ed0923f1dabc808f3f6c48354a2a4677481e80a7e3df085d5ee70168573f052b']
  const entry = after.entries[26]
  if (!same([entry.version, entry.path, entry.sourceSha256, entry.appliedSha256], expected)) fail('DEV057_CUTOVER_SOURCE_APPEND_INVALID')
  return { migrationDisposition: 'FORWARD_APPLY', pendingMigrationCount: 1, migrationInputsSha256: sha256(canonicalize(migrationInputs(after))) }
}

export function assertDev057PrincipalGrantsV3Append(before, after) {
  const staticInputs = ({ sourceRevision, manifestSha256, entries, ...inputs }) => inputs
  const migrationInputs = ({ sourceRevision, manifestSha256, ...inputs }) => inputs
  if (!same(staticInputs(before), staticInputs(after)) || before.baselineCount !== 10 || before.entries?.length !== 27 || after.entries?.length !== 28) fail('DEV057_PRINCIPAL_GRANTS_V3_APPEND_INVALID')
  if (!same(before.entries, after.entries.slice(0, 27))) fail('DEV057_PRINCIPAL_GRANTS_V3_APPEND_INVALID')
  const expected = ['dev057-orgmaster-028', 'db/migrations/028_dev057_ai_pdm_principal_effective_grants_v3.sql', '31ad125e71f3a749f5fc4bf17e87dec93eb8be2aab221e83b78e5830f88c7178', 'cae899c3e9c498e4dd0c2d21686e42eb5f0eb2b47de8f80766c7e4891a6a5a68']
  const entry = after.entries[27]
  if (!same([entry.version, entry.path, entry.sourceSha256, entry.appliedSha256], expected)) fail('DEV057_PRINCIPAL_GRANTS_V3_APPEND_INVALID')
  return { migrationDisposition: 'FORWARD_APPLY', pendingMigrationCount: 1, migrationInputsSha256: sha256(canonicalize(migrationInputs(after))) }
}

export function assertDev057PrincipalGrantsV4Append(before, after) {
  const staticInputs = ({ sourceRevision, manifestSha256, entries, ...inputs }) => inputs
  const migrationInputs = ({ sourceRevision, manifestSha256, ...inputs }) => inputs
  if (!same(staticInputs(before), staticInputs(after)) || before.baselineCount !== 10 || before.entries?.length !== 28 || after.entries?.length !== 29) fail('DEV057_PRINCIPAL_GRANTS_V4_APPEND_INVALID')
  if (!same(before.entries, after.entries.slice(0, 28))) fail('DEV057_PRINCIPAL_GRANTS_V4_APPEND_INVALID')
  const expected = ["dev057-orgmaster-029","db/migrations/029_dev057_human_business_principal_grants_v4.sql","b3baacbe899a7676986bbd3e52622041801d8e8d693c4bd5e6d5e2e291567b0e","eaddde67a24255bf9849f3f6c4bc388cebf21732a0252a5d2313f9502ddf8d83"]
  const entry = after.entries[28]
  if (!same([entry.version, entry.path, entry.sourceSha256, entry.appliedSha256], expected)) fail('DEV057_PRINCIPAL_GRANTS_V4_APPEND_INVALID')
  return { migrationDisposition: 'FORWARD_APPLY', pendingMigrationCount: 1, migrationInputsSha256: sha256(canonicalize(migrationInputs(after))) }
}

export function assertDev057EmployeeNumberCommandReceiptV2Append(before, after) {
  const staticInputs = ({ sourceRevision, manifestSha256, entries, ...inputs }) => inputs
  const migrationInputs = ({ sourceRevision, manifestSha256, ...inputs }) => inputs
  const remediation = DEV057_EMPLOYEE_NUMBER_COMMAND_RECEIPT_V2_REMEDIATION
  if (!same(staticInputs(before), staticInputs(after)) || before.baselineCount !== 10 || before.entries?.length !== 29 || after.entries?.length !== 30) fail('DEV057_EMPLOYEE_NUMBER_COMMAND_RECEIPT_V2_APPEND_INVALID')
  if (!same(before.entries, after.entries.slice(0, 29))) fail('DEV057_EMPLOYEE_NUMBER_COMMAND_RECEIPT_V2_APPEND_INVALID')
  const entry = after.entries[29]
  if (!same([entry.version, entry.path, entry.sourceSha256, entry.appliedSha256], [remediation.migrationVersion, remediation.migrationPath, remediation.sourceSha256, remediation.appliedSha256])) fail('DEV057_EMPLOYEE_NUMBER_COMMAND_RECEIPT_V2_APPEND_INVALID')
  return { migrationDisposition: 'FORWARD_APPLY', pendingMigrationCount: 1, migrationInputsSha256: sha256(canonicalize(migrationInputs(after))) }
}

export function assertDev014ManagedPrincipalProjectionAppend(before, after) {
  const staticInputs = ({ sourceRevision, manifestSha256, entries, ...inputs }) => inputs
  const migrationInputs = ({ sourceRevision, manifestSha256, ...inputs }) => inputs
  if (!same(staticInputs(before), staticInputs(after)) || before.baselineCount !== 10 || before.entries?.length !== 21 || after.entries?.length !== 23) fail('DEV014_MANAGED_PRINCIPAL_PROJECTION_APPEND_INVALID')
  if (!same(before.entries, after.entries.slice(0, before.entries.length))) fail('DEV014_MANAGED_PRINCIPAL_PROJECTION_APPEND_INVALID')
  const expected = [
    ['dev014-orgmaster-022', 'db/migrations/022_dev014_managed_login_session_admission.sql', 'af32dce7cac09c5319823b727b131ea23e84d6c0cd52250d93d7b93d9996b5c2', '0aa3e42451e362ee3ceab2dd0dfadb34769484c1cc7b4f58a312721e0392d1f1'],
    ['dev014-orgmaster-023', 'db/migrations/023_dev014_authority_principal_projection_contract.sql', '0a4ade661d396d93fda7a37e4020bda5454199d505d674d3e1e49cccd5aa5b83', '930732039941c6633382cbf5703d28f8cceef0d1c004a0f8a26ab7df4dbbd5c3'],
  ]
  const appended = after.entries.slice(before.entries.length)
  if (!same(appended.map((entry) => [entry.version, entry.path, entry.sourceSha256, entry.appliedSha256]), expected)) fail('DEV014_MANAGED_PRINCIPAL_PROJECTION_APPEND_INVALID')
  return { migrationDisposition: 'FORWARD_APPLY', pendingMigrationCount: appended.length, migrationInputsSha256: sha256(canonicalize(migrationInputs(after))) }
}

export function assertDev014ActivationContractRemediation(readiness, authorization) {
  const remediation = {
    kind: 'LOGIN_FIXTURE_EMPLOYEE_ACTIVATION_CONTRACT',
    migrationVersion: 'dev014-orgmaster-019',
    functionSignature: 'orgmaster_core.assert_employee_activation_v1(text,text)',
    viewSignature: 'orgmaster_core.v_current_workspace_employees_v1',
    employeeIds: ['01a0c82b-11c6-77ab-887f-58df9d243e63', '01a0c82b-372c-7d20-ba3b-6e3b892d2f63'],
  }
  if (authorization?.schemaVersion !== 'orgmaster.routine-release-authorization.v1'
    || authorization.authorizationBasis !== 'OPERATOR_INVOKED_DEPLOY_PRODUCTION'
    || authorization.devId !== 'DEV-014' || authorization.slice !== '014-LOGIN-FIXTURE-CONTRACT'
    || readiness?.schemaVersion !== 'orgmaster.routine-release-readiness.v1'
    || readiness.devId !== 'DEV-014' || readiness.slice !== '014-LOGIN-FIXTURE-CONTRACT'
    || !same(authorization.remediation, remediation) || !same(readiness.remediation, remediation)) fail('DEV014_ACTIVATION_CONTRACT_AUTHORITY_INVALID')
  return { releaseMode: 'DEV014_ACTIVATION_CONTRACT_REMEDIATION', remediation }
}

export function assertDev014ProjectionContractRemediation(readiness, authorization) {
  const remediation = {
    kind: 'CURRENT_PROJECTION_CONTRACT_CORRECTION',
    migrationVersion: 'dev014-orgmaster-020',
    contractViews: [
      'orgmaster_contract.v_ai_pdm_entitlement_authority_v1',
      'orgmaster_contract.v_ai_pdm_effective_role_assignments_v1',
      'orgmaster_contract.v_portal_app_visibility_v1',
    ],
    applicationId: 'ai-pdm',
  }
  if (authorization?.schemaVersion !== 'orgmaster.routine-release-authorization.v1'
    || authorization.authorizationBasis !== 'OPERATOR_INVOKED_DEPLOY_PRODUCTION'
    || authorization.devId !== 'DEV-014' || authorization.slice !== '014-PROJECTION-CONTRACT'
    || readiness?.schemaVersion !== 'orgmaster.routine-release-readiness.v1'
    || readiness.devId !== 'DEV-014' || readiness.slice !== '014-PROJECTION-CONTRACT'
    || !same(authorization.remediation, remediation) || !same(readiness.remediation, remediation)) fail('DEV014_PROJECTION_CONTRACT_AUTHORITY_INVALID')
  return { releaseMode: 'DEV014_PROJECTION_CONTRACT_REMEDIATION', remediation }
}

export function assertDev057WriterFenceRemediation(readiness, authorization) {
  const remediation = {
    kind: 'IDENTITY_GRANT_WRITER_FENCE',
    migrationVersion: 'dev057-orgmaster-021',
    contractViews: ['orgmaster_contract.v_active_principal_mappings_v1', 'orgmaster_contract.v_portal_app_visibility_v1'],
    serializationRow: 'orgmaster_core.managed_identity_admission_authority.singleton',
    concurrencyCases: ['governance-publication-before-bind', 'bind-before-governance-publication'],
    applicationId: 'ai-pdm',
  }
  if (authorization?.schemaVersion !== 'orgmaster.routine-release-authorization.v1'
    || authorization.authorizationBasis !== 'OPERATOR_INVOKED_DEPLOY_PRODUCTION'
    || authorization.devId !== 'DEV-057' || authorization.slice !== '057-WRITER-FENCE'
    || readiness?.schemaVersion !== 'orgmaster.routine-release-readiness.v1'
    || readiness.devId !== 'DEV-057' || readiness.slice !== '057-WRITER-FENCE'
    || !same(authorization.remediation, remediation) || !same(readiness.remediation, remediation)) fail('DEV057_WRITER_FENCE_AUTHORITY_INVALID')
  return { releaseMode: 'DEV057_WRITER_FENCE_REMEDIATION', remediation }
}

export function assertDev057PrincipalContractRemediation(readiness, authorization) {
  const remediation = DEV057_PRINCIPAL_CONTRACT_REMEDIATION
  if (authorization?.schemaVersion !== 'orgmaster.routine-release-authorization.v1'
    || authorization.authorizationBasis !== 'OPERATOR_INVOKED_DEPLOY_PRODUCTION'
    || authorization.devId !== 'DEV-057' || authorization.slice !== '057-PRINCIPAL-CONTRACT'
    || readiness?.schemaVersion !== 'orgmaster.routine-release-readiness.v1'
    || readiness.devId !== 'DEV-057' || readiness.slice !== '057-PRINCIPAL-CONTRACT'
    || !same(authorization.remediation, remediation) || !same(readiness.remediation, remediation)) fail('DEV057_PRINCIPAL_CONTRACT_AUTHORITY_INVALID')
  return { releaseMode: 'DEV057_PRINCIPAL_CONTRACT_REMEDIATION', remediation }
}

export function assertDev057CutoverSourceRemediation(readiness, authorization) {
  const remediation = DEV057_CUTOVER_SOURCE_REMEDIATION
  if (authorization?.schemaVersion !== 'orgmaster.routine-release-authorization.v1'
    || authorization.authorizationBasis !== 'OPERATOR_INVOKED_DEPLOY_PRODUCTION'
    || authorization.devId !== 'DEV-057' || authorization.slice !== '057-CUTOVER-SOURCE'
    || readiness?.schemaVersion !== 'orgmaster.routine-release-readiness.v1'
    || readiness.devId !== 'DEV-057' || readiness.slice !== '057-CUTOVER-SOURCE'
    || !same(authorization.remediation, remediation) || !same(readiness.remediation, remediation)) fail('DEV057_CUTOVER_SOURCE_AUTHORITY_INVALID')
  return { releaseMode: 'DEV057_CUTOVER_SOURCE_REMEDIATION', remediation }
}

export function assertDev057PrincipalGrantsV3Remediation(readiness, authorization) {
  const remediation = DEV057_PRINCIPAL_GRANTS_V3_REMEDIATION
  if (authorization?.schemaVersion !== 'orgmaster.routine-release-authorization.v1'
    || authorization.authorizationBasis !== 'OPERATOR_INVOKED_DEPLOY_PRODUCTION'
    || authorization.devId !== 'DEV-057' || authorization.slice !== '057-PRINCIPAL-GRANTS-V3'
    || readiness?.schemaVersion !== 'orgmaster.routine-release-readiness.v1'
    || readiness.devId !== 'DEV-057' || readiness.slice !== '057-PRINCIPAL-GRANTS-V3'
    || !same(authorization.remediation, remediation) || !same(readiness.remediation, remediation)) fail('DEV057_PRINCIPAL_GRANTS_V3_AUTHORITY_INVALID')
  return { releaseMode: 'DEV057_PRINCIPAL_GRANTS_V3_REMEDIATION', remediation }
}

export function assertDev057PrincipalGrantsV4Remediation(readiness, authorization) {
  const remediation = DEV057_PRINCIPAL_GRANTS_V4_REMEDIATION
  if (authorization?.schemaVersion !== 'orgmaster.routine-release-authorization.v1'
    || authorization.authorizationBasis !== 'OPERATOR_INVOKED_DEPLOY_PRODUCTION'
    || authorization.devId !== 'DEV-057' || authorization.slice !== '057-PRINCIPAL-GRANTS-V4'
    || readiness?.schemaVersion !== 'orgmaster.routine-release-readiness.v1'
    || readiness.devId !== 'DEV-057' || readiness.slice !== '057-PRINCIPAL-GRANTS-V4'
    || !same(authorization.remediation, remediation) || !same(readiness.remediation, remediation)) fail('DEV057_PRINCIPAL_GRANTS_V4_AUTHORITY_INVALID')
  return { releaseMode: 'DEV057_PRINCIPAL_GRANTS_V4_REMEDIATION', remediation }
}

export function assertDev057EmployeeNumberCommandReceiptV2Remediation(readiness, authorization) {
  const remediation = DEV057_EMPLOYEE_NUMBER_COMMAND_RECEIPT_V2_REMEDIATION
  if (authorization?.schemaVersion !== 'orgmaster.routine-release-authorization.v1'
    || authorization.authorizationBasis !== 'OPERATOR_INVOKED_DEPLOY_PRODUCTION'
    || authorization.devId !== 'DEV-057' || authorization.slice !== '057-EMPLOYEE-NUMBER-COMMAND-RECEIPT-V2'
    || readiness?.schemaVersion !== 'orgmaster.routine-release-readiness.v1'
    || readiness.devId !== 'DEV-057' || readiness.slice !== '057-EMPLOYEE-NUMBER-COMMAND-RECEIPT-V2'
    || !same(authorization.remediation, remediation) || !same(readiness.remediation, remediation)) fail('DEV057_EMPLOYEE_NUMBER_COMMAND_RECEIPT_V2_AUTHORITY_INVALID')
  return { releaseMode: 'DEV057_EMPLOYEE_NUMBER_COMMAND_RECEIPT_V2_REMEDIATION', remediation }
}

export function assertDev014ManagedPrincipalProjectionRemediation(readiness, authorization) {
  const remediation = {
    kind: 'MANAGED_PRINCIPAL_PROJECTION_CONTRACT_CORRECTION',
    migrationVersions: ['dev014-orgmaster-022', 'dev014-orgmaster-023'],
    producerView: 'orgmaster_contract.v_active_principal_mappings_v1',
    adapterViews: ['orgmaster_contract.v_active_principal_accounts_v1'],
    applicationId: 'ai-pdm',
    employeeIds: ['01a0c82b-11c6-77ab-887f-58df9d243e63', '01a0c82b-372c-7d20-ba3b-6e3b892d2f63'],
  }
  if (authorization?.schemaVersion !== 'orgmaster.routine-release-authorization.v1'
    || authorization.authorizationBasis !== 'OPERATOR_INVOKED_DEPLOY_PRODUCTION'
    || authorization.devId !== 'DEV-014' || authorization.slice !== '014-MANAGED-PRINCIPAL-PROJECTION'
    || readiness?.schemaVersion !== 'orgmaster.routine-release-readiness.v1'
    || readiness.devId !== 'DEV-014' || readiness.slice !== '014-MANAGED-PRINCIPAL-PROJECTION'
    || !same(authorization.remediation, remediation) || !same(readiness.remediation, remediation)) fail('DEV014_MANAGED_PRINCIPAL_PROJECTION_AUTHORITY_INVALID')
  return { releaseMode: 'DEV014_MANAGED_PRINCIPAL_PROJECTION_REMEDIATION', remediation }
}

export function assertDev014LoginFixtureCorrection(readiness, authorization) {
  const correction = {
    kind: 'LOGIN_FIXTURE_ACTIVATION_CONTRACT_CORRECTION',
    applicationId: 'ai-pdm',
    employeeIds: ['01a0c82b-11c6-77ab-887f-58df9d243e63', '01a0c82b-372c-7d20-ba3b-6e3b892d2f63'],
    infrastructureBinding: 'EXACT_RECEIPT_SOURCE_FINGERPRINT',
  }
  if (authorization?.schemaVersion !== 'orgmaster.routine-release-authorization.v1'
    || authorization.authorizationBasis !== 'OPERATOR_INVOKED_DEPLOY_PRODUCTION'
    || authorization.devId !== 'DEV-014' || authorization.slice !== '014-LOGIN-FIXTURE-CORRECTION'
    || readiness?.schemaVersion !== 'orgmaster.routine-release-readiness.v1'
    || readiness.devId !== 'DEV-014' || readiness.slice !== '014-LOGIN-FIXTURE-CORRECTION'
    || !same(authorization.correction, correction) || !same(readiness.correction, correction)) fail('DEV014_LOGIN_FIXTURE_CORRECTION_AUTHORITY_INVALID')
  return { releaseMode: 'DEV014_LOGIN_FIXTURE_CORRECTION', correction }
}

export function assertDev013MigrationInfraReceipt(value, profile, sourceRevision) {
  const { receiptSha256, ...core } = value ?? {}
  if (value?.schemaVersion !== 'jenfu.dev012.app-infra-receipt.v1' || value.ownerApplicationId !== profile.application.id || value.sourceRevision !== sourceRevision
    || value.projectId !== profile.target.projectId || value.region !== profile.target.region || value.status !== 'APPLIED' || value.releaseAuthority !== true
    || !value.migrationRunnerDigest?.startsWith(`${profile.artifact.migrationRunnerUri}@sha256:`) || receiptSha256 !== sha256(canonicalize(core))) fail('DEV013_MIGRATION_INFRA_RECEIPT_INVALID')
  return value
}

/** A completed owner image-only rotation can precede a checksum-only replay.
 * The existing complete-set Terraform gate remains the mutation authority;
 * this join admits its current-source receipt only in the default-off 031
 * correction. Runtime enablement and ordinary releases retain their gates. */
export function assertDev014LifecycleReplayInfra({ root, profile, intent, baselineIntent, infra, previousInfra, infraProfile }) {
  const keys = ['schemaVersion','ownerApplicationId','projectId','region','sourceRevision','foundationManifestSha256',
    'migrationRunnerDigest','controllerImageDigest','terraformAddressCount','terraformAddressesSha256','binaryPlanSha256',
    'planJsonSha256','stateLineage','stateSerial','stateJsonSha256','outputManifestSha256','status','releaseAuthority','evidenceScope','observedAt','receiptSha256'].sort()
  const addresses = [...(infraProfile?.stageA ?? []), ...(infraProfile?.stageBAdditional ?? [])].sort()
  if (infraProfile?.ownerApplicationId !== 'orgmaster' || infraProfile.projectId !== 'jenfu-platform-prod'
    || infraProfile.region !== 'asia-east1' || infraProfile.backendKey !== profile.state.backendKey
    || !addresses.length || new Set(addresses).size !== addresses.length
    || addresses.some(row => typeof row !== 'string')) fail('DEV014_LIFECYCLE_REPLAY_INFRA_INVALID')
  for (const [row, source] of [[infra, intent.sourceRevision], [previousInfra, baselineIntent.sourceRevision]]) {
    assertDev013MigrationInfraReceipt(row, profile, source)
    const observedKeys = Object.keys(row).sort()
    const hasRotation = row.mutationProfile === 'APP_INFRA_IMAGE_ROTATION' && row.imageRotation != null
    const recovery = row.recoveryEvidence
    if (recovery && (!same(Object.keys(recovery).sort(), ['mode','freshPlanJsonSha256','providerImagesSha256','runnerProvenanceSha256','providerBuildSha256','artifactRegistrySha256'].sort())
      || recovery.mode !== 'FINALIZE_APPLIED_IMAGE_ROTATION_NO_MUTATION'
      || Object.entries(recovery).some(([name,hash]) => name !== 'mode' && !/^[a-f0-9]{64}$/u.test(hash)))) fail('DEV014_LIFECYCLE_REPLAY_INFRA_INVALID')
    const expectedKeys = [...keys,...(hasRotation ? ['mutationProfile','imageRotation'] : []),...(recovery ? ['recoveryEvidence'] : [])].sort()
    if (!same(observedKeys, expectedKeys) || row.evidenceScope !== 'PRODUCTION_PROVIDER'
      || row.terraformAddressCount !== addresses.length || row.terraformAddressesSha256 !== sha256(canonicalize(addresses))
      || !Number.isSafeInteger(row.stateSerial) || row.stateSerial < 1
      || !/^[a-f0-9-]{20,}$/iu.test(row.stateLineage ?? '') || !Number.isFinite(Date.parse(row.observedAt))
      || ['foundationManifestSha256','binaryPlanSha256','planJsonSha256','stateJsonSha256','outputManifestSha256']
        .some(name => !/^[a-f0-9]{64}$/u.test(row[name] ?? ''))
      || !/^asia-east1-docker\.pkg\.dev\/jenfu-platform-prod\/orgmaster-release\/orgmaster-migration-runner@sha256:[a-f0-9]{64}$/u.test(row.migrationRunnerDigest ?? '')
      || !/^asia-east1-docker\.pkg\.dev\/jenfu-platform-prod\/orgmaster-release\/orgmaster-abort-controller@sha256:[a-f0-9]{64}$/u.test(row.controllerImageDigest ?? '')) fail('DEV014_LIFECYCLE_REPLAY_INFRA_INVALID')
  }
  if (['foundationManifestSha256','controllerImageDigest','terraformAddressCount','terraformAddressesSha256','stateLineage']
      .some(name => !same(infra[name], previousInfra[name]))
    || infra.stateSerial <= previousInfra.stateSerial || Date.parse(infra.observedAt) < Date.parse(previousInfra.observedAt)
    || infra.migrationRunnerDigest === previousInfra.migrationRunnerDigest) fail('DEV014_LIFECYCLE_REPLAY_INFRA_INVALID')
  const proof = infra.imageRotation
  const smokeWorkflowAddress = 'google_workflows_workflow.candidate_smoke[0]'
  const updateAddresses = Array.isArray(proof?.addressActions)
    ? proof.addressActions.filter(row => row?.[1] === 'update').map(row => row[0]) : []
  const hasSmokeWorkflowUpdate = updateAddresses.includes(smokeWorkflowAddress)
  const expectedUpdateAddresses = ['google_cloud_run_v2_job.migration[0]',
    ...(hasSmokeWorkflowUpdate ? [smokeWorkflowAddress] : [])].sort()
  if (infra.mutationProfile !== 'APP_INFRA_IMAGE_ROTATION' || proof?.schemaVersion !== 'jenfu.dev012.image-rotation-proof.v1'
    || !same(Object.keys(proof).sort(), ['schemaVersion','sourceRevision','planJsonSha256','addressActions','updates'].sort())
    || proof.sourceRevision !== intent.sourceRevision || proof.planJsonSha256 !== infra.planJsonSha256
    || !Array.isArray(proof.addressActions) || proof.addressActions.some(row => !Array.isArray(row) || row.length !== 2
      || !['read','no-op','update'].includes(row[1]) || (row[1] === 'read' && !row[0]?.startsWith('data.')))
    || !same(proof.addressActions.map(row => row[0]).sort(), addresses)
    || !same(updateAddresses.sort(), expectedUpdateAddresses)
    || !Array.isArray(proof.updates) || proof.updates.length !== expectedUpdateAddresses.length) fail('DEV014_LIFECYCLE_REPLAY_INFRA_INVALID')
  const change = proof.updates.find(row => row.address === 'google_cloud_run_v2_job.migration[0]')
  if (!change || !same(Object.keys(change).sort(), ['address','before','after'].sort())
    || change.address !== 'google_cloud_run_v2_job.migration[0]') fail('DEV014_LIFECYCLE_REPLAY_INFRA_INVALID')
  if (hasSmokeWorkflowUpdate) {
    const workflowChange = proof.updates.find(row => row.address === smokeWorkflowAddress)
    if (!workflowChange || !same(Object.keys(workflowChange).sort(), ['address','before','after'].sort())
      || !isExactPrincipalSmokeWorkflowUpdate({ address: smokeWorkflowAddress, mode: 'managed', change: workflowChange })) {
      fail('DEV014_LIFECYCLE_REPLAY_INFRA_INVALID')
    }
    try {
      assertToolInfrastructureTransition(root, baselineIntent.sourceRevision, intent.sourceRevision,
        { allowReviewedPrincipalSmokeTransition: true })
    } catch {
      fail('DEV014_LIFECYCLE_REPLAY_INFRA_INVALID')
    }
  }
  const before = structuredClone(change.before), after = structuredClone(change.after)
  const beforeContainer = before?.template?.[0]?.template?.[0]?.containers?.[0]
  const afterContainer = after?.template?.[0]?.template?.[0]?.containers?.[0]
  if (!beforeContainer || !afterContainer || beforeContainer.image !== previousInfra.migrationRunnerDigest || afterContainer.image !== infra.migrationRunnerDigest
    || [before,after].some(row => row.name !== profile.migrations.jobName || row.project !== profile.target.projectId || row.location !== profile.target.region)) fail('DEV014_LIFECYCLE_REPLAY_INFRA_INVALID')
  beforeContainer.image = afterContainer.image = '__IMMUTABLE_IMAGE_DIGEST__'
  // Same pre-existing Terraform normalization: gcloud client metadata alone
  // may disappear; no runtime/template field is normalized or ignored.
  if (before.client === 'gcloud' && /^\d+(?:\.\d+){1,3}$/u.test(before.client_version ?? '') && after.client == null && after.client_version == null) {
    delete before.client; delete before.client_version; delete after.client; delete after.client_version
  }
  if (!same(before,after)) fail('DEV014_LIFECYCLE_REPLAY_INFRA_INVALID')
  return { disposition: 'SOURCE_MATCHED_IMAGE_ROTATION_THEN_31_ROW_NATIVE_REPLAY', migrationRunnerDigest: infra.migrationRunnerDigest }
}

export function assertRoutineRuntimeReadback(profile, runtimeConfig, revision) {
  const expected = assertRuntimeConfig(profile, runtimeConfig)
  const observed = revision.containers?.find((row) => row.name === profile.runtime.containerName)
  const expectedApp = expected.containers.find((row) => row.name === profile.runtime.containerName)
  const env = (observed?.env ?? []).filter((row) => row.name !== profile.environment.candidateOriginEnvironmentName)
  const sort = (rows) => [...rows].sort((a, b) => a.name.localeCompare(b.name))
  if (revision.serviceAccount !== expected.serviceAccount || !same(sort(env), sort(expectedApp.env))) fail('ROUTINE_RUNTIME_DRIFT')
  // The same immutable revision supplies the rest of the provider configuration; a
  // changed service template cannot silently become this routine release's baseline.
  return true
}

function assertHistoricalRuntimeReadback(profile, runtimeConfig, revision) {
  const expected = runtimeConfig?.template
  const observed = revision.containers?.find((row) => row.name === profile.runtime.containerName)
  const expectedApp = expected?.containers?.find((row) => row.name === profile.runtime.containerName)
  const env = (observed?.env ?? []).filter((row) => row.name !== profile.environment.candidateOriginEnvironmentName)
  const sort = (rows) => [...rows].sort((a, b) => a.name.localeCompare(b.name))
  if (!expected || expected.runtimeServiceAccount !== undefined || expected.serviceAccount !== profile.target.runtimeServiceAccount || !expectedApp || revision.serviceAccount !== expected.serviceAccount || !same(sort(env), sort(expectedApp.env))) fail('ROUTINE_RUNTIME_DRIFT')
  return true
}

function matchesFmsDeliveryRuntimeAppend(profile, baseline, next) {
  const flag = ORGMASTER_FMS_DELIVERY_FLAG
  if (Object.hasOwn(baseline.plainEnvironment, flag) || next.plainEnvironment?.[flag] !== 'true') return false
  assertRuntimeConfig(profile, next)
  const normalized = structuredClone(next)
  delete normalized.plainEnvironment[flag]
  const app = normalized.template.containers.find(row => row.name === profile.runtime.containerName)
  app.env = app.env.filter(row => row.name !== flag)
  normalized.serviceTemplateSha256 = sha256(canonicalize(normalized.template))
  return same(normalized, baseline)
}

function assertDev013ControlledRuntimeTransition(profile, baselineRuntime, runtimeConfig, readiness, authorization) {
  const field = 'ORGMASTER_JENFU_SSO_HANDOFF_MODE'
  const previousPlain = baselineRuntime?.plainEnvironment
  const nextPlain = runtimeConfig?.plainEnvironment
  const from = previousPlain?.[field] ?? null
  const to = nextPlain?.[field]
  const action = from === null && to === 'off' ? 'guard' : from === 'off' && to === 'on' ? 'activate' : from === 'on' && to === 'off' ? 'rollback' : null
  const expectedPlain = resolvePlainEnvironment(profile, previousPlain, { [field]: to })
  const previousControlledEnvironment = { [field]: from }
  const controlledEnvironment = { [field]: to }
  let expectedSequenceStep = null
  try { expectedSequenceStep = dev013L4SequenceStep(profile.application.id, readiness?.transition, previousControlledEnvironment, controlledEnvironment) } catch {}
  if (!action || !same(nextPlain, expectedPlain) || !same(runtimeConfig.secretVersions, baselineRuntime.secretVersions)) fail('ROUTINE_RUNTIME_CHANGED')
  assertRuntimeConfig(profile, runtimeConfig)
  const predecessor = readiness?.transition?.predecessorReceiptRef
  if (authorization?.schemaVersion !== 'jenfu.dev013.l4-owner-transition-authorization.v1' || authorization.authorizationBasis !== 'OPERATOR_INVOKED_DEV013_L4'
    || readiness?.schemaVersion !== 'jenfu.dev013.l4-owner-transition-readiness.v2' || readiness.devId !== 'DEV-013' || readiness.slice !== '013-R1' || readiness.ownerApplicationId !== profile.application.id
    || !same(readiness.sequenceStep, expectedSequenceStep) || readiness.sequenceRoot?.schemaVersion !== 'jenfu.dev013.l4-sequence-root.v2'
    || !Number.isFinite(Date.parse(readiness.observedAt)) || !Number.isFinite(Date.parse(readiness.expiresAt)) || !Number.isFinite(Date.parse(readiness.sequenceRoot.expiresAt)) || Date.parse(readiness.sequenceRoot.expiresAt) <= Date.parse(readiness.observedAt) || Date.parse(readiness.expiresAt) > Date.parse(readiness.sequenceRoot.expiresAt)
    || readiness.transition?.field !== field || readiness.transition.from !== from || readiness.transition.to !== to || readiness.transition.action !== action
    || !predecessor || canonicalize(Object.keys(predecessor).sort()) !== canonicalize(['sha256', 'uri']) || typeof predecessor.uri !== 'string' || predecessor.uri.length < 8 || !/^[a-f0-9]{64}$/u.test(predecessor.sha256 ?? '')) fail('DEV013_CONTROLLED_TRANSITION_AUTHORITY_INVALID')
  return { releaseMode: 'DEV013_CONTROLLED_ENVIRONMENT', field, from, to, action, predecessorReceiptRef: predecessor }
}

export function assertDev014ManagedDirectoryRuntimeTransition(profile, baselineRuntime, runtimeConfig, readiness, authorization) {
  const previousPlain = baselineRuntime?.plainEnvironment
  const nextPlain = runtimeConfig?.plainEnvironment
  let expectedPlain
  try { expectedPlain = resolvePlainEnvironment(profile, previousPlain, {}) } catch { fail('DEV014_RUNTIME_ACTIVATION_INVALID') }
  const activation = readiness?.activation
  const expectedActivation = {
    kind: 'MANAGED_DIRECTORY_RUNTIME_ACTIVATION',
    addedPlainEnvironmentNames: DEV014_MANAGED_DIRECTORY_FIELDS,
    directoryScope: 'https://www.googleapis.com/auth/admin.directory.user.readonly',
  }
  if (DEV014_MANAGED_DIRECTORY_FIELDS.some((name) => previousPlain?.[name] !== undefined || nextPlain?.[name] !== profile.environment?.fixedValues?.[name])
    || !same(nextPlain, expectedPlain) || !same(runtimeConfig.secretVersions, baselineRuntime.secretVersions)
    || authorization?.schemaVersion !== 'orgmaster.routine-release-authorization.v1' || authorization.authorizationBasis !== 'OPERATOR_INVOKED_DEPLOY_PRODUCTION'
    || authorization.devId !== 'DEV-014' || authorization.slice !== '014-LOGIN'
    || readiness?.schemaVersion !== 'orgmaster.routine-release-readiness.v1' || readiness.devId !== 'DEV-014' || readiness.slice !== '014-LOGIN'
    || !same(authorization.activation, expectedActivation) || !same(activation, expectedActivation)) fail('DEV014_RUNTIME_ACTIVATION_INVALID')
  assertRuntimeConfig(profile, runtimeConfig)
  return { releaseMode: 'DEV014_MANAGED_DIRECTORY_ACTIVATION', activation }
}

export function assertDev014ProducerContractRemediation(readiness, authorization) {
  const remediation = {
    kind: 'MANAGED_IDENTITY_LIFECYCLE_CONTRACT_COMPLETION',
    migrationVersion: 'dev014-orgmaster-016',
    contractVersion: 'jenfu.orgmaster-contract.managed-identity-lifecycle.v1',
    consumerApplicationId: 'platform',
  }
  if (authorization?.schemaVersion !== 'orgmaster.routine-release-authorization.v1' || authorization.authorizationBasis !== 'OPERATOR_INVOKED_DEPLOY_PRODUCTION'
    || authorization.devId !== 'DEV-014' || authorization.slice !== '014-PRODUCER-CONTRACT'
    || readiness?.schemaVersion !== 'orgmaster.routine-release-readiness.v1' || readiness.devId !== 'DEV-014' || readiness.slice !== '014-PRODUCER-CONTRACT'
    || !same(authorization.remediation, remediation) || !same(readiness.remediation, remediation)) fail('DEV014_CONTRACT_REMEDIATION_AUTHORITY_INVALID')
  return { releaseMode: 'DEV014_PRODUCER_CONTRACT_REMEDIATION', remediation }
}

export function assertDev014ApplicationRegistrationRemediation(readiness, authorization) {
  const remediation = {
    kind: 'MANAGED_IDENTITY_INVALIDATION_APPLICATION_REGISTRATION',
    migrationVersion: 'dev014-orgmaster-017',
    requiredApplications: ['ai-pdm', 'orgmaster', 'platform'],
    sourceIdFields: ['applicationId', 'id'],
  }
  if (authorization?.schemaVersion !== 'orgmaster.routine-release-authorization.v1' || authorization.authorizationBasis !== 'OPERATOR_INVOKED_DEPLOY_PRODUCTION'
    || authorization.devId !== 'DEV-014' || authorization.slice !== '014-APPLICATION-REGISTRATION'
    || readiness?.schemaVersion !== 'orgmaster.routine-release-readiness.v1' || readiness.devId !== 'DEV-014' || readiness.slice !== '014-APPLICATION-REGISTRATION'
    || !same(authorization.remediation, remediation) || !same(readiness.remediation, remediation)) fail('DEV014_APPLICATION_REGISTRATION_REMEDIATION_AUTHORITY_INVALID')
  return { releaseMode: 'DEV014_APPLICATION_REGISTRATION_REMEDIATION', remediation }
}

export async function readRoutineBaseline({ profile, transport, baselineIntentRef }) {
  const bucket = profile.artifact.releaseBucket
  assertImmutableRef(baselineIntentRef, bucket)
  const baseline = await transport.readJson(baselineIntentRef, bucket, ['receipts'])
  const intent = assertDev040ReleaseIntent(baseline.value, profile)
  const paths = releasePaths(profile, intent, baselineIntentRef.sha256)
  const read = async (uri) => {
    const result = await transport.readBytes(uri, { prefixes: ['receipts'] })
    return { ...result, value: JSON.parse(result.bytes.toString('utf8')) }
  }
  const [terminal, deployment, migration, candidate] = await Promise.all([read(paths.terminal), read(paths.deployment), read(paths.migrate), read(paths.candidate)])
  assertSealedStage(terminal.value, profile, intent, 'terminal')
  assertSealedStage(candidate.value, profile, intent, 'candidate')
  const repair = terminal.value.facts.result === 'ROLLED_BACK'
    ? await readPrincipalOnlyRepairBaseline({ profile, transport, baselineIntentRef }) : null
  if ((!repair && (terminal.value.facts.result !== 'RELEASED' || terminal.value.facts.remainingHumanAction !== 0)) || !same(candidate.value.facts.deploymentCapsuleRef, deployment.ref) || !same(candidate.value.facts.migrationReceiptRef, migration.ref) || !same(deployment.value.releaseIntentRef, baselineIntentRef) || deployment.value.sourceRevision !== intent.sourceRevision || (!repair && (terminal.value.facts.artifactDigest !== deployment.value.artifactDigest || terminal.value.facts.candidateRevision !== candidate.value.facts.candidateRevision))) fail('ROUTINE_BASELINE_NOT_RELEASED')
  if (migration.value.schemaVersion === 'jenfu.dev012.stage-receipt.v1') {
    assertSealedStage(migration.value, profile, intent, 'migrate')
    if (migration.value.facts.disposition !== 'UNCHANGED_VERIFIED' || migration.value.facts.manifestSha256 !== intent.migrationManifestSha256) fail('ROUTINE_BASELINE_MIGRATION_INVALID')
  } else if (migration.value.schemaVersion !== 'jenfu.dev012.migration-receipt.v1' || migration.value.ownerApplicationId !== profile.application.id || migration.value.sourceRevision !== intent.sourceRevision || migration.value.manifestSha256 !== intent.migrationManifestSha256 || migration.value.status !== 'PASS' || migration.value.boundaryStatus !== 'PASS') fail('ROUTINE_BASELINE_MIGRATION_INVALID')
  const bundle = await transport.readJson(deployment.value.migrationBundleRef, bucket, [profile.artifact.migrationBundlePrefix])
  assertMigrationBundle(bundle.value, { target: { ownerApplicationId: profile.application.id, ledger: profile.migrations.ledger, baselineCount: profile.migrations.baselineCount }, sourceRevision: intent.sourceRevision, bytes: bundle.bytes, bundleSha256: bundle.ref.sha256 })
  if (bundle.value.manifestSha256 !== intent.migrationManifestSha256) fail('ROUTINE_BASELINE_MIGRATION_INVALID')
  const runtime = await transport.readJson(intent.runtimeConfigRef, bucket, ['receipts'])
  return { intent, terminal, deployment, migration, candidate, bundle, runtime, repair, activeRevision: repair?.activeRevision ?? candidate.value.facts.candidateRevision }
}

// A completed schema-only predecessor is historical fact, never a RELEASED
// runtime or renewed authority. Only the sealed Principal 60->64 recipe may
// supply the schema prefix for the independently authorized external 64->65.
export function readSchemaPredecessorGitIdentity(root, sourceRevision) {
  const run = args => {
    const result = spawnSync('git', args, { cwd: root, windowsHide: true, maxBuffer: 256 * 1024 * 1024 })
    if (result.error || result.status !== 0 || !result.stdout?.length) fail('DEV057_SCHEMA_PREDECESSOR_SOURCE_UNKNOWN')
    return result.stdout
  }
  return { bytes: run(['ls-tree', '-r', '-z', '--full-tree', sourceRevision]),
    tree: run(['rev-parse', `${sourceRevision}^{tree}`]).toString('utf8').trim() }
}
export async function readDev057ExternalSchemaPredecessor({ root, profile, transport, ref, intent, baseline, readSourceIdentity }) {
  return readDev057SchemaPredecessor({ root, profile, transport, ref, intent, baseline, readSourceIdentity }, {
    releaseMode: DEV057_PROJED_RELEASE_MODE, pendingMigrationCount: 4,
    assertReleaseAuthority: assertDev057ProjedReleaseAuthority, assertAppend: assertDev057ProjedAppend,
  })
}

async function readDev057SchemaPredecessor({ root, profile, transport, ref, intent, baseline, readSourceIdentity }, recipe) {
  assertDev057SchemaPredecessorRef(ref)
  if (profile.application.id !== 'orgmaster' || profile.target.projectId !== 'jenfu-platform-prod'
    || profile.artifact.releaseBucket !== 'jenfu-platform-prod-orgmaster-release') fail('DEV057_SCHEMA_PREDECESSOR_INVALID')
  const bucket = profile.artifact.releaseBucket
  const previous = (await transport.readJson(ref, bucket, ['receipts'])).value
  assertDev040ReleaseIntent(previous, profile) // Historical expiry does not renew the old capsule.
  if (!same(previous.baselineIntentRef, intent.baselineIntentRef) || previous.previousRevision !== baseline.activeRevision
    || intent.previousRevision !== baseline.activeRevision) fail('DEV057_SCHEMA_PREDECESSOR_INVALID')
  const paths = releasePaths(profile, previous, ref.sha256)
  const read = async uri => {
    const result = await transport.readBytes(uri, { prefixes: ['receipts'] })
    if (result.ref.uri !== uri || result.ref.sha256 !== sha256(result.bytes)) fail('DEV057_SCHEMA_PREDECESSOR_INVALID')
    return { ...result, value: JSON.parse(result.bytes.toString('utf8')) }
  }
  const [prepare, build, deployment, migration] = await Promise.all([read(paths.prepare), read(paths.build), read(paths.deployment), read(paths.migrate)])
  assertSealedStage(prepare.value, profile, previous, 'prepare')
  assertSealedStage(build.value, profile, previous, 'build')
  const d = deployment.value, routine = prepare.value.facts.routine
  if (d.schemaVersion !== profile.schemas.deploymentCapsule || d.ownerApplicationId !== 'orgmaster'
    || d.sourceRevision !== previous.sourceRevision || !same(d.releaseIntentRef, ref) || d.releaseIntentSha256 !== ref.sha256
    || d.deadlineAt !== previous.deadlineAt || !same(d.buildReceiptRef, build.ref)
    || prepare.value.previousReceiptRef !== null || !same(build.value.previousReceiptRef, prepare.ref)
    || d.productionDataRef || d.firstPrincipalBootstrapRef
    || routine?.releaseMode !== recipe.releaseMode || routine.controlledTransition?.releaseMode !== recipe.releaseMode
    || routine.migrationDisposition !== 'FORWARD_APPLY' || routine.pendingMigrationCount !== recipe.pendingMigrationCount
    || routine.previousRevision !== baseline.activeRevision || !same(routine.baselineIntentRef, intent.baselineIntentRef)
    || prepare.value.facts.migrationRunnerDigest !== d.migrationRunnerDigest
    || !d.migrationRunnerDigest?.startsWith(`${profile.artifact.migrationRunnerUri}@sha256:`)) fail('DEV057_SCHEMA_PREDECESSOR_INVALID')
  for (const field of ['artifactDigest', 'sourceObject', 'migrationBundleRef', 'provenanceReceiptRef', 'sbomReceiptRef', 'scanReceiptRef']) {
    if (!same(build.value.facts[field], d[field])) fail('DEV057_SCHEMA_PREDECESSOR_INVALID')
  }
  const names = { sourceLock: 'sourceLockRef', authorization: 'authorizationPolicyRef', readiness: 'readinessReceiptRef',
    foundation: 'foundationReceiptRef', infra: 'infraReceiptRef', runtimeConfig: 'runtimeConfigRef' }
  if (!same(prepare.value.facts.prerequisiteRefs, Object.fromEntries(Object.entries(names).map(([name, field]) => [name, previous[field]])))) fail('DEV057_SCHEMA_PREDECESSOR_INVALID')
  const values = Object.fromEntries(await Promise.all(Object.entries(names).map(async ([name, field]) =>
    [name, (await transport.readJson(previous[field], bucket, ['receipts'])).value])))
  recipe.assertReleaseAuthority(values.readiness, values.authorization, previous)
  const source = values.sourceLock
  const { assertMigrationReceipt } = await import('./dev012-owner-stage-executor.mjs')
  const identity = (readSourceIdentity ?? readSchemaPredecessorGitIdentity)(root, previous.sourceRevision)
  if (source.ownerApplicationId !== 'orgmaster' || source.repository !== profile.application.repository || source.branch !== profile.application.branch
    || source.remoteRef !== `refs/heads/${profile.application.branch}` || source.remoteRevision !== previous.sourceRevision
    || !/^[a-f0-9]{40}$/u.test(source.sourceTree ?? '') || source.sourceRevision !== previous.sourceRevision
    || source.sourceTree !== identity.tree || source.sourceSha256 !== previous.sourceSha256 || source.sourceSha256 !== sha256(identity.bytes) || source.migrationManifestSha256 !== previous.migrationManifestSha256
    || source.status !== 'SOURCE_FROZEN' || source.clean !== true || source.releaseAuthority !== true || source.evidenceScope !== 'PRODUCTION_BOUND'
    || values.infra.migrationRunnerDigest !== d.migrationRunnerDigest) fail('DEV057_SCHEMA_PREDECESSOR_INVALID')
  const completed = Date.parse(migration.value.completedAt), deadline = Date.parse(previous.deadlineAt)
  for (const row of [values.authorization, values.readiness]) {
    if (row.environment !== 'production' || row.projectId !== profile.target.projectId || row.releaseAuthority !== true
      || row.evidenceScope !== 'PRODUCTION_BOUND' || row.status !== 'PASS' || row.remainingHumanAction !== 0
      || !Number.isFinite(Date.parse(row.expiresAt)) || Date.parse(row.expiresAt) < completed) fail('DEV057_SCHEMA_PREDECESSOR_INVALID')
  }
  const timestamps = [source.observedAt, prepare.value.observedAt, build.value.observedAt, migration.value.startedAt, migration.value.completedAt].map(Date.parse)
  if (!Number.isFinite(deadline) || timestamps.some((time, index) => !Number.isFinite(time) || time > deadline || index > 0 && time < timestamps[index - 1])) fail('DEV057_SCHEMA_PREDECESSOR_INVALID')
  const bundle = await transport.readJson(d.migrationBundleRef, bucket, [profile.artifact.migrationBundlePrefix])
  assertMigrationBundle(bundle.value, { target: { ownerApplicationId: 'orgmaster', ledger: profile.migrations.ledger, baselineCount: 10 },
    sourceRevision: previous.sourceRevision, bytes: bundle.bytes, bundleSha256: d.migrationBundleRef.sha256 })
  if (bundle.value.manifestSha256 !== previous.migrationManifestSha256) fail('DEV057_SCHEMA_PREDECESSOR_INVALID')
  const previousAppend = recipe.assertAppend(baseline.bundle.value, bundle.value)
  if (routine.migrationInputsSha256 !== previousAppend.migrationInputsSha256) fail('DEV057_SCHEMA_PREDECESSOR_INVALID')
  assertMigrationReceipt(migration.value, profile, previous, { allowForward: true, forwardPlan: routine })
  for (const field of ['provenanceReceiptRef', 'sbomReceiptRef', 'scanReceiptRef']) {
    await transport.readJson(d[field], bucket, ['receipts'])
  }
  for (const stage of ['candidate', 'terminal']) {
    try { await transport.readBytes(paths[stage], { prefixes: ['receipts'] }) }
    catch (error) { if (error.code === 'MISSING') continue; throw error }
    fail('DEV057_SCHEMA_PREDECESSOR_RUNTIME_STARTED')
  }
  return { bundle, schemaPredecessorRef: ref, prepareRef: prepare.ref, buildRef: build.ref,
    deploymentCapsuleRef: deployment.ref, migrationReceiptRef: migration.ref, applicationReleased: false }
}

// A safely finalized failed attempt is an audit record, not the new production
// baseline. Resolve its explicitly recorded prior intent; never guess a revision.
export async function resolveRoutineControlBaseline({ profile, transport, control, attempt }) {
  const { controlSha256, ...core } = control ?? {}
  if (controlSha256 !== sha256(canonicalize(core)) || control.state !== 'FINALIZED' || control.ownerApplicationId !== profile.application.id || control.service !== profile.target.serviceName) fail('ROUTINE_CONTROL_NOT_FINALIZED')
  const intent = assertDev040ReleaseIntent(attempt.value, profile)
  if (intent.releaseId !== control.releaseId || intent.sourceRevision !== control.sourceRevision) fail('ROUTINE_CONTROL_JOIN_INVALID')
  if (control.result === 'RELEASED') return attempt.ref
  if (control.result === 'ROLLED_BACK' && intent.principalOnlyRecovery) {
    const baseline = await readRoutineBaseline({ profile, transport, baselineIntentRef: attempt.ref })
    if (!baseline.repair || baseline.activeRevision !== control.previousRevision) fail('ROUTINE_RECOVERY_NOT_VERIFIED')
    return attempt.ref
  }
  if (!['PRE_ACTIVATION_ABORTED', 'ROLLED_BACK'].includes(control.result) || !intent.baselineIntentRef) fail('ROUTINE_CONTROL_NOT_RELEASED')
  const paths = releasePaths(profile, intent, attempt.ref.sha256)
  const result = await transport.readBytes(paths.terminal, { prefixes: ['receipts'] })
  const terminal = JSON.parse(result.bytes.toString('utf8'))
  assertSealedStage(terminal, profile, intent, 'terminal')
  if (terminal.facts.result !== control.result || terminal.facts.previousRevision !== principalOnlyRollbackRevision(intent)) fail('ROUTINE_RECOVERY_NOT_VERIFIED')
  return intent.baselineIntentRef
}

// A fresh capsule can only replay the same two-file append already sealed by
// the aborted candidate. Do not reopen its terminal or reuse its app image.
export async function verifyAiAbortedMigration({ profile, transport, intent, proof, migration }) {
  const bucket = profile.artifact.releaseBucket
  const { value: control } = await transport.readJson(proof.controlSnapshotRef, bucket, ['receipts'])
  if (control.result !== 'PRE_ACTIVATION_ABORTED' || control.releaseId === intent.releaseId ||
      !/^[A-Z0-9][A-Z0-9-]{5,63}$/u.test(control.releaseId)) fail('AI_ABORT_BASELINE_INVALID')
  const read = async uri => {
    const row = await transport.readBytes(uri, { prefixes: ['receipts'] })
    return { ref: row.ref, value: JSON.parse(row.bytes.toString('utf8')) }
  }
  const attempt = await read(`gs://${bucket}/receipts/releases/${control.releaseId}/release-intent.json`)
  const prior = attempt.value
  const released = await resolveRoutineControlBaseline({ profile, transport, control, attempt })
  if (!same(released, intent.baselineIntentRef) || prior.previousRevision !== intent.previousRevision ||
      !same(prior.infraReceiptRef, proof.toolRotationRef) || !same(prior.foundationReceiptRef, intent.foundationReceiptRef)) {
    fail('AI_ABORT_BASELINE_INVALID')
  }
  const paths = releasePaths(profile, prior, attempt.ref.sha256)
  const [prepare, receipt] = await Promise.all([read(paths.prepare), read(paths.migrate)])
  assertSealedStage(prepare.value, profile, prior, 'prepare')
  const plan = prepare.value.facts?.routine
  if (plan?.releaseMode !== AI_CONNECTION_MODE || plan.migrationDisposition !== 'FORWARD_APPLY' ||
      plan.migrationInputsSha256 !== migration.migrationInputsSha256 || !same(plan.baselineIntentRef, released) ||
      !same(prepare.value.facts.prerequisiteRefs?.infra, prior.infraReceiptRef)) fail('AI_ABORT_BASELINE_INVALID')
  const { assertMigrationReceipt } = await import('./dev012-owner-stage-executor.mjs')
  assertMigrationReceipt(receipt.value, profile, prior, { allowForward: true, forwardPlan: plan })
  return receipt.ref
}

export async function readAppliedAbortInfraBaseline({root,profile,transport,baseline,intent,values,infraProfile}) {
  const anchor=values.readiness?.appliedAbortInfraBaseline
  if(!anchor && !values.authorization?.appliedAbortInfraBaseline) return null
  if(!anchor || canonicalize(anchor)!==canonicalize(values.authorization?.appliedAbortInfraBaseline)) fail('DEV014_ABORT_INFRA_BASELINE_INVALID')
  assertDev014PrincipalLifecycleV2Remediation(values.readiness,values.authorization)
  const bucket=profile.artifact.releaseBucket,seen=new Set()
  const readStage=async(uri,attempt,stage)=>{
    const read=await transport.readBytes(uri,{prefixes:['receipts']})
    const value=JSON.parse(read.bytes.toString('utf8'))
    assertSealedStage(value,profile,attempt,stage)
    return {...read,value}
  }
  async function chain(bound,depth){
    if(depth>=8 || !same(Object.keys(bound??{}).sort(),['attemptIntentRef','controlSnapshot','infraReceiptRef'])) fail('DEV014_ABORT_INFRA_BASELINE_INVALID')
    assertImmutableRef(bound.attemptIntentRef,bucket);assertImmutableRef(bound.infraReceiptRef,bucket)
    if(seen.has(bound.attemptIntentRef.uri)) fail('DEV014_ABORT_INFRA_BASELINE_INVALID')
    seen.add(bound.attemptIntentRef.uri)
    const read=await transport.readJson(bound.attemptIntentRef,bucket,['receipts'])
    const attempt=assertDev040ReleaseIntent(read.value,profile),control=bound.controlSnapshot
    const {controlSha256,...controlCore}=control??{}
    if(control?.schemaVersion!=='jenfu.dev012.owner-control-head.v1'||controlSha256!==sha256(canonicalize(controlCore))
      ||control.state!=='FINALIZED'||control.result!=='PRE_ACTIVATION_ABORTED'||control.candidateRevision!==null
      ||control.ownerApplicationId!==profile.application.id||control.service!==profile.target.serviceName||control.controlBucket!==bucket
      ||control.releaseId!==attempt.releaseId||control.sourceRevision!==attempt.sourceRevision||control.sourceLockSha256!==attempt.sourceLockRef.sha256
      ||!same(attempt.baselineIntentRef,intent.baselineIntentRef)||attempt.previousRevision!==baseline.activeRevision
      ||baseline.bundle.value.entries?.length!==31
      ||!same(attempt.foundationReceiptRef,baseline.intent.foundationReceiptRef)||!same(attempt.infraReceiptRef,bound.infraReceiptRef)) fail('DEV014_ABORT_INFRA_BASELINE_INVALID')
    const paths=releasePaths(profile,attempt,bound.attemptIntentRef.sha256)
    const [terminal,prepare]=await Promise.all([readStage(paths.terminal,attempt,'terminal'),readStage(paths.prepare,attempt,'prepare')])
    if(terminal.value.facts?.result!=='PRE_ACTIVATION_ABORTED'
      ||terminal.value.facts.previousRevision!==principalOnlyRollbackRevision(attempt)
      ||control.previousRevision!==principalOnlyRollbackRevision(attempt)
      ||terminal.value.facts.entrypointRecovery?.changed!==false) fail('DEV014_ABORT_INFRA_BASELINE_INVALID')
    // This continuation covers a build abort, never a candidate or a potentially
    // applied migration. A fresh complete native replay remains mandatory.
    for(const stage of ['migrate','candidate','deployment']){
      let present=false
      try{await transport.readBytes(paths[stage],{prefixes:['receipts']});present=true}
      catch(error){if(error.code!=='MISSING')throw error}
      if(present)fail('DEV014_ABORT_INFRA_BASELINE_INVALID')
    }
    const routine=prepare.value.facts?.routine,refs=prepare.value.facts?.prerequisiteRefs
    if(routine?.releaseMode!=='DEV014_PRINCIPAL_LIFECYCLE_V2_REMEDIATION'||routine.migrationDisposition!=='FORWARD_APPLY'
      ||routine.replayOnly!==true||routine.pendingMigrationCount!==0||routine.previousRevision!==baseline.activeRevision
      ||routine.migrationInputsSha256!==sha256(canonicalize((({sourceRevision,manifestSha256,...inputs})=>inputs)(baseline.bundle.value)))
      ||!same(routine.baselineIntentRef,intent.baselineIntentRef)||!same(refs?.infra,attempt.infraReceiptRef)
      ||!same(refs?.readiness,attempt.readinessReceiptRef)||!same(refs?.authorization,attempt.authorizationPolicyRef)
      ||!same(refs?.sourceLock,attempt.sourceLockRef)||!same(refs?.foundation,attempt.foundationReceiptRef)||!same(refs?.runtimeConfig,attempt.runtimeConfigRef)
      ||prepare.value.facts.migrationRunnerDigest==null) fail('DEV014_ABORT_INFRA_BASELINE_INVALID')
    const readiness=(await transport.readJson(attempt.readinessReceiptRef,bucket,['receipts'])).value
    const authorization=(await transport.readJson(attempt.authorizationPolicyRef,bucket,['receipts'])).value
    assertDev014PrincipalLifecycleV2Remediation(readiness,authorization)
    for(const row of [readiness,authorization])if(row.ownerApplicationId!==profile.application.id||row.sourceRevision!==attempt.sourceRevision
      ||row.releaseId!==attempt.releaseId||!same(row.baselineIntentRef,intent.baselineIntentRef))fail('DEV014_ABORT_INFRA_BASELINE_INVALID')
    const previousRuntime=baseline.runtime.value.runtimeConfig??baseline.runtime.value
    const attemptRuntime=(await transport.readJson(attempt.runtimeConfigRef,bucket,['receipts'])).value
    assertDev014PrincipalLifecycleRuntimeGuard(profile,previousRuntime,attemptRuntime.runtimeConfig??attemptRuntime)
    const parent=readiness.appliedAbortInfraBaseline
    if(!same(parent??null,authorization.appliedAbortInfraBaseline??null))fail('DEV014_ABORT_INFRA_BASELINE_INVALID')
    const previous=parent?await chain(parent,depth+1):{ref:baseline.intent.infraReceiptRef,sourceRevision:baseline.intent.sourceRevision,value:(await transport.readJson(baseline.intent.infraReceiptRef,bucket,['receipts'])).value}
    const infra=(await transport.readJson(bound.infraReceiptRef,bucket,['receipts'])).value
    assertDev014LifecycleReplayInfra({root,profile,intent:attempt,baselineIntent:{sourceRevision:previous.sourceRevision},infra,previousInfra:previous.value,infraProfile})
    if(prepare.value.facts.migrationRunnerDigest!==infra.migrationRunnerDigest)fail('DEV014_ABORT_INFRA_BASELINE_INVALID')
    return {ref:bound.infraReceiptRef,sourceRevision:attempt.sourceRevision,value:infra,attemptIntentRef:bound.attemptIntentRef,terminalRef:terminal.ref,prepareRef:prepare.ref}
  }
  return chain(anchor,0)
}


export function resolveRoutineToolRotationRef(values, toolRotationRef = null) {
  const authorizationRef = values.authorization?.toolRotationRef ?? null
  const readinessRef = values.readiness?.toolRotationRef ?? null
  if (!same(authorizationRef, readinessRef) || (toolRotationRef && authorizationRef && !same(toolRotationRef, authorizationRef))) fail('TOOL_ROTATION_AUTHORITY_MISMATCH')
  return toolRotationRef ?? authorizationRef
}

export function resolveToolRotationPredecessorBaselineRef(receipt) {
  const ref = receipt?.toolRotation?.baselineIntentRef
  if (typeof ref?.uri !== 'string' || !ref.uri.endsWith('/release-intent.json') || !H64.test(ref.sha256 ?? '')) {
    fail('TOOL_ROTATION_BASELINE_REF_INVALID')
  }
  return ref
}

// Rotation changes only the existing Job image. DEV-058/059/060/070 may consume that same
// verified infra receipt before its separately authorized exact schema append.
// A second predecessor receipt, runtime change or other controlled mode cannot
// inherit this allowance.
const toolAppendModes = [AI_CONNECTION_MODE,LOGIN_PERFORMANCE_MODE,DEV058_RELEASE_MODE, DEV059_RELEASE_MODE, DEV060_RELEASE_MODE,DEV070_RELEASE_MODE, DEV057_PROJED_RELEASE_MODE, DEV057_EXTERNAL_RELEASE_MODE, DEV057_USERS_RELEASE_MODE,FMS_PROJECTION_CURRENT_RELEASE_MODE,ADMIN_SCOPE_MODE,GREASE_TRAP_MODE,FULL_ACCESS_MODE,CANONICAL_WRITE_MODE,GREASE_ADMIN_MODE,EMPLOYEE_LINK_MODE,GOVERNANCE_UPDATE_MODE,APP_ADMIN_FULL_MODE,CENTRAL_EMPLOYEE_MODE,GOVERNANCE_READ_MODE,AI_ACCESS_MODE,EFFECTIVE_MODE,NOTICE_MODE,UNIFIED_ROOT_MODE,PROJET_NAME_MODE,ERP_EXPENSE_MODE,EMPLOYEE_DEADLINE_MODE,PROJET_SIGNIN_MODE,UNIFIED_PDM_MODE]
export function assertToolRotationReleaseCompatibility({ toolRotation, toolRotationPredecessor, controlledTransition, repair, runtimeChanged, allowControlledSmokeRotation = false }) {
  if (!toolRotation && !toolRotationPredecessor) return
  const controlledSmokeRotation = (controlledTransition?.releaseMode === DEV060_RELEASE_MODE ||
    ([AI_CONNECTION_MODE, PROJET_NAME_MODE, UNIFIED_ROOT_MODE].includes(controlledTransition?.releaseMode) && !toolRotation && toolRotationPredecessor)) && allowControlledSmokeRotation === true
  if (repair || runtimeChanged || (controlledTransition
    && ((toolRotationPredecessor && !controlledSmokeRotation) || !toolAppendModes.includes(controlledTransition.releaseMode)))) fail('TOOL_ROTATION_ORDINARY_ONLY')
}

// DEV-058/059/060/070 may append their exact schema after an already verified tool-image
// rotation.  The infra receipt remains bound to that rotation source; all
// other forward transitions stay bound to the current release source.
export function resolveMigrationInfraReceiptSource({ controlledTransition, toolRotation, toolRotationPredecessor = null, intentSourceRevision }) {
  if (!toolAppendModes.includes(controlledTransition?.releaseMode)) return intentSourceRevision
  const rotation = toolRotation ?? toolRotationPredecessor?.continuationEvidence ?? null
  if (rotation == null) return intentSourceRevision
  if (rotation.evidenceScope !== 'OWNER_SEALED_TOOL_IMAGE_ROTATION' || rotation.ddlExecuted !== 0
    || !H40.test(rotation.sourceRevision ?? '')
    || !['VERIFIED', 'REQUIRED_AT_DEPLOYER_MIGRATE'].includes(rotation.liveJobReadback)) fail(controlledTransition.releaseMode===DEV057_PROJED_RELEASE_MODE?'DEV057_PROJED_TOOL_ROTATION_SOURCE_INVALID':controlledTransition.releaseMode===DEV070_RELEASE_MODE?'DEV070_TOOL_ROTATION_SOURCE_INVALID':controlledTransition.releaseMode === DEV060_RELEASE_MODE ? 'DEV060_TOOL_ROTATION_SOURCE_INVALID' : controlledTransition.releaseMode === DEV059_RELEASE_MODE ? 'DEV059_TOOL_ROTATION_SOURCE_INVALID' : 'DEV058_TOOL_ROTATION_SOURCE_INVALID')
  return rotation.sourceRevision
}

export async function verifyRoutineRelease({ root, profile, transport, intent, values, service, buildMigrationBundle, executionMode = 'full_release', toolRotationRef = null, fingerprint = routineInfrastructureFingerprint, transitionFingerprint = controlledInfrastructureFingerprint, cutoverInfraTransition = assertDev057CutoverInfraTransition, principalSmokeInfraTransition = assertDev057PrincipalSmokeInfraTransition, readSourceFile = readReleaseSourceFile, readInfrastructureTree = readSmokeReuseInfrastructureTree, readLiveToolJob = true, readSchemaPredecessorSourceIdentity }) {
  const baseline = await readRoutineBaseline({ profile, transport, baselineIntentRef: intent.baselineIntentRef })
  const maintenance=await verifyDbFreeMaintenance({intent,profile,transport,service,allowOriginal:true,verifyCapacityAdmission:transport.verifyDbFreeCapacityAdmission})
  if (baseline.activeRevision !== intent.previousRevision || (!maintenance && transport.effectiveRevision(service) !== intent.previousRevision)) fail('ROUTINE_BASELINE_NOT_ACTIVE')
  transport.assertServiceSettled(service)
  transport.assertCanonicalEntrypoint(profile, service)
  if ([...(service.traffic ?? []), ...(service.trafficStatuses ?? [])].some((row) => row.tag)) fail('ROUTINE_BASELINE_TAGGED')
  if (!same(intent.foundationReceiptRef, baseline.intent.foundationReceiptRef)) fail('ROUTINE_INFRA_REF_CHANGED')
  const runtimeConfig = values.runtimeConfig.runtimeConfig ?? values.runtimeConfig
  const baselineRuntime = baseline.runtime.value.runtimeConfig ?? baseline.runtime.value
  const appReuseLeft = values.authorization?.appArtifactReuse ?? null
  const appReuseRight = values.readiness?.appArtifactReuse ?? null
  if (!same(appReuseLeft, appReuseRight)) fail('APP_ARTIFACT_REUSE_AUTHORITY_MISMATCH')
  const appArtifactReuse = appReuseLeft == null ? null : await assertAppArtifactReuse({ root, profile, transport, intent,
    association: appReuseLeft, readSourceIdentity: readSchemaPredecessorSourceIdentity })
  const recoveredCallerAppend = appArtifactReuse?.appliedSchema && executionMode === 'full_release'
    && isDev057CallerEnvironmentAppend(profile, baselineRuntime.plainEnvironment, runtimeConfig.plainEnvironment)
  if (appArtifactReuse?.appliedSchema && !recoveredCallerAppend) fail('APP_ARTIFACT_REUSE_SCHEMA_MODE_INVALID')
  const rolePolicyAppend = values.readiness?.devId === 'DEV-058'
  const fmsAuthorityAppend = values.readiness?.devId === 'DEV-059'
  const fmsProjectionAppend=values.readiness?.devId==='DEV-070'&&values.readiness?.slice==='070-FMS-PROJECTION-CURRENT'
  const projedUsersAppend = values.readiness?.devId === 'DEV-057' && values.readiness?.slice === '057-PROJED-USERS'
  const projedExternalAppend = values.readiness?.devId === 'DEV-057' && values.readiness?.slice === '057-PROJED-EXTERNAL'
  const plannedCallerAppend = projedExternalAppend && executionMode === 'migration_only' && values.readiness?.schemaPredecessorRef
    && isDev057CallerEnvironmentAppend(profile, baselineRuntime.plainEnvironment, runtimeConfig.plainEnvironment)
  if (plannedCallerAppend || recoveredCallerAppend) {
    assertRuntimeConfig(dev057PreCallerRuntimeProfile(profile), baselineRuntime)
    const expected = buildRuntimeConfig(profile, { plainEnvironment: runtimeConfig.plainEnvironment, secretVersions: baselineRuntime.secretVersions })
    if (!same(expected, runtimeConfig)) fail('DEV057_CALLER_RUNTIME_CHANGED')
  }
  const aiConnectionAppend = values.readiness?.devId === 'DEV-074' && values.readiness?.slice === AI_CONNECTION_SLICE
  if(aiConnectionAppend) {
    assertAiRuntimeAppend(baselineRuntime,runtimeConfig)
    const prior=structuredClone(profile)
    prior.environment.requiredPlainEnvironmentNames=prior.environment.requiredPlainEnvironmentNames.filter(name=>!Object.hasOwn(AI_PRODUCTION_ENV,name))
    for(const name of Object.keys(AI_PRODUCTION_ENV)) delete prior.environment.fixedValues[name]
    assertRuntimeConfig(prior,baselineRuntime)
    assertRuntimeConfig(profile,runtimeConfig)
  }
  const loginPerformanceAppend = values.readiness?.devId === 'DEV-057' && values.readiness?.slice === LOGIN_PERFORMANCE_SLICE
  const governanceReadAppend = values.readiness?.devId === 'DEV-057' && values.readiness?.slice === GOVERNANCE_READ_SLICE
  const noticeAppend = ['DEV-025','DEV-075'].includes(values.readiness?.devId)
  if (noticeAppend && executionMode !== 'full_release') fail('NOTICE_FULL_RELEASE_REQUIRED')
  const unifiedRootAppend = values.readiness?.devId === 'DEV-070' && values.readiness?.slice === UNIFIED_ROOT_SLICE
  const projetNameAppend = values.readiness?.devId === 'DEV-057' && values.readiness?.slice === PROJET_NAME_SLICE
  const erpExpenseAppend = values.readiness?.devId === 'DEV-057' && values.readiness?.slice === ERP_EXPENSE_SLICE
  if (unifiedRootAppend && executionMode !== 'full_release') fail('UNIFIED_ROOT_FULL_RELEASE_REQUIRED')
  if (projetNameAppend && executionMode !== 'full_release') fail('PROJET_NAME_FULL_RELEASE_REQUIRED')
  if (erpExpenseAppend && executionMode !== 'full_release') fail('ERP_EXPENSE_FULL_RELEASE_REQUIRED')
  const employeeDeadlineAppend = values.readiness?.devId === 'DEV-057' && values.readiness?.slice === EMPLOYEE_DEADLINE_SLICE
  if (employeeDeadlineAppend && executionMode !== 'migration_only') fail('EMPLOYEE_DEADLINE_MIGRATION_ONLY_REQUIRED')
  if ((values.readiness?.schemaPredecessorRef !== undefined || values.authorization?.schemaPredecessorRef !== undefined)
    && (!(projedExternalAppend || employeeDeadlineAppend) || executionMode !== 'migration_only')) fail('DEV057_SCHEMA_PREDECESSOR_MODE_INVALID')
  const projetSigninAppend = values.readiness?.devId === 'DEV-057' && values.readiness?.slice === PROJET_SIGNIN_SLICE
  if (projetSigninAppend && executionMode !== 'migration_only') fail('PROJET_SIGNIN_MIGRATION_ONLY_REQUIRED')
  const unifiedPdmAppend = values.readiness?.devId === 'DEV-057' && values.readiness?.slice === UNIFIED_PDM_SLICE
  const centralEmployeeAppend = values.readiness?.devId === 'DEV-057' && values.readiness?.slice === CENTRAL_EMPLOYEE_SLICE
  const appAdminFullAppend = values.readiness?.devId === 'DEV-070' && values.readiness?.slice === APP_ADMIN_FULL_SLICE
  const employeeLinkAppend = values.readiness?.devId === 'DEV-057' && values.readiness?.slice === EMPLOYEE_LINK_SLICE
  const governanceUpdateAppend = values.readiness?.devId === 'DEV-070' && values.readiness?.slice === GOVERNANCE_UPDATE_SLICE
  const greaseAdminAppend = values.readiness?.devId === 'DEV-038' && values.readiness?.slice === GREASE_ADMIN_SLICE
  const canonicalWriteAppend = values.readiness?.devId === 'DEV-070' && values.readiness?.slice === CANONICAL_WRITE_SLICE
  const fullAccessAppend = values.readiness?.devId === 'DEV-070' && values.readiness?.slice === FULL_ACCESS_SLICE
  const greaseTrapAppend = values.readiness?.devId === 'DEV-038' && values.readiness?.slice === GREASE_TRAP_SLICE
  const projedPrincipalAppend = values.readiness?.devId === 'DEV-057' && values.readiness?.slice === '057-PROJED-PRINCIPAL'
  const fmsCatalogActivationAppend = values.readiness?.devId === 'DEV-060'
  const administrationAppend=values.readiness?.devId==='DEV-070'&&!fmsProjectionAppend&&!fullAccessAppend&&!canonicalWriteAppend&&!governanceUpdateAppend&&!appAdminFullAppend&&!unifiedRootAppend
  const fmsDeliveryRuntimeAppend = administrationAppend && isFmsDeliveryAppend(baseline.bundle.value.entries, profile)
    && matchesFmsDeliveryRuntimeAppend(profile, baselineRuntime, runtimeConfig)
  const runtimeChanged = !same(runtimeConfig, baselineRuntime) && !fmsDeliveryRuntimeAppend && !plannedCallerAppend && !recoveredCallerAppend && !aiConnectionAppend
  if ((noticeAppend || loginPerformanceAppend || governanceReadAppend || unifiedRootAppend || projetNameAppend || erpExpenseAppend || centralEmployeeAppend || employeeLinkAppend || appAdminFullAppend || governanceUpdateAppend || greaseAdminAppend || canonicalWriteAppend || fullAccessAppend || greaseTrapAppend || fmsProjectionAppend || rolePolicyAppend || fmsAuthorityAppend || fmsCatalogActivationAppend || administrationAppend || projedPrincipalAppend || projedExternalAppend || projedUsersAppend) && runtimeChanged) fail(projedPrincipalAppend ? 'DEV057_PROJED_RUNTIME_CHANGED' : administrationAppend?'DEV070_RUNTIME_CHANGED':fmsCatalogActivationAppend ? 'DEV060_RUNTIME_CHANGED' : fmsAuthorityAppend ? 'DEV059_RUNTIME_CHANGED' : 'DEV058_RUNTIME_CHANGED')
  const lifecycleGuard = values.readiness?.devId === 'DEV-014' && values.readiness?.slice === '014-PRINCIPAL-LIFECYCLE-V2'
  const lifecycleEnable = values.readiness?.devId === 'DEV-014' && values.readiness?.slice === '014-PRINCIPAL-LIFECYCLE-ENABLE'
  if (lifecycleGuard) assertDev014PrincipalLifecycleRuntimeGuard(profile, baselineRuntime, runtimeConfig)
  const controlledTransition = noticeAppend ? noticeAuthority(values.readiness,values.authorization,intent) : aiConnectionAppend ? assertAiDeploymentAuthority(values,intent) : loginPerformanceAppend ? assertLoginPerformanceReleaseAuthority(values.readiness,values.authorization,intent) : governanceReadAppend ? assertGovernanceReadReleaseAuthority(values.readiness,values.authorization,intent) : unifiedRootAppend ? verifyPairedAuthority(values,intent,assertUnifiedRootReleaseAuthority) : projetNameAppend ? assertProjetNameDeploymentAuthority(values,intent) : erpExpenseAppend ? assertErpExpenseReleaseAuthority(values.readiness,values.authorization,intent) : employeeDeadlineAppend ? assertEmployeeDeadlineReleaseAuthority(values.readiness,values.authorization,intent) : projetSigninAppend ? assertProjetSigninReleaseAuthority(values.readiness,values.authorization,intent) : unifiedPdmAppend ? assertUnifiedPdmReleaseAuthority(values.readiness,values.authorization,intent) : centralEmployeeAppend ? assertCentralEmployeeReleaseAuthority(values.readiness,values.authorization,intent) : employeeLinkAppend ? assertEmployeeLinkReleaseAuthority(values.readiness,values.authorization,intent) : appAdminFullAppend ? assertAppAdminFullReleaseAuthority(values.readiness,values.authorization,intent) : governanceUpdateAppend ? assertGovernanceUpdateReleaseAuthority(values.readiness,values.authorization,intent) : greaseAdminAppend ? assertGreaseAdminReleaseAuthority(values.readiness,values.authorization,intent) : canonicalWriteAppend ? assertCanonicalWriteReleaseAuthority(values.readiness,values.authorization,intent) : fullAccessAppend ? assertFullAccessReleaseAuthority(values.readiness,values.authorization,intent) : greaseTrapAppend ? assertGreaseTrapReleaseAuthority(values.readiness,values.authorization,intent) : fmsAuthorityAppend && values.readiness.slice === ADMIN_SCOPE_SLICE
    ? assertAdminScopeReleaseAuthority(values.readiness,values.authorization,intent) : fmsProjectionAppend ? assertFmsProjectionCurrentReleaseAuthority(values.readiness,values.authorization,intent) : projedUsersAppend ? assertDev057UsersReleaseAuthority(values.readiness,values.authorization,intent) : projedExternalAppend
    ? assertDev057ExternalReleaseAuthority(values.readiness, values.authorization, intent)
    : projedPrincipalAppend
    ? assertDev057ProjedReleaseAuthority(values.readiness, values.authorization, intent)
    : administrationAppend
    ? assertDev070AdministrationReleaseAuthority(values.readiness,values.authorization,intent)
    : rolePolicyAppend
    ? assertDev058RolePolicyAuthority(values.readiness, values.authorization, intent)
    : fmsAuthorityAppend
    ? assertDev059FmsAuthorityReleaseAuthority(values.readiness, values.authorization, intent)
    : fmsCatalogActivationAppend
    ? assertDev060FmsCatalogActivationReleaseAuthority(values.readiness, values.authorization, intent)
    : lifecycleEnable
    ? assertDev014PrincipalLifecycleEnablement({profile,intent,readiness:values.readiness,authorization:values.authorization,before:baselineRuntime,after:runtimeConfig})
    : lifecycleGuard
    ? assertDev014PrincipalLifecycleV2Remediation(values.readiness, values.authorization)
    : same(runtimeConfig, baselineRuntime) || recoveredCallerAppend
    ? values.readiness?.devId === 'DEV-057'
      ? values.readiness?.slice === '057-WRITER-FENCE'
        ? assertDev057WriterFenceRemediation(values.readiness, values.authorization)
        : values.readiness?.slice === '057-EMPLOYEE-NUMBER-COMMAND-RECEIPT-V2'
          ? assertDev057EmployeeNumberCommandReceiptV2Remediation(values.readiness, values.authorization)
        : values.readiness?.slice === '057-PRINCIPAL-CONTRACT'
          ? assertDev057PrincipalContractRemediation(values.readiness, values.authorization)
          : values.readiness?.slice === '057-CUTOVER-SOURCE'
            ? assertDev057CutoverSourceRemediation(values.readiness, values.authorization)
          : values.readiness?.slice === '057-PRINCIPAL-GRANTS-V4'
            ? assertDev057PrincipalGrantsV4Remediation(values.readiness, values.authorization)
          : values.readiness?.slice === '057-PRINCIPAL-GRANTS-V3'
            ? assertDev057PrincipalGrantsV3Remediation(values.readiness, values.authorization)
          : null
      : values.readiness?.devId === 'DEV-014'
      ? values.readiness?.slice === '014-PRINCIPAL-LIFECYCLE-V2'
        ? assertDev014PrincipalLifecycleV2Remediation(values.readiness, values.authorization)
      : values.readiness?.slice === '014-PRODUCER-CONTRACT'
        ? assertDev014ProducerContractRemediation(values.readiness, values.authorization)
        : values.readiness?.slice === '014-APPLICATION-REGISTRATION'
          ? assertDev014ApplicationRegistrationRemediation(values.readiness, values.authorization)
          : values.readiness?.slice === '014-LOGIN-FIXTURE-CONTRACT'
            ? assertDev014ActivationContractRemediation(values.readiness, values.authorization)
          : values.readiness?.slice === '014-PROJECTION-CONTRACT'
            ? assertDev014ProjectionContractRemediation(values.readiness, values.authorization)
          : values.readiness?.slice === '014-MANAGED-PRINCIPAL-PROJECTION'
            ? assertDev014ManagedPrincipalProjectionRemediation(values.readiness, values.authorization)
          : values.readiness?.slice === '014-LOGIN-FIXTURE-CORRECTION'
            ? assertDev014LoginFixtureCorrection(values.readiness, values.authorization)
            : null
      : null
    : values.readiness?.devId === 'DEV-014'
      ? assertDev014ManagedDirectoryRuntimeTransition(profile, baselineRuntime, runtimeConfig, values.readiness, values.authorization)
      : assertDev013ControlledRuntimeTransition(profile, baselineRuntime, runtimeConfig, values.readiness, values.authorization)
  const routineSchema = !controlledTransition && !appArtifactReuse
    ? await readRoutineAppliedSchema({ profile, transport, baselineIntentRef: intent.baselineIntentRef, releasedBundle: baseline.bundle.value })
    : null
  toolRotationRef = resolveRoutineToolRotationRef(values, toolRotationRef)
  const toolRotation = values.infra?.toolRotation == null ? null : await assertOrdinaryToolRotation({
    root, profile, transport, intent, receipt: values.infra, baseline, readLiveJob: readLiveToolJob,readHistoricalBaseline:readRoutineBaseline,
  })
  if(administrationAppend&&(toolRotationRef||toolRotation)&&(!toolRotation||!same(toolRotationRef,intent.infraReceiptRef)
    ||!same(values.readiness.toolRotationRef,intent.infraReceiptRef)
    ||!same(values.authorization.toolRotationRef,intent.infraReceiptRef)))fail('DEV070_ADMINISTRATION_AUTHORITY_INVALID')
  let toolRotationPredecessor = null
  if (toolRotationRef && !same(toolRotationRef, intent.infraReceiptRef)) {
    assertImmutableRef(toolRotationRef, profile.artifact.releaseBucket, ['receipts/tool-rotations'])
    const read = await transport.readJson(toolRotationRef, profile.artifact.releaseBucket, ['receipts/tool-rotations'])
    if (!same(read.ref, toolRotationRef)) fail('TOOL_ROTATION_REF_INVALID')
    const predecessorBaselineRef = resolveToolRotationPredecessorBaselineRef(read.value)
    const predecessorBaseline = await readRoutineBaseline({ profile, transport, baselineIntentRef: predecessorBaselineRef })
    toolRotationPredecessor = await assertOrdinaryToolRotation({ root, profile, transport,
      intent: { ...intent, baselineIntentRef: predecessorBaselineRef, previousRevision: predecessorBaseline.activeRevision,
        infraReceiptRef: toolRotationRef }, receipt: read.value, baseline: predecessorBaseline, readLiveJob: readLiveToolJob,readHistoricalBaseline:readRoutineBaseline })
    toolRotationPredecessor = { receipt: read.value, continuationEvidence: toolRotationPredecessor, receiptRef: toolRotationRef }
  }
  const controlledSmokeRotation = [DEV060_RELEASE_MODE, AI_CONNECTION_MODE, PROJET_NAME_MODE, UNIFIED_ROOT_MODE].includes(controlledTransition?.releaseMode) && values.infra?.mutationProfile === 'APP_INFRA_SMOKE_CREDENTIAL_ROTATION'
  if (noticeAppend && (!toolRotation || toolRotationPredecessor)) fail('NOTICE_AUTHORITY_INVALID')
  if (unifiedRootAppend && controlledSmokeRotation && (!toolRotationPredecessor || toolRotation)) fail('UNIFIED_ROOT_AUTHORITY_INVALID')
  if (projetNameAppend && controlledSmokeRotation && (!toolRotationPredecessor || toolRotation)) fail('PROJET_NAME_AUTHORITY_INVALID')
  if (aiConnectionAppend && controlledSmokeRotation && (!toolRotationPredecessor || toolRotation)) fail('AI_CONNECTION_AUTHORITY_INVALID')
  assertToolRotationReleaseCompatibility({ toolRotation, toolRotationPredecessor, controlledTransition,
    repair: Boolean(baseline.repair), runtimeChanged, allowControlledSmokeRotation: controlledSmokeRotation })
  const infrastructureHash = lifecycleGuard
    ? (root, revision) => transitionFingerprint(root, revision, [], dev014PrincipalLifecycleInfrastructureInputs)
    : [AI_CONNECTION_MODE,LOGIN_PERFORMANCE_MODE,GOVERNANCE_READ_MODE,AI_ACCESS_MODE,EFFECTIVE_MODE,NOTICE_MODE,UNIFIED_ROOT_MODE,PROJET_NAME_MODE,ERP_EXPENSE_MODE,EMPLOYEE_DEADLINE_MODE,PROJET_SIGNIN_MODE,UNIFIED_PDM_MODE,CENTRAL_EMPLOYEE_MODE,APP_ADMIN_FULL_MODE,EMPLOYEE_LINK_MODE,GOVERNANCE_UPDATE_MODE,GREASE_ADMIN_MODE,CANONICAL_WRITE_MODE,FULL_ACCESS_MODE,GREASE_TRAP_MODE,ADMIN_SCOPE_MODE,FMS_PROJECTION_CURRENT_RELEASE_MODE,DEV057_USERS_RELEASE_MODE, DEV057_EXTERNAL_RELEASE_MODE, DEV057_PROJED_RELEASE_MODE, DEV070_RELEASE_MODE, DEV058_RELEASE_MODE, DEV059_RELEASE_MODE, DEV060_RELEASE_MODE, 'DEV013_CONTROLLED_ENVIRONMENT', 'DEV014_PRODUCER_CONTRACT_REMEDIATION', 'DEV014_APPLICATION_REGISTRATION_REMEDIATION', 'DEV014_ACTIVATION_CONTRACT_REMEDIATION', 'DEV014_PROJECTION_CONTRACT_REMEDIATION', 'DEV014_MANAGED_PRINCIPAL_PROJECTION_REMEDIATION', 'DEV057_WRITER_FENCE_REMEDIATION', 'DEV057_PRINCIPAL_CONTRACT_REMEDIATION', 'DEV057_CUTOVER_SOURCE_REMEDIATION', 'DEV057_PRINCIPAL_GRANTS_V3_REMEDIATION', 'DEV057_PRINCIPAL_GRANTS_V4_REMEDIATION', 'DEV057_EMPLOYEE_NUMBER_COMMAND_RECEIPT_V2_REMEDIATION'].includes(controlledTransition?.releaseMode) ? transitionFingerprint : fingerprint
  const infrastructureSha256 = infrastructureHash(root, intent.sourceRevision)
  const infrastructureBaselineRevision = controlledTransition?.releaseMode === 'DEV014_LOGIN_FIXTURE_CORRECTION'
    ? values.infra?.sourceRevision
    : baseline.intent.sourceRevision
  // Only the verified schema tail advances in the historical profile. Keep the
  // RELEASED source for Dockerfiles, Terraform and every other resource input.
  const baselineFingerprint = () => routineSchema
    ? fingerprint(root, infrastructureBaselineRevision, routineSchema.bundle.entries.slice(baseline.bundle.value.entries.length))
    : infrastructureHash(root, infrastructureBaselineRevision)
  if (controlledTransition?.releaseMode !== 'DEV014_MANAGED_DIRECTORY_ACTIVATION' && infrastructureSha256 !== baselineFingerprint()) {
    if (!values.infra || same(intent.infraReceiptRef, baseline.intent.infraReceiptRef)) fail('ROUTINE_INFRA_CHANGED')
    if (controlledTransition?.releaseMode === 'DEV057_CUTOVER_SOURCE_REMEDIATION') cutoverInfraTransition(root, infrastructureBaselineRevision, intent.sourceRevision)
    else if (controlledTransition?.releaseMode === 'DEV057_PRINCIPAL_GRANTS_V3_REMEDIATION') principalSmokeInfraTransition(root, infrastructureBaselineRevision, intent.sourceRevision)
    else if (!controlledTransition && !toolRotation && !toolRotationPredecessor && !baseline.repair &&
        values.infra.mutationProfile === SMOKE_WORKFLOW_CONTRACT_CORRECTION_PROFILE) {
      // Only admit the exact delta to the mandatory sealed receipt verification below.
      assertSessionEmployeeProbeDelta(root, infrastructureBaselineRevision, intent.sourceRevision)
    }
    else if (!toolRotation && !toolRotationPredecessor &&
      !(values.infra?.mutationProfile === 'APP_INFRA_SMOKE_CREDENTIAL_ROTATION' && values.infra?.smokeRotation?.toolRotationRef)) {
      fail('ROUTINE_INFRA_CHANGED')
    }
  }
  if (baseline.repair) {
    if (!intent.principalOnlyRecovery || !same(runtimeConfig, baselineRuntime)) fail('ROUTINE_REPAIR_RUNTIME_CHANGED')
  } else {
    const revision = await transport.getRevision(profile, intent.previousRevision)
    transport.assertRevisionReady(profile, revision, baseline.deployment.value.artifactDigest, baseline.candidate.value.facts.cloudSqlProxyResolvedImage)
    if (controlledTransition || recoveredCallerAppend) assertHistoricalRuntimeReadback(profile, baselineRuntime, revision)
    else assertRoutineRuntimeReadback(profile, runtimeConfig, revision)
  }
  const current = await buildMigrationBundle(intent.sourceRevision, {
    releaseMode: controlledTransition?.releaseMode ?? null,
    executionMode,
    expectedManifestSha256: intent.migrationManifestSha256,
  })
  if (current.bundle.manifestSha256 !== intent.migrationManifestSha256) fail('MIGRATION_MANIFEST_MISMATCH')
  const predecessorInput = { root, profile, transport, ref: controlledTransition?.schemaPredecessorRef, intent, baseline, readSourceIdentity: readSchemaPredecessorSourceIdentity }
  const schemaPredecessor = employeeDeadlineAppend
    ? await readDev057SchemaPredecessor(predecessorInput, {
      releaseMode: PROJET_SIGNIN_MODE, pendingMigrationCount: 1,
      assertReleaseAuthority: assertProjetSigninReleaseAuthority, assertAppend: assertProjetSigninAppend,
    })
    : predecessorInput.ref ? await readDev057ExternalSchemaPredecessor(predecessorInput) : null
  const appliedSchemaBundle = appArtifactReuse?.appliedSchema
    ? await transport.readJson(appArtifactReuse.appliedSchema.migrationBundleRef, profile.artifact.releaseBucket, [profile.artifact.migrationBundlePrefix]) : null
  const migrationBaseline = appliedSchemaBundle?.value ?? schemaPredecessor?.bundle.value ?? routineSchema?.bundle ?? baseline.bundle.value
  let migration
  if (lifecycleEnable && (baseline.bundle.value.entries?.length !== 31 || current.bundle.entries?.length !== 31)) fail('DEV014_LIFECYCLE_ENABLEMENT_LEDGER_REQUIRED')
  try {
    migration = { migrationDisposition: 'UNCHANGED_VERIFIED', pendingMigrationCount: 0, migrationInputsSha256: assertRoutineMigrationUnchanged(migrationBaseline, current.bundle) }
    if(aiConnectionAppend) fail('AI_CONNECTION_MIGRATION_APPEND_INVALID')
    if (loginPerformanceAppend) fail('LOGIN_PERFORMANCE_MIGRATION_APPEND_INVALID')
    if (governanceReadAppend) fail('GOVERNANCE_READ_MIGRATION_APPEND_INVALID')
    if (noticeAppend) fail('NOTICE_APPEND_DRIFT')
    if (unifiedRootAppend) fail('UNIFIED_ROOT_MIGRATION_APPEND_INVALID')
    if (projetNameAppend) fail('PROJET_NAME_MIGRATION_APPEND_INVALID')
    if (erpExpenseAppend) fail('ERP_EXPENSE_MIGRATION_APPEND_INVALID')
    if (rolePolicyAppend) fail('DEV058_MIGRATION_APPEND_INVALID')
    if (fmsAuthorityAppend) fail('DEV059_MIGRATION_APPEND_INVALID')
    if (fmsProjectionAppend) fail('FMS_PROJECTION_FORWARD_APPEND_INVALID')
    if (projedUsersAppend) fail('DEV057_USERS_MIGRATION_APPEND_INVALID')
    if (projedExternalAppend) fail('DEV057_EXTERNAL_MIGRATION_APPEND_INVALID')
    if (projedPrincipalAppend) fail('DEV057_PROJED_MIGRATION_APPEND_INVALID')
    if (fmsCatalogActivationAppend) fail('DEV060_MIGRATION_APPEND_INVALID')
    if(administrationAppend)fail('DEV070_MIGRATION_APPEND_INVALID')
    if (lifecycleGuard) {
      if (baseline.bundle.value.entries?.length !== 31 || current.bundle.entries?.length !== 31) fail('DEV014_LIFECYCLE_REPLAY_LEDGER_REQUIRED')
      // FORWARD_APPLY is the existing native Job-required disposition. Here
      // the complete bundle is unchanged: the Job must replay all 31 checksums
      // and produce a new receipt with applied=0. No DDL is authorized.
      migration = { ...migration, migrationDisposition: 'FORWARD_APPLY', replayOnly: true }
    }
  } catch (error) {
    if (lifecycleEnable) throw error // enablement executes zero DDL, without append fallback
    if (!controlledTransition || error?.code !== 'ROUTINE_MIGRATION_CHANGED') throw error
    migration = noticeAppend ? assertReleaseNoticeAppend(migrationBaseline,current.bundle,intent.sourceRevision,undefined,controlledTransition.releaseMode === AI_ACCESS_MODE ? AI_ACCESS_MODE : controlledTransition.releaseMode === EFFECTIVE_MODE) : aiConnectionAppend ? assertAiConnectionAppend(migrationBaseline,current.bundle) : loginPerformanceAppend ? assertLoginPerformanceAppend(migrationBaseline,current.bundle) : governanceReadAppend ? assertGovernanceReadAppend(migrationBaseline,current.bundle) : unifiedRootAppend ? assertUnifiedRootAppend(migrationBaseline,current.bundle) : projetNameAppend ? assertProjetNameAppend(migrationBaseline,current.bundle) : erpExpenseAppend ? assertErpExpenseAppend(migrationBaseline,current.bundle) : employeeDeadlineAppend ? assertEmployeeDeadlineAppend(migrationBaseline,current.bundle)
      : controlledTransition.releaseMode === PROJET_SIGNIN_MODE ? assertProjetSigninAppend(migrationBaseline,current.bundle)
      : controlledTransition.releaseMode === UNIFIED_PDM_MODE ? assertUnifiedPdmAppend(migrationBaseline,current.bundle) : controlledTransition.releaseMode === CENTRAL_EMPLOYEE_MODE ? assertCentralEmployeeAppend(migrationBaseline,current.bundle) : controlledTransition.releaseMode === EMPLOYEE_LINK_MODE ? assertEmployeeLinkAppend(migrationBaseline,current.bundle) : controlledTransition.releaseMode === APP_ADMIN_FULL_MODE ? assertAppAdminFullAppend(migrationBaseline,current.bundle) : controlledTransition.releaseMode === GOVERNANCE_UPDATE_MODE ? assertGovernanceUpdateAppend(migrationBaseline,current.bundle) : controlledTransition.releaseMode === GREASE_ADMIN_MODE ? assertGreaseAdminAppend(migrationBaseline,current.bundle) : controlledTransition.releaseMode === CANONICAL_WRITE_MODE ? assertCanonicalWriteAppend(migrationBaseline,current.bundle)
      : controlledTransition.releaseMode === FULL_ACCESS_MODE ? assertFullAccessAppend(migrationBaseline,current.bundle)
      : controlledTransition.releaseMode === GREASE_TRAP_MODE
      ? assertGreaseTrapAppend(migrationBaseline,current.bundle)
      : controlledTransition.releaseMode === ADMIN_SCOPE_MODE
      ? assertAdminScopeAppend(migrationBaseline,current.bundle)
      : controlledTransition.releaseMode === FMS_PROJECTION_CURRENT_RELEASE_MODE
      ? assertFmsProjectionCurrentAppend(migrationBaseline,current.bundle)
      : controlledTransition.releaseMode === DEV057_USERS_RELEASE_MODE
      ? assertDev057UsersAppend(migrationBaseline,current.bundle)
      : controlledTransition.releaseMode === DEV057_EXTERNAL_RELEASE_MODE
      ? assertDev057ExternalAppend(migrationBaseline, current.bundle)
      : controlledTransition.releaseMode === DEV057_PROJED_RELEASE_MODE
      ? assertDev057ProjedAppend(baseline.bundle.value, current.bundle)
      : controlledTransition.releaseMode === DEV070_RELEASE_MODE
      ? assertDev070AdministrationAppend(baseline.bundle.value,current.bundle)
      : controlledTransition.releaseMode === DEV058_RELEASE_MODE
      ? assertDev058RolePolicyAppend(baseline.bundle.value, current.bundle)
      : controlledTransition.releaseMode === DEV059_RELEASE_MODE
      ? assertDev059FmsAuthorityAppend(baseline.bundle.value, current.bundle)
      : controlledTransition.releaseMode === DEV060_RELEASE_MODE
      ? assertDev060FmsCatalogActivationAppend(baseline.bundle.value, current.bundle)
      : controlledTransition.releaseMode === 'DEV014_PRINCIPAL_LIFECYCLE_V2_REMEDIATION'
      ? assertDev014PrincipalLifecycleV2Append(baseline.bundle.value, current.bundle)
      : controlledTransition.releaseMode === 'DEV014_PRODUCER_CONTRACT_REMEDIATION'
      ? assertDev014ContractMigrationAppend(baseline.bundle.value, current.bundle)
      : controlledTransition.releaseMode === 'DEV014_APPLICATION_REGISTRATION_REMEDIATION'
        ? assertDev014ApplicationRegistrationAppend(baseline.bundle.value, current.bundle)
        : controlledTransition.releaseMode === 'DEV014_ACTIVATION_CONTRACT_REMEDIATION'
          ? assertDev014ActivationContractAppend(baseline.bundle.value, current.bundle)
        : controlledTransition.releaseMode === 'DEV014_PROJECTION_CONTRACT_REMEDIATION'
          ? assertDev014ProjectionContractAppend(baseline.bundle.value, current.bundle)
        : controlledTransition.releaseMode === 'DEV014_MANAGED_PRINCIPAL_PROJECTION_REMEDIATION'
          ? assertDev014ManagedPrincipalProjectionAppend(baseline.bundle.value, current.bundle)
          : controlledTransition.releaseMode === 'DEV057_WRITER_FENCE_REMEDIATION'
            ? assertDev057WriterFenceAppend(baseline.bundle.value, current.bundle)
          : controlledTransition.releaseMode === 'DEV057_PRINCIPAL_CONTRACT_REMEDIATION'
            ? assertDev057PrincipalContractAppend(baseline.bundle.value, current.bundle)
          : controlledTransition.releaseMode === 'DEV057_CUTOVER_SOURCE_REMEDIATION'
            ? assertDev057CutoverSourceAppend(baseline.bundle.value, current.bundle)
          : controlledTransition.releaseMode === 'DEV057_EMPLOYEE_NUMBER_COMMAND_RECEIPT_V2_REMEDIATION'
            ? assertDev057EmployeeNumberCommandReceiptV2Append(baseline.bundle.value, current.bundle)
          : controlledTransition.releaseMode === 'DEV057_PRINCIPAL_GRANTS_V4_REMEDIATION'
            ? assertDev057PrincipalGrantsV4Append(baseline.bundle.value, current.bundle)
          : controlledTransition.releaseMode === 'DEV057_PRINCIPAL_GRANTS_V3_REMEDIATION'
            ? assertDev057PrincipalGrantsV3Append(baseline.bundle.value, current.bundle)
        : assertDev013ControlledMigrationAppend(baseline.bundle.value, current.bundle)
  }
  const infraChanged = !same(intent.infraReceiptRef, baseline.intent.infraReceiptRef)
  let smokeRotationContinuation = null
  let appliedAbortInfraBaseline = null
  const smokeRotationSourceReuse = appArtifactReuse != null
    || (controlledSmokeRotation && values.infra?.sourceRevision !== intent.sourceRevision)
    || (values.infra?.mutationProfile === 'APP_INFRA_SMOKE_CREDENTIAL_ROTATION' && toolRotationPredecessor &&
      values.infra?.sourceRevision !== intent.sourceRevision)
  if (!migration.replayOnly && (values.readiness?.appliedAbortInfraBaseline || values.authorization?.appliedAbortInfraBaseline)) fail('DEV014_ABORT_INFRA_BASELINE_INVALID')
  if (migration.migrationDisposition === 'FORWARD_APPLY') {
    if (!infraChanged) fail('DEV013_MIGRATION_INFRA_RECEIPT_INVALID')
    const toolSource = resolveMigrationInfraReceiptSource({
      controlledTransition, toolRotation, toolRotationPredecessor, intentSourceRevision: intent.sourceRevision,
    })
    assertDev013MigrationInfraReceipt(values.infra, profile, (aiConnectionAppend || unifiedRootAppend) && controlledSmokeRotation ? intent.sourceRevision : toolSource)
    if (migration.replayOnly) {
      const infraProfile = JSON.parse(readSourceFile(root, intent.sourceRevision, 'config/release/dev040-production-release-infra-plan.json'))
      const applied = await readAppliedAbortInfraBaseline({root,profile,transport,baseline,intent,values,infraProfile})
      const previousInfra = applied?.value ?? (await transport.readJson(baseline.intent.infraReceiptRef, profile.artifact.releaseBucket, ['receipts'])).value
      assertDev014LifecycleReplayInfra({ root, profile, intent, baselineIntent: {sourceRevision:applied?.sourceRevision ?? baseline.intent.sourceRevision}, infra: values.infra, previousInfra, infraProfile })
      if (applied) appliedAbortInfraBaseline = {infraReceiptRef:applied.ref,attemptIntentRef:applied.attemptIntentRef,terminalRef:applied.terminalRef,prepareRef:applied.prepareRef,sourceRevision:applied.sourceRevision}
    }
  } else if (controlledTransition?.releaseMode === 'DEV014_MANAGED_DIRECTORY_ACTIVATION') {
    if (!infraChanged) fail('DEV014_RUNTIME_INFRA_RECEIPT_INVALID')
    try { assertDev013MigrationInfraReceipt(values.infra, profile, intent.sourceRevision) } catch { fail('DEV014_RUNTIME_INFRA_RECEIPT_INVALID') }
  } else if (controlledTransition?.releaseMode === 'DEV014_LOGIN_FIXTURE_CORRECTION') {
    if (!infraChanged) fail('DEV014_LOGIN_FIXTURE_INFRA_RECEIPT_INVALID')
    try { assertDev013MigrationInfraReceipt(values.infra, profile, values.infra?.sourceRevision) } catch { fail('DEV014_LOGIN_FIXTURE_INFRA_RECEIPT_INVALID') }
  } else if (infraChanged) {
    if ((controlledTransition && !lifecycleEnable && !controlledSmokeRotation) || baseline.repair) fail('ROUTINE_INFRA_REF_CHANGED')
    if (toolRotation) {
      // Full immutable plan/source proof was checked above; SQL stays unchanged.
    } else if (controlledSmokeRotation) {
      smokeRotationContinuation = await assertSmokeRotationContinuation({ root, profile, transport, intent, values, baseline,
        predecessor: toolRotationPredecessor, readSourceFile, readInfrastructureTree,
        sourceReuse: appArtifactReuse != null && values.infra.sourceRevision !== intent.sourceRevision })
    } else if (values.infra?.mutationProfile === 'APP_INFRA_REUSE') {
      smokeRotationContinuation = await assertSmokeInfraReuseContinuation({ root, profile, transport, intent, values, baseline, readSourceFile, readInfrastructureTree })
    } else if (!controlledTransition && values.infra?.mutationProfile === SMOKE_WORKFLOW_CONTRACT_CORRECTION_PROFILE) {
      smokeRotationContinuation = await assertSmokeWorkflowContractCorrectionContinuation({ root, profile, transport, intent, values, baseline, readSourceFile })
    } else {
      if (lifecycleEnable) fail('DEV014_LIFECYCLE_ENABLEMENT_INFRA_REUSE_REQUIRED')
      if (values.infra?.mutationProfile !== 'APP_INFRA_SMOKE_CREDENTIAL_ROTATION') fail('ROUTINE_INFRA_REF_CHANGED')
      smokeRotationContinuation = await assertSmokeRotationContinuation({ root, profile, transport, intent, values, baseline,
        predecessor: toolRotationPredecessor, readSourceFile, readInfrastructureTree,
        sourceReuse: smokeRotationSourceReuse })
    }
  }
  if (infraChanged && values.infra?.mutationProfile === SMOKE_WORKFLOW_CONTRACT_CORRECTION_PROFILE &&
      smokeRotationContinuation?.evidenceScope !== 'OWNER_SEALED_APPLIED_WORKFLOW_CONTRACT_CORRECTION') fail('ROUTINE_INFRA_CHANGED')
  // DEV-060 combines a forward-only migration append with a previously sealed
  // smoke-credential rotation. The FORWARD_APPLY branch above must still
  // validate that rotation; otherwise the outer deploy verifier can only see
  // a missing continuation after all migration checks have passed.
  if (controlledSmokeRotation && infraChanged && !smokeRotationContinuation) {
    smokeRotationContinuation = await assertSmokeRotationContinuation({ root, profile, transport, intent, values, baseline,
      predecessor: toolRotationPredecessor, readSourceFile, readInfrastructureTree,
      sourceReuse: smokeRotationSourceReuse })
  }
  if ((projetNameAppend || unifiedRootAppend) && controlledSmokeRotation && !smokeRotationContinuation) fail('SMOKE_ROTATION_CONTINUATION_MISSING')
  if (aiConnectionAppend && controlledSmokeRotation) {
    if (!smokeRotationContinuation) fail('SMOKE_ROTATION_CONTINUATION_MISSING')
    migration.abortedMigrationRef = await verifyAiAbortedMigration({ profile, transport, intent, proof: values.infra.smokeRotation, migration })
  }
  if (schemaPredecessor) {
    const { bundle, ...evidence } = schemaPredecessor
    migration.schemaPredecessor = { ...evidence, sourceRevision: bundle.value.sourceRevision, manifestSha256: bundle.value.manifestSha256 }
  }
  if (appArtifactReuse?.appliedSchema) migration.appliedSchemaReuse = appArtifactReuse.appliedSchema
  if (routineSchema) migration.appliedSchemaBaseline = {
    migrationReceiptRef: routineSchema.migrationReceiptRef, migrationBundleRef: routineSchema.migrationBundleRef,
  }
  if (plannedCallerAppend || recoveredCallerAppend) migration.plannedRuntimeCallerAppend = {
    disposition: 'PLANNED_NOT_APPLIED', currentRuntimeConfigRef: baseline.intent.runtimeConfigRef,
    candidateRuntimeConfigRef: intent.runtimeConfigRef,
  }
  for (const name of ['authorization', 'readiness']) {
    const value = values[name]
    if (value.ownerApplicationId !== profile.application.id || value.sourceRevision !== intent.sourceRevision || value.releaseId !== intent.releaseId || !same(value.baselineIntentRef, intent.baselineIntentRef)) fail('ROUTINE_AUTHORITY_MISMATCH')
  }
  return { ...(toolRotation ? { toolImageRotation: toolRotation } : {}), ...(toolRotationPredecessor ? { toolImageRotationPredecessor: toolRotationPredecessor.continuationEvidence } : {}), ...(appArtifactReuse ? { appArtifactReuse } : {}), ...(appliedAbortInfraBaseline ? { appliedAbortInfraBaseline } : {}), ...(smokeRotationContinuation ? { smokeRotationContinuation } : {}), baselineIntentRef: intent.baselineIntentRef, baselineTerminalRef: baseline.terminal.ref, baselineMigrationRef: routineSchema?.migrationReceiptRef ?? baseline.migration.ref, ...(baseline.repair ? { principalOnlyForwardRepair: { rollbackRef: baseline.repair.rollbackRef, recoveryRef: baseline.repair.recoveryRef } } : {}), infrastructureSha256, ...migration, previousRevision: intent.previousRevision, databaseVerification: migration.migrationDisposition === 'FORWARD_APPLY' ? 'OWNER_MIGRATION_JOB_REQUIRED_BEFORE_CANDIDATE' : 'PRIOR_RELEASE_EVIDENCE_PLUS_CURRENT_RUNTIME_SMOKE', liveLedgerRead: false, releaseMode: controlledTransition?.releaseMode ?? 'ROUTINE_UNCHANGED_RUNTIME', controlledTransition }
}
