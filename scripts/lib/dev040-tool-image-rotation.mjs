import { AI_CONNECTION_MODE, AI_CONNECTION_ENTRY, AI_PRODUCTION_ENV, assertAiConnectionAppend } from './dev074-ai-connection-migration.mjs'
import { LOGIN_PERFORMANCE_ENTRY, LOGIN_PERFORMANCE_MODE, assertLoginPerformanceAppend } from './dev057-login-performance-migration.mjs'
import { GOVERNANCE_READ_ENTRIES, GOVERNANCE_READ_ENTRY, GOVERNANCE_READ_MODE } from './dev057-governance-read-migration.mjs'
import { assertErpExpenseAppend, ERP_EXPENSE_ENTRY, ERP_EXPENSE_MODE } from './dev057-erp-expense-migration.mjs'
import { assertUnifiedRootAppend, UNIFIED_ROOT_ENTRY, UNIFIED_ROOT_MODE } from './dev070-unified-root-migration.mjs'
import { assertProjetNameAppend, PROJET_NAME_ENTRY, PROJET_NAME_MODE } from './dev057-projet-name-migration.mjs'
import { EMPLOYEE_DEADLINE_ENTRY, EMPLOYEE_DEADLINE_MODE, PROJET_SIGNIN_ENTRY, PROJET_SIGNIN_MODE, assertHistoricalLocalSigninEntries } from './dev057-projet-signin-migration.mjs'
import { UNIFIED_PDM_ENTRY, UNIFIED_PDM_MODE } from './dev057-unified-pdm-migration.mjs'
import { CENTRAL_EMPLOYEE_ENTRIES, CENTRAL_EMPLOYEE_MODE, CENTRAL_EMPLOYEE_088_REPLAY_MODE, CENTRAL_EMPLOYEE_088_REMEDIATION, assertCentralEmployeeAppend, assertCentralEmployee088Entries, assertCentralEmployeeEntries } from "./dev057-central-employee-migration.mjs"
import { APP_ADMIN_FULL_ENTRIES, APP_ADMIN_FULL_MODE, APP_ADMIN_FULL_SLICE, APP_ADMIN_FULL_REMEDIATION, assertAppAdminFullEntries, assertAppAdminFullAppend, assertAppAdminFullReleaseAuthority } from './dev070-app-admin-full-migration.mjs'
import { EMPLOYEE_LINK_ENTRY, EMPLOYEE_LINK_MODE } from './dev057-projed-employee-link-migration.mjs'
import { GOVERNANCE_UPDATE_ENTRIES, GOVERNANCE_UPDATE_MODE } from './dev070-governance-update-migration.mjs'
import { GREASE_ADMIN_ENTRY, GREASE_ADMIN_MODE, GREASE_ADMIN_SLICE, GREASE_ADMIN_REMEDIATION, assertGreaseAdminEntries, assertGreaseAdminAppend, assertGreaseAdminReleaseAuthority } from './dev038-grease-admin-migration.mjs'
import { CANONICAL_WRITE_ENTRY, CANONICAL_WRITE_MODE } from './dev070-canonical-write-migration.mjs'
import {FULL_ACCESS_ENTRY,FULL_ACCESS_MODE,GREASE_TRAP_ENTRY,GREASE_TRAP_MODE,ADMIN_SCOPE_MODE,ADMIN_SCOPE_ENTRY,FMS_PROJECTION_CURRENT,FMS_PROJECTION_CURRENT_RELEASE_MODE} from './dev070-fms-projection-current-migration.mjs'
import { DEV057_USERS_MIGRATIONS, DEV057_USERS_ENTRY_COUNT, DEV057_USERS_RELEASE_MODE } from './dev057-projed-users-migration.mjs'
import { isDev057CallerProfileAppend } from './dev057-projed-caller-profile.mjs'
import { DEV057_EXTERNAL_MIGRATION, DEV057_EXTERNAL_ENTRY_COUNT, DEV057_EXTERNAL_RELEASE_MODE } from './dev057-projed-external-migration.mjs'
import { spawnSync } from 'node:child_process'
import { gunzipSync } from 'node:zlib'
import { canonicalize, sha256, assertImmutableRef, releasePaths, OWNER_EXECUTION_MODES } from './dev012-owner-release-runtime.mjs'
import { assertMigrationReceipt, readGitBlob } from './dev012-owner-stage-executor.mjs'
import { assertMigrationBundle } from './dev012-production-migration-runner.mjs'
import { assertDev040ReleaseIntent } from './dev040-orgmaster-independent-release.mjs'
import { assertMigrationToolBuildEvidence } from './dev040-tool-image-build.mjs'
import { matchGitSourceArchive } from './dev040-git-archive.mjs'
import { DEV058_MIGRATION_ENTRIES, DEV058_MIGRATION_ENTRY_COUNT, DEV058_MIGRATION_PREFIX_COUNT, DEV058_MIGRATION_PREFIX_SHA256 } from './dev058-role-policy-migration.mjs'
import { DEV059_FMS_AUTHORITY_MIGRATIONS, DEV059_MIGRATION_ENTRY_COUNT } from './dev059-fms-authority-migration.mjs'
import {DEV070_MIGRATION_ENTRIES,DEV070_MIGRATION_ENTRY_COUNT,DEV070_RELEASE_MODE,ORGMASTER_FMS_DELIVERY_FLAG,isFmsDeliveryAppend} from './dev070-administration-migration.mjs'
import { DEV057_PROJED_MIGRATIONS, DEV057_PROJED_RELEASE_MODE } from './dev057-projed-principal-migration.mjs'
import {assertSmokeInfraReuseEvidence,readSmokeReuseProviderState} from './dev057-smoke-rotation-continuation.mjs'
import { DEV057_PRINCIPAL_SMOKE_RECIPE, isDev057PrincipalSmokeBlobTransition } from './dev057-principal-smoke-transition.mjs'
import {normalizeTerraformStateMeta} from './dev040-tool-terraform.mjs'

export const TOOL_RECIPES = Object.freeze([
  'infra/google-cloud/dev-040-production-release/migration-runner.Dockerfile',
  'infra/google-cloud/dev-040-production-release/dev057-principal-pair-diagnostic.Dockerfile',
  'infra/google-cloud/dev-040-production-release/dev057-v4-catalog-readback.Dockerfile',
])
export const MIGRATION_JOB_ADDRESS = 'google_cloud_run_v2_job.migration[0]'
const PRINCIPAL_SMOKE_WORKFLOW_ADDRESS = 'google_workflows_workflow.candidate_smoke[0]'
const H40 = /^[a-f0-9]{40}$/u
const H64 = /^[a-f0-9]{64}$/u
const PRODUCTION_PROFILE_PATH = 'config/release/dev040-orgmaster-independent-production-v3.json'
const TOOL_INFRASTRUCTURE_PATHS = Object.freeze([
  'infra/google-cloud/dev-040-production-release',
  PRODUCTION_PROFILE_PATH,
  'config/release/dev040-production-release-infra-plan.json',
  'config/dev-010/n1c-orgmaster.json',
])
const same = (a, b) => canonicalize(a) === canonicalize(b)
function fail(code) { throw Object.assign(new Error(`TOOL_ROTATION_${code}`), { code: `TOOL_ROTATION_${code}` }) }
export function sealToolEvidence(core) { return { ...core, receiptSha256: sha256(canonicalize(core)) } }
export function assertToolSeal(value) {
  const { receiptSha256, ...core } = value ?? {}
  if (!H64.test(receiptSha256 ?? '') || receiptSha256 !== sha256(canonicalize(core))) fail('EVIDENCE_HASH_INVALID')
  return value
}

function assertToolControlStage(value, profile, intent, stage) {
  const { receiptSha256, ...core } = value ?? {}
  if (value?.schemaVersion !== 'jenfu.dev012.stage-receipt.v1'
    || value.ownerApplicationId !== profile.application.id || value.releaseId !== intent.releaseId
    || value.sourceRevision !== intent.sourceRevision || value.stage !== stage || value.status !== 'PASS'
    || receiptSha256 !== sha256(canonicalize(core))) fail('BASELINE_INVALID')
  return value
}
export const TOOL_ROTATION_FINAL_CONTROL_RESULTS = Object.freeze(['RELEASED', 'PRE_ACTIVATION_ABORTED', 'ROLLED_BACK'])

function readJsonBytes(read, code) {
  try { return JSON.parse(read.bytes.toString('utf8')) } catch { fail(code) }
}

export async function readToolNoopCentralEmployeeRecoveryEvidence({ transport, profile, attemptIntent, attemptRef }) {
  const paths = releasePaths(profile, attemptIntent, attemptRef.sha256)
  const [deploymentRead, migrationRead] = await Promise.all([
    transport.readBytes(paths.deployment, { prefixes: ['receipts'] }),
    transport.readBytes(paths.migrate, { prefixes: ['receipts'] }),
  ])
  const deployment = readJsonBytes(deploymentRead, 'BASELINE_INVALID')
  const migration = readJsonBytes(migrationRead, 'BASELINE_INVALID')
  const bundleRef = deployment?.migrationBundleRef
  if (deploymentRead.ref?.uri !== paths.deployment || migrationRead.ref?.uri !== paths.migrate
    || !bundleRef?.uri || !H64.test(bundleRef.sha256 ?? '')) fail('BASELINE_INVALID')
  assertImmutableRef(bundleRef, profile.artifact.releaseBucket, [profile.artifact.migrationBundlePrefix])
  const bundleRead = await transport.readBytes(bundleRef.uri, {
    prefixes: [profile.artifact.migrationBundlePrefix], expectedSha256: bundleRef.sha256,
  })
  const bundle = readJsonBytes(bundleRead, 'BASELINE_INVALID')
  return {
    deploymentRead: { ...deploymentRead, value: deployment },
    migrationRead: { ...migrationRead, value: migration },
    bundleRead: { ...bundleRead, value: bundle },
  }
}

export function assertNoopCentralEmployeeMigrationRecovery({ root, profile, attemptIntent, attemptRef,
  baselineIntent, baselineIntentRef, baselineMigrationBundleRead, prepare, recoveryEvidence }) {
  const paths = releasePaths(profile, attemptIntent, attemptRef.sha256)
  const sourceProfile = JSON.parse(readGitBlob(root, PRODUCTION_PROFILE_PATH, attemptIntent.sourceRevision).toString('utf8'))
  const baselineProfile = JSON.parse(readGitBlob(root, PRODUCTION_PROFILE_PATH, baselineIntent.sourceRevision).toString('utf8'))
  const routine = prepare.facts?.routine
  const baselineMigrationBundle = baselineMigrationBundleRead?.value
  const { deploymentRead, migrationRead, bundleRead } = recoveryEvidence ?? {}
  const deployment = deploymentRead?.value, migration = migrationRead?.value, bundle = bundleRead?.value
  const bundleRef = deployment?.migrationBundleRef
  if (!baselineMigrationBundleRead?.ref || !Buffer.isBuffer(baselineMigrationBundleRead.bytes)
    || sha256(baselineMigrationBundleRead.bytes) !== baselineMigrationBundleRead.ref.sha256
    || !same(readJsonBytes(baselineMigrationBundleRead, 'BASELINE_INVALID'), baselineMigrationBundle)) fail('BASELINE_INVALID')
  assertImmutableRef(baselineMigrationBundleRead.ref, profile.artifact.releaseBucket, [profile.artifact.migrationBundlePrefix])
  assertMigrationBundle(baselineMigrationBundle, {
    target: { ownerApplicationId: profile.application.id, ledger: baselineProfile.migrations.ledger,
      baselineCount: baselineProfile.migrations.baselineCount },
    sourceRevision: baselineIntent.sourceRevision, bundleSha256: baselineMigrationBundleRead.ref.sha256,
    bytes: baselineMigrationBundleRead.bytes,
  })
  if (baselineMigrationBundle.manifestSha256 !== baselineIntent.migrationManifestSha256) fail('BASELINE_INVALID')
  const identity = ({ order, version, path, sourceSha256, appliedSha256 }) => ({ order, version, path, sourceSha256, appliedSha256 })
  if (!same(baselineMigrationBundle.entries.map(identity), baselineProfile.migrations.entries.map(identity))) fail('BASELINE_INVALID')
  const append = assertCentralEmployeeAppend(baselineMigrationBundle, bundle)
  if (attemptIntent.baselineIntentRef == null || !same(attemptIntent.baselineIntentRef, baselineIntentRef)
    || !H40.test(baselineIntent.sourceRevision ?? '') || !H40.test(attemptIntent.sourceRevision ?? '')
    || routine?.releaseMode !== CENTRAL_EMPLOYEE_MODE
    || routine.controlledTransition?.releaseMode !== CENTRAL_EMPLOYEE_MODE
    || !same(routine.controlledTransition?.remediation, CENTRAL_EMPLOYEE_088_REMEDIATION)
    || routine.migrationDisposition !== append.migrationDisposition
    || routine.pendingMigrationCount !== append.pendingMigrationCount
    || routine.migrationInputsSha256 !== append.migrationInputsSha256
    || !same(routine.baselineIntentRef, baselineIntentRef)
    || deploymentRead?.ref?.uri !== paths.deployment || migrationRead?.ref?.uri !== paths.migrate
    || deployment?.schemaVersion !== sourceProfile.schemas.deploymentCapsule
    || deployment.ownerApplicationId !== sourceProfile.application.id
    || !same(deployment.releaseIntentRef, attemptRef) || deployment.releaseIntentSha256 !== attemptRef.sha256
    || deployment.sourceRevision !== attemptIntent.sourceRevision || deployment.deadlineAt !== attemptIntent.deadlineAt
    || !same(bundleRef, bundleRead?.ref) || bundle?.sourceRevision !== attemptIntent.sourceRevision
    || bundle?.manifestSha256 !== attemptIntent.migrationManifestSha256
    || migration?.schemaVersion !== 'jenfu.dev012.migration-receipt.v1'
    || migrationRead?.ref?.sha256 == null || migration.applied !== 0 || migration.replayed !== 86
    || migration.sourceRevision !== attemptIntent.sourceRevision
    || migration.manifestSha256 !== attemptIntent.migrationManifestSha256
    || migration.ledgerCount !== 86 || migration.database !== 'jenfu_prod'
    || migration.ledger !== sourceProfile.migrations.ledger) fail('BASELINE_INVALID')
  assertMigrationBundle(bundle, {
    target: { ownerApplicationId: sourceProfile.application.id, ledger: sourceProfile.migrations.ledger,
      baselineCount: sourceProfile.migrations.baselineCount },
    sourceRevision: attemptIntent.sourceRevision, bundleSha256: bundleRead.ref.sha256, bytes: bundleRead.bytes,
  })
  assertCentralEmployee088Entries(bundle.entries)
  if (!same(bundle.entries.map(identity), sourceProfile.migrations.entries.map(identity))) fail('BASELINE_INVALID')
  assertMigrationReceipt(migration, sourceProfile, attemptIntent, {
    allowForward: true, forwardPlan: { releaseMode: CENTRAL_EMPLOYEE_088_REPLAY_MODE, pendingMigrationCount: 1, replayOnly: true },
  })
  return { status: 'VERIFIED_NOOP_CENTRAL_EMPLOYEE_REPLAY', migrationReceiptRef: migrationRead.ref,
    deploymentCapsuleRef: deploymentRead.ref, migrationBundleRef: bundleRead.ref }
}

export function assertToolRecoveredControl({ profile, attemptIntent, attemptRef, baselineIntentRef,
  infraRef, priorInfra, baselineActiveRevision, control, prepareRead, rollbackRead, terminalRead,
  root, baselineIntent, baselineMigrationBundleRead, recoveryEvidence = null }) {
  const paths = releasePaths(profile, attemptIntent, attemptRef.sha256)
  const prepare = assertToolControlStage(prepareRead.value, profile, attemptIntent, 'prepare')
  const rollback = assertToolControlStage(rollbackRead.value, profile, attemptIntent, 'rollback')
  const terminal = assertToolControlStage(terminalRead.value, profile, attemptIntent, 'terminal')
  const rollbackFacts = rollback.facts, terminalFacts = terminal.facts
  // A historical rollback executor wrote the already-cleaned candidate
  // revision into the finalized abort head.  Accept that legacy shape only
  // when the sealed abort receipts and the provider baseline prove that the
  // candidate was removed; every unrelated/non-owned revision still fails.
  const serviceCandidate = typeof control.candidateRevision === 'string'
    && control.candidateRevision.startsWith(`${profile.target.serviceName}-`)
  const aborted = control.result === 'PRE_ACTIVATION_ABORTED'
  const noOpMigrationProof = aborted && rollbackFacts?.databaseDisposition === 'FORWARD_APPLIED'
    ? assertNoopCentralEmployeeMigrationRecovery({ root, profile, attemptIntent, attemptRef,
      baselineIntent, baselineIntentRef, baselineMigrationBundleRead, prepare, recoveryEvidence })
    : null
  const verifiedRecovery = aborted
    ? (control.candidateRevision === null || serviceCandidate)
      && (['NOT_APPLIED', 'UNCHANGED_VERIFIED'].includes(rollbackFacts?.databaseDisposition)
        || (rollbackFacts?.databaseDisposition === 'FORWARD_APPLIED'
          && noOpMigrationProof?.status === 'VERIFIED_NOOP_CENTRAL_EMPLOYEE_REPLAY'))
    : control.result === 'ROLLED_BACK' && !attemptIntent.principalOnlyRecovery
      && serviceCandidate && control.candidateRevision !== baselineActiveRevision
      && rollbackFacts?.databaseDisposition === 'UNCHANGED_VERIFIED'
      && rollbackFacts.entrypointRecovery?.result === 'BASELINE_ALREADY_ACTIVE'
      && !rollbackFacts.administrationRecovery && !terminalFacts?.administrationRecovery
  if (prepareRead.ref.uri !== paths.prepare || rollbackRead.ref.uri !== paths.rollback || terminalRead.ref.uri !== paths.terminal
    || control.releaseId !== attemptIntent.releaseId || control.sourceRevision !== attemptIntent.sourceRevision
    || control.sourceLockSha256 !== attemptIntent.sourceLockRef.sha256 || control.previousRevision !== baselineActiveRevision
    || !verifiedRecovery || !same(attemptIntent.baselineIntentRef, baselineIntentRef)
    || !same(attemptIntent.infraReceiptRef, infraRef) || attemptIntent.previousRevision !== baselineActiveRevision
    || !same(prepare.facts?.prerequisiteRefs?.infra, infraRef)
    || prepare.facts?.migrationRunnerDigest !== priorInfra.migrationRunnerDigest
    || rollbackFacts?.result !== control.result || terminalFacts?.result !== control.result
    || rollbackFacts.previousRevision !== baselineActiveRevision || terminalFacts.previousRevision !== baselineActiveRevision
    || terminalFacts.databaseDisposition !== rollbackFacts.databaseDisposition
    || rollbackFacts.entrypointRecovery?.changed !== false
    || !same(terminalFacts.entrypointRecovery, rollbackFacts.entrypointRecovery)
    || !same(rollbackFacts.recoveryOrder, ['TRAFFIC_ROLLBACK', 'TAG_CLEANUP', 'ENTRYPOINT_BASELINE_RESTORE'])
    || !same(terminal.previousReceiptRef, rollbackRead.ref)) fail('BASELINE_INVALID')
  return { prepare, rollback, terminal }
}

export function assertToolRecoveredControlFromBaseline({ baseline, baselineIntent, ...options }) {
  return assertToolRecoveredControl({ ...options, baselineIntent,
    baselineMigrationBundleRead: baseline?.bundle })
}
export function assertToolOwner(profile) {
  if (profile.application.id !== 'orgmaster' || profile.target.projectId !== 'jenfu-platform-prod'
    || profile.target.region !== 'asia-east1' || profile.target.serviceName !== 'orgmaster-prod'
    || profile.artifact.releaseBucket !== 'jenfu-platform-prod-orgmaster-release'
    || profile.state.backendKey !== 'dev-040-r2/production-release/default.tfstate') fail('OWNER_INVALID')
}
/** Existing rotation callers bind migration only. Audit other fixed recipes
 * separately; this never makes a migration proof authority for another image. */
export function toolExecutableInputs(root, revision, recipe = TOOL_RECIPES[0]) {
  if (!H40.test(revision)) fail('SOURCE_INVALID')
  if (!TOOL_RECIPES.includes(recipe)) fail('RECIPE_INVALID')
  const read = file => readGitBlob(root, file, revision)
  const files = [recipe, ...read(recipe).toString('utf8').split(/\r?\n/u)
    .filter(line => line.startsWith('COPY ')).flatMap(line => line.trim().split(/\s+/u).slice(1, -1))]
  for (const file of ['.dockerignore', `${recipe}.dockerignore`, '.gitattributes']) {
    const exists = spawnSync('git', ['cat-file', '-e', `${revision}:${file}`], { cwd: root, windowsHide: true })
    if (exists.status === 0) files.push(file)
  }
  // Git applies ancestor attributes while producing each copied source file.
  const attributeFiles = new Set()
  for (const source of files) {
    const parts = source.split('/').slice(0, -1)
    while (parts.length) {
      attributeFiles.add(`${parts.join('/')}/.gitattributes`)
      parts.pop()
    }
  }
  const attributes = spawnSync('git', ['ls-tree', '-r', '--name-only', revision],
    { cwd: root, windowsHide: true, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
  if (attributes.error || attributes.status !== 0) fail('SOURCE_INVALID')
  for (const file of attributes.stdout.split(/\r?\n/u).filter(Boolean)) if (attributeFiles.has(file)) files.push(file)
  if (files.some(file => !/^[A-Za-z0-9._/-]+$/u.test(file) || file.includes('..'))) fail('COPY_INVALID')
  return [...new Set(files)].sort().map(path => ({ path, sha256: sha256(read(path)) }))
}
function infrastructureTreeEntries(root, revision) {
  if (!H40.test(revision)) fail('SOURCE_INVALID')
  const result = spawnSync('git', ['ls-tree', '-r', '-z', revision, '--', ...TOOL_INFRASTRUCTURE_PATHS],
    { cwd: root, encoding: null, windowsHide: true })
  if (result.status !== 0 || !result.stdout.length) fail('SOURCE_INVALID')
  return result.stdout.toString('utf8').split('\0').filter(Boolean)
}
export function toolInfrastructureFingerprint(root, revision) {
  const entries = infrastructureTreeEntries(root, revision)
    .filter(entry => !TOOL_RECIPES.includes(entry.split('\t').at(-1)))
  return sha256(entries.join('\0'))
}
function gitIsAncestor(root, ancestor, descendant) {
  if (!H40.test(ancestor ?? '') || !H40.test(descendant ?? '')) return false
  const result = spawnSync('git', ['merge-base', '--is-ancestor', ancestor, descendant],
    { cwd: root, windowsHide: true, stdio: ['ignore', 'ignore', 'ignore'] })
  if (result.error) fail('SOURCE_INVALID')
  return result.status === 0
}
export function assertReusableAfterStateEvidence(existing, current) {
  const normalize = value => ({ ...value, stateMeta: normalizeTerraformStateMeta(value?.stateMeta) })
  if (!existing || !current || !same(normalize(existing), normalize(current))) fail('RECOVERY_AFTER_STATE_CHANGED')
  return existing
}

/** Resolve only an already-consumed reuse receipt's immutable infra anchor. */
export async function assertToolInfrastructureBasis({root,profile,transport,baselineIntent,infraRef,infra,currentSourceRevision,
  beforeState,readHistoricalBaseline,readLiveProvider=false,
  readSourceFile,readInfrastructureTree,validateReuseEvidence=assertSmokeInfraReuseEvidence}){
  if(infra?.mutationProfile!=='APP_INFRA_REUSE')return null
  if(!same(baselineIntent?.infraReceiptRef,infraRef)||infra.sourceRevision!==baselineIntent.sourceRevision
    ||typeof readHistoricalBaseline!=='function'||!same(infra.baselineIntentRef,baselineIntent.baselineIntentRef)
    ||!gitIsAncestor(root,infra.sourceRevision,currentSourceRevision))fail('REUSE_BASIS_INVALID')
  const read=async ref=>{
    assertImmutableRef(ref,profile.artifact.releaseBucket,['receipts'])
    const value=await transport.readJson(ref,profile.artifact.releaseBucket,['receipts'])
    if(!same(value.ref,ref)||!Buffer.isBuffer(value.bytes)||sha256(value.bytes)!==ref.sha256||!same(JSON.parse(value.bytes),value.value))fail('REUSE_BASIS_INVALID')
    return value
  }
  const [reuseRead,lockRead]=await Promise.all([read(infraRef),read(infra.sourceLockRef)])
  if(!same(reuseRead.value,infra))fail('REUSE_BASIS_INVALID')
  const predecessor=await readHistoricalBaseline({profile,transport,baselineIntentRef:baselineIntent.baselineIntentRef})
  await validateReuseEvidence({root,profile,transport,intent:baselineIntent,values:{infra,sourceLock:lockRead.value},
    baseline:predecessor,...(readSourceFile?{readSourceFile}:{}),...(readInfrastructureTree?{readInfrastructureTree}:{})})
  const anchorRead=await read(infra.reusedInfraReceiptRef),anchor=anchorRead.value
  if(anchor.sourceRevision!==infra.reusedSourceRevision||!gitIsAncestor(root,anchor.sourceRevision,infra.sourceRevision)
    ||!anchor.smokeRotation?.afterStateRef||!anchor.smokeRotation?.outputManifestRef)fail('REUSE_BASIS_INVALID')
  const [sealedState,manifest]=await Promise.all([read(anchor.smokeRotation.afterStateRef),read(anchor.smokeRotation.outputManifestRef)])
  if(sealedState.ref.sha256!==anchor.stateJsonSha256||manifest.ref.sha256!==anchor.outputManifestSha256
    ||!same(sealedState.value.manifest,manifest.value)||sealedState.value.manifest?.source_revision!==anchor.sourceRevision)fail('REUSE_BASIS_INVALID')
  assertReusableAfterStateEvidence(sealedState.value,beforeState)
  if(readLiveProvider){
    const terraformReader=(_root,args)=>{
      const command=args.join(' ')
      if(command==='show -json')return beforeState.stateJson
      if(command==='state pull')return beforeState.stateMeta
      if(command==='output -json app_release_infra_manifest')return beforeState.manifest
      fail('REUSE_BASIS_INVALID')
    }
    await readSmokeReuseProviderState({root,profile,transport,rotation:anchor,sourceRevision:infra.sourceRevision,terraformReader,
      ...(readSourceFile?{readSourceFile}:{})})
  }
  return {anchorRef:anchorRead.ref,stateSourceRevision:anchor.sourceRevision,sealedAfterStateRef:sealedState.ref}
}
// A released service can retain the earlier Job. The old tool is the
// predecessor only. Build, plan, provider and after-state checks still
// independently bind the replacement image to the exact release source.
export function assertReleasedToolPredecessor(root, baseline, service, rotation, beforeSource, buildSource) {
  if (baseline !== service && buildSource === rotation
    && (service === rotation || (gitIsAncestor(root, service, rotation)
      && same(infrastructureTreeEntries(root, service), infrastructureTreeEntries(root, rotation))
      && same(readProductionProfile(root, service), readProductionProfile(root, rotation))))
    && beforeSource === baseline && gitIsAncestor(root, baseline, service)
    && same(infrastructureTreeEntries(root, baseline), infrastructureTreeEntries(root, service))
    && same(readProductionProfile(root, baseline), readProductionProfile(root, service))) {
    return { disposition: 'RETAINED_JOB_PREDECESSOR', stateRevision: beforeSource }
  }
  return assertToolStateSourceContinuation(root, baseline, service, rotation)
}
export function assertToolStateSourceContinuation(root, baselineRevision, stateRevision, currentRevision) {
  if (stateRevision === baselineRevision) return { disposition: 'EXACT_BASELINE', stateRevision }
  if (!gitIsAncestor(root, baselineRevision, stateRevision) || !gitIsAncestor(root, stateRevision, currentRevision)
    || toolInfrastructureFingerprint(root, baselineRevision) !== toolInfrastructureFingerprint(root, stateRevision)
    || !same(toolExecutableInputs(root, baselineRevision), toolExecutableInputs(root, stateRevision))) {
    fail('STATE_BASELINE_CHANGED')
  }
  return { disposition: 'VERIFIED_SOURCE_SUCCESSOR', stateRevision }
}
function readProductionProfile(root, revision) {
  try { return JSON.parse(readGitBlob(root, PRODUCTION_PROFILE_PATH, revision).toString('utf8')) } catch { fail('SOURCE_INVALID') }
}
function revisionBlob(root, revision, file) {
  if (!H40.test(revision)) fail('SOURCE_INVALID')
  const result = spawnSync('git', ['rev-parse', '--verify', `${revision}:${file}`], {
    cwd: root, encoding: 'utf8', windowsHide: true,
  })
  return result.status === 0 ? result.stdout.trim() : null
}
export function hasReviewedPrincipalSmokeTransition(root, beforeRevision, afterRevision) {
  return isDev057PrincipalSmokeBlobTransition(
    revisionBlob(root, beforeRevision, DEV057_PRINCIPAL_SMOKE_RECIPE),
    revisionBlob(root, afterRevision, DEV057_PRINCIPAL_SMOKE_RECIPE),
  )
}
function nonRecipeInfrastructureEntries(root, revision, additionalExcludedPaths = []) {
  const excludedPaths = new Set(additionalExcludedPaths)
  return infrastructureTreeEntries(root, revision)
    .filter(entry => {
      const file = entry.split('\t').at(-1)
      return file !== PRODUCTION_PROFILE_PATH && !TOOL_RECIPES.includes(file) && !excludedPaths.has(file)
    })
}
function reviewedClosedWorkflowTransition(before, after) {
  const fixed = {
    path: '.github/workflows/deploy-orgmaster-independent-production.yml',
    concurrency: 'production-release-orgmaster-prod',
    jobs: OWNER_EXECUTION_MODES.full_release,
    failureJobs: ['readback', 'abort-or-rollback', 'publish-terminal'],
  }
  return same(before, { ...fixed, onlyInput: 'releaseCapsuleRef' })
    && same(after, { ...fixed, inputs: ['releaseCapsuleRef', 'executionMode'],
      defaultExecutionMode: 'full_release', executionModes: OWNER_EXECUTION_MODES })
}
function reviewedClosedWorkflowRecoveryAppend(before, after) {
  const fixed = {
    path: '.github/workflows/deploy-orgmaster-independent-production.yml',
    concurrency: 'production-release-orgmaster-prod',
    jobs: OWNER_EXECUTION_MODES.full_release,
    failureJobs: ['readback', 'abort-or-rollback', 'publish-terminal'],
  }
  return same(before, { ...fixed, inputs: ['releaseCapsuleRef', 'executionMode'],
    defaultExecutionMode: 'full_release', executionModes: OWNER_EXECUTION_MODES })
    && same(after, { ...fixed, inputs: ['releaseCapsuleRef', 'failedOwnerRunId', 'executionMode'],
      defaultExecutionMode: 'full_release', executionModes: OWNER_EXECUTION_MODES })
}

function reviewedFmsRevocationProfileAppend(before, after) {
  const flag = ORGMASTER_FMS_DELIVERY_FLAG
  if (!isFmsDeliveryAppend(before.migrations.entries, after)) return false
  const { migrations: _oldMigrations, environment: oldEnvironment, ...oldProfile } = before
  const { migrations: _newMigrations, environment: newEnvironment, ...newProfile } = after
  if (!same(oldProfile, newProfile) || !Array.isArray(oldEnvironment?.requiredPlainEnvironmentNames) ||
      !Array.isArray(newEnvironment?.requiredPlainEnvironmentNames) || !oldEnvironment.fixedValues || !newEnvironment.fixedValues ||
      oldEnvironment.requiredPlainEnvironmentNames.includes(flag) || Object.hasOwn(oldEnvironment.fixedValues, flag)) return false
  const { [flag]: _enabled, ...remainingValues } = newEnvironment.fixedValues
  return same(oldEnvironment, {
    ...newEnvironment, fixedValues: remainingValues, requiredPlainEnvironmentNames: newEnvironment.requiredPlainEnvironmentNames.filter(name => name !== flag),
  })
}
/**
 * The baseline-to-receipt transition may carry an approved migration append
 * alongside tool recipe changes and the exact reviewed single-capsule to closed
 * execution-mode metadata amendment. All other profile/infrastructure inputs
 * remain equal; raw fingerprints and receipt-to-intent checks stay strict.
 */
export function assertToolInfrastructureTransition(root, beforeRevision, afterRevision,
  { allowReviewedPrincipalSmokeTransition = false } = {}) {
  const beforeFingerprint = toolInfrastructureFingerprint(root, beforeRevision)
  const afterFingerprint = toolInfrastructureFingerprint(root, afterRevision)
  if (beforeFingerprint === afterFingerprint) return { disposition: 'UNCHANGED', beforeFingerprint, afterFingerprint }

  const beforeProfile = readProductionProfile(root, beforeRevision)
  const afterProfile = readProductionProfile(root, afterRevision)
  if (afterProfile.migrations?.entries?.at(-1)?.path === LOGIN_PERFORMANCE_ENTRY.path
    && !same(beforeProfile.migrations,afterProfile.migrations)) {
    try { assertLoginPerformanceAppend(beforeProfile.migrations,afterProfile.migrations) } catch { fail('SOURCE_INPUT_DRIFT') }
    const withoutMigrations=({migrations,...rest})=>rest
    if (!same(withoutMigrations(beforeProfile),withoutMigrations(afterProfile)) || !same(nonRecipeInfrastructureEntries(root,beforeRevision),nonRecipeInfrastructureEntries(root,afterRevision))) fail('SOURCE_INPUT_DRIFT')
    return {disposition:LOGIN_PERFORMANCE_MODE,beforeFingerprint,afterFingerprint}
  }
  if (afterProfile.migrations?.entries?.at(-1)?.path === UNIFIED_ROOT_ENTRY.path) {
    try { assertUnifiedRootAppend(beforeProfile.migrations,afterProfile.migrations) } catch { fail('SOURCE_INPUT_DRIFT') }
    const withoutMigrations=({migrations,...rest})=>rest
    if (!same(withoutMigrations(beforeProfile),withoutMigrations(afterProfile)) || !same(nonRecipeInfrastructureEntries(root,beforeRevision),nonRecipeInfrastructureEntries(root,afterRevision))) fail('SOURCE_INPUT_DRIFT')
    return {disposition:UNIFIED_ROOT_MODE,beforeFingerprint,afterFingerprint}
  }
  if (afterProfile.migrations?.entries?.at(-1)?.path === PROJET_NAME_ENTRY.path) {
    try { assertProjetNameAppend(beforeProfile.migrations,afterProfile.migrations) } catch { fail('SOURCE_INPUT_DRIFT') }
    const withoutMigrations=({migrations,...rest})=>rest
    if (!same(withoutMigrations(beforeProfile),withoutMigrations(afterProfile)) || !same(nonRecipeInfrastructureEntries(root,beforeRevision),nonRecipeInfrastructureEntries(root,afterRevision))) fail('SOURCE_INPUT_DRIFT')
    return {disposition:PROJET_NAME_MODE,beforeFingerprint,afterFingerprint}
  }
  if (afterProfile.migrations?.entries?.at(-1)?.path === ERP_EXPENSE_ENTRY.path) {
    try { assertErpExpenseAppend(beforeProfile.migrations,afterProfile.migrations) } catch { fail('SOURCE_INPUT_DRIFT') }
    const withoutMigrations=({migrations,...rest})=>rest
    if (!same(withoutMigrations(beforeProfile),withoutMigrations(afterProfile)) || !same(nonRecipeInfrastructureEntries(root,beforeRevision),nonRecipeInfrastructureEntries(root,afterRevision))) fail('SOURCE_INPUT_DRIFT')
    return {disposition:ERP_EXPENSE_MODE,beforeFingerprint,afterFingerprint}
  }
  if (afterProfile.migrations?.entries?.at(-1)?.path === AI_CONNECTION_ENTRY.path
    && !same(beforeProfile.migrations, afterProfile.migrations)) {
    try { assertAiConnectionAppend(beforeProfile.migrations, afterProfile.migrations) } catch { fail('SOURCE_INPUT_DRIFT') }
    const expected = structuredClone(beforeProfile)
    expected.migrations.entries = afterProfile.migrations.entries
    for (const [name, value] of Object.entries(AI_PRODUCTION_ENV)) {
      if (Object.hasOwn(expected.environment.fixedValues, name) || expected.environment.requiredPlainEnvironmentNames.includes(name)) fail('SOURCE_INPUT_DRIFT')
      expected.environment.requiredPlainEnvironmentNames.push(name)
      expected.environment.fixedValues[name] = value
    }
    if (!same(expected, afterProfile)
      || !same(nonRecipeInfrastructureEntries(root, beforeRevision), nonRecipeInfrastructureEntries(root, afterRevision))) fail('SOURCE_INPUT_DRIFT')
    return { disposition: AI_CONNECTION_MODE, beforeFingerprint, afterFingerprint }
  }
  const callerProfileAppend = isDev057CallerProfileAppend(beforeProfile, afterProfile)
  let disposition
  if (callerProfileAppend) disposition = 'DEV057_PROJED_CALLER_PROFILE_APPEND'
  else try {
    const beforeMigrations = beforeProfile.migrations
    const afterMigrations = afterProfile.migrations
    const identity = ({ order, version, path, sourceSha256, appliedSha256 }) => [order, version, path, sourceSha256, appliedSha256]
    // The historical source profile also listed local-only 091 before 092.
    // Validate that entire generation before projecting its sealed production order.
    const productionEntries = entries => entries?.length === 90 && entries.at(-1)?.version === PROJET_SIGNIN_ENTRY.version
      ? [...assertHistoricalLocalSigninEntries(entries).slice(0,88), PROJET_SIGNIN_ENTRY]
      : entries
    const beforeEntries = productionEntries(beforeMigrations.entries)
    const publishedEntries = afterMigrations.entries
    const projetSignin = publishedEntries?.at(-1)?.version === PROJET_SIGNIN_ENTRY.version
    const afterEntries = productionEntries(publishedEntries)
    const post088RecoveryWorkflowContinuation = beforeEntries?.length === 86 && afterEntries?.length === 86
      && same(beforeEntries, afterEntries)
    const staticInputs = ({ sourceRevision, manifestSha256, entries, ...inputs }) => inputs
    const governanceReadAppend = afterEntries.at(-1)?.path === GOVERNANCE_READ_ENTRY.path
    const approvedSuffix = [...DEV058_MIGRATION_ENTRIES, ...DEV059_FMS_AUTHORITY_MIGRATIONS,...DEV070_MIGRATION_ENTRIES, ...DEV057_PROJED_MIGRATIONS, DEV057_EXTERNAL_MIGRATION, ...DEV057_USERS_MIGRATIONS,FMS_PROJECTION_CURRENT,ADMIN_SCOPE_ENTRY,GREASE_TRAP_ENTRY,FULL_ACCESS_ENTRY,CANONICAL_WRITE_ENTRY,GREASE_ADMIN_ENTRY,...GOVERNANCE_UPDATE_ENTRIES,EMPLOYEE_LINK_ENTRY,...APP_ADMIN_FULL_ENTRIES,...CENTRAL_EMPLOYEE_ENTRIES,UNIFIED_PDM_ENTRY,PROJET_SIGNIN_ENTRY,EMPLOYEE_DEADLINE_ENTRY,...(governanceReadAppend ? GOVERNANCE_READ_ENTRIES : [])].map(identity)
    if (!Array.isArray(beforeEntries) || !Array.isArray(afterEntries)
      || beforeMigrations.baselineCount !== 10 || afterMigrations.baselineCount !== 10
      || !same(staticInputs(beforeMigrations), staticInputs(afterMigrations))
      || (governanceReadAppend && beforeEntries.length !== 90)
      || beforeEntries.length < DEV058_MIGRATION_PREFIX_COUNT
      || (beforeEntries.length >= afterEntries.length && !post088RecoveryWorkflowContinuation)
      || afterEntries.length > DEV058_MIGRATION_PREFIX_COUNT + approvedSuffix.length
      || sha256(JSON.stringify(beforeEntries.slice(0, DEV058_MIGRATION_PREFIX_COUNT).map(identity))) !== DEV058_MIGRATION_PREFIX_SHA256
      || !same(beforeEntries, afterEntries.slice(0, beforeEntries.length))
      || !same(beforeEntries.slice(DEV058_MIGRATION_PREFIX_COUNT).map(identity), approvedSuffix.slice(0, beforeEntries.length - DEV058_MIGRATION_PREFIX_COUNT))
      || !same(afterEntries.slice(DEV058_MIGRATION_PREFIX_COUNT).map(identity), approvedSuffix.slice(0, afterEntries.length - DEV058_MIGRATION_PREFIX_COUNT))) fail('SOURCE_INPUT_DRIFT')
    disposition = post088RecoveryWorkflowContinuation ? 'DEV057_CENTRAL_EMPLOYEE_RECOVERY_WORKFLOW_APPEND'
      : governanceReadAppend ? GOVERNANCE_READ_MODE
      : afterEntries.at(-1)?.version === EMPLOYEE_DEADLINE_ENTRY.version ? EMPLOYEE_DEADLINE_MODE
      : (beforeEntries.length === 88 && projetSignin) ? PROJET_SIGNIN_MODE
      : ([86, 87].includes(beforeEntries.length) && afterEntries.length === 88) ? UNIFIED_PDM_MODE : ((beforeEntries.length === 85 && afterEntries.length === 86) || (beforeEntries.length === 86 && afterEntries.length === 87)) ? CENTRAL_EMPLOYEE_MODE : afterEntries.length === 85 ? APP_ADMIN_FULL_MODE : afterEntries.length === 79 ? EMPLOYEE_LINK_MODE : afterEntries.length === 78 ? GOVERNANCE_UPDATE_MODE : afterEntries.length === GREASE_ADMIN_ENTRY.order ? GREASE_ADMIN_MODE : afterEntries.length === CANONICAL_WRITE_ENTRY.order ? CANONICAL_WRITE_MODE : afterEntries.length === 74 ? FULL_ACCESS_MODE : afterEntries.length === 73 ? GREASE_TRAP_MODE : afterEntries.length === 72 ? ADMIN_SCOPE_MODE : afterEntries.length === 71 ? FMS_PROJECTION_CURRENT_RELEASE_MODE : afterEntries.length === DEV057_USERS_ENTRY_COUNT ? DEV057_USERS_RELEASE_MODE : afterEntries.length === DEV057_EXTERNAL_ENTRY_COUNT ? DEV057_EXTERNAL_RELEASE_MODE : afterEntries.length > DEV070_MIGRATION_ENTRY_COUNT ? DEV057_PROJED_RELEASE_MODE : afterEntries.length>DEV059_MIGRATION_ENTRY_COUNT?DEV070_RELEASE_MODE:afterEntries.length > DEV058_MIGRATION_ENTRY_COUNT
      ? 'DEV059_FMS_AUTHORITY_APPEND'
      : 'DEV058_ROLE_POLICY_APPEND'
  } catch { fail('SOURCE_INPUT_DRIFT') }
  const { migrations: _beforeMigrations, ...beforeProfileWithoutMigrations } = beforeProfile
  const { migrations: _afterMigrations, ...afterProfileWithoutMigrations } = afterProfile
  const exactProfileMatch = same(beforeProfileWithoutMigrations, afterProfileWithoutMigrations)
  const reviewedRecoveryWorkflowAppend = ((beforeProfile.migrations.entries.length === 85
    && afterProfile.migrations.entries.length === 86)
    || (beforeProfile.migrations.entries.length === 86 && afterProfile.migrations.entries.length === 86
      && same(beforeProfile.migrations.entries, afterProfile.migrations.entries)))
    && reviewedClosedWorkflowRecoveryAppend(beforeProfile.workflow, afterProfile.workflow)
  const reviewedWorkflowMatch = !exactProfileMatch
    && (reviewedClosedWorkflowTransition(beforeProfile.workflow, afterProfile.workflow) || reviewedRecoveryWorkflowAppend)
    && same({ ...beforeProfileWithoutMigrations, workflow: afterProfile.workflow }, afterProfileWithoutMigrations)
  const reviewedPrincipalSmokeTransition = allowReviewedPrincipalSmokeTransition
    && hasReviewedPrincipalSmokeTransition(root, beforeRevision, afterRevision)
  if (allowReviewedPrincipalSmokeTransition && (!reviewedRecoveryWorkflowAppend || !reviewedPrincipalSmokeTransition)) {
    fail('SOURCE_INPUT_DRIFT')
  }
  if ((!exactProfileMatch && !reviewedWorkflowMatch && !reviewedFmsRevocationProfileAppend(beforeProfile, afterProfile) && !callerProfileAppend)
    || !same(
      nonRecipeInfrastructureEntries(root, beforeRevision, reviewedPrincipalSmokeTransition ? [DEV057_PRINCIPAL_SMOKE_RECIPE] : []),
      nonRecipeInfrastructureEntries(root, afterRevision, reviewedPrincipalSmokeTransition ? [DEV057_PRINCIPAL_SMOKE_RECIPE] : []),
    )) fail('SOURCE_INPUT_DRIFT')
  return { disposition, beforeFingerprint, afterFingerprint }
}

/** Reuse an immutable migration-tool receipt across an application successor.
 * The Workflow source remains governed by its own smoke-rotation producer. */
export function assertToolReceiptSourceSuccessor(root, receiptRevision, currentRevision) {
  if (!gitIsAncestor(root, receiptRevision, currentRevision)
    || !same(toolExecutableInputs(root, receiptRevision), toolExecutableInputs(root, currentRevision))) fail('SOURCE_INPUT_DRIFT')
  const beforeFingerprint = toolInfrastructureFingerprint(root, receiptRevision)
  const afterFingerprint = toolInfrastructureFingerprint(root, currentRevision)
  if (beforeFingerprint === afterFingerprint) return { disposition: 'UNCHANGED', beforeFingerprint, afterFingerprint }
  const reviewedPrincipalSmokeTransition = hasReviewedPrincipalSmokeTransition(root, receiptRevision, currentRevision)
  const beforeProfile = readProductionProfile(root, receiptRevision)
  const afterProfile = readProductionProfile(root, currentRevision)
  if (!reviewedPrincipalSmokeTransition) fail('SOURCE_INPUT_DRIFT')
  if (same(beforeProfile, afterProfile) && same(
      nonRecipeInfrastructureEntries(root, receiptRevision, [DEV057_PRINCIPAL_SMOKE_RECIPE]),
      nonRecipeInfrastructureEntries(root, currentRevision, [DEV057_PRINCIPAL_SMOKE_RECIPE]),
    )) return { disposition: 'DEV057_PRINCIPAL_SMOKE_SUCCESSOR', beforeFingerprint, afterFingerprint }

  const transition = assertToolInfrastructureTransition(root, receiptRevision, currentRevision,
    { allowReviewedPrincipalSmokeTransition: true })
  const centralEmployeeAppendSuccessor = transition.disposition === CENTRAL_EMPLOYEE_MODE
    && ((beforeProfile.migrations.entries.length === 85 && afterProfile.migrations.entries.length === 86)
      || (beforeProfile.migrations.entries.length === 86 && afterProfile.migrations.entries.length === 87))
  const post088RecoveryWorkflowSuccessor = transition.disposition === 'DEV057_CENTRAL_EMPLOYEE_RECOVERY_WORKFLOW_APPEND'
    && beforeProfile.migrations.entries.length === 86 && afterProfile.migrations.entries.length === 86
    && same(beforeProfile.migrations.entries, afterProfile.migrations.entries)
    && reviewedClosedWorkflowRecoveryAppend(beforeProfile.workflow, afterProfile.workflow)
  if (!centralEmployeeAppendSuccessor && !post088RecoveryWorkflowSuccessor) fail('SOURCE_INPUT_DRIFT')
  if (post088RecoveryWorkflowSuccessor) {
    return { disposition: 'DEV057_PRINCIPAL_SMOKE_AND_RECOVERY_WORKFLOW_SUCCESSOR', beforeFingerprint, afterFingerprint }
  }
  return { disposition: 'DEV057_PRINCIPAL_SMOKE_AND_CENTRAL_EMPLOYEE_SUCCESSOR', beforeFingerprint, afterFingerprint }
}
export function assertToolArtifactAssociation({ root, profile, sourceRevision, buildSourceRevision, proof }) {
  if (sourceRevision === buildSourceRevision) {
    if (proof != null) fail('ARTIFACT_SOURCE_INVALID')
    return
  }
  if (!H40.test(sourceRevision ?? '') || !H40.test(buildSourceRevision ?? '')
    || proof?.schemaVersion !== 'orgmaster.reviewed-tool-build-source.v1'
    || proof.sourceRevision !== buildSourceRevision || proof.rotationSourceRevision !== sourceRevision
    || proof.repository !== profile.application.repository || proof.branch !== profile.application.branch
    || proof.status !== 'HISTORICAL_MERGED_SOURCE_VERIFIED' || proof.requiredSourceQc !== 'SUCCESS'
    || !Number.isSafeInteger(proof.requiredSourceQcCheckId) || proof.requiredSourceQcCheckId < 1
    || !Number.isSafeInteger(proof.pullRequestNumber) || proof.pullRequestNumber < 1
    || !Number.isFinite(Date.parse(proof.mergedAt ?? ''))) fail('ARTIFACT_SOURCE_INVALID')
  const ancestor = spawnSync('git', ['merge-base', '--is-ancestor', buildSourceRevision, sourceRevision], { cwd: root, windowsHide: true })
  const tree = spawnSync('git', ['rev-parse', `${buildSourceRevision}^{tree}`], { cwd: root, encoding: 'utf8', windowsHide: true })
  if (ancestor.status !== 0 || tree.status !== 0 || tree.stdout.trim() !== proof.sourceTree
    || !same(toolExecutableInputs(root, buildSourceRevision), toolExecutableInputs(root, sourceRevision))) fail('ARTIFACT_SOURCE_INVALID')
}
export function rotationAddresses(infraProfile) {
  const addresses = [...(infraProfile.stageA ?? []), ...(infraProfile.stageBAdditional ?? [])].sort()
  if (infraProfile.ownerApplicationId !== 'orgmaster' || infraProfile.projectId !== 'jenfu-platform-prod'
    || infraProfile.region !== 'asia-east1' || infraProfile.backendKey !== 'dev-040-r2/production-release/default.tfstate'
    || !addresses.length || new Set(addresses).size !== addresses.length) fail('ADDRESS_SET_INVALID')
  return addresses
}

function candidateSmokeVersionFromState(state) {
  const resource = state?.resources?.find(row => row.mode === 'managed' && row.type === 'google_workflows_workflow' && row.name === 'candidate_smoke')
  const source = resource?.instances?.[0]?.attributes?.source_contents
  const marker = 'orgmaster-prod-smoke-firebase-refresh-token'
  const offset = typeof source === 'string' ? source.indexOf(marker) : -1
  const match = offset < 0 ? null : /\bversion\s*:\s*["']([1-9][0-9]*)["']/u.exec(source.slice(offset, offset + 240))
  if (!match || !Number.isSafeInteger(Number(match[1]))) return null
  return match[1]
}
export function isExactPrincipalSmokeWorkflowUpdate(row) {
  const before = row.change?.before
  const after = row.change?.after
  if (row.address !== PRINCIPAL_SMOKE_WORKFLOW_ADDRESS || row.mode !== 'managed'
    || before?.project !== 'jenfu-platform-prod' || after?.project !== 'jenfu-platform-prod'
    || before?.region !== 'asia-east1' || after?.region !== 'asia-east1'
    || before?.name !== 'orgmaster-prod-candidate-smoke' || after?.name !== 'orgmaster-prod-candidate-smoke'
    || typeof before?.source_contents !== 'string' || typeof after?.source_contents !== 'string') return false
  const normalizedSource = after.source_contents.replace(/(- refresh_id_token:[\s\S]*?timeout:) 90(?=\r?\n|$)/u, '$1 20')
  if (normalizedSource === after.source_contents || normalizedSource !== before.source_contents) return false
  const normalizedAfter = structuredClone(after)
  normalizedAfter.source_contents = before.source_contents
  return same(before, normalizedAfter)
}

export function assertToolRotationPlan({ plan, infraProfile, previousImage, nextImage, allowNoop = false,
  allowReviewedPrincipalSmokeWorkflowUpdate = false }) {
  const imagePattern = /^asia-east1-docker\.pkg\.dev\/jenfu-platform-prod\/orgmaster-release\/orgmaster-migration-runner@sha256:[a-f0-9]{64}$/u
  if (![previousImage, nextImage].every(value => imagePattern.test(value ?? '')) || (!allowNoop && previousImage === nextImage)
    || plan.errored === true || plan.complete === false || !Array.isArray(plan.resource_changes)
    || (plan.deferred_changes?.length ?? 0)) fail('PLAN_INVALID')
  const addresses = rotationAddresses(infraProfile)
  const rows = [...plan.resource_changes]
  // Terraform omits already-resolved data sources from resource_changes. They
  // remain bound by the complete provider-refreshed prior state, not guessed.
  const missing = addresses.filter(address => !rows.some(row => row.address === address))
  if (missing.length) {
    const prior = plan.prior_state?.values?.root_module
    if ((prior?.child_modules?.length ?? 0) || !same(prior?.resources?.map(row => row.address).sort(), addresses)) fail('ADDRESS_SET_INVALID')
    for (const address of missing) {
      const row = prior.resources.find(value => value.address === address)
      if (!address.startsWith('data.') || row?.mode !== 'data' || !row.values) fail('ADDRESS_SET_INVALID')
      rows.push({ address, mode: 'data', change: { actions: ['no-op'], before: row.values, after: row.values } })
    }
  }
  if (!same(rows.map(row => row.address).sort(), addresses) || new Set(rows.map(row => row.address)).size !== rows.length) fail('ADDRESS_SET_INVALID')
  for (const row of rows) {
    if (!['managed', 'data'].includes(row.mode)) fail('ACTION_DENIED')
    const actions = row.change?.actions
    const isPrincipalSmokeWorkflowUpdate = row.address === PRINCIPAL_SMOKE_WORKFLOW_ADDRESS && same(actions, ['update'])
    if (isPrincipalSmokeWorkflowUpdate && (!allowReviewedPrincipalSmokeWorkflowUpdate
      || !isExactPrincipalSmokeWorkflowUpdate(row))) fail('ACTION_DENIED')
    const expected = row.address === MIGRATION_JOB_ADDRESS && previousImage !== nextImage ? 'update'
      : isPrincipalSmokeWorkflowUpdate ? 'update'
      : row.mode === 'data' ? ['read', 'no-op'].find(action => same(actions, [action])) : 'no-op'
    if (!expected || !same(actions, [expected]) || (row.mode === 'data') !== row.address.startsWith('data.')
      || (row.change?.importing != null) || (row.change?.replace_paths?.length ?? 0)) fail('ACTION_DENIED')
    if (expected === 'no-op' && !same(row.change.before, row.change.after)) fail('NON_IMAGE_CHANGE_DENIED')
  }
  const job = rows.find(row => row.address === MIGRATION_JOB_ADDRESS)
  const before = structuredClone(job.change.before), after = structuredClone(job.change.after)
  for (const row of [before, after]) if (row?.project !== 'jenfu-platform-prod' || row.location !== 'asia-east1'
    || row.name !== 'orgmaster-prod-migration-runner') fail('JOB_INVALID')
  const oldContainer = before.template?.[0]?.template?.[0]?.containers?.[0]
  const newContainer = after.template?.[0]?.template?.[0]?.containers?.[0]
  if (oldContainer?.image !== previousImage || newContainer?.image !== nextImage) fail('IMAGE_INVALID')
  oldContainer.image = newContainer.image = '__BOUND_IMAGE__'
  if (before.client === 'gcloud' && /^\d+(?:\.\d+){1,3}$/u.test(before.client_version ?? '') && after.client == null && after.client_version == null) {
    delete before.client; delete before.client_version; delete after.client; delete after.client_version
  }
  if (!same(before, after)) fail('NON_IMAGE_CHANGE_DENIED')
  return { schemaVersion: 'jenfu.dev012.image-rotation-proof.v1',
    addressActions: rows.map(row => [row.address, row.change.actions[0]]).sort((a, b) => a[0].localeCompare(b[0])),
    updates: rows.filter(row => same(row.change.actions, ['update'])
      && (row.address === job.address || row.address === PRINCIPAL_SMOKE_WORKFLOW_ADDRESS))
      .map(row => ({ address: row.address, before: row.change.before, after: row.change.after }))
      .sort((a, b) => a.address.localeCompare(b.address)) }
}

export async function assertToolBuildProof({ root, profile, build, sourceRevision, imageDigest, transport }) {
  assertToolSeal(build)
  assertMigrationToolBuildEvidence({ profile, proof: build })
  if (build.sourceRevision !== sourceRevision || build.artifactDigest !== imageDigest
    || build.status !== 'PASS' || build.scan?.status !== 'PASS' || build.scan?.blockingVulnerabilityCount !== 0
    || build.cloudBuild?.status !== 'SUCCESS' || build.artifactRegistry?.uri !== imageDigest
    || build.scan?.resourceUrl !== `https://${imageDigest}`
    || !H64.test(build.buildInputSha256 ?? '') || !H64.test(build.sourceSha256 ?? '')
    || build.sourceObject?.generation !== String(build.cloudBuild?.sourceProvenance?.resolvedStorageSource?.generation)) fail('BUILD_PROOF_INVALID')
  const storage = build.cloudBuild.sourceProvenance.resolvedStorageSource
  if (storage.bucket !== profile.artifact.releaseBucket || build.sourceObject.uri !== `gs://${storage.bucket}/${storage.object}`) fail('BUILD_PROOF_INVALID')
  // This is historical evidence validation, not a new source freeze: app-only
  // releases may have a newer HEAD while retaining unchanged tool inputs.
  const identity = spawnSync('git', ['ls-tree', '-r', '-z', '--full-tree', sourceRevision],
    { cwd: root, encoding: null, maxBuffer: 256 * 1024 * 1024, windowsHide: true })
  if (identity.status !== 0 || !identity.stdout.length || build.sourceSha256 !== sha256(identity.stdout)) fail('SOURCE_PROOF_INVALID')
  if (!H64.test(build.sourceObject.sha256 ?? '')
    || build.sourceObject.uri !== `gs://${profile.artifact.releaseBucket}/source/archives/${build.sourceObject.sha256}/source.tar.gz`) fail('SOURCE_PROOF_INVALID')
  // Preserve the original compressed-byte hash. Windows/Linux gzip OS headers
  // differ, so recompression is not an archive identity comparison.
  const frozenArchive = await transport.readBytes(build.sourceObject.uri, { prefixes: ['source'], expectedSha256: build.sourceObject.sha256 })
  let expanded
  try { expanded = gunzipSync(frozenArchive.bytes, { maxOutputLength: 256 * 1024 * 1024 }) } catch { fail('SOURCE_PROOF_INVALID') }
  if (sha256(frozenArchive.bytes) !== build.sourceObject.sha256) fail('SOURCE_PROOF_INVALID')
  try { return matchGitSourceArchive(root, sourceRevision, expanded) } catch { fail('SOURCE_PROOF_INVALID') }
}

export function assertToolRotationState({ state, infraProfile, profile, sourceRevision, image, controllerImage, foundationHash }) {
  assertToolOwner(profile)
  const resources = module => [...(module?.resources ?? []), ...(module?.child_modules ?? []).flatMap(resources)]
  const rows = resources(state.stateJson?.values?.root_module)
  if (!same(rows.map(row => row.address).sort(), rotationAddresses(infraProfile))
    || new Set(rows.map(row => row.address)).size !== rows.length || !Number.isSafeInteger(state.stateMeta?.serial)
    || state.stateMeta.serial < 1 || typeof state.stateMeta.lineage !== 'string' || !state.stateMeta.lineage) fail('STATE_READBACK_INVALID')
  const manifest = state.stateJson.values.outputs?.app_release_infra_manifest?.value ?? state.stateJson.outputs?.app_release_infra_manifest?.value
  if (manifest?.source_revision !== sourceRevision || manifest.project_id !== profile.target.projectId || manifest.region !== profile.target.region
    || manifest.migration_runner_digest !== image || manifest.controller_image_digest !== controllerImage
    || manifest.foundation_manifest_sha256 !== foundationHash || manifest.application_service !== profile.target.serviceName
    || manifest.release_bucket !== profile.artifact.releaseBucket || manifest.incident_runtime !== true) fail('STATE_READBACK_INVALID')
  const job = rows.find(row => row.address === MIGRATION_JOB_ADDRESS)?.values
  if (job?.name !== 'orgmaster-prod-migration-runner' || job.project !== profile.target.projectId || job.location !== profile.target.region
    || job.template?.[0]?.template?.[0]?.containers?.[0]?.image !== image) fail('STATE_READBACK_INVALID')
  return manifest
}

/**
 * A tool rotation can be applied successfully before a later application
 * release advances the service/data control head.  This bridge treats that
 * immutable rotation as the infrastructure baseline only after revalidating
 * its complete native proof and ancestry.  It never changes the RELEASED
 * service/data baseline or synthesizes an aborted release attempt.
 */
// A second tool update can follow a sealed, unapplied application release.
// The inner rotation must have validated precisely this same abort and service baseline.
export function assertSameAbortedRotation(control, next, prior) {
  if (control.result !== 'PRE_ACTIVATION_ABORTED' || !prior || prior.appliedInfraBaseline != null ||
      !next.controlGeneration || next.controlGeneration !== prior.controlGeneration ||
      ['controlBaseline','baselineIntentRef','controlAttemptIntentRef','controlPrepareRef','controlRollbackRef','controlTerminalRef']
        .some(key => !next[key] || !prior[key] || !same(next[key],prior[key]))) fail('APPLIED_INFRA_BASELINE_CONTROL_INVALID')
}

export async function assertAppliedToolInfrastructureBaseline({ root, profile, transport, appliedBaseline,
  currentSourceRevision, baselineIntentRef, baseline, readLiveJob = true, rotationDepth = 0, receiptRead = null,readHistoricalBaseline }) {
  assertToolOwner(profile)
  const sourceRevision = appliedBaseline?.sourceRevision
  const infraReceiptRef = appliedBaseline?.infraReceiptRef
  if (appliedBaseline?.schemaVersion !== 'orgmaster.applied-tool-infra-baseline.v1'
    || !H40.test(sourceRevision ?? '') || !H40.test(currentSourceRevision ?? '')
    || sourceRevision === currentSourceRevision || !gitIsAncestor(root, sourceRevision, currentSourceRevision)
    || !same(appliedBaseline.serviceDataBaselineIntentRef, baselineIntentRef)
    || same(infraReceiptRef, baseline?.intent?.infraReceiptRef)
    || infraReceiptRef?.uri !== `gs://${profile.artifact.releaseBucket}/receipts/tool-rotations/${sourceRevision}/app-infra.json`) {
    fail('APPLIED_INFRA_BASELINE_INVALID')
  }
  assertImmutableRef(infraReceiptRef, profile.artifact.releaseBucket, ['receipts'])
  const read = receiptRead ?? await transport.readJson(infraReceiptRef, profile.artifact.releaseBucket, ['receipts'])
  if (!same(read.ref, infraReceiptRef) || read.value?.sourceRevision !== sourceRevision) fail('APPLIED_INFRA_BASELINE_INVALID')
  const summary = await assertOrdinaryToolRotation({ root, profile, transport,
    intent: { sourceRevision, infraReceiptRef, baselineIntentRef }, receipt: read.value, baseline,
    readLiveJob, rotationDepth: rotationDepth + 1,readHistoricalBaseline })
  return { ref: read.ref, receipt: read.value, summary }
}

/** Native prepare validates immutable evidence; the operator also reads live state before dispatch. */
export async function assertOrdinaryToolRotation({ root, profile, transport, intent, receipt, baseline, readLiveJob = true, rotationDepth = 0,readHistoricalBaseline }) {
  assertToolOwner(profile); assertToolSeal(receipt)
  if (!Number.isSafeInteger(rotationDepth) || rotationDepth < 0 || rotationDepth > 8) fail('BASELINE_INVALID')
  const proof = receipt.toolRotation
  if (receipt.schemaVersion !== 'jenfu.dev012.app-infra-receipt.v1' || receipt.mutationProfile !== 'APP_INFRA_IMAGE_ROTATION'
    || receipt.ownerApplicationId !== 'orgmaster' || receipt.projectId !== profile.target.projectId || receipt.region !== profile.target.region
    || receipt.status !== 'APPLIED' || receipt.releaseAuthority !== true || receipt.evidenceScope !== 'PRODUCTION_PROVIDER'
    || proof?.schemaVersion !== 'orgmaster.ordinary-tool-image-rotation.v1' || proof.ddlExecuted !== 0
    || !H40.test(receipt.sourceRevision ?? '') || !H40.test(proof.baselineSourceRevision ?? '')
    || !H64.test(receipt.foundationManifestSha256 ?? '') || !H64.test(receipt.binaryPlanSha256 ?? '')
    || !H64.test(receipt.planJsonSha256 ?? '') || !H64.test(receipt.stateJsonSha256 ?? '')
    || receipt.controllerImageDigest !== proof.previousControllerImageDigest) fail('RECEIPT_INVALID')
  const read = async ref => {
    assertImmutableRef(ref, profile.artifact.releaseBucket, ['receipts'])
    return transport.readJson(ref, profile.artifact.releaseBucket, ['receipts'])
  }
  const [planRead, buildRead, stateRead, outputRead, beforeJobRead, afterJobRead, beforeStateRead, originalIntentRead, priorInfraRead, controlRead] = await Promise.all([
    read(proof.planJsonRef), read(proof.buildProofRef), read(proof.afterStateRef), read(proof.outputManifestRef),
    read(proof.providerJobBeforeRef), read(proof.providerJobAfterRef),
    read(proof.beforeStateRef), read(proof.baselineIntentRef), read(proof.baselineInfraRef),
    read(proof.controlSnapshotRef),
  ])
  assertImmutableRef(proof.binaryPlanRef, profile.artifact.releaseBucket, ['receipts'])
  if (proof.binaryPlanRef.sha256 !== receipt.binaryPlanSha256 || proof.planJsonRef.sha256 !== receipt.planJsonSha256
    || proof.afterStateRef.sha256 !== receipt.stateJsonSha256 || proof.outputManifestRef.sha256 !== receipt.outputManifestSha256) fail('PLAN_HASH_INVALID')
  const binary = await transport.readBytes(proof.binaryPlanRef.uri, { prefixes: ['receipts'], expectedSha256: receipt.binaryPlanSha256 })
  if (sha256(binary.bytes) !== receipt.binaryPlanSha256 || sha256(planRead.bytes) !== receipt.planJsonSha256
    || sha256(stateRead.bytes) !== receipt.stateJsonSha256 || sha256(outputRead.bytes) !== receipt.outputManifestSha256) fail('PLAN_HASH_INVALID')
  const infraProfile = JSON.parse(readGitBlob(root, 'config/release/dev040-production-release-infra-plan.json', intent.sourceRevision))
  const allowReviewedPrincipalSmokeWorkflowUpdate = hasReviewedPrincipalSmokeTransition(root,
    proof.baselineSourceRevision, receipt.sourceRevision)
  const derived = assertToolRotationPlan({ plan: planRead.value, infraProfile, previousImage: proof.previousMigrationRunnerDigest,
    nextImage: receipt.migrationRunnerDigest, allowReviewedPrincipalSmokeWorkflowUpdate })
  if (!same(receipt.imageRotation, { ...derived, sourceRevision: receipt.sourceRevision, planJsonSha256: receipt.planJsonSha256 })
    || receipt.terraformAddressCount !== rotationAddresses(infraProfile).length
    || receipt.terraformAddressesSha256 !== sha256(canonicalize(rotationAddresses(infraProfile)))) fail('PLAN_PROOF_INVALID')
  const build = buildRead.value
  assertToolArtifactAssociation({ root, profile, sourceRevision: receipt.sourceRevision, buildSourceRevision: build.sourceRevision, proof: proof.artifactSourceProof })
  const archiveProof = await assertToolBuildProof({ root, profile, build, sourceRevision: build.sourceRevision, imageDigest: receipt.migrationRunnerDigest, transport })
  const sourceProof = proof.sourceProof
  if (sourceProof?.sourceRevision !== receipt.sourceRevision || sourceProof.repository !== profile.application.repository
    || sourceProof.branch !== profile.application.branch || sourceProof.status !== 'OFFICIAL_MERGED_PR_VERIFIED'
    || sourceProof.branchProtected !== true || sourceProof.requiredSourceQc !== 'SUCCESS') fail('SOURCE_PROOF_INVALID')
  const originalIntent = originalIntentRead.value, priorInfra = priorInfraRead.value
  if (originalIntent.ownerApplicationId !== 'orgmaster'
    || priorInfra.sourceRevision !== proof.baselineSourceRevision
    || priorInfra.migrationRunnerDigest !== proof.previousMigrationRunnerDigest
    || priorInfra.controllerImageDigest !== receipt.controllerImageDigest
    || priorInfra.foundationManifestSha256 !== receipt.foundationManifestSha256) fail('BASELINE_INVALID')
  const { controlSha256, ...controlCore } = controlRead.value
  if (controlRead.ref.sha256 !== proof.controlBaseline?.sha256 || controlSha256 !== sha256(canonicalize(controlCore))
    || controlCore.state !== 'FINALIZED' || !TOOL_ROTATION_FINAL_CONTROL_RESULTS.includes(controlCore.result)
    || controlCore.ownerApplicationId !== 'orgmaster' || controlCore.service !== 'orgmaster-prod') fail('BASELINE_INVALID')
  if (controlCore.result === 'RELEASED') {
    if (proof.controlAttemptIntentRef != null || proof.controlPrepareRef != null || proof.controlRollbackRef != null
      || proof.controlTerminalRef != null
      || controlCore.sourceRevision !== originalIntent.sourceRevision || controlCore.releaseId !== originalIntent.releaseId) fail('BASELINE_INVALID')
    if (same(originalIntent.infraReceiptRef, proof.baselineInfraRef)) {
      if (proof.appliedInfraBaseline != null) fail('BASELINE_INVALID')
      assertReleasedToolPredecessor(root, proof.baselineSourceRevision, originalIntent.sourceRevision, receipt.sourceRevision,
        beforeStateRead.value.stateJson?.values?.outputs?.app_release_infra_manifest?.value?.source_revision
          ?? beforeStateRead.value.stateJson?.outputs?.app_release_infra_manifest?.value?.source_revision, build.sourceRevision)
    } else {
      if (proof.appliedInfraBaseline == null) fail('BASELINE_INVALID')
      await assertAppliedToolInfrastructureBaseline({ root, profile, transport,
        appliedBaseline: proof.appliedInfraBaseline, currentSourceRevision: receipt.sourceRevision,
        baselineIntentRef: proof.baselineIntentRef, baseline, readLiveJob: false,
        rotationDepth, receiptRead: priorInfraRead,readHistoricalBaseline })
    }
  } else {
    if (proof.appliedInfraBaseline != null) {
      assertSameAbortedRotation(controlCore,proof,priorInfra.toolRotation)
      if (!same(proof.appliedInfraBaseline.infraReceiptRef,proof.baselineInfraRef)) fail('BASELINE_INVALID')
      await assertAppliedToolInfrastructureBaseline({ root,profile,transport,
        appliedBaseline:proof.appliedInfraBaseline,currentSourceRevision:receipt.sourceRevision,
        baselineIntentRef:proof.baselineIntentRef,baseline,readLiveJob:false,
        rotationDepth,receiptRead:priorInfraRead,readHistoricalBaseline })
    } else {
    if (!proof.controlAttemptIntentRef || !proof.controlPrepareRef
      || !proof.controlRollbackRef || !proof.controlTerminalRef) fail('BASELINE_INVALID')
    const [attemptRead, prepareRead, rollbackRead, terminalRead] = await Promise.all([
      read(proof.controlAttemptIntentRef), read(proof.controlPrepareRef), read(proof.controlRollbackRef), read(proof.controlTerminalRef),
    ])
    const attemptIntent = assertDev040ReleaseIntent(attemptRead.value, profile)
    if (!same(attemptIntent.baselineIntentRef, proof.baselineIntentRef)) fail('BASELINE_INVALID')
    const historicalTerminalUri = releasePaths(profile, originalIntent, proof.baselineIntentRef.sha256).terminal
    const historicalTerminalBytes = await transport.readBytes(historicalTerminalUri, { prefixes: ['receipts'] })
    let historicalTerminalValue
    try { historicalTerminalValue = JSON.parse(historicalTerminalBytes.bytes.toString('utf8')) } catch { fail('BASELINE_INVALID') }
    const historicalTerminal = assertToolControlStage(historicalTerminalValue, profile, originalIntent, 'terminal')
    const historicalActiveRevision = historicalTerminal.facts?.candidateRevision
    if (historicalTerminalBytes.ref?.uri !== historicalTerminalUri || historicalTerminal.facts?.result !== 'RELEASED'
      || typeof historicalActiveRevision !== 'string' || !historicalActiveRevision
      || (same(intent.baselineIntentRef, proof.baselineIntentRef) && baseline.activeRevision !== historicalActiveRevision)) fail('BASELINE_INVALID')
    const recoveryEvidence = controlCore.result === 'PRE_ACTIVATION_ABORTED'
      && rollbackRead.value.facts?.databaseDisposition === 'FORWARD_APPLIED'
      ? await readToolNoopCentralEmployeeRecoveryEvidence({ transport, profile, attemptIntent, attemptRef: attemptRead.ref })
      : null
    const recoveryBaseline = same(intent.baselineIntentRef, proof.baselineIntentRef)
      ? baseline
      : await readHistoricalBaseline?.({ profile, transport, baselineIntentRef: proof.baselineIntentRef })
    if (!recoveryBaseline || (!same(intent.baselineIntentRef, proof.baselineIntentRef)
      && !same(recoveryBaseline.intent, originalIntent))) fail('BASELINE_INVALID')
    assertToolRecoveredControlFromBaseline({ profile, attemptIntent, attemptRef: attemptRead.ref,
      baselineIntentRef: proof.baselineIntentRef, infraRef: proof.baselineInfraRef, priorInfra,
      baselineActiveRevision: historicalActiveRevision, control: controlCore, prepareRead, rollbackRead, terminalRead,
      root, baselineIntent: originalIntent, baseline: recoveryBaseline, recoveryEvidence })
    if (same(attemptIntent.infraReceiptRef, originalIntent.infraReceiptRef)) {
      if (!same(originalIntent.infraReceiptRef, proof.baselineInfraRef)) fail('BASELINE_INVALID')
      assertToolStateSourceContinuation(root, proof.baselineSourceRevision, originalIntent.sourceRevision, receipt.sourceRevision)
    } else {
      if (!same(attemptIntent.infraReceiptRef, proof.baselineInfraRef)
        || priorInfra.sourceRevision !== proof.baselineSourceRevision) fail('BASELINE_INVALID')
      await assertOrdinaryToolRotation({ root, profile, transport, intent: attemptIntent, receipt: priorInfra,
        baseline, readLiveJob: false, rotationDepth: rotationDepth + 1,readHistoricalBaseline })
    }
  }
  }
  const manifest = assertToolRotationState({ state: stateRead.value, infraProfile, profile, sourceRevision: receipt.sourceRevision,
    image: receipt.migrationRunnerDigest, controllerImage: receipt.controllerImageDigest, foundationHash: receipt.foundationManifestSha256 })
  if (stateRead.value.stateMeta.serial !== receipt.stateSerial || stateRead.value.stateMeta.lineage !== receipt.stateLineage
    || !same(manifest, outputRead.value)) fail('STATE_READBACK_INVALID')
  if (beforeStateRead.value.stateMeta.lineage !== receipt.stateLineage
    || !Number.isSafeInteger(beforeStateRead.value.stateMeta.serial) || beforeStateRead.value.stateMeta.serial >= receipt.stateSerial) fail('STATE_READBACK_INVALID')
  const beforeSource = beforeStateRead.value.stateJson?.values?.outputs?.app_release_infra_manifest?.value?.source_revision
    ?? beforeStateRead.value.stateJson?.outputs?.app_release_infra_manifest?.value?.source_revision
  if (!H40.test(beforeSource ?? '')) fail('STATE_READBACK_INVALID')
  const reusedBasis=await assertToolInfrastructureBasis({root,profile,transport,baselineIntent:originalIntent,
    infraRef:proof.baselineInfraRef,infra:priorInfra,currentSourceRevision:receipt.sourceRevision,beforeState:beforeStateRead.value,readHistoricalBaseline})
  if(reusedBasis&&beforeSource!==reusedBasis.stateSourceRevision)fail('STATE_READBACK_INVALID')
  assertToolRotationState({ state: beforeStateRead.value, infraProfile, profile, sourceRevision: beforeSource,
    image: proof.previousMigrationRunnerDigest, controllerImage: receipt.controllerImageDigest, foundationHash: receipt.foundationManifestSha256 })
  if (planRead.value.variables?.source_revision?.value !== receipt.sourceRevision
    || planRead.value.variables?.migration_runner_image_digest?.value !== receipt.migrationRunnerDigest
    || planRead.value.variables?.controller_image_digest?.value !== receipt.controllerImageDigest
    || planRead.value.variables?.foundation_manifest_sha256?.value !== receipt.foundationManifestSha256) fail('PLAN_PROOF_INVALID')
  assertToolInfrastructureTransition(root, proof.baselineSourceRevision, receipt.sourceRevision,
    { allowReviewedPrincipalSmokeTransition: allowReviewedPrincipalSmokeWorkflowUpdate })
  // A current release may reuse an immutable tool-image receipt when only the
  // separately governed candidate-smoke workflow changed. The shared exact
  // transition authority rejects every unrelated infrastructure delta.
  assertToolReceiptSourceSuccessor(root, receipt.sourceRevision, intent.sourceRevision)
  const before = beforeJobRead.value, after = afterJobRead.value
  if (before.name !== after.name || before.uid !== after.uid || before.uid !== proof.jobUid
    || after.name !== `projects/${profile.target.projectId}/locations/${profile.target.region}/jobs/orgmaster-prod-migration-runner`
    || after.reconciling === true || String(after.observedGeneration) !== String(after.generation)) fail('JOB_READBACK_INVALID')
  const templateBefore = structuredClone(before.template), templateAfter = structuredClone(after.template)
  if (templateBefore?.template?.containers?.[0]?.image !== proof.previousMigrationRunnerDigest
    || templateAfter?.template?.containers?.[0]?.image !== receipt.migrationRunnerDigest) fail('JOB_READBACK_INVALID')
  templateBefore.template.containers[0].image = templateAfter.template.containers[0].image = '__BOUND_IMAGE__'
  if (!same(templateBefore, templateAfter)) fail('NON_IMAGE_CHANGE_DENIED')
  if (receipt.foundationManifestSha256 !== outputRead.value.foundation_manifest_sha256
    || receipt.migrationRunnerDigest !== outputRead.value.migration_runner_digest
    || receipt.controllerImageDigest !== outputRead.value.controller_image_digest
    || outputRead.value.source_revision !== receipt.sourceRevision) fail('STATE_READBACK_INVALID')
  if (readLiveJob) await assertToolJobLiveReadback({ profile, transport, receipt, recordedJob: after })
  // The first publication joins the exact original baseline. Later app-only
  // publications may retain the same immutable tool proof with unchanged inputs.
  if (!same(intent.infraReceiptRef, baseline.intent.infraReceiptRef)
    && !same(proof.baselineIntentRef, intent.baselineIntentRef)) fail('BASELINE_INVALID')
  const candidateSmokeRefreshTokenSecretVersion = candidateSmokeVersionFromState(stateRead.value.stateMeta)
  return { evidenceScope: 'OWNER_SEALED_TOOL_IMAGE_ROTATION', sourceRevision: receipt.sourceRevision,
    migrationRunnerDigest: receipt.migrationRunnerDigest, binaryPlanRef: proof.binaryPlanRef, planJsonRef: proof.planJsonRef,
    terraformAddressCount: receipt.terraformAddressCount, ddlExecuted: 0,
    ...(candidateSmokeRefreshTokenSecretVersion ? { candidateSmokeRefreshTokenSecretVersion } : {}),
    liveJobReadback: readLiveJob ? 'VERIFIED' : 'REQUIRED_AT_DEPLOYER_MIGRATE', archiveExportProfile: archiveProof.exportProfile }
}

/** Exact-job deployer readback; the prepare verifier gains no Job permission. */
export async function assertToolJobLiveReadback({ profile, transport, receipt, recordedJob = null }) {
  assertToolOwner(profile); assertToolSeal(receipt)
  const proof = receipt.toolRotation
  if (proof?.schemaVersion !== 'orgmaster.ordinary-tool-image-rotation.v1') fail('RECEIPT_INVALID')
  assertImmutableRef(proof.providerJobAfterRef, profile.artifact.releaseBucket, ['receipts'])
  const after = recordedJob ?? (await transport.readJson(proof.providerJobAfterRef, profile.artifact.releaseBucket, ['receipts'])).value
  const expectedName = `projects/${profile.target.projectId}/locations/${profile.target.region}/jobs/orgmaster-prod-migration-runner`
  if (after.name !== expectedName || after.uid !== proof.jobUid
    || after.template?.template?.containers?.[0]?.image !== receipt.migrationRunnerDigest) fail('JOB_READBACK_INVALID')
  const live = await transport.request(`https://run.googleapis.com/v2/${expectedName}`)
  if (live.uid !== after.uid || live.reconciling === true || String(live.observedGeneration) !== String(live.generation)
    || !same(live.template, after.template)) fail('LIVE_JOB_DRIFT')
  return { jobName: live.name, uid: live.uid, generation: String(live.generation), migrationRunnerDigest: receipt.migrationRunnerDigest }
}
