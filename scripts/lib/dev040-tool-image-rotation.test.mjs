import {AI_PRODUCTION_ENV, AI_CONNECTION_MODE} from './dev074-ai-connection-migration.mjs'
import {LOGIN_APPEND_START,LOGIN_PERFORMANCE_PENDING,LOGIN_PERFORMANCE_ENTRIES,LOGIN_PERFORMANCE_MODE} from './dev057-login-performance-migration.mjs'
import {GOVERNANCE_READ_ENTRIES,GOVERNANCE_READ_MODE} from './dev057-governance-read-migration.mjs'
import { ERP_EXPENSE_ENTRIES } from './dev057-erp-expense-migration.mjs'
import { LOCAL_SESSION_POLICY_ENTRY } from './dev060-local-session-policy-migration.mjs'
import { DEV057_PROJED_CALLER_PINS, dev057PreCallerRuntimeProfile, isDev057CallerProfileAppend, planDev057CallerEnvironment } from './dev057-projed-caller-profile.mjs'
import { DEV057_EXTERNAL_MIGRATION, DEV057_EXTERNAL_RELEASE_MODE } from './dev057-projed-external-migration.mjs'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { gunzipSync, gzipSync } from 'node:zlib'
import {DEV070_MIGRATION_ENTRIES,DEV070_RELEASE_MODE} from './dev070-administration-migration.mjs'
import { DEV057_PRINCIPAL_SMOKE_BLOBS } from './dev057-principal-smoke-transition.mjs'
import { CENTRAL_EMPLOYEE_MODE, CENTRAL_EMPLOYEE_088_REMEDIATION, CENTRAL_EMPLOYEE_REMEDIATION, assertCentralEmployeeAppend } from './dev057-central-employee-migration.mjs'
import { UNIFIED_PDM_MODE } from './dev057-unified-pdm-migration.mjs'

import { canonicalize, sha256, releasePaths } from './dev012-owner-release-runtime.mjs'
import { createGitSourceIdentity } from './dev012-owner-stage-executor.mjs'
import { buildOrgmasterPackage, loadN1cOrgmasterConfig } from '../dev010-n1c-orgmaster-package.mjs'
import { buildDev040MigrationBundle } from './dev040-orgmaster-independent-release.mjs'
import { assertToolRotationReleaseCompatibility } from './dev040-routine-release.mjs'
import { DEV057_PROJED_MIGRATIONS, DEV057_PROJED_RELEASE_MODE } from './dev057-projed-principal-migration.mjs'
import {
  assertOrdinaryToolRotation,
  assertAppliedToolInfrastructureBaseline,
  assertToolInfrastructureBasis,
  assertReleasedToolPredecessor,
  assertToolInfrastructureTransition,
  assertToolReceiptSourceSuccessor,
  assertToolArtifactAssociation,
  assertToolBuildProof,
  assertNoopCentralEmployeeMigrationRecovery,
  readToolNoopCentralEmployeeRecoveryEvidence,
  assertToolRecoveredControlFromBaseline,
  assertToolJobLiveReadback,
  assertToolOwner,
  assertToolRotationPlan,
  assertToolSeal,
  MIGRATION_JOB_ADDRESS,
  rotationAddresses,
  sealToolEvidence,
  toolInfrastructureFingerprint,
} from './dev040-tool-image-rotation.mjs'

const ROOT = process.cwd()
const INFRA_PROFILE_PATH = 'config/release/dev040-production-release-infra-plan.json'
const PRODUCTION_PROFILE_PATH = 'config/release/dev040-orgmaster-independent-production-v3.json'
const RUNNER_RECIPE = 'infra/google-cloud/dev-040-production-release/migration-runner.Dockerfile'
const CANDIDATE_SMOKE_RECIPE = 'infra/google-cloud/dev-040-production-release/candidate-smoke.tf'
const INFRA_ROOT = 'infra/google-cloud/dev-040-production-release'
const BUCKET = 'jenfu-platform-prod-orgmaster-release'
const RUNNER_URI = 'asia-east1-docker.pkg.dev/jenfu-platform-prod/orgmaster-release/orgmaster-migration-runner'
const CONTROLLER_URI = 'asia-east1-docker.pkg.dev/jenfu-platform-prod/orgmaster-release/orgmaster-abort-controller'
const FOUNDATION_HASH = 'a'.repeat(64)
const PREVIOUS_IMAGE = `${RUNNER_URI}@sha256:${'1'.repeat(64)}`
const NEXT_IMAGE = `${RUNNER_URI}@sha256:${'2'.repeat(64)}`
const CONTROLLER_IMAGE = `${CONTROLLER_URI}@sha256:${'3'.repeat(64)}`
const JOB_NAME = 'projects/jenfu-platform-prod/locations/asia-east1/jobs/orgmaster-prod-migration-runner'
const JOB_UID = '00000000-0000-4000-8000-000000000001'

let sourceFixture
let recoveryFixtureRoot

function runGit(cwd, args, { bytes = false } = {}) {
  const result = spawnSync('git', args, {
    cwd,
    encoding: bytes ? null : 'utf8',
    windowsHide: true,
    maxBuffer: 32 * 1024 * 1024,
  })
  if (result.error || result.status !== 0) {
    throw new Error(`GIT_FIXTURE_FAILED:${args.join(' ')}:${result.stderr?.toString?.() ?? ''}`)
  }
  return bytes ? result.stdout : result.stdout.trim()
}

function readGitBytes(cwd, revision, file) {
  return runGit(cwd, ['show', `${revision}:${file}`], { bytes: true })
}

function findRevisionByBlob(file, blob) {
  const revisions = runGit(ROOT, ['log', '--format=%H', '--all', '--', file])
    .split(/\r?\n/u).filter(Boolean)
  for (const revision of revisions) {
    if (runGit(ROOT, ['rev-parse', `${revision}:${file}`]) === blob) return revision
  }
  throw new Error(`HISTORICAL_SMOKE_SOURCE_NOT_FOUND:${file}:${blob}`)
}

function correctedCookieSmokeBytes(managedBytes) {
  const managed = managedBytes.toString('utf8')
  const loginIntentBlock = /        - platform_login_intent:\r?\n[\s\S]*?                next: reject_session\r?\n/u
  const corrected = managed.replace(loginIntentBlock, '')
    .replace(/                Sec-Fetch-Site: "same-origin"\r?\n/u, '')
    .replace(/                Cookie: \$\$\{text\.split\(platform_login_intent_cookie_header, ";"\)\[0\]\}\r?\n/u, '')
    .replace(/                intentId: \$\$\{platform_login_intent_id\}\r?\n/u, '')
    .replace(/                csrfToken: \$\$\{platform_login_csrf\}\r?\n/u, '')
  assert.notEqual(corrected, managed)
  return Buffer.from(corrected)
}

function createSourceFixture() {
  const root = fs.mkdtempSync(path.join(ROOT, '.dev040-tool-image-rotation-'))
  // The current source is already the reviewed corrected blob. Keep this
  // fixture's managed-login baseline historical so the successor test covers
  // the exact approved transition without treating the corrected source as
  // both sides of the transition.
  const sourceRevision = findRevisionByBlob(CANDIDATE_SMOKE_RECIPE, DEV057_PRINCIPAL_SMOKE_BLOBS.managedLogin)
  const trackedPaths = runGit(ROOT, [
    'ls-tree', '-r', '--name-only', sourceRevision, '--',
    INFRA_ROOT,
    PRODUCTION_PROFILE_PATH,
    INFRA_PROFILE_PATH,
    'config/dev-010/n1c-orgmaster.json',
  ]).split(/\r?\n/u).filter(Boolean)
  const runnerRecipe = readGitBytes(ROOT, sourceRevision, RUNNER_RECIPE).toString('utf8')
  const runnerCopyInputs = runnerRecipe.split(/\r?\n/u)
    .filter(line => line.startsWith('COPY '))
    .flatMap(line => line.trim().split(/\s+/u).slice(1, -1))
  const paths = [...new Set([...trackedPaths, ...runnerCopyInputs])].sort()

  for (const file of paths) {
    const destination = path.join(root, ...file.split('/'))
    fs.mkdirSync(path.dirname(destination), { recursive: true })
    fs.writeFileSync(destination, readGitBytes(ROOT, sourceRevision, file))
  }

  const fullProductionProfile = JSON.parse(readGitBytes(ROOT, sourceRevision, PRODUCTION_PROFILE_PATH).toString('utf8'))
  // Historical DEV-058/059 cases keep their exact former 39-entry source.
  fullProductionProfile.migrations.entries=fullProductionProfile.migrations.entries.slice(0,39)
  const baselineProductionProfile = structuredClone(fullProductionProfile)
  baselineProductionProfile.migrations.entries = baselineProductionProfile.migrations.entries.slice(0, 31)
  const dev058ProductionProfile = structuredClone(fullProductionProfile)
  dev058ProductionProfile.migrations.entries = dev058ProductionProfile.migrations.entries.slice(0, 35)
  fs.writeFileSync(path.join(root, ...PRODUCTION_PROFILE_PATH.split('/')), `${JSON.stringify(baselineProductionProfile, null, 2)}\n`)

  runGit(root, ['init', '--quiet'])
  runGit(root, ['config', 'user.name', 'Tool Rotation Test'])
  runGit(root, ['config', 'user.email', 'tool-rotation-test@example.invalid'])
  runGit(root, ['add', '--all'])
  runGit(root, ['commit', '--quiet', '-m', 'baseline infrastructure source'])
  const baselineSourceRevision = runGit(root, ['rev-parse', 'HEAD'])

  const partialProductionProfile = structuredClone(fullProductionProfile)
  partialProductionProfile.migrations.entries = partialProductionProfile.migrations.entries.slice(0, 34)
  fs.writeFileSync(path.join(root, ...PRODUCTION_PROFILE_PATH.split('/')), `${JSON.stringify(partialProductionProfile, null, 2)}\n`)
  runGit(root, ['add', PRODUCTION_PROFILE_PATH])
  runGit(root, ['commit', '--quiet', '-m', 'append partial DEV-058 migration profile'])
  const partialAppendSourceRevision = runGit(root, ['rev-parse', 'HEAD'])

  fs.writeFileSync(path.join(root, ...PRODUCTION_PROFILE_PATH.split('/')), `${JSON.stringify(dev058ProductionProfile, null, 2)}\n`)
  runGit(root, ['add', PRODUCTION_PROFILE_PATH])
  runGit(root, ['commit', '--quiet', '-m', 'append DEV-058 migration profile'])
  const dev058SourceRevision = runGit(root, ['rev-parse', 'HEAD'])

  fs.writeFileSync(path.join(root, ...PRODUCTION_PROFILE_PATH.split('/')), `${JSON.stringify(fullProductionProfile, null, 2)}\n`)
  runGit(root, ['add', PRODUCTION_PROFILE_PATH])
  runGit(root, ['commit', '--quiet', '-m', 'append DEV-059 migration profile'])
  const appendSourceRevision = runGit(root, ['rev-parse', 'HEAD'])

  const administrationProductionProfile = structuredClone(fullProductionProfile)
  administrationProductionProfile.migrations.entries.push(...DEV070_MIGRATION_ENTRIES)
  fs.writeFileSync(path.join(root, ...PRODUCTION_PROFILE_PATH.split('/')), `${JSON.stringify(administrationProductionProfile, null, 2)}\n`)
  runGit(root, ['add', PRODUCTION_PROFILE_PATH])
  runGit(root, ['commit', '--quiet', '-m', 'append current administration migration profile'])
  const administrationAppendSourceRevision = runGit(root, ['rev-parse', 'HEAD'])
  const projedProductionProfile = structuredClone(administrationProductionProfile)
  projedProductionProfile.migrations.entries.push(...DEV057_PROJED_MIGRATIONS)
  fs.writeFileSync(path.join(root, ...PRODUCTION_PROFILE_PATH.split('/')), `${JSON.stringify(projedProductionProfile, null, 2)}\n`)
  runGit(root, ['add', PRODUCTION_PROFILE_PATH])
  runGit(root, ['commit', '--quiet', '-m', 'append ProJED principal migrations'])
  const projedAppendSourceRevision = runGit(root, ['rev-parse', 'HEAD'])

  runGit(root, ['checkout', '--quiet', '--detach', appendSourceRevision])

  fs.appendFileSync(path.join(root, ...RUNNER_RECIPE.split('/')), '\n# source-bound image rotation fixture\n')
  runGit(root, ['add', RUNNER_RECIPE])
  runGit(root, ['commit', '--quiet', '-m', 'rotate migration runner recipe'])
  const rotationSourceRevision = runGit(root, ['rev-parse', 'HEAD'])

  fs.writeFileSync(path.join(root, 'application-only-change.txt'), 'ordinary application source change\n')
  runGit(root, ['add', 'application-only-change.txt'])
  runGit(root, ['commit', '--quiet', '-m', 'ordinary source-only change'])
  const ordinarySourceRevision = runGit(root, ['rev-parse', 'HEAD'])

  runGit(root, ['checkout', '--quiet', '--detach', ordinarySourceRevision])
  fs.writeFileSync(path.join(root, ...CANDIDATE_SMOKE_RECIPE.split('/')),
    correctedCookieSmokeBytes(readGitBytes(ROOT, sourceRevision, CANDIDATE_SMOKE_RECIPE)))
  runGit(root, ['add', CANDIDATE_SMOKE_RECIPE])
  runGit(root, ['commit', '--quiet', '-m', 'restore corrected cookie smoke source'])
  const correctedSmokeSourceRevision = runGit(root, ['rev-parse', 'HEAD'])
  assert.equal(runGit(root, ['rev-parse', `${correctedSmokeSourceRevision}:${CANDIDATE_SMOKE_RECIPE}`]),
    'b9c6bfeca843c6ef551d95834b59f5471c097abc')
  fs.writeFileSync(path.join(root, ...CANDIDATE_SMOKE_RECIPE.split('/')),
    readGitBytes(ROOT, sourceRevision, CANDIDATE_SMOKE_RECIPE))
  runGit(root, ['add', CANDIDATE_SMOKE_RECIPE])
  runGit(root, ['commit', '--quiet', '-m', 'use managed login smoke source'])
  const managedSmokeSourceRevision = runGit(root, ['rev-parse', 'HEAD'])

  runGit(root, ['checkout', '--quiet', '--detach', ordinarySourceRevision])
  const changedCopyInput = 'scripts/lib/dev012-production-migration-runner.mjs'
  fs.appendFileSync(path.join(root, ...changedCopyInput.split('/')), '\n// changed after historical tool build\n')
  runGit(root, ['add', changedCopyInput])
  runGit(root, ['commit', '--quiet', '-m', 'change copied runner input after tool build'])
  const copyInputDriftSourceRevision = runGit(root, ['rev-parse', 'HEAD'])

  runGit(root, ['checkout', '--quiet', '--detach', ordinarySourceRevision])
  fs.writeFileSync(path.join(root, '.dockerignore'), '# added after the tool image rotation\n')
  runGit(root, ['add', '.dockerignore'])
  runGit(root, ['commit', '--quiet', '-m', 'add dockerignore after tool image build'])
  const toolInputDriftSourceRevision = runGit(root, ['rev-parse', 'HEAD'])

  runGit(root, ['checkout', '--quiet', '--detach', ordinarySourceRevision])
  fs.appendFileSync(path.join(root, ...`${INFRA_ROOT}/migration.tf`.split('/')), '\n# infrastructure drift fixture\n')
  runGit(root, ['add', `${INFRA_ROOT}/migration.tf`])
  runGit(root, ['commit', '--quiet', '-m', 'change owned infrastructure input'])
  const driftSourceRevision = runGit(root, ['rev-parse', 'HEAD'])

  runGit(root, ['checkout', '--quiet', '--detach', rotationSourceRevision])
  const sourceIdentitySha256 = sha256(createGitSourceIdentity(root, rotationSourceRevision))
  const sourceArchive = runGit(root, ['archive', '--format=tar', '--prefix=source/', rotationSourceRevision], { bytes: true })
  const sourceArchiveBytes = gzipSync(sourceArchive, { level: 9 })
  // Model the native Windows producer bytes independent of the host running tests.
  sourceArchiveBytes[9] = 10
  const sourceArchiveSha256 = sha256(sourceArchiveBytes)

  return {
    root, baselineSourceRevision, partialAppendSourceRevision, dev058SourceRevision,
    appendSourceRevision, administrationAppendSourceRevision, projedAppendSourceRevision, rotationSourceRevision, ordinarySourceRevision,
    correctedSmokeSourceRevision, managedSmokeSourceRevision,
    copyInputDriftSourceRevision, toolInputDriftSourceRevision, driftSourceRevision,
    sourceIdentitySha256, sourceArchive, sourceArchiveBytes, sourceArchiveSha256,
    sourceArchiveObject: `source/archives/${sourceArchiveSha256}/source.tar.gz`,
  }
}

function removeSourceFixture(root) {
  const resolvedRoot = path.resolve(root)
  assert.equal(path.dirname(resolvedRoot), path.resolve(ROOT))
  assert.ok(path.basename(resolvedRoot).startsWith('.dev040-tool-image-rotation-'))
  fs.rmSync(resolvedRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}

before(() => {
  sourceFixture = createSourceFixture()
})

after(() => {
  if (sourceFixture) removeSourceFixture(sourceFixture.root)
  if (recoveryFixtureRoot) removeSourceFixture(recoveryFixtureRoot)
})

function productionProfile() {
  return JSON.parse(fs.readFileSync(path.join(ROOT, PRODUCTION_PROFILE_PATH), 'utf8'))
}

test('only accepts the exact 088 zero-DDL replay receipt when recovering FORWARD_APPLIED', async () => {
  const profile = productionProfile()
  const currentSource = runGit(ROOT, ['rev-parse', 'HEAD'])
  const currentProfileBytes = readGitBytes(ROOT, currentSource, PRODUCTION_PROFILE_PATH)
  const sourceProfile = JSON.parse(currentProfileBytes.toString('utf8'))
  sourceProfile.migrations.entries = sourceProfile.migrations.entries.slice(0, 86)
  const fullBytes = Buffer.from(`${JSON.stringify(sourceProfile)}\n`)
  const baselineProfile = structuredClone(sourceProfile)
  baselineProfile.migrations.entries = baselineProfile.migrations.entries.slice(0, 85)

  recoveryFixtureRoot = fs.mkdtempSync(path.join(ROOT, '.dev040-tool-image-rotation-noop-'))
  fs.mkdirSync(path.join(recoveryFixtureRoot, 'config', 'release'), { recursive: true })
  const profileFile = path.join(recoveryFixtureRoot, ...PRODUCTION_PROFILE_PATH.split('/'))
  fs.writeFileSync(profileFile, `${JSON.stringify(baselineProfile)}\n`)
  runGit(recoveryFixtureRoot, ['init', '--quiet'])
  runGit(recoveryFixtureRoot, ['config', 'user.name', 'Tool Rotation Test'])
  runGit(recoveryFixtureRoot, ['config', 'user.email', 'tool-rotation-test@example.invalid'])
  runGit(recoveryFixtureRoot, ['add', '--all'])
  runGit(recoveryFixtureRoot, ['commit', '--quiet', '-m', '85-entry baseline'])
  const baselineSourceRevision = runGit(recoveryFixtureRoot, ['rev-parse', 'HEAD'])
  fs.writeFileSync(profileFile, `${fullBytes.toString('utf8')}\n`)
  runGit(recoveryFixtureRoot, ['add', '--all'])
  runGit(recoveryFixtureRoot, ['commit', '--quiet', '-m', 'append central employee migration'])
  const sourceRevision = runGit(recoveryFixtureRoot, ['rev-parse', 'HEAD'])

  const migrationFiles = new Map(profile.migrations.entries
    .map(entry => [entry.path, fs.readFileSync(path.join(ROOT, ...entry.path.split('/')))]))
  const completeBuilt = buildDev040MigrationBundle(profile, buildOrgmasterPackage(loadN1cOrgmasterConfig()),
    migrationFiles, sourceRevision)
  const { manifestSha256: _currentManifestSha256, ...historicalBundleCore } = completeBuilt.bundle
  historicalBundleCore.entries = historicalBundleCore.entries.slice(0, 86)
  const historicalBundle = { ...historicalBundleCore, manifestSha256: sha256(canonicalize(historicalBundleCore)) }
  const historicalBundleBytes = Buffer.from(`${canonicalize(historicalBundle)}\n`)
  const built = { bundle: historicalBundle, bytes: historicalBundleBytes,
    bundleSha256: sha256(historicalBundleBytes) }
  const { manifestSha256: _manifestSha256, ...baselineBundleCore } = built.bundle
  const baselineBundleWithoutManifest = { ...baselineBundleCore, sourceRevision: baselineSourceRevision,
    entries: built.bundle.entries.slice(0, 85) }
  const baselineMigrationBundle = { ...baselineBundleWithoutManifest,
    manifestSha256: sha256(canonicalize(baselineBundleWithoutManifest)) }
  const baselineMigrationBundleBytes = Buffer.from(`${canonicalize(baselineMigrationBundle)}\n`)
  const baselineMigrationBundleRead = { value: baselineMigrationBundle, bytes: baselineMigrationBundleBytes,
    ref: { uri: `gs://${BUCKET}/source/migration-bundles/${baselineSourceRevision}.json`,
      sha256: sha256(baselineMigrationBundleBytes) } }
  const releaseId = 'ORGMASTER-088-NOOP-RECOVERY-TEST'
  const deadlineAt = '2026-12-07T00:00:00.000Z'
  const baselineIntentRef = { uri: `gs://${BUCKET}/receipts/releases/BASELINE/release-intent.json`, sha256: 'b'.repeat(64) }
  const infraRef = { uri: `gs://${BUCKET}/receipts/tool-rotations/BASELINE/app-infra.json`, sha256: 'f'.repeat(64) }
  const attemptIntent = { releaseId, sourceRevision, migrationManifestSha256: built.bundle.manifestSha256,
    deadlineAt, baselineIntentRef, sourceLockRef: infraRef, infraReceiptRef: infraRef,
    previousRevision: 'orgmaster-prod-baseline' }
  const attemptRef = { uri: `gs://${BUCKET}/receipts/releases/${releaseId}/release-intent.json`,
    sha256: sha256(Buffer.from(canonicalize(attemptIntent))) }
  const baselineIntent = { sourceRevision: baselineSourceRevision,
    migrationManifestSha256: baselineMigrationBundle.manifestSha256, infraReceiptRef: infraRef }
  const paths = releasePaths(profile, attemptIntent, attemptRef.sha256)
  const append = assertCentralEmployeeAppend(baselineMigrationBundle, built.bundle)
  const prepare = { facts: { routine: { releaseMode: CENTRAL_EMPLOYEE_MODE,
    controlledTransition: { releaseMode: CENTRAL_EMPLOYEE_MODE, remediation: CENTRAL_EMPLOYEE_088_REMEDIATION },
    baselineIntentRef, ...append } } }
  const bundleUri = `gs://${BUCKET}/source/migration-bundles/${releaseId}.json`
  const bundleRef = { uri: bundleUri, sha256: built.bundleSha256 }
  const receiptCore = { schemaVersion: 'jenfu.dev012.migration-receipt.v1', ownerApplicationId: 'orgmaster',
    sourceRevision, manifestSha256: built.bundle.manifestSha256, status: 'PASS', boundaryStatus: 'PASS',
    database: 'jenfu_prod', ledger: sourceProfile.migrations.ledger, baselineCount: 10, minimumLedgerCount: 10,
    ledgerCount: 86, applied: 0, replayed: 86,
    crossDatabaseDenials: ['jenfu_dev', 'jenfu_stg'].map(database => ({ database, denied: true })) }
  const migration = { ...receiptCore, receiptSha256: sha256(canonicalize(receiptCore)) }
  const deployment = { schemaVersion: sourceProfile.schemas.deploymentCapsule, ownerApplicationId: 'orgmaster',
    releaseIntentRef: attemptRef, releaseIntentSha256: attemptRef.sha256, sourceRevision, deadlineAt,
    migrationBundleRef: bundleRef }
  const deploymentBytes = Buffer.from(canonicalize(deployment))
  const migrationBytes = Buffer.from(canonicalize(migration))
  const stored = new Map([
    [paths.deployment, { value: deployment, bytes: deploymentBytes, ref: { uri: paths.deployment, sha256: sha256(deploymentBytes) } }],
    [paths.migrate, { value: migration, bytes: migrationBytes, ref: { uri: paths.migrate, sha256: sha256(migrationBytes) } }],
    [bundleUri, { value: built.bundle, bytes: built.bytes, ref: bundleRef }],
  ])
  const transport = { async readBytes(uri, { expectedSha256 } = {}) {
    const value = stored.get(uri)
    assert.ok(value, `missing fixture object ${uri}`)
    if (expectedSha256) assert.equal(value.ref.sha256, expectedSha256)
    return { ...value, metadata: {} }
  } }
  const evidence = await readToolNoopCentralEmployeeRecoveryEvidence({ transport, profile, attemptIntent, attemptRef })
  assert.equal(assertNoopCentralEmployeeMigrationRecovery({ root: recoveryFixtureRoot, profile,
    attemptIntent, attemptRef, baselineIntent, baselineIntentRef, baselineMigrationBundleRead,
    prepare, recoveryEvidence: evidence }).status,
  'VERIFIED_NOOP_CENTRAL_EMPLOYEE_REPLAY')
  const currentRemediationPrepare = { facts: { routine: { ...prepare.facts.routine,
    controlledTransition: { ...prepare.facts.routine.controlledTransition, remediation: CENTRAL_EMPLOYEE_REMEDIATION } } } }
  assert.throws(() => assertNoopCentralEmployeeMigrationRecovery({ root: recoveryFixtureRoot, profile,
    attemptIntent, attemptRef, baselineIntent, baselineIntentRef, baselineMigrationBundleRead,
    prepare: currentRemediationPrepare, recoveryEvidence: evidence }), /TOOL_ROTATION_BASELINE_INVALID/)

  const makeStageRead = (stage, facts, previousReceiptRef = null) => {
    const value = sealToolEvidence({ schemaVersion: 'jenfu.dev012.stage-receipt.v1', ownerApplicationId: 'orgmaster',
      releaseId, sourceRevision, stage, status: 'PASS', previousReceiptRef, facts, observedAt: deadlineAt })
    const bytes = Buffer.from(canonicalize(value))
    return { ref: { uri: paths[stage], sha256: sha256(bytes) }, value }
  }
  const prepareRead = makeStageRead('prepare', { ...prepare.facts, prerequisiteRefs: { infra: infraRef },
    migrationRunnerDigest: PREVIOUS_IMAGE })
  const recoveryFacts = { result: 'PRE_ACTIVATION_ABORTED', previousRevision: 'orgmaster-prod-baseline',
    databaseDisposition: 'FORWARD_APPLIED', entrypointRecovery: { changed: false },
    recoveryOrder: ['TRAFFIC_ROLLBACK', 'TAG_CLEANUP', 'ENTRYPOINT_BASELINE_RESTORE'] }
  const rollbackRead = makeStageRead('rollback', recoveryFacts)
  const terminalRead = makeStageRead('terminal', recoveryFacts, rollbackRead.ref)
  const control = { result: 'PRE_ACTIVATION_ABORTED', releaseId, sourceRevision,
    sourceLockSha256: infraRef.sha256, previousRevision: 'orgmaster-prod-baseline', candidateRevision: null }
  assert.doesNotThrow(() => assertToolRecoveredControlFromBaseline({ profile, attemptIntent, attemptRef, baselineIntentRef,
    infraRef, priorInfra: { migrationRunnerDigest: PREVIOUS_IMAGE }, baselineActiveRevision: 'orgmaster-prod-baseline',
    control, prepareRead, rollbackRead, terminalRead, root: recoveryFixtureRoot, baselineIntent,
    baseline: { intent: baselineIntent, bundle: baselineMigrationBundleRead }, recoveryEvidence: evidence }))
  assert.throws(() => assertToolRecoveredControlFromBaseline({ profile, attemptIntent, attemptRef, baselineIntentRef,
    infraRef, priorInfra: { migrationRunnerDigest: PREVIOUS_IMAGE }, baselineActiveRevision: 'orgmaster-prod-baseline',
    control, prepareRead, rollbackRead, terminalRead, root: recoveryFixtureRoot, baselineIntent,
    baseline: { intent: baselineIntent }, recoveryEvidence: evidence }), /TOOL_ROTATION_BASELINE_INVALID/)

  const appliedReceipt = { ...receiptCore, applied: 1, replayed: 85 }
  appliedReceipt.receiptSha256 = sha256(canonicalize(appliedReceipt))
  const appliedBytes = Buffer.from(canonicalize(appliedReceipt))
  stored.set(paths.migrate, { value: appliedReceipt, bytes: appliedBytes,
    ref: { uri: paths.migrate, sha256: sha256(appliedBytes) } })
  const appliedEvidence = await readToolNoopCentralEmployeeRecoveryEvidence({ transport, profile, attemptIntent, attemptRef })
  assert.throws(() => assertNoopCentralEmployeeMigrationRecovery({ root: recoveryFixtureRoot, profile,
    attemptIntent, attemptRef, baselineIntent, baselineIntentRef, baselineMigrationBundleRead,
    prepare, recoveryEvidence: appliedEvidence }),
  /TOOL_ROTATION_BASELINE_INVALID/)
  assert.throws(() => assertToolRecoveredControlFromBaseline({ profile, attemptIntent, attemptRef, baselineIntentRef,
    infraRef, priorInfra: { migrationRunnerDigest: PREVIOUS_IMAGE }, baselineActiveRevision: 'orgmaster-prod-baseline',
    control, prepareRead, rollbackRead, terminalRead, root: recoveryFixtureRoot, baselineIntent,
    baseline: { intent: baselineIntent, bundle: baselineMigrationBundleRead }, recoveryEvidence: appliedEvidence }), /TOOL_ROTATION_BASELINE_INVALID/)
})

function infraProfileAt(revision = sourceFixture.rotationSourceRevision) {
  return JSON.parse(readGitBytes(sourceFixture.root, revision, INFRA_PROFILE_PATH).toString('utf8'))
}

function terraformJob(image, extra = {}) {
  return {
    name: 'orgmaster-prod-migration-runner',
    project: 'jenfu-platform-prod',
    location: 'asia-east1',
    template: [{
      parallelism: 1,
      task_count: 1,
      template: [{
        service_account: 'orgmaster-prod-migrator@jenfu-platform-prod.iam.gserviceaccount.com',
        timeout: '1800s',
        max_retries: 0,
        containers: [{ name: 'migration', image, args: ['--bundle-ref-required'] }],
      }],
    }],
    ...extra,
  }
}

function makePlan({
  infraProfile = infraProfileAt(),
  previousImage = PREVIOUS_IMAGE,
  nextImage = NEXT_IMAGE,
  dataAction = address => address.endsWith('current') ? 'no-op' : 'read',
} = {}) {
  const addresses = rotationAddresses(infraProfile)
  const resource_changes = addresses.map(address => {
    const mode = address.startsWith('data.') ? 'data' : 'managed'
    const action = address === MIGRATION_JOB_ADDRESS ? 'update'
      : mode === 'data' ? dataAction(address) : 'no-op'
    return {
      address,
      mode,
      change: {
        actions: [action],
        ...(address === MIGRATION_JOB_ADDRESS ? {
          before: terraformJob(previousImage),
          after: terraformJob(nextImage),
        } : {}),
      },
    }
  })
  return { errored: false, complete: true, resource_changes, deferred_changes: [] }
}

function typeForAddress(address) {
  return (address.startsWith('data.') ? address.slice('data.'.length) : address).split('.')[0]
}

function nativeDataValues(address) {
  if (address === 'data.google_project.current') return { project_id: 'jenfu-platform-prod', number: '9536592944' }
  if (address === 'data.google_cloud_run_v2_service.application') {
    return { project: 'jenfu-platform-prod', location: 'asia-east1', name: 'orgmaster-prod' }
  }
  if (address === 'data.google_service_account.runtime' || address === 'data.google_service_account.migrator') {
    const accountId = address.endsWith('.runtime') ? 'orgmaster-prod-runtime' : 'orgmaster-prod-migrator'
    const email = `${accountId}@jenfu-platform-prod.iam.gserviceaccount.com`
    return { project: 'jenfu-platform-prod', account_id: accountId, email,
      name: `projects/jenfu-platform-prod/serviceAccounts/${email}`, unique_id: '111111111111111111111', disabled: false }
  }
  if (address === 'data.google_storage_project_service_account.gcs') {
    return { email_address: 'service-9536592944@gs-project-accounts.iam.gserviceaccount.com' }
  }
  if (address === 'data.google_secret_manager_secret.controller_github_token') {
    const secretId = 'orgmaster-prod-controller-github-read-token'
    return { project: 'jenfu-platform-prod', secret_id: secretId, name: `projects/jenfu-platform-prod/secrets/${secretId}` }
  }
  throw new Error(`UNEXPECTED_DATA_ADDRESS:${address}`)
}

function nativePlanFixture() {
  const infraProfile = infraProfileAt()
  const addresses = rotationAddresses(infraProfile)
  const plan = makePlan({ infraProfile })
  for (const row of plan.resource_changes.filter(value => value.mode === 'managed')) {
    row.change.before ??= { id: row.address }
    row.change.after ??= structuredClone(row.change.before)
  }
  const managedRows = plan.resource_changes.filter(row => row.mode === 'managed')
  const managedAddresses = addresses.filter(address => !address.startsWith('data.'))
  const dataAddresses = addresses.filter(address => address.startsWith('data.'))
  const stateResources = addresses.map(address => {
    const managed = !address.startsWith('data.')
    const planRow = managedRows.find(row => row.address === address)
    return {
      address,
      mode: managed ? 'managed' : 'data',
      type: typeForAddress(address),
      values: managed ? structuredClone(planRow.change.before) : nativeDataValues(address),
    }
  })
  const configurationResources = [...new Set(addresses.map(address => address.split('[')[0]))].sort().map(address => ({
    address,
    mode: address.startsWith('data.') ? 'data' : 'managed',
    type: typeForAddress(address),
    provider_config_key: 'google',
  }))
  plan.resource_changes = managedRows
  plan.prior_state = { values: { root_module: { resources: stateResources } } }
  plan.configuration = { root_module: { resources: configurationResources } }
  plan.planned_values = { root_module: { resources: managedRows.map(row => ({
    address: row.address, mode: row.mode, type: typeForAddress(row.address), values: structuredClone(row.change.after),
  })) } }
  plan.applyable = true
  rowFor(plan, MIGRATION_JOB_ADDRESS).change.after_unknown = {}
  return { plan, addresses, managedAddresses, dataAddresses }
}

function migrationToolBuildProofCore(profile, sourceArchiveBytes = sourceFixture.sourceArchiveBytes) {
  const releaseId = 'REL-TOOL-ROTATION-0001'
  const toolProfile = structuredClone(profile)
  toolProfile.artifact.uri = RUNNER_URI
  toolProfile.build.dockerfile = RUNNER_RECIPE
  toolProfile.build.dockerTarget = 'runtime'
  const imageTag = `${RUNNER_URI}:release-${sourceFixture.rotationSourceRevision}`
  const sourceArchiveSha256 = sha256(sourceArchiveBytes)
  const sourceArchiveObject = `source/archives/${sourceArchiveSha256}/source.tar.gz`
  const sourceObject = {
    uri: `gs://${BUCKET}/${sourceArchiveObject}`,
    sha256: sourceArchiveSha256,
    generation: '7',
    crc32c: 'fixture-crc32c',
  }
  const storage = { bucket: BUCKET, object: sourceArchiveObject, generation: sourceObject.generation }
  const request = {
    source: { storageSource: { ...storage } },
    steps: [{
      name: toolProfile.build.dockerBuilderImage,
      dir: 'source',
      args: [
        'build', '--pull=false', '--no-cache', '--file', toolProfile.build.dockerfile,
        '--target', toolProfile.build.dockerTarget,
        '--build-arg', `SOURCE_REVISION=${sourceFixture.rotationSourceRevision}`,
        '--build-arg', `SOURCE_TREE=${sourceFixture.sourceIdentitySha256}`,
        '--build-arg', 'SOURCE_CREATED_AT=1970-01-01T00:00:00Z',
        '--build-arg', `SOURCE_VERSION=${sourceFixture.rotationSourceRevision}`,
        '--build-arg', 'SOURCE_STATE=frozen', '--tag', imageTag, '.',
      ],
    }],
    images: [imageTag],
    timeout: '1800s',
    queueTtl: '300s',
    logsBucket: `gs://${BUCKET}/logs/cloud-build`,
    serviceAccount: `projects/${profile.target.projectId}/serviceAccounts/${profile.identities.builder}`,
    options: { logging: 'GCS_ONLY', logStreamingOption: 'STREAM_OFF', requestedVerifyOption: 'VERIFIED' },
  }
  const buildInputSha256 = sha256(canonicalize({
    ownerApplicationId: profile.application.id,
    sourceArchiveSha256: sourceObject.sha256,
    request,
  }))
  const buildId = '12345678-1234-1234-1234-123456789abc'
  const imageSha = NEXT_IMAGE.slice(RUNNER_URI.length + 1)
  const resourceUrl = `https://${NEXT_IMAGE}`
  const cloudBuild = {
    id: buildId,
    name: `projects/${profile.target.projectId}/locations/${profile.target.region}/builds/${buildId}`,
    projectId: profile.target.projectId,
    status: 'SUCCESS',
    serviceAccount: request.serviceAccount,
    createTime: '2026-10-18T00:00:00.000Z',
    startTime: '2026-10-18T00:00:02.000Z',
    finishTime: '2026-10-18T00:01:00.000Z',
    source: { storageSource: { ...storage } },
    sourceProvenance: { resolvedStorageSource: { ...storage } },
    steps: structuredClone(request.steps),
    images: [...request.images],
    tags: ['dev-012', profile.application.id, `owner-build-${buildInputSha256}`, releaseId.toLowerCase(), 'owner-submission-1'],
    results: { images: [{ name: imageTag, digest: imageSha }] },
    options: structuredClone(request.options),
  }
  const artifactRegistry = {
    uri: NEXT_IMAGE,
    name: `projects/${profile.target.projectId}/locations/${profile.target.region}/repositories/${profile.artifact.repository}/dockerImages/${profile.artifact.migrationRunnerImage}@${imageSha}`,
  }
  const scan = {
    resourceUrl,
    buildOccurrenceNames: ['projects/p/occurrences/build-1'],
    discoveryOccurrenceNames: ['projects/p/occurrences/discovery-1'],
    sbomOccurrenceNames: ['projects/p/occurrences/sbom-1'],
    vulnerabilityCount: 2,
    rawHighOrCriticalVulnerabilityCount: 0,
    blockingVulnerabilityCount: 0,
    notAffectedAssessments: [{ cve: 'CVE-TEST-0001', policy: { id: 'reviewed-policy' }, assessment: { status: 'NOT_AFFECTED' } }],
    sbomExport: { resourceUrl, discoveryOccurrenceId: 'projects/p/locations/asia-east1/occurrences/sbom-export-1' },
    observedAt: '2026-10-18T00:01:30.000Z',
    status: 'PASS',
  }
  return {
    schemaVersion: 'orgmaster.tool-image-build.v1',
    ownerApplicationId: profile.application.id,
    releaseId,
    sourceRevision: sourceFixture.rotationSourceRevision,
    sourceSha256: sourceFixture.sourceIdentitySha256,
    artifactDigest: NEXT_IMAGE,
    status: 'PASS',
    sourceObject,
    cloudBuild,
    buildInputSha256,
    artifactRegistry,
    scan,
    buildDisposition: 'BUILT',
    reused: false,
  }
}

function planInput(overrides = {}) {
  return {
    plan: makePlan(),
    infraProfile: infraProfileAt(),
    previousImage: PREVIOUS_IMAGE,
    nextImage: NEXT_IMAGE,
    ...overrides,
  }
}

function rowFor(plan, address) {
  const row = plan.resource_changes.find(value => value.address === address)
  assert.ok(row, `fixture is missing ${address}`)
  return row
}

function assertRotationCode(run, code) {
  assert.throws(run, error => error?.code === `TOOL_ROTATION_${code}`)
}

test('released service retaining an old Job requires exact before-state and a new same-source build', () => {
  const { root, rotationSourceRevision: before } = sourceFixture
  const head = runGit(root, ['rev-parse', 'HEAD'])
  try {
    runGit(root, ['checkout', '--quiet', '--detach', before])
    const input = 'scripts/lib/dev012-production-migration-runner.mjs'
    fs.appendFileSync(path.join(root, input), '\n// changed runner input\n')
    runGit(root, ['add', input])
    runGit(root, ['commit', '--quiet', '-m', 'service released with new runner inputs'])
    const next = runGit(root, ['rev-parse', 'HEAD'])
    const check = (state, build, target = next) => assertReleasedToolPredecessor(root, before, next, target, state, build)
    assert.equal(check(before, next).disposition, 'RETAINED_JOB_PREDECESSOR')
    for (const args of [[next, next], [before, before], [before, next, before]]) {
      assertRotationCode(() => check(...args), 'STATE_BASELINE_CHANGED')
    }
    fs.appendFileSync(path.join(root, input), '\n// exact new replacement build\n')
    runGit(root, ['add', input])
    runGit(root, ['commit', '--quiet', '-m', 'rotate from successor'])
    const successor = runGit(root, ['rev-parse', 'HEAD'])
    assert.equal(check(before, successor, successor).disposition, 'RETAINED_JOB_PREDECESSOR')
    for (const args of [[next, successor, successor], [before, next, successor], [before, before, successor]]) {
      assertRotationCode(() => check(...args), 'STATE_BASELINE_CHANGED')
    }
    const drift = commitProfileVariant(next, p => { p.migrations.entries.pop() }, 'unrelated profile drift')
    assertRotationCode(() => check(before, drift, drift), 'STATE_BASELINE_CHANGED')
    assertRotationCode(() => check(before, drift, successor), 'STATE_BASELINE_CHANGED')
    assertRotationCode(() => assertReleasedToolPredecessor(root, before, drift, drift, before, drift), 'STATE_BASELINE_CHANGED')
  } finally {
    runGit(root, ['checkout', '--quiet', '--detach', head])
  }
})

function commitProfileVariant(baseRevision, mutate, message) {
  const priorHead = runGit(sourceFixture.root, ['rev-parse', 'HEAD'])
  try {
    runGit(sourceFixture.root, ['checkout', '--quiet', '--detach', baseRevision])
    const profile = JSON.parse(readGitBytes(sourceFixture.root, baseRevision, PRODUCTION_PROFILE_PATH).toString('utf8'))
    mutate(profile)
    fs.writeFileSync(path.join(sourceFixture.root, ...PRODUCTION_PROFILE_PATH.split('/')), `${JSON.stringify(profile, null, 2)}\n`)
    runGit(sourceFixture.root, ['add', PRODUCTION_PROFILE_PATH])
    runGit(sourceFixture.root, ['commit', '--quiet', '-m', message])
    return runGit(sourceFixture.root, ['rev-parse', 'HEAD'])
  } finally {
    runGit(sourceFixture.root, ['checkout', '--quiet', '--detach', priorHead])
  }
}

test('093 tool transition validates the historical 091/092 profile before projecting the formal ledger', () => {
  const entries = JSON.parse(fs.readFileSync(PRODUCTION_PROFILE_PATH, 'utf8')).migrations.entries
  const before = commitProfileVariant(sourceFixture.rotationSourceRevision, profile => {
    profile.migrations.entries = [...entries.slice(0,88), LOCAL_SESSION_POLICY_ENTRY, {...entries[88],order:90}]
  }, 'historical tool profile')
  const after = commitProfileVariant(before, profile => { profile.migrations.entries = entries.slice(0,90) }, 'formal 092 then 093')
  assert.equal(assertToolInfrastructureTransition(sourceFixture.root,before,after).disposition,'DEV057_EMPLOYEE_DEADLINE_APPEND')
  const drift = commitProfileVariant(before, profile => { profile.migrations.entries[88].sourceSha256 = '0'.repeat(64) }, 'changed local history')
  assertRotationCode(() => assertToolInfrastructureTransition(sourceFixture.root,drift,after),'SOURCE_INPUT_DRIFT')
})

for (const count of [88,89,90,118,123,124,125]) test(`ERP tool transition checks ${count} entries against the exact post-127 predecessor`, () => {
  const entries = [...JSON.parse(fs.readFileSync(PRODUCTION_PROFILE_PATH, 'utf8')).migrations.entries.slice(0,118),...ERP_EXPENSE_ENTRIES]
  const before = commitProfileVariant(sourceFixture.rotationSourceRevision, profile => { profile.migrations.entries = entries.slice(0,count) }, 'reviewed ERP predecessor')
  const after = commitProfileVariant(before, profile => { profile.migrations.entries = entries }, 'append ERP authority and native catalog')
  if(count!==124) return assertRotationCode(() => assertToolInfrastructureTransition(sourceFixture.root,before,after),'SOURCE_INPUT_DRIFT')
  assert.equal(assertToolInfrastructureTransition(sourceFixture.root,before,after).disposition,'DEV057_ERP_EXPENSE_APPEND')
  const drift = commitProfileVariant(after, profile => { profile.migrations.entries[118].appliedSha256 = '0'.repeat(64) }, 'altered ERP authority')
  assertRotationCode(() => assertToolInfrastructureTransition(sourceFixture.root,before,drift),'SOURCE_INPUT_DRIFT')
})

for (const count of [86, 87]) test(`tool rotation admits the exact unified PDM ${count}-to-88 manifest append`, () => {
  const entries = JSON.parse(fs.readFileSync(PRODUCTION_PROFILE_PATH, 'utf8')).migrations.entries
  const before = commitProfileVariant(sourceFixture.rotationSourceRevision,
    profile => { profile.migrations.entries = entries.slice(0, count) }, 'manifest through 089')
  const after = commitProfileVariant(before,
    profile => { profile.migrations.entries.push(...entries.slice(count,88)) }, 'append reviewed unified PDM 090')
  assert.equal(assertToolInfrastructureTransition(sourceFixture.root, before, after).disposition, UNIFIED_PDM_MODE)
  const changed = commitProfileVariant(after,
    profile => { profile.migrations.entries[87].appliedSha256 = '0'.repeat(64) }, 'changed 090 hash')
  assertRotationCode(() => assertToolInfrastructureTransition(sourceFixture.root, before, changed), 'SOURCE_INPUT_DRIFT')
})

test('tool rotation recognizes the exact canonical-write append and rejects a changed SQL hash', () => {
  const entries = JSON.parse(fs.readFileSync(PRODUCTION_PROFILE_PATH, 'utf8')).migrations.entries
  const before = commitProfileVariant(sourceFixture.rotationSourceRevision,
    profile => { profile.migrations.entries = entries.slice(0, 74) }, 'manifest through 077')
  const after = commitProfileVariant(before,
    profile => { profile.migrations.entries.push(entries[74]) }, 'append reviewed 078')
  assert.equal(assertToolInfrastructureTransition(sourceFixture.root, before, after).disposition,
    'DEV070_ADMINISTRATION_CANONICAL_WRITE_APPEND')
  const changed = commitProfileVariant(after,
    profile => { profile.migrations.entries[74].appliedSha256 = '0'.repeat(64) }, 'changed 078 hash')
  assertRotationCode(() => assertToolInfrastructureTransition(sourceFixture.root, before, changed), 'SOURCE_INPUT_DRIFT')
})

test('tool rotation admits only the pinned 079 administrator append', () => {
  const entries = JSON.parse(fs.readFileSync(PRODUCTION_PROFILE_PATH, 'utf8')).migrations.entries
  const before = commitProfileVariant(sourceFixture.rotationSourceRevision,
    profile => { profile.migrations.entries = entries.slice(0,75) }, 'manifest through 078')
  const after = commitProfileVariant(before,
    profile => { profile.migrations.entries.push(entries[75]) }, 'append reviewed 079')
  assert.equal(assertToolInfrastructureTransition(sourceFixture.root,before,after).disposition,'DEV038_GREASE_TRAP_ADMINISTRATOR_APPEND')
  const changed = commitProfileVariant(after,
    profile => { profile.migrations.entries[75].appliedSha256 = '0'.repeat(64) }, 'changed 079 hash')
  assertRotationCode(() => assertToolInfrastructureTransition(sourceFixture.root,before,changed),'SOURCE_INPUT_DRIFT')
})

test('caller-only tool source transition preserves the exact migrations and every other infrastructure input', () => {
  const current = JSON.parse(fs.readFileSync(PRODUCTION_PROFILE_PATH, 'utf8'))
  const beforeProfile = dev057PreCallerRuntimeProfile(current)
  const before = commitProfileVariant(sourceFixture.rotationSourceRevision, p => { for (const k of Object.keys(p)) delete p[k]; Object.assign(p, beforeProfile) }, 'historical pre-caller profile')
  const after = commitProfileVariant(before, p => { for (const k of Object.keys(p)) delete p[k]; Object.assign(p, current) }, 'exact approved ProJED caller profile')
  assert.equal(assertToolInfrastructureTransition(sourceFixture.root, before, after).disposition, 'DEV057_PROJED_CALLER_PROFILE_APPEND')
  for (const mutate of [p => { p.environment.fixedValues.ORGMASTER_PROJED_CALLER_SUBJECT = 'unknown' },
    p => { delete p.environment.fixedValues.ORGMASTER_PROJED_CALLER_EMAIL },
    p => { p.runtime.maxInstances++ }, p => { p.migrations.entries[64].appliedSha256 = '0'.repeat(64) }]) {
    const invalid = commitProfileVariant(after, mutate, 'unapproved caller transition drift')
    assertRotationCode(() => assertToolInfrastructureTransition(sourceFixture.root, before, invalid), 'SOURCE_INPUT_DRIFT')
  }
  assert.equal(isDev057CallerProfileAppend(beforeProfile, current), true)
  const old = { EXISTING: 'unchanged' }, planned = planDev057CallerEnvironment(current, old)
  assert.deepEqual(old, { EXISTING: 'unchanged' }); assert.deepEqual(planned, { ...old, ...DEV057_PROJED_CALLER_PINS })
  for (const partial of [{ ...old, ORGMASTER_PROJED_CALLER_EMAIL: DEV057_PROJED_CALLER_PINS.ORGMASTER_PROJED_CALLER_EMAIL },
    { ...old, ...DEV057_PROJED_CALLER_PINS, ORGMASTER_PROJED_CALLER_SUBJECT: 'wrong' }]) assert.throws(() => planDev057CallerEnvironment(current, partial), /DEV057_CALLER_PROFILE_INVALID/)
})

function commitNonRecipeVariant(baseRevision, mutate, message) {
  const priorHead = runGit(sourceFixture.root, ['rev-parse', 'HEAD'])
  try {
    runGit(sourceFixture.root, ['checkout', '--quiet', '--detach', baseRevision])
    const file = path.join(sourceFixture.root, ...'infra/google-cloud/dev-040-production-release/migration.tf'.split('/'))
    mutate(file)
    runGit(sourceFixture.root, ['add', 'infra/google-cloud/dev-040-production-release/migration.tf'])
    runGit(sourceFixture.root, ['commit', '--quiet', '-m', message])
    return runGit(sourceFixture.root, ['rev-parse', 'HEAD'])
  } finally {
    runGit(sourceFixture.root, ['checkout', '--quiet', '--detach', priorHead])
  }
}

function commitCandidateSmokeVariant(baseRevision, mutate, message) {
  const priorHead = runGit(sourceFixture.root, ['rev-parse', 'HEAD'])
  try {
    runGit(sourceFixture.root, ['checkout', '--quiet', '--detach', baseRevision])
    const file = path.join(sourceFixture.root, ...CANDIDATE_SMOKE_RECIPE.split('/'))
    mutate(file)
    runGit(sourceFixture.root, ['add', CANDIDATE_SMOKE_RECIPE])
    runGit(sourceFixture.root, ['commit', '--quiet', '-m', message])
    return runGit(sourceFixture.root, ['rev-parse', 'HEAD'])
  } finally {
    runGit(sourceFixture.root, ['checkout', '--quiet', '--detach', priorHead])
  }
}

function closedWorkflowAppendFixture() {
  const closedWorkflow = {
    path: '.github/workflows/deploy-orgmaster-independent-production.yml',
    inputs: ['releaseCapsuleRef', 'executionMode'],
    defaultExecutionMode: 'full_release',
    executionModes: productionProfile().workflow.executionModes,
    concurrency: 'production-release-orgmaster-prod',
    jobs: ['prepare', 'build', 'migrate', 'candidate', 'entrypoint', 'verify', 'decision', 'activate', 'canonical', 'finalize'],
    failureJobs: ['readback', 'abort-or-rollback', 'publish-terminal'],
  }
  const legacyWorkflow = {
    path: '.github/workflows/deploy-orgmaster-independent-production.yml',
    onlyInput: 'releaseCapsuleRef',
    concurrency: 'production-release-orgmaster-prod',
    jobs: ['prepare', 'build', 'migrate', 'candidate', 'entrypoint', 'verify', 'decision', 'activate', 'canonical', 'finalize'],
    failureJobs: ['readback', 'abort-or-rollback', 'publish-terminal'],
  }
  const legacy42 = commitProfileVariant(sourceFixture.appendSourceRevision, profile => {
    profile.migrations.entries.push(...DEV070_MIGRATION_ENTRIES.slice(0, 3))
    profile.workflow = structuredClone(legacyWorkflow)
  }, 'exact legacy single-capsule 42-entry profile')
  const closed43 = commitProfileVariant(legacy42, profile => {
    profile.migrations.entries.push(DEV070_MIGRATION_ENTRIES.find(entry=>entry.version==='dev070-orgmaster-047'))
    profile.workflow = structuredClone(closedWorkflow)
  }, 'exact reviewed closed-mode 43-entry profile')
  return { legacy42, closed43, legacyWorkflow, closedWorkflow }
}

test('admits only the reviewed legacy single-input to closed recovery workflow metadata alongside an approved append', () => {
  const { legacy42, closed43 } = closedWorkflowAppendFixture()
  const beforeFingerprint = toolInfrastructureFingerprint(sourceFixture.root, legacy42)
  const afterFingerprint = toolInfrastructureFingerprint(sourceFixture.root, closed43)
  assert.notEqual(beforeFingerprint, afterFingerprint)
  assert.deepEqual(assertToolInfrastructureTransition(sourceFixture.root, legacy42, closed43), {
    disposition: DEV070_RELEASE_MODE, beforeFingerprint, afterFingerprint,
  })
})

test('rejects unknown workflow keys, inputs, modes and every fixed workflow value during the legacy transition', () => {
  const { legacy42, closed43, legacyWorkflow, closedWorkflow } = closedWorkflowAppendFixture()
  const mutations = [
    ['extra input', workflow => { workflow.inputs.push('stage') }],
    ['missing execution-mode input', workflow => { workflow.inputs.splice(1, 1) }],
    ['reordered inputs', workflow => { workflow.inputs.reverse() }],
    ['extra mode', workflow => { workflow.executionModes.build_only = ['prepare', 'build'] }],
    ['expanded migration mode', workflow => { workflow.executionModes.migration_only.push('candidate') }],
    ['reordered full mode', workflow => { workflow.executionModes.full_release.reverse() }],
    ['different default', workflow => { workflow.defaultExecutionMode = 'migration_only' }],
    ['missing default', workflow => { delete workflow.defaultExecutionMode }],
    ['changed jobs', workflow => { workflow.jobs.reverse() }],
    ['changed failure jobs', workflow => { workflow.failureJobs.pop() }],
    ['changed concurrency', workflow => { workflow.concurrency += '-other' }],
    ['changed path', workflow => { workflow.path = '.github/workflows/other.yml' }],
    ['unknown key', workflow => { workflow.extra = false }],
    ['retained legacy key', workflow => { workflow.onlyInput = 'releaseCapsuleRef' }],
  ]
  for (const [label, mutate] of mutations) {
    const invalid = commitProfileVariant(closed43, profile => mutate(profile.workflow), label)
    assertRotationCode(() => assertToolInfrastructureTransition(sourceFixture.root, legacy42, invalid), 'SOURCE_INPUT_DRIFT')
  }
  const unknownLegacy = commitProfileVariant(legacy42,
    profile => { profile.workflow.extra = false }, 'unknown legacy workflow key')
  assertRotationCode(() => assertToolInfrastructureTransition(sourceFixture.root, unknownLegacy, closed43), 'SOURCE_INPUT_DRIFT')

  const closed42 = commitProfileVariant(legacy42,
    profile => { profile.workflow = structuredClone(closedWorkflow) }, 'closed workflow without migration append')
  assertRotationCode(() => assertToolInfrastructureTransition(sourceFixture.root, legacy42, closed42), 'SOURCE_INPUT_DRIFT')
  const legacy43 = commitProfileVariant(closed43,
    profile => { profile.workflow = structuredClone(legacyWorkflow) }, 'reverse metadata transition with valid append')
  assertRotationCode(() => assertToolInfrastructureTransition(sourceFixture.root, closed42, legacy43), 'SOURCE_INPUT_DRIFT')

  // Even a value changed identically on both sides is outside the exact tuple.
  const changedLegacyPath = commitProfileVariant(legacy42,
    profile => { profile.workflow.path = '.github/workflows/other.yml' }, 'other legacy workflow path')
  const changedClosedPath = commitProfileVariant(closed43,
    profile => { profile.workflow.path = '.github/workflows/other.yml' }, 'other closed workflow path')
  assertRotationCode(() => assertToolInfrastructureTransition(sourceFixture.root, changedLegacyPath, changedClosedPath), 'SOURCE_INPUT_DRIFT')
})

test('admits the exact 85-to-86 employee migration, recovery-input append and callback-smoke correction together', () => {
  const profile = productionProfile()
  const closedWorkflow = structuredClone(profile.workflow)
  closedWorkflow.inputs = ['releaseCapsuleRef', 'executionMode']
  const before = commitProfileVariant(sourceFixture.correctedSmokeSourceRevision, candidate => {
    candidate.migrations.entries = profile.migrations.entries.slice(0, 85)
    candidate.workflow = structuredClone(closedWorkflow)
  }, 'exact reviewed 85-entry closed workflow source')
  const profileSuccessor = commitProfileVariant(before, candidate => {
    candidate.migrations.entries = profile.migrations.entries.slice(0, 86)
    candidate.workflow = structuredClone(profile.workflow)
  }, 'append exact central employee migration and failed-run recovery selector')
  const after = commitCandidateSmokeVariant(profileSuccessor, file => {
    const original = fs.readFileSync(file, 'utf8')
    const corrected = original.replace(/(- refresh_id_token:[\s\S]*?timeout:) 20/u, '$1 90')
    assert.notEqual(corrected, original)
    fs.writeFileSync(file, corrected)
  }, 'extend exact principal smoke callback deadline')

  const beforeFingerprint = toolInfrastructureFingerprint(sourceFixture.root, before)
  const afterFingerprint = toolInfrastructureFingerprint(sourceFixture.root, after)
  assert.notEqual(beforeFingerprint, afterFingerprint)
  assertRotationCode(() => assertToolInfrastructureTransition(sourceFixture.root, before, after), 'SOURCE_INPUT_DRIFT')
  assert.equal(assertToolInfrastructureTransition(sourceFixture.root, before, after,
    { allowReviewedPrincipalSmokeTransition: true }).disposition, CENTRAL_EMPLOYEE_MODE)
  assert.deepEqual(assertToolReceiptSourceSuccessor(sourceFixture.root, before, after), {
    disposition: 'DEV057_PRINCIPAL_SMOKE_AND_CENTRAL_EMPLOYEE_SUCCESSOR', beforeFingerprint, afterFingerprint,
  })

  const extraInput = commitProfileVariant(after, candidate => { candidate.workflow.inputs.push('stage') }, 'extra recovery workflow input')
  const changedMigration = commitProfileVariant(after,
    candidate => { candidate.migrations.entries[85].sourceSha256 = 'f'.repeat(64) }, 'changed central employee migration hash')
  const profileDrift = commitProfileVariant(after, candidate => { candidate.runtime.timeoutSeconds += 1 }, 'runtime drift with approved successor')
  const unknownSmoke = commitCandidateSmokeVariant(profileSuccessor,
    file => fs.appendFileSync(file, '\n# unreviewed smoke transition\n'), 'unreviewed smoke transition')
  for (const successor of [extraInput, changedMigration, profileDrift, unknownSmoke]) {
    assertRotationCode(() => assertToolReceiptSourceSuccessor(sourceFixture.root, before, successor), 'SOURCE_INPUT_DRIFT')
  }

  const wrongMigrationCount = commitProfileVariant(sourceFixture.correctedSmokeSourceRevision, candidate => {
    candidate.migrations.entries = profile.migrations.entries.slice(0, 79)
    candidate.workflow = structuredClone(closedWorkflow)
  }, 'unrelated migration profile for smoke transition')
  const wrongMigrationSmoke = commitCandidateSmokeVariant(wrongMigrationCount, file => {
    const original = fs.readFileSync(file, 'utf8')
    fs.writeFileSync(file, original.replace(/(- refresh_id_token:[\s\S]*?timeout:) 20/u, '$1 90'))
  }, 'smoke transition with unrelated migration count')
  assertRotationCode(() => assertToolInfrastructureTransition(sourceFixture.root, wrongMigrationCount, wrongMigrationSmoke,
    { allowReviewedPrincipalSmokeTransition: true }), 'SOURCE_INPUT_DRIFT')
})

test('admits the exact recovery-input and callback-smoke successor when migration 088 is already in the baseline', () => {
  const profile = productionProfile()
  const legacyClosedWorkflow = structuredClone(profile.workflow)
  legacyClosedWorkflow.inputs = ['releaseCapsuleRef', 'executionMode']
  const before = commitProfileVariant(sourceFixture.correctedSmokeSourceRevision, candidate => {
    candidate.migrations.entries = profile.migrations.entries.slice(0, 86)
    candidate.workflow = structuredClone(legacyClosedWorkflow)
  }, 'deployed 088 with closed release workflow')
  const recoveryWorkflow = commitProfileVariant(before, candidate => {
    candidate.workflow = structuredClone(profile.workflow)
  }, 'append exact failed-run recovery selector after 088')
  const after = commitCandidateSmokeVariant(recoveryWorkflow, file => {
    const original = fs.readFileSync(file, 'utf8')
    const corrected = original.replace(/(- refresh_id_token:[\s\S]*?timeout:) 20/u, '$1 90')
    assert.notEqual(corrected, original)
    fs.writeFileSync(file, corrected)
  }, 'extend exact principal smoke callback deadline after 088')

  const beforeFingerprint = toolInfrastructureFingerprint(sourceFixture.root, before)
  const afterFingerprint = toolInfrastructureFingerprint(sourceFixture.root, after)
  assert.notEqual(beforeFingerprint, afterFingerprint)
  assertRotationCode(() => assertToolInfrastructureTransition(sourceFixture.root, before, after), 'SOURCE_INPUT_DRIFT')
  assert.equal(assertToolInfrastructureTransition(sourceFixture.root, before, after,
    { allowReviewedPrincipalSmokeTransition: true }).disposition,
  'DEV057_CENTRAL_EMPLOYEE_RECOVERY_WORKFLOW_APPEND')
  assert.deepEqual(assertToolReceiptSourceSuccessor(sourceFixture.root, before, after), {
    disposition: 'DEV057_PRINCIPAL_SMOKE_AND_RECOVERY_WORKFLOW_SUCCESSOR', beforeFingerprint, afterFingerprint,
  })

  const extraInput = commitProfileVariant(recoveryWorkflow, candidate => { candidate.workflow.inputs.push('stage') },
    'add an unapproved recovery workflow input')
  const extraInputSmoke = commitCandidateSmokeVariant(extraInput, file => {
    const original = fs.readFileSync(file, 'utf8')
    fs.writeFileSync(file, original.replace(/(- refresh_id_token:[\s\S]*?timeout:) 20/u, '$1 90'))
  }, 'combine unknown workflow input with approved smoke callback')
  assertRotationCode(() => assertToolInfrastructureTransition(sourceFixture.root, before, extraInputSmoke,
    { allowReviewedPrincipalSmokeTransition: true }), 'SOURCE_INPUT_DRIFT')
  assertRotationCode(() => assertToolReceiptSourceSuccessor(sourceFixture.root, before, extraInputSmoke), 'SOURCE_INPUT_DRIFT')

  const smokeOnly = commitCandidateSmokeVariant(before, file => {
    const original = fs.readFileSync(file, 'utf8')
    fs.writeFileSync(file, original.replace(/(- refresh_id_token:[\s\S]*?timeout:) 20/u, '$1 90'))
  }, 'smoke callback change without recovery selector')
  assertRotationCode(() => assertToolInfrastructureTransition(sourceFixture.root, before, smokeOnly,
    { allowReviewedPrincipalSmokeTransition: true }), 'SOURCE_INPUT_DRIFT')
})

test('keeps other profile, approved migration and non-recipe infrastructure comparisons strict with closed metadata', () => {
  const { legacy42, closed43 } = closedWorkflowAppendFixture()
  for (const [label, mutate] of [
    ['runtime drift', profile => { profile.runtime.timeoutSeconds += 1 }],
    ['identity drift', profile => { profile.identities.runtimeDbLogin += '-other' }],
    ['unknown profile key', profile => { profile.extra = false }],
    ['migration prefix drift', profile => { profile.migrations.entries[0].sourceSha256 = 'f'.repeat(64) }],
    ['migration append drift', profile => { profile.migrations.entries.at(-1).appliedSha256 = 'f'.repeat(64) }],
    ['unknown migration', profile => { profile.migrations.entries.push({ order: 44, version: 'unknown-044' }) }],
  ]) {
    const invalid = commitProfileVariant(closed43, mutate, label)
    assertRotationCode(() => assertToolInfrastructureTransition(sourceFixture.root, legacy42, invalid), 'SOURCE_INPUT_DRIFT')
  }
  const nonRecipeDrift = commitNonRecipeVariant(closed43,
    file => fs.appendFileSync(file, '\n# closed-mode non-recipe infrastructure drift\n'), 'non-recipe drift with closed metadata')
  assertRotationCode(() => assertToolInfrastructureTransition(sourceFixture.root, legacy42, nonRecipeDrift), 'SOURCE_INPUT_DRIFT')
})

test('allows only exact known DEV-058/059/070 metadata appends for a separate image-only preparation', () => {
  const dev058Transition = assertToolInfrastructureTransition(sourceFixture.root,
    sourceFixture.baselineSourceRevision, sourceFixture.dev058SourceRevision)
  assert.equal(dev058Transition.disposition, 'DEV058_ROLE_POLICY_APPEND')
  const appendTransition = assertToolInfrastructureTransition(sourceFixture.root,
    sourceFixture.baselineSourceRevision, sourceFixture.appendSourceRevision)
  assert.equal(appendTransition.disposition, 'DEV059_FMS_AUTHORITY_APPEND')
  assert.equal(assertToolInfrastructureTransition(sourceFixture.root,
    sourceFixture.dev058SourceRevision, sourceFixture.appendSourceRevision).disposition,
  'DEV059_FMS_AUTHORITY_APPEND')
  assert.equal(assertToolInfrastructureTransition(sourceFixture.root,
    sourceFixture.partialAppendSourceRevision, sourceFixture.dev058SourceRevision).disposition, 'DEV058_ROLE_POLICY_APPEND')
  assert.equal(assertToolInfrastructureTransition(sourceFixture.root,
    sourceFixture.partialAppendSourceRevision, sourceFixture.appendSourceRevision).disposition, 'DEV059_FMS_AUTHORITY_APPEND')
  assert.equal(assertToolInfrastructureTransition(sourceFixture.root,
    sourceFixture.baselineSourceRevision, sourceFixture.partialAppendSourceRevision).disposition, 'DEV058_ROLE_POLICY_APPEND')
  assert.equal(assertToolInfrastructureTransition(sourceFixture.root,
    sourceFixture.rotationSourceRevision, sourceFixture.ordinarySourceRevision).disposition, 'UNCHANGED')
  assert.equal(assertToolInfrastructureTransition(sourceFixture.root,
    sourceFixture.baselineSourceRevision, sourceFixture.rotationSourceRevision).disposition,
  'DEV059_FMS_AUTHORITY_APPEND')
  const administration=commitProfileVariant(sourceFixture.appendSourceRevision,profile=>{profile.migrations.entries.push(...DEV070_MIGRATION_ENTRIES)},'append exact DEV070 metadata without running DDL')
  assert.equal(assertToolInfrastructureTransition(sourceFixture.root,sourceFixture.appendSourceRevision,administration).disposition,DEV070_RELEASE_MODE)
  const unknown=commitProfileVariant(administration,profile=>{profile.migrations.entries[40].path='db/migrations/043_unapproved.sql'},'unknown migration metadata')
  const changedHash=commitProfileVariant(administration,profile=>{profile.migrations.entries[41].appliedSha256='0'.repeat(64)},'unreviewed DEV070 checksum')
  for(const revision of[unknown,changedHash])assert.throws(()=>assertToolInfrastructureTransition(sourceFixture.root,sourceFixture.appendSourceRevision,revision),/SOURCE_INPUT_DRIFT/)

  const prefixDrift = commitProfileVariant(sourceFixture.appendSourceRevision,
    profile => { profile.migrations.entries[0].sourceSha256 = 'f'.repeat(64) }, 'drift DEV-058 migration prefix')
  const suffixDrift = commitProfileVariant(sourceFixture.appendSourceRevision,
    profile => { profile.migrations.entries.at(-1).path = 'db/migrations/037_unapproved.sql' }, 'drift DEV-058 migration suffix')
  const runtimeDrift = commitProfileVariant(sourceFixture.appendSourceRevision,
    profile => { profile.runtime.timeoutSeconds += 1 }, 'drift runtime profile')
  const identityDrift = commitProfileVariant(sourceFixture.appendSourceRevision,
    profile => { profile.identities.runtimeDbLogin = 'orgmaster-prod-runtime-drift@jenfu-platform-prod.iam' }, 'drift IAM identity')
  const nonRecipeDrift = commitNonRecipeVariant(sourceFixture.appendSourceRevision,
    file => fs.appendFileSync(file, '\n# non-recipe infrastructure drift fixture\n'), 'drift non-recipe infrastructure')

  for (const revision of [prefixDrift, suffixDrift, runtimeDrift, identityDrift, nonRecipeDrift]) {
    assertRotationCode(() => assertToolInfrastructureTransition(sourceFixture.root,
      sourceFixture.baselineSourceRevision, revision), 'SOURCE_INPUT_DRIFT')
  }
})

test('native FMS publication accepts only its exact forward migrations and runtime flag', () => {
  const through057 = DEV070_MIGRATION_ENTRIES.findIndex(entry => entry.version === 'dev057-orgmaster-057') + 1
  assert.ok(through057 > 0)
  const baseline = commitProfileVariant(sourceFixture.appendSourceRevision, profile => {
    profile.migrations.entries.push(...DEV070_MIGRATION_ENTRIES.slice(0, through057))
  }, 'exact owner baseline through 057')
  const flag = 'ORGMASTER_FMS_SESSION_REVOCATION_ENABLED'
  const append = (profile, enabled = 'true') => {
    profile.migrations.entries.push(...DEV070_MIGRATION_ENTRIES.slice(through057))
    profile.environment.requiredPlainEnvironmentNames.push(flag)
    profile.environment.fixedValues[flag] = enabled
  }
  const intended = commitProfileVariant(baseline, append, 'exact FMS publications and delivery flag')
  assert.equal(assertToolInfrastructureTransition(sourceFixture.root, baseline, intended).disposition, DEV070_RELEASE_MODE)
  const disabled = commitProfileVariant(baseline, profile => append(profile, 'false'), 'unapproved flag value')
  const extra = commitProfileVariant(baseline, profile => {
    append(profile)
    profile.environment.requiredPlainEnvironmentNames.push('UNRELATED_SETTING')
    profile.environment.fixedValues.UNRELATED_SETTING = 'true'
  }, 'unrelated environment drift')
  for (const revision of [disabled, extra]) assertRotationCode(
    () => assertToolInfrastructureTransition(sourceFixture.root, baseline, revision), 'SOURCE_INPUT_DRIFT')
})

test('reuses the immutable tool receipt for the exact managed-login smoke transition only', async () => {
  const beforeFingerprint = toolInfrastructureFingerprint(sourceFixture.root, sourceFixture.correctedSmokeSourceRevision)
  const afterFingerprint = toolInfrastructureFingerprint(sourceFixture.root, sourceFixture.managedSmokeSourceRevision)
  assert.notEqual(beforeFingerprint, afterFingerprint)
  assertRotationCode(() => assertToolInfrastructureTransition(sourceFixture.root,
    sourceFixture.correctedSmokeSourceRevision, sourceFixture.managedSmokeSourceRevision), 'SOURCE_INPUT_DRIFT')
  assert.deepEqual(assertToolReceiptSourceSuccessor(sourceFixture.root,
    sourceFixture.correctedSmokeSourceRevision, sourceFixture.managedSmokeSourceRevision), {
    disposition: 'DEV057_PRINCIPAL_SMOKE_SUCCESSOR', beforeFingerprint, afterFingerprint,
  })

  const fixture = makeReceiptHarness({
    baselineToolSourceRevision: sourceFixture.correctedSmokeSourceRevision,
    baselineReleaseSourceRevision: sourceFixture.correctedSmokeSourceRevision,
    receiptSourceRevision: sourceFixture.correctedSmokeSourceRevision,
    intentSourceRevision: sourceFixture.managedSmokeSourceRevision,
  })
  const accepted = await validateRotationFixture(fixture)
  assert.equal(accepted.sourceRevision, sourceFixture.correctedSmokeSourceRevision)

  const unknownSmoke = commitNonRecipeVariant(sourceFixture.managedSmokeSourceRevision,
    file => fs.appendFileSync(file, '\n# unrelated infrastructure drift\n'), 'drift after managed smoke transition')
  const profileDrift = commitProfileVariant(sourceFixture.managedSmokeSourceRevision,
    profile => { profile.runtime.timeoutSeconds += 1 }, 'profile drift after managed smoke transition')
  const unknownCandidate = commitCandidateSmokeVariant(sourceFixture.correctedSmokeSourceRevision,
    file => fs.appendFileSync(file, '\n# unknown candidate smoke source\n'), 'unknown candidate smoke transition')
  for (const [before, after] of [
    [sourceFixture.correctedSmokeSourceRevision, unknownSmoke],
    [sourceFixture.correctedSmokeSourceRevision, profileDrift],
    [sourceFixture.correctedSmokeSourceRevision, unknownCandidate],
    [sourceFixture.correctedSmokeSourceRevision, sourceFixture.copyInputDriftSourceRevision],
    [sourceFixture.correctedSmokeSourceRevision, sourceFixture.toolInputDriftSourceRevision],
  ]) assertRotationCode(() => assertToolReceiptSourceSuccessor(sourceFixture.root, before, after), 'SOURCE_INPUT_DRIFT')
})

test('bridges the complete native rotation proof to the DEV-058 and DEV-070 direct-basis gates', async () => {
  const fixture = makeReceiptHarness()
  const toolRotation = await validateRotationFixture(fixture)
  assert.doesNotThrow(() => assertToolRotationReleaseCompatibility({
    toolRotation,
    toolRotationPredecessor: null,
    controlledTransition: { releaseMode: 'DEV058_ROLE_POLICY_APPEND' },
    repair: false,
    runtimeChanged: false,
  }))
  assert.doesNotThrow(()=>assertToolRotationReleaseCompatibility({toolRotation,toolRotationPredecessor:null,
    controlledTransition:{releaseMode:DEV070_RELEASE_MODE},repair:false,runtimeChanged:false}))
})

function consumedReuseBasisFixture(){
 const objects=new Map(),put=(name,value)=>{const bytes=Buffer.from(canonicalize(value)),uri=`gs://${BUCKET}/receipts/releases/BASIS-FIXTURE/${name}.json`,ref={uri,sha256:sha256(bytes)};objects.set(uri,{ref,bytes,value});return ref}
 const anchorSource=sourceFixture.rotationSourceRevision,releasedSource=sourceFixture.ordinarySourceRevision
 const beforeState={stateMeta:{serial:137,lineage:'owned-fixture',check_results:[]},stateJson:{values:{outputs:{app_release_infra_manifest:{value:{source_revision:anchorSource}}}}},manifest:{source_revision:anchorSource}}
 const afterStateRef=put('anchor-after-state',beforeState),outputManifestRef=put('anchor-output',beforeState.manifest)
 const anchor={sourceRevision:anchorSource,stateJsonSha256:afterStateRef.sha256,outputManifestSha256:outputManifestRef.sha256,smokeRotation:{afterStateRef,outputManifestRef}}
 const anchorRef=put('anchor-infra',anchor),sourceLockRef=put('reuse-lock',{sourceRevision:releasedSource})
 const priorRef=put('released-predecessor',{sourceRevision:sourceFixture.appendSourceRevision})
 const infra={mutationProfile:'APP_INFRA_REUSE',sourceRevision:releasedSource,sourceLockRef,reusedInfraReceiptRef:anchorRef,reusedSourceRevision:anchorSource,baselineIntentRef:priorRef}
 const infraRef=put('reuse-infra',infra),baselineIntent={sourceRevision:releasedSource,infraReceiptRef:infraRef,baselineIntentRef:priorRef}
 let verifications=0
 const input={root:sourceFixture.root,profile:productionProfile(),baselineIntent,infraRef,infra,currentSourceRevision:releasedSource,beforeState,
  transport:{readJson:async ref=>{const row=objects.get(ref.uri);assert.ok(row);return row}},
  readHistoricalBaseline:async({baselineIntentRef})=>{assert.deepEqual(baselineIntentRef,priorRef);return {intent:{sourceRevision:sourceFixture.appendSourceRevision}}},
  // This fixture isolates reference/ancestry/state joining. The unchanged full
  // immutable smoke verifier is exercised by the routine integration fixture.
  validateReuseEvidence:async value=>{verifications++;assert.equal(value.intent,baselineIntent);assert.equal(value.values.infra,infra)}}
 return {input,objects,beforeState,anchorRef,infraRef,verifications:()=>verifications}
}

test('consumed reuse resolves only its own immutable ancestor and sealed before-state for prepare and replay',async()=>{
 const h=consumedReuseBasisFixture(),result=await assertToolInfrastructureBasis(h.input)
 assert.deepEqual(result.anchorRef,h.anchorRef);assert.equal(result.stateSourceRevision,sourceFixture.rotationSourceRevision)
 assert.deepEqual(await assertToolInfrastructureBasis({...h.input,beforeState:structuredClone(h.beforeState)}),result)
 assert.equal(h.verifications(),2)
 assert.equal(await assertToolInfrastructureBasis({...h.input,infra:{mutationProfile:'APP_INFRA_IMAGE_ROTATION'}}),null)
})
test('consumed reuse rejects unproven ancestry, redirected refs, missing proof and sealed state drift',async()=>{
 for(const change of [h=>h.input.currentSourceRevision=sourceFixture.baselineSourceRevision,h=>h.input.infraRef={...h.infraRef,sha256:'0'.repeat(64)},h=>h.input.beforeState=structuredClone(h.beforeState),h=>h.input.readHistoricalBaseline=null,h=>h.input.validateReuseEvidence=async()=>{throw new Error('SEALED_NATIVE_PROOF_REJECTED')}]){
  const h=consumedReuseBasisFixture();change(h)
  if(h.input.beforeState!==h.beforeState)h.input.beforeState.stateMeta.serial++
  await assert.rejects(()=>assertToolInfrastructureBasis(h.input),/REUSE_BASIS_INVALID|RECOVERY_AFTER_STATE_CHANGED|SEALED_NATIVE_PROOF_REJECTED/)
 }
 const h=consumedReuseBasisFixture(),stored=h.objects.get(h.anchorRef.uri);stored.bytes=Buffer.from('changed immutable bytes')
 await assert.rejects(()=>assertToolInfrastructureBasis(h.input),/REUSE_BASIS_INVALID/)
})

test('accepts the frozen complete profile-address plan with one migration image update', () => {
  const plan = makePlan()
  const addresses = rotationAddresses(infraProfileAt())
  assert.deepEqual(plan.resource_changes.map(row => row.address).sort(), addresses)
  const proof = assertToolRotationPlan(planInput({ plan }))
  assert.equal(proof.addressActions.length, addresses.length)
  assert.deepEqual(proof.updates.map(row => row.address), [MIGRATION_JOB_ADDRESS])
  assert.equal(rowFor(plan, MIGRATION_JOB_ADDRESS).change.actions[0], 'update')
  assert.ok(plan.resource_changes.filter(row => row.mode === 'data').every(row => ['read', 'no-op'].includes(row.change.actions[0])))
  assert.ok(plan.resource_changes.filter(row => row.mode !== 'data' && row.address !== MIGRATION_JOB_ADDRESS)
    .every(row => row.change.actions[0] === 'no-op'))
})

test('allows only the reviewed candidate-smoke refresh timeout update with source-transition authority', () => {
  const address = 'google_workflows_workflow.candidate_smoke[0]'
  const makeReviewedPlan = () => {
    const plan = makePlan()
    const beforeSource = 'main:\n  steps:\n    - refresh_id_token:\n        call: http.post\n        args:\n          timeout: 20\n'
    const afterSource = beforeSource.replace('timeout: 20', 'timeout: 90')
    const row = rowFor(plan, address)
    row.change.actions = ['update']
    row.change.before = { project: 'jenfu-platform-prod', region: 'asia-east1',
      name: 'orgmaster-prod-candidate-smoke', source_contents: beforeSource }
    row.change.after = { ...row.change.before, source_contents: afterSource }
    return plan
  }

  const plan = makeReviewedPlan()
  const proof = assertToolRotationPlan({ ...planInput({ plan }), allowReviewedPrincipalSmokeWorkflowUpdate: true })
  assert.deepEqual(proof.updates.map(row => row.address), [MIGRATION_JOB_ADDRESS, address])
  assert.deepEqual(rowFor(plan, address).change.actions, ['update'])

  assertRotationCode(() => assertToolRotationPlan(planInput({ plan: makeReviewedPlan() })), 'ACTION_DENIED')

  const changedIdentity = makeReviewedPlan()
  rowFor(changedIdentity, address).change.after.project = 'other-project'
  assertRotationCode(() => assertToolRotationPlan({ ...planInput({ plan: changedIdentity }),
    allowReviewedPrincipalSmokeWorkflowUpdate: true }), 'ACTION_DENIED')

  const changedRecipe = makeReviewedPlan()
  rowFor(changedRecipe, address).change.after.source_contents = rowFor(changedRecipe, address).change.after.source_contents
    .replace('timeout: 90', 'timeout: 91')
  assertRotationCode(() => assertToolRotationPlan({ ...planInput({ plan: changedRecipe }),
    allowReviewedPrincipalSmokeWorkflowUpdate: true }), 'ACTION_DENIED')

  const secondWorkflowChange = makeReviewedPlan()
  rowFor(secondWorkflowChange, address).change.after.labels = { additional: 'change' }
  assertRotationCode(() => assertToolRotationPlan({ ...planInput({ plan: secondWorkflowChange }),
    allowReviewedPrincipalSmokeWorkflowUpdate: true }), 'ACTION_DENIED')
})

test('rejects an omitted, duplicated, or substituted address from the complete configured set', () => {
  const omitted = makePlan()
  omitted.resource_changes.pop()
  assertRotationCode(() => assertToolRotationPlan(planInput({ plan: omitted })), 'ADDRESS_SET_INVALID')

  const missingDataRead = makePlan()
  const dataReadIndex = missingDataRead.resource_changes.findIndex(row => row.mode === 'data' && row.change.actions[0] === 'read')
  assert.notEqual(dataReadIndex, -1)
  missingDataRead.resource_changes.splice(dataReadIndex, 1)
  assertRotationCode(() => assertToolRotationPlan(planInput({ plan: missingDataRead })), 'ADDRESS_SET_INVALID')

  const duplicated = makePlan()
  duplicated.resource_changes.push(structuredClone(duplicated.resource_changes[0]))
  assertRotationCode(() => assertToolRotationPlan(planInput({ plan: duplicated })), 'ADDRESS_SET_INVALID')

  const substituted = makePlan()
  substituted.resource_changes[0].address = 'google_project_iam_member.unconfigured'
  assertRotationCode(() => assertToolRotationPlan(planInput({ plan: substituted })), 'ADDRESS_SET_INVALID')
})

test('normalizes native absent data changes only from the exact full prior state', () => {
  const { plan, addresses, managedAddresses, dataAddresses } = nativePlanFixture()
  assert.deepEqual(plan.resource_changes.map(row => row.address).sort(), managedAddresses)
  assert.deepEqual(plan.prior_state.values.root_module.resources.map(row => row.address).sort(), addresses)
  const expectedConfigurationAddresses = [...new Set(addresses.map(address => address.split('[')[0]))].sort()
  assert.deepEqual(plan.configuration.root_module.resources.map(row => row.address), expectedConfigurationAddresses)
  assert.ok(plan.configuration.root_module.resources.every(row => row.provider_config_key === 'google'
    && row.type === typeForAddress(row.address)
    && row.mode === (row.address.startsWith('data.') ? 'data' : 'managed')))
  assert.deepEqual(plan.planned_values.root_module.resources.map(row => row.address).sort(), managedAddresses)
  assert.ok(plan.planned_values.root_module.resources.every(row => !row.address.startsWith('data.')))
  assert.deepEqual(rowFor(plan, MIGRATION_JOB_ADDRESS).change.after_unknown, {})

  const proof = assertToolRotationPlan(planInput({ plan }))
  const expectedActions = addresses.map(address => [address, address === MIGRATION_JOB_ADDRESS ? 'update' : 'no-op'])
    .sort((left, right) => left[0].localeCompare(right[0]))
  assert.deepEqual(proof.addressActions, expectedActions)
  assert.deepEqual(dataAddresses.map(address => proof.addressActions.find(([candidate]) => candidate === address)),
    dataAddresses.map(address => [address, 'no-op']))
  assert.deepEqual(proof.updates.map(row => row.address), [MIGRATION_JOB_ADDRESS])
})

test('rejects native plans with a missing managed change, missing prior state, or bad prior data', () => {
  const missingManaged = nativePlanFixture()
  missingManaged.plan.resource_changes.splice(missingManaged.plan.resource_changes.findIndex(row => row.address === MIGRATION_JOB_ADDRESS), 1)
  assertRotationCode(() => assertToolRotationPlan(planInput({ plan: missingManaged.plan })), 'ADDRESS_SET_INVALID')

  const missingPrior = nativePlanFixture()
  delete missingPrior.plan.prior_state
  assertRotationCode(() => assertToolRotationPlan(planInput({ plan: missingPrior.plan })), 'ADDRESS_SET_INVALID')

  const badDataMode = nativePlanFixture()
  const dataState = badDataMode.plan.prior_state.values.root_module.resources.find(row => row.address === badDataMode.dataAddresses[0])
  dataState.mode = 'managed'
  assertRotationCode(() => assertToolRotationPlan(planInput({ plan: badDataMode.plan })), 'ADDRESS_SET_INVALID')

  const badDataValues = nativePlanFixture()
  const emptyDataState = badDataValues.plan.prior_state.values.root_module.resources.find(row => row.address === badDataValues.dataAddresses[0])
  emptyDataState.values = null
  assertRotationCode(() => assertToolRotationPlan(planInput({ plan: badDataValues.plan })), 'ADDRESS_SET_INVALID')
})

test('rejects create, delete, IAM, Secret, or any second resource mutation', () => {
  for (const actions of [['create'], ['delete'], ['delete', 'create']]) {
    const plan = makePlan()
    rowFor(plan, MIGRATION_JOB_ADDRESS).change.actions = actions
    assertRotationCode(() => assertToolRotationPlan(planInput({ plan })), 'ACTION_DENIED')
  }

  const addresses = rotationAddresses(infraProfileAt())
  const iamAddress = addresses.find(address => address.includes('iam_member'))
  const secretAddress = addresses.find(address => address.startsWith('google_secret_manager_secret.'))
  assert.ok(iamAddress)
  assert.ok(secretAddress)

  for (const address of [iamAddress, secretAddress, 'google_cloud_run_v2_service.abort_controller[0]']) {
    const plan = makePlan()
    rowFor(plan, address).change.actions = ['update']
    assertRotationCode(() => assertToolRotationPlan(planInput({ plan })), 'ACTION_DENIED')
  }
})

test('rejects non-image changes inside the migration job update', () => {
  const plan = makePlan()
  rowFor(plan, MIGRATION_JOB_ADDRESS).change.after.template[0].template[0].containers[0].args.push('--unexpected')
  assertRotationCode(() => assertToolRotationPlan(planInput({ plan })), 'NON_IMAGE_CHANGE_DENIED')
})

test('rejects the wrong owner, runner repository, malformed digest, or unbound after-image', () => {
  const wrongOwner = { ...infraProfileAt(), ownerApplicationId: 'platform' }
  assertRotationCode(() => assertToolRotationPlan(planInput({ infraProfile: wrongOwner })), 'ADDRESS_SET_INVALID')

  for (const image of [
    `asia-east1-docker.pkg.dev/jenfu-platform-prod/orgmaster-release/other-runner@sha256:${'4'.repeat(64)}`,
    `${RUNNER_URI}@sha256:${'A'.repeat(64)}`,
    `${RUNNER_URI}@sha256:${'5'.repeat(63)}`,
  ]) {
    assertRotationCode(() => assertToolRotationPlan(planInput({ nextImage: image })), 'PLAN_INVALID')
  }

  const plan = makePlan()
  rowFor(plan, MIGRATION_JOB_ADDRESS).change.after.template[0].template[0].containers[0].image = `${RUNNER_URI}@sha256:${'6'.repeat(64)}`
  assertRotationCode(() => assertToolRotationPlan(planInput({ plan })), 'IMAGE_INVALID')
})

test('allows an explicitly reviewed no-op plan only when the runner digest is already current', () => {
  const plan = makePlan({ previousImage: NEXT_IMAGE, nextImage: NEXT_IMAGE })
  rowFor(plan, MIGRATION_JOB_ADDRESS).change.actions = ['no-op']
  assertRotationCode(() => assertToolRotationPlan(planInput({ plan, previousImage: NEXT_IMAGE, nextImage: NEXT_IMAGE })), 'PLAN_INVALID')
  const proof = assertToolRotationPlan({ ...planInput({ plan, previousImage: NEXT_IMAGE, nextImage: NEXT_IMAGE }), allowNoop: true })
  assert.deepEqual(proof.updates, [])
  assert.equal(rowFor(plan, MIGRATION_JOB_ADDRESS).change.actions[0], 'no-op')
})

function providerJob(image, generation) {
  return {
    name: JOB_NAME,
    uid: JOB_UID,
    generation: String(generation),
    observedGeneration: String(generation),
    reconciling: false,
    template: {
      template: {
        serviceAccount: 'orgmaster-prod-migrator@jenfu-platform-prod.iam.gserviceaccount.com',
        timeout: '1800s',
        maxRetries: 0,
        containers: [{ name: 'migration', image, args: ['--bundle-ref-required'] }],
      },
    },
  }
}

function makeReceiptHarness({
  intentSourceRevision = sourceFixture.rotationSourceRevision,
  receiptSourceRevision = sourceFixture.rotationSourceRevision,
  baselineToolSourceRevision = sourceFixture.baselineSourceRevision,
  baselineReleaseSourceRevision = sourceFixture.baselineSourceRevision,
  baselineUsesRotation = false,
  sourceArchiveBytes = sourceFixture.sourceArchiveBytes,
  buildPatch = {},
  proofPatch = {},
  receiptPatch = {},
  outputPatch = {},
} = {}) {
  const profile = productionProfile()
  const infraProfile = infraProfileAt()
  const plan = {
    ...nativePlanFixture().plan,
    variables: {
      source_revision: { value: receiptSourceRevision },
      migration_runner_image_digest: { value: NEXT_IMAGE },
      controller_image_digest: { value: CONTROLLER_IMAGE },
      foundation_manifest_sha256: { value: FOUNDATION_HASH },
    },
  }
  const planBytes = Buffer.from(canonicalize(plan))
  const binaryPlanBytes = Buffer.from('synthetic-saved-terraform-plan')
  const outputManifest = {
    foundation_manifest_sha256: FOUNDATION_HASH,
    migration_runner_digest: NEXT_IMAGE,
    controller_image_digest: CONTROLLER_IMAGE,
    source_revision: receiptSourceRevision,
    project_id: profile.target.projectId,
    region: profile.target.region,
    application_service: profile.target.serviceName,
    release_bucket: profile.artifact.releaseBucket,
    incident_runtime: true,
    ...outputPatch,
  }
  const outputBytes = Buffer.from(canonicalize(outputManifest))
  const state = {
    stateMeta: { lineage: '11111111-2222-4333-8444-555555555555', serial: 41 },
    stateJson: {
      values: {
        root_module: { resources: rotationAddresses(infraProfile).map(address => ({
          address,
          values: address === MIGRATION_JOB_ADDRESS ? terraformJob(NEXT_IMAGE) : {},
        })) },
        outputs: { app_release_infra_manifest: { value: outputManifest } },
      },
    },
  }
  const stateBytes = Buffer.from(canonicalize(state))
  const beforeJob = providerJob(PREVIOUS_IMAGE, 40)
  const afterJob = providerJob(NEXT_IMAGE, 41)
  const jsonObjects = new Map()
  const byteObjects = new Map()

  const putJson = (name, value, folder = 'tool-rotation') => {
    const bytes = Buffer.from(canonicalize(value))
    const ref = { uri: `gs://${BUCKET}/receipts/${folder}/${name}.json`, sha256: sha256(bytes) }
    jsonObjects.set(ref.uri, { ref, bytes, value: JSON.parse(bytes.toString('utf8')) })
    return ref
  }
  const previousInfra = {
    ownerApplicationId: 'orgmaster',
    projectId: profile.target.projectId,
    region: profile.target.region,
    sourceRevision: baselineToolSourceRevision,
    foundationManifestSha256: FOUNDATION_HASH,
    migrationRunnerDigest: PREVIOUS_IMAGE,
    controllerImageDigest: CONTROLLER_IMAGE,
  }
  const previousInfraRef = putJson('app-infra', previousInfra, 'releases/ROTATION-BASELINE')
  const originalBaselineIntent = {
    ownerApplicationId: 'orgmaster',
    releaseId: 'ROTATION-BASELINE',
    sourceRevision: baselineReleaseSourceRevision,
    infraReceiptRef: previousInfraRef,
  }
  const originalBaselineIntentRef = putJson('release-intent', originalBaselineIntent, 'releases/ROTATION-BASELINE')
  const originalBaselineTerminal = sealToolEvidence({
    schemaVersion: 'jenfu.dev012.stage-receipt.v1', ownerApplicationId: 'orgmaster',
    releaseId: originalBaselineIntent.releaseId, sourceRevision: baselineReleaseSourceRevision,
    stage: 'terminal', status: 'PASS', previousReceiptRef: null,
    facts: { result: 'RELEASED', candidateRevision: 'orgmaster-prod-baseline' },
    observedAt: '2026-10-17T23:59:00.000Z',
  })
  const originalBaselineTerminalRef = putJson('terminal', originalBaselineTerminal,
    `releases/${originalBaselineIntent.releaseId}/${originalBaselineIntentRef.sha256}`)
  const controlCore = {
    schemaVersion: 'jenfu.dev012.owner-control-head.v1',
    state: 'FINALIZED',
    result: 'RELEASED',
    ownerApplicationId: 'orgmaster',
    service: 'orgmaster-prod',
    sourceRevision: baselineReleaseSourceRevision,
    releaseId: originalBaselineIntent.releaseId,
  }
  const controlSnapshot = { ...controlCore, controlSha256: sha256(canonicalize(controlCore)) }
  const controlSnapshotRef = putJson('control-head', controlSnapshot, 'releases/ROTATION-BASELINE')
  const planJsonRef = putJson('plan-json', plan)
  const buildProof = sealToolEvidence({ ...migrationToolBuildProofCore(profile, sourceArchiveBytes), ...buildPatch })
  const buildProofRef = putJson('build-proof', buildProof)
  byteObjects.set(buildProof.sourceObject.uri, Buffer.from(sourceArchiveBytes))
  const afterStateRef = putJson('after-state', state)
  const beforeState = structuredClone(state)
  beforeState.stateMeta.serial = 40
  beforeState.stateJson.values.root_module.resources.find(row => row.address === MIGRATION_JOB_ADDRESS).values = terraformJob(PREVIOUS_IMAGE)
  const beforeManifest = beforeState.stateJson.values.outputs.app_release_infra_manifest.value
  beforeManifest.source_revision = baselineToolSourceRevision
  beforeManifest.migration_runner_digest = PREVIOUS_IMAGE
  const beforeStateRef = putJson('before-state', beforeState)
  const outputManifestRef = putJson('output-manifest', outputManifest)
  const providerJobBeforeRef = putJson('provider-job-before', beforeJob)
  const providerJobAfterRef = putJson('provider-job-after', afterJob)
  const binaryPlanRef = { uri: `gs://${BUCKET}/receipts/tool-rotation/saved-plan.bin`, sha256: sha256(binaryPlanBytes) }
  byteObjects.set(binaryPlanRef.uri, binaryPlanBytes)

  const derived = assertToolRotationPlan({ plan, infraProfile, previousImage: PREVIOUS_IMAGE, nextImage: NEXT_IMAGE })
  const imageRotation = {
    ...derived,
    sourceRevision: receiptSourceRevision,
    planJsonSha256: sha256(planBytes),
    ...proofPatch,
  }
  const toolRotation = {
    schemaVersion: 'orgmaster.ordinary-tool-image-rotation.v1',
    ddlExecuted: 0,
    baselineSourceRevision: baselineToolSourceRevision,
    previousMigrationRunnerDigest: PREVIOUS_IMAGE,
    previousControllerImageDigest: CONTROLLER_IMAGE,
    jobUid: JOB_UID,
    baselineIntentRef: originalBaselineIntentRef,
    baselineInfraRef: previousInfraRef,
    beforeStateRef,
    controlSnapshotRef,
    controlBaseline: { sha256: controlSnapshotRef.sha256 },
    planJsonRef,
    buildProofRef,
    afterStateRef,
    outputManifestRef,
    providerJobBeforeRef,
    providerJobAfterRef,
    binaryPlanRef,
    ...(buildProof.sourceRevision === receiptSourceRevision ? {} : {
      artifactSourceProof: reviewedToolBuildSourceProof(profile, buildProof.sourceRevision, receiptSourceRevision),
    }),
    sourceProof: {
      sourceRevision: receiptSourceRevision,
      repository: profile.application.repository,
      branch: profile.application.branch,
      status: 'OFFICIAL_MERGED_PR_VERIFIED',
      branchProtected: true,
      requiredSourceQc: 'SUCCESS',
    },
  }
  const core = {
    schemaVersion: 'jenfu.dev012.app-infra-receipt.v1',
    ownerApplicationId: 'orgmaster',
    projectId: 'jenfu-platform-prod',
    region: 'asia-east1',
    sourceRevision: receiptSourceRevision,
    foundationManifestSha256: outputManifest.foundation_manifest_sha256,
    migrationRunnerDigest: NEXT_IMAGE,
    controllerImageDigest: CONTROLLER_IMAGE,
    terraformAddressCount: rotationAddresses(infraProfile).length,
    terraformAddressesSha256: sha256(canonicalize(rotationAddresses(infraProfile))),
    binaryPlanSha256: sha256(binaryPlanBytes),
    planJsonSha256: sha256(planBytes),
    stateJsonSha256: sha256(stateBytes),
    stateSerial: state.stateMeta.serial,
    stateLineage: state.stateMeta.lineage,
    outputManifestSha256: sha256(outputBytes),
    imageRotation,
    toolRotation,
    mutationProfile: 'APP_INFRA_IMAGE_ROTATION',
    status: 'APPLIED',
    releaseAuthority: true,
    evidenceScope: 'PRODUCTION_PROVIDER',
    observedAt: '2026-10-18T00:00:00.000Z',
    ...receiptPatch,
  }
  const receipt = sealToolEvidence(core)
  const receiptRef = putJson('app-infra', receipt, 'releases/ROTATION-001')
  const ordinaryBaselineIntentRef = putJson('release-intent', {
    ownerApplicationId: 'orgmaster',
    releaseId: 'ORDINARY-BASELINE',
    sourceRevision: sourceFixture.ordinarySourceRevision,
    infraReceiptRef: receiptRef,
  }, 'releases/ORDINARY-BASELINE')
  const currentIntentBaselineRef = baselineUsesRotation ? ordinaryBaselineIntentRef : originalBaselineIntentRef
  const intent = {
    sourceRevision: intentSourceRevision,
    baselineIntentRef: currentIntentBaselineRef,
    infraReceiptRef: receiptRef,
  }
  const baseline = {
    intent: { infraReceiptRef: baselineUsesRotation ? receiptRef : previousInfraRef },
    activeRevision: 'orgmaster-prod-baseline',
  }
  const transport = {
    async readJson(ref) {
      const item = jsonObjects.get(ref.uri)
      if (!item || item.ref.sha256 !== ref.sha256) throw new Error('FIXTURE_JSON_REF_INVALID')
      return { ref: item.ref, bytes: Buffer.from(item.bytes), value: structuredClone(item.value) }
    },
    async readBytes(uri) {
      const json = jsonObjects.get(uri)
      if (json) return { bytes: Buffer.from(json.bytes), ref: structuredClone(json.ref) }
      const bytes = byteObjects.get(uri)
      if (!bytes) throw new Error('FIXTURE_BYTES_MISSING')
      return { bytes: Buffer.from(bytes), ref: { uri, sha256: sha256(bytes) } }
    },
    async request() { return structuredClone(afterJob) },
  }

  return {
    profile, transport, intent, baseline, receipt, receiptRef, jsonObjects, byteObjects,
    originalBaselineIntentRef, originalBaselineTerminalRef, previousInfraRef, controlSnapshotRef, controlSnapshot, planJsonRef, buildProofRef, binaryPlanRef,
    putJson,
    planBytes, binaryPlanBytes, stateBytes, outputBytes,
  }
}

function resealReceipt(fixture) {
  const { receiptSha256: _oldHash, ...core } = fixture.receipt
  fixture.receipt = sealToolEvidence(core)
}

function resealReceiptValue(value) {
  const { receiptSha256: _oldHash, ...core } = value
  return sealToolEvidence(core)
}

function bindPreActivationAbort(fixture, { rolledBack = false, entrypointChanged = false } = {}) {
  const result = rolledBack ? 'ROLLED_BACK' : 'PRE_ACTIVATION_ABORTED'
  const recovery = { result, previousRevision: fixture.baseline.activeRevision,
    entrypointRecovery: { changed: entrypointChanged,
      result: entrypointChanged ? 'BASELINE_RESTORED' : rolledBack ? 'BASELINE_ALREADY_ACTIVE' : 'NOT_REQUIRED' },
    databaseDisposition: rolledBack ? 'UNCHANGED_VERIFIED' : 'NOT_APPLIED' }
  const attemptIntent = {
    schemaVersion: fixture.profile.schemas.releaseIntent,
    ownerApplicationId: 'orgmaster',
    releaseId: 'ROTATION-ABORTED-ATTEMPT',
    sourceRevision: sourceFixture.rotationSourceRevision,
    sourceSha256: '7'.repeat(64),
    sourceLockRef: fixture.previousInfraRef,
    authorizationPolicyRef: fixture.previousInfraRef,
    readinessReceiptRef: fixture.previousInfraRef,
    foundationReceiptRef: fixture.previousInfraRef,
    infraReceiptRef: fixture.previousInfraRef,
    runtimeConfigRef: fixture.previousInfraRef,
    migrationManifestSha256: '8'.repeat(64),
    previousRevision: fixture.baseline.activeRevision,
    deadlineAt: '2026-10-18T01:00:00.000Z',
    baselineIntentRef: fixture.originalBaselineIntentRef,
  }
  const attemptRef = fixture.putJson('release-intent', attemptIntent, `releases/${attemptIntent.releaseId}`)
  const paths = releasePaths(fixture.profile, attemptIntent, attemptRef.sha256)
  const prepare = sealToolEvidence({
    schemaVersion: 'jenfu.dev012.stage-receipt.v1', ownerApplicationId: 'orgmaster',
    releaseId: attemptIntent.releaseId, sourceRevision: attemptIntent.sourceRevision,
    stage: 'prepare', status: 'PASS', previousReceiptRef: null,
    facts: { prerequisiteRefs: { infra: fixture.previousInfraRef }, migrationRunnerDigest: PREVIOUS_IMAGE },
    observedAt: '2026-10-18T00:30:00.000Z',
  })
  const prepareRef = fixture.putJson('prepare', prepare, `releases/${attemptIntent.releaseId}/${attemptRef.sha256}`)
  const rollback = sealToolEvidence({
    schemaVersion: 'jenfu.dev012.stage-receipt.v1', ownerApplicationId: 'orgmaster',
    releaseId: attemptIntent.releaseId, sourceRevision: attemptIntent.sourceRevision,
    stage: 'rollback', status: 'PASS', previousReceiptRef: null,
    facts: { ...recovery, recoveryOrder: ['TRAFFIC_ROLLBACK', 'TAG_CLEANUP', 'ENTRYPOINT_BASELINE_RESTORE'] },
    observedAt: '2026-10-18T00:31:00.000Z',
  })
  const rollbackRef = fixture.putJson('rollback', rollback, `releases/${attemptIntent.releaseId}/${attemptRef.sha256}`)
  const terminal = sealToolEvidence({
    schemaVersion: 'jenfu.dev012.stage-receipt.v1',
    ownerApplicationId: 'orgmaster',
    releaseId: attemptIntent.releaseId,
    sourceRevision: attemptIntent.sourceRevision,
    stage: 'terminal', status: 'PASS', previousReceiptRef: rollbackRef,
    facts: recovery,
    observedAt: '2026-10-18T00:32:00.000Z',
  })
  const terminalRef = fixture.putJson('terminal', terminal, `releases/${attemptIntent.releaseId}/${attemptRef.sha256}`)
  assert.equal(prepareRef.uri, paths.prepare); assert.equal(rollbackRef.uri, paths.rollback); assert.equal(terminalRef.uri, paths.terminal)
  const controlCore = {
    schemaVersion: 'jenfu.dev012.owner-control-head.v1',
    state: 'FINALIZED',
    result,
    ownerApplicationId: 'orgmaster',
    service: 'orgmaster-prod',
    releaseId: attemptIntent.releaseId,
    sourceRevision: attemptIntent.sourceRevision,
    sourceLockSha256: attemptIntent.sourceLockRef.sha256,
    previousRevision: fixture.baseline.activeRevision,
    candidateRevision: rolledBack ? 'orgmaster-prod-rollback-candidate' : null,
  }
  const control = { ...controlCore, controlSha256: sha256(canonicalize(controlCore)) }
  const controlRef = fixture.putJson('control-head-aborted', control, `releases/${attemptIntent.releaseId}`)
  fixture.receipt.toolRotation.controlSnapshotRef = controlRef
  fixture.receipt.toolRotation.controlBaseline.sha256 = controlRef.sha256
  fixture.receipt.toolRotation.controlAttemptIntentRef = attemptRef
  fixture.receipt.toolRotation.controlPrepareRef = prepareRef
  fixture.receipt.toolRotation.controlRollbackRef = rollbackRef
  fixture.receipt.toolRotation.controlTerminalRef = terminalRef
  resealReceipt(fixture)
  return { attemptIntent, attemptRef, prepare, prepareRef, rollback, rollbackRef,
    terminal, terminalRef, control, controlRef }
}

function replaceJsonObject(fixture, ref, value) {
  const bytes = Buffer.from(canonicalize(value))
  const nextRef = { uri: ref.uri, sha256: sha256(bytes) }
  fixture.jsonObjects.set(nextRef.uri, { ref: nextRef, bytes, value: JSON.parse(bytes.toString('utf8')) })
  return nextRef
}

function validateRotationFixture(fixture, options = {}) {
  return assertOrdinaryToolRotation({
    root: sourceFixture.root, profile: fixture.profile, transport: fixture.transport,
    intent: fixture.intent, receipt: fixture.receipt, baseline: fixture.baseline,
    ...options,
  })
}

function readFixtureHistoricalBaseline(fixture) {
  const historicalIntent = fixture.jsonObjects.get(fixture.originalBaselineIntentRef.uri).value
  return async ({ baselineIntentRef }) => {
    assert.deepEqual(baselineIntentRef, fixture.receipt.toolRotation.baselineIntentRef)
    return { intent: historicalIntent, bundle: null }
  }
}

function mutatePlanEvidence(fixture, mutate) {
  const currentRef = fixture.receipt.toolRotation.planJsonRef
  const plan = structuredClone(fixture.jsonObjects.get(currentRef.uri).value)
  mutate(plan)
  const nextRef = replaceJsonObject(fixture, currentRef, plan)
  fixture.receipt.toolRotation.planJsonRef = nextRef
  fixture.receipt.planJsonSha256 = nextRef.sha256
  fixture.receipt.imageRotation.planJsonSha256 = nextRef.sha256
  resealReceipt(fixture)
}

function mutateBuildEvidence(fixture, mutate) {
  const currentRef = fixture.receipt.toolRotation.buildProofRef
  const { receiptSha256: _oldHash, ...buildCore } = fixture.jsonObjects.get(currentRef.uri).value
  const updatedCore = structuredClone(buildCore)
  mutate(updatedCore)
  const updatedBuild = sealToolEvidence(updatedCore)
  fixture.receipt.toolRotation.buildProofRef = replaceJsonObject(fixture, currentRef, updatedBuild)
  resealReceipt(fixture)
}

function reviewedToolBuildSourceProof(profile, buildSourceRevision, rotationSourceRevision) {
  return {
    schemaVersion: 'orgmaster.reviewed-tool-build-source.v1',
    sourceRevision: buildSourceRevision,
    rotationSourceRevision,
    sourceTree: runGit(sourceFixture.root, ['rev-parse', `${buildSourceRevision}^{tree}`]),
    repository: profile.application.repository,
    branch: profile.application.branch,
    pullRequestNumber: 417,
    pullRequestUrl: `https://github.com/${profile.application.repository}/pull/417`,
    mergedAt: '2026-10-18T00:00:00.000Z',
    requiredSourceQc: 'SUCCESS',
    requiredSourceQcCheckId: 9417,
    status: 'HISTORICAL_MERGED_SOURCE_VERIFIED',
  }
}

test('accepts the first rotation and a later source-only release reusing its immutable receipt', async () => {
  const first = makeReceiptHarness()
  const firstResult = await assertOrdinaryToolRotation({
    root: sourceFixture.root, profile: first.profile, transport: first.transport,
    intent: first.intent, receipt: first.receipt, baseline: first.baseline,
  })
  assert.equal(Object.hasOwn(first.receipt.toolRotation, 'artifactSourceProof'), false)
  assert.equal(firstResult.evidenceScope, 'OWNER_SEALED_TOOL_IMAGE_ROTATION')
  assert.equal(firstResult.terraformAddressCount, rotationAddresses(infraProfileAt()).length)
  assert.equal(firstResult.ddlExecuted, 0)

  const later = makeReceiptHarness({
    intentSourceRevision: sourceFixture.ordinarySourceRevision,
    baselineUsesRotation: true,
  })
  const priorHead = runGit(sourceFixture.root, ['rev-parse', 'HEAD'])
  try {
    runGit(sourceFixture.root, ['checkout', '--quiet', '--detach', sourceFixture.ordinarySourceRevision])
    assert.equal(runGit(sourceFixture.root, ['rev-parse', 'HEAD']), sourceFixture.ordinarySourceRevision)
    const laterResult = await assertOrdinaryToolRotation({
      root: sourceFixture.root, profile: later.profile, transport: later.transport,
      intent: later.intent, receipt: later.receipt, baseline: later.baseline,
    })
    assert.equal(later.intent.sourceRevision, sourceFixture.ordinarySourceRevision)
    assert.deepEqual(later.intent.infraReceiptRef, later.baseline.intent.infraReceiptRef)
    assert.equal(laterResult.sourceRevision, sourceFixture.rotationSourceRevision)
    assert.equal(laterResult.migrationRunnerDigest, NEXT_IMAGE)
  } finally {
    runGit(sourceFixture.root, ['checkout', '--quiet', '--detach', priorHead])
  }
})

test('validates an applied historical infra receipt as a distinct ancestor of the current rotation source', async () => {
  const fixture = makeReceiptHarness()
  const sourceRevision = fixture.receipt.sourceRevision
  const infraReceiptRef = fixture.putJson('app-infra', fixture.receipt, `tool-rotations/${sourceRevision}`)
  const appliedBaseline = { schemaVersion: 'orgmaster.applied-tool-infra-baseline.v1', sourceRevision,
    infraReceiptRef, serviceDataBaselineIntentRef: fixture.intent.baselineIntentRef }
  const result = await assertAppliedToolInfrastructureBaseline({ root: sourceFixture.root, profile: fixture.profile,
    transport: fixture.transport, appliedBaseline, currentSourceRevision: sourceFixture.ordinarySourceRevision,
    baselineIntentRef: fixture.intent.baselineIntentRef, baseline: fixture.baseline })
  assert.deepEqual(result.ref, infraReceiptRef)
  assert.equal(result.receipt.sourceRevision, sourceRevision)
  assert.equal(result.summary.evidenceScope, 'OWNER_SEALED_TOOL_IMAGE_ROTATION')
})

test('applied historical infra baseline rejects wrong source, URI, service/data baseline, and non-distinct current source', async () => {
  const make = () => {
    const fixture = makeReceiptHarness()
    const sourceRevision = fixture.receipt.sourceRevision
    const infraReceiptRef = fixture.putJson('app-infra', fixture.receipt, `tool-rotations/${sourceRevision}`)
    return { fixture, appliedBaseline: { schemaVersion: 'orgmaster.applied-tool-infra-baseline.v1', sourceRevision,
      infraReceiptRef, serviceDataBaselineIntentRef: fixture.intent.baselineIntentRef } }
  }
  for (const mutate of [
    value => { value.sourceRevision = sourceFixture.baselineSourceRevision },
    value => { value.infraReceiptRef = { ...value.infraReceiptRef, uri: value.infraReceiptRef.uri.replace('/tool-rotations/', '/releases/') } },
    value => { value.serviceDataBaselineIntentRef = { ...value.serviceDataBaselineIntentRef, sha256: 'f'.repeat(64) } },
  ]) {
    const { fixture, appliedBaseline } = make()
    mutate(appliedBaseline)
    await assert.rejects(() => assertAppliedToolInfrastructureBaseline({ root: sourceFixture.root, profile: fixture.profile,
      transport: fixture.transport, appliedBaseline, currentSourceRevision: sourceFixture.ordinarySourceRevision,
      baselineIntentRef: fixture.intent.baselineIntentRef, baseline: fixture.baseline }),
    error => error?.code === 'TOOL_ROTATION_APPLIED_INFRA_BASELINE_INVALID')
  }
  const { fixture, appliedBaseline } = make()
  await assert.rejects(() => assertAppliedToolInfrastructureBaseline({ root: sourceFixture.root, profile: fixture.profile,
    transport: fixture.transport, appliedBaseline, currentSourceRevision: appliedBaseline.sourceRevision,
    baselineIntentRef: fixture.intent.baselineIntentRef, baseline: fixture.baseline }),
  error => error?.code === 'TOOL_ROTATION_APPLIED_INFRA_BASELINE_INVALID')
})

test('accepts a released application-source successor that still references an older equivalent tool receipt', async () => {
  const fixture = makeReceiptHarness({
    baselineToolSourceRevision: sourceFixture.rotationSourceRevision,
    baselineReleaseSourceRevision: sourceFixture.ordinarySourceRevision,
    intentSourceRevision: sourceFixture.ordinarySourceRevision,
    receiptSourceRevision: sourceFixture.ordinarySourceRevision,
  })
  const priorHead = runGit(sourceFixture.root, ['rev-parse', 'HEAD'])
  try {
    runGit(sourceFixture.root, ['checkout', '--quiet', '--detach', sourceFixture.ordinarySourceRevision])
    const result = await validateRotationFixture(fixture)
    assert.equal(result.sourceRevision, sourceFixture.ordinarySourceRevision)

    const mismatchedControl = makeReceiptHarness({
      baselineToolSourceRevision: sourceFixture.rotationSourceRevision,
      baselineReleaseSourceRevision: sourceFixture.ordinarySourceRevision,
      intentSourceRevision: sourceFixture.ordinarySourceRevision,
      receiptSourceRevision: sourceFixture.ordinarySourceRevision,
    })
    const control = structuredClone(mismatchedControl.jsonObjects.get(mismatchedControl.controlSnapshotRef.uri).value)
    control.sourceRevision = sourceFixture.rotationSourceRevision
    const { controlSha256: _oldHash, ...controlCore } = control
    control.controlSha256 = sha256(canonicalize(controlCore))
    const controlRef = replaceJsonObject(mismatchedControl, mismatchedControl.controlSnapshotRef, control)
    mismatchedControl.receipt.toolRotation.controlSnapshotRef = controlRef
    mismatchedControl.receipt.toolRotation.controlBaseline.sha256 = controlRef.sha256
    resealReceipt(mismatchedControl)
    await assert.rejects(() => validateRotationFixture(mismatchedControl),
      error => error?.code === 'TOOL_ROTATION_BASELINE_INVALID')
  } finally {
    runGit(sourceFixture.root, ['checkout', '--quiet', '--detach', priorHead])
  }
})

test('accepts a complete consumer receipt associating a historical image build with its newer rotation source', async () => {
  const fixture = makeReceiptHarness({
    intentSourceRevision: sourceFixture.ordinarySourceRevision,
    baselineUsesRotation: true,
    receiptSourceRevision: sourceFixture.ordinarySourceRevision,
  })
  const priorHead = runGit(sourceFixture.root, ['rev-parse', 'HEAD'])
  try {
    runGit(sourceFixture.root, ['checkout', '--quiet', '--detach', sourceFixture.ordinarySourceRevision])
    const build = fixture.jsonObjects.get(fixture.receipt.toolRotation.buildProofRef.uri).value
    assert.equal(build.sourceRevision, sourceFixture.rotationSourceRevision)
    assert.equal(build.artifactDigest, NEXT_IMAGE)
    assert.equal(build.cloudBuild.id, '12345678-1234-1234-1234-123456789abc')
    assert.equal(build.cloudBuild.createTime, '2026-10-18T00:00:00.000Z')
    assert.equal(build.sourceObject.sha256, sourceFixture.sourceArchiveSha256)
    assert.deepEqual(fixture.receipt.toolRotation.artifactSourceProof,
      reviewedToolBuildSourceProof(fixture.profile, sourceFixture.rotationSourceRevision, sourceFixture.ordinarySourceRevision))
    const result = await validateRotationFixture(fixture)
    assert.equal(result.sourceRevision, sourceFixture.ordinarySourceRevision)
    assert.equal(result.migrationRunnerDigest, NEXT_IMAGE)
  } finally {
    runGit(sourceFixture.root, ['checkout', '--quiet', '--detach', priorHead])
  }
})

test('prepare validates sealed rotation evidence without a live Job read; migrate readback separately rejects drift', async () => {
  const fixture = makeReceiptHarness()
  let requestCount = 0
  fixture.transport.request = async () => {
    requestCount += 1
    throw new Error('LIVE_JOB_READ_FORBIDDEN_DURING_PREPARE')
  }
  const summary = await assertOrdinaryToolRotation({
    root: sourceFixture.root, profile: fixture.profile, transport: fixture.transport,
    intent: fixture.intent, receipt: fixture.receipt, baseline: fixture.baseline, readLiveJob: false,
  })
  assert.equal(summary.evidenceScope, 'OWNER_SEALED_TOOL_IMAGE_ROTATION')
  assert.equal(summary.migrationRunnerDigest, NEXT_IMAGE)
  assert.equal(requestCount, 0)

  const recordedJob = fixture.jsonObjects.get(fixture.receipt.toolRotation.providerJobAfterRef.uri).value
  const driftedJob = structuredClone(recordedJob)
  driftedJob.template.template.containers[0].args.push('--live-drift')
  fixture.transport.request = async url => {
    requestCount += 1
    assert.equal(url, `https://run.googleapis.com/v2/${JOB_NAME}`)
    return driftedJob
  }
  await assert.rejects(() => assertToolJobLiveReadback({
    profile: fixture.profile, transport: fixture.transport, receipt: fixture.receipt,
  }), error => error?.code === 'TOOL_ROTATION_LIVE_JOB_DRIFT')
  assert.equal(requestCount, 1)

  const invalidSource = makeReceiptHarness()
  invalidSource.receipt.toolRotation.sourceProof.status = 'UNVERIFIED'
  resealReceipt(invalidSource)
  invalidSource.transport.request = async () => {
    requestCount += 1
    throw new Error('LIVE_JOB_READ_FORBIDDEN_DURING_PREPARE')
  }
  await assert.rejects(() => assertOrdinaryToolRotation({
    root: sourceFixture.root, profile: invalidSource.profile, transport: invalidSource.transport,
    intent: invalidSource.intent, receipt: invalidSource.receipt, baseline: invalidSource.baseline, readLiveJob: false,
  }), error => error?.code === 'TOOL_ROTATION_SOURCE_PROOF_INVALID')
  assert.equal(requestCount, 1)
})

test('artifact association rejects changed COPY/context inputs and a mismatched historical source proof', () => {
  const profile = productionProfile()
  const buildSourceRevision = sourceFixture.rotationSourceRevision
  const assertAssociation = (currentRevision, proof) => assertToolArtifactAssociation({
    root: sourceFixture.root, profile, sourceRevision: currentRevision, buildSourceRevision, proof,
  })
  assert.doesNotThrow(() => assertAssociation(sourceFixture.ordinarySourceRevision,
    reviewedToolBuildSourceProof(profile, buildSourceRevision, sourceFixture.ordinarySourceRevision)))

  for (const changedSourceRevision of [sourceFixture.copyInputDriftSourceRevision, sourceFixture.toolInputDriftSourceRevision]) {
    assert.throws(() => assertAssociation(changedSourceRevision,
      reviewedToolBuildSourceProof(profile, buildSourceRevision, changedSourceRevision)),
    error => error?.code === 'TOOL_ROTATION_ARTIFACT_SOURCE_INVALID')
  }
  const wrongSourceProof = reviewedToolBuildSourceProof(profile, buildSourceRevision, sourceFixture.ordinarySourceRevision)
  wrongSourceProof.rotationSourceRevision = sourceFixture.baselineSourceRevision
  assert.throws(() => assertAssociation(sourceFixture.ordinarySourceRevision, wrongSourceProof),
    error => error?.code === 'TOOL_ROTATION_ARTIFACT_SOURCE_INVALID')
})

test('rejects later reuse after .dockerignore drift while the historical source archive remains valid', async () => {
  const fixture = makeReceiptHarness({
    intentSourceRevision: sourceFixture.toolInputDriftSourceRevision,
    baselineUsesRotation: true,
  })
  const priorHead = runGit(sourceFixture.root, ['rev-parse', 'HEAD'])
  try {
    runGit(sourceFixture.root, ['checkout', '--quiet', '--detach', sourceFixture.toolInputDriftSourceRevision])
    const build = fixture.jsonObjects.get(fixture.receipt.toolRotation.buildProofRef.uri).value
    await assertToolBuildProof({
      root: sourceFixture.root,
      profile: fixture.profile,
      build,
      sourceRevision: fixture.receipt.sourceRevision,
      imageDigest: fixture.receipt.migrationRunnerDigest,
      transport: fixture.transport,
    })
    await assert.rejects(() => assertOrdinaryToolRotation({
      root: sourceFixture.root,
      profile: fixture.profile,
      transport: fixture.transport,
      intent: fixture.intent,
      receipt: fixture.receipt,
      baseline: fixture.baseline,
    }), error => error?.code === 'TOOL_ROTATION_SOURCE_INPUT_DRIFT')
  } finally {
    runGit(sourceFixture.root, ['checkout', '--quiet', '--detach', priorHead])
  }
})

test('rejects changes to state, output, saved-plan hashes, and the sealed image proof', async () => {
  for (const receiptPatch of [
    { binaryPlanSha256: 'f'.repeat(64) },
    { planJsonSha256: 'f'.repeat(64) },
    { stateJsonSha256: 'f'.repeat(64) },
    { outputManifestSha256: 'f'.repeat(64) },
  ]) {
    const fixture = makeReceiptHarness({ receiptPatch })
    await assert.rejects(() => assertOrdinaryToolRotation({
      root: sourceFixture.root, profile: fixture.profile, transport: fixture.transport,
      intent: fixture.intent, receipt: fixture.receipt, baseline: fixture.baseline,
    }), error => error?.code === 'TOOL_ROTATION_PLAN_HASH_INVALID')
  }

  for (const proofPatch of [
    { sourceRevision: sourceFixture.baselineSourceRevision },
    { planJsonSha256: 'f'.repeat(64) },
  ]) {
    const fixture = makeReceiptHarness({ proofPatch })
    await assert.rejects(() => assertOrdinaryToolRotation({
      root: sourceFixture.root, profile: fixture.profile, transport: fixture.transport,
      intent: fixture.intent, receipt: fixture.receipt, baseline: fixture.baseline,
    }), error => error?.code === 'TOOL_ROTATION_PLAN_PROOF_INVALID')
  }

  const badBuild = makeReceiptHarness({ buildPatch: { sourceRevision: sourceFixture.baselineSourceRevision } })
  await assert.rejects(() => assertOrdinaryToolRotation({
    root: sourceFixture.root, profile: badBuild.profile, transport: badBuild.transport,
    intent: badBuild.intent, receipt: badBuild.receipt, baseline: badBuild.baseline,
  }), error => error?.code === 'TOOL_ROTATION_ARTIFACT_SOURCE_INVALID')

  const corruptSeal = makeReceiptHarness()
  corruptSeal.receipt.receiptSha256 = '0'.repeat(64)
  assertRotationCode(() => assertToolSeal(corruptSeal.receipt), 'EVIDENCE_HASH_INVALID')
})

test('rejects changed infrastructure inputs and a mismatched owner profile', async () => {
  const drift = makeReceiptHarness({ intentSourceRevision: sourceFixture.driftSourceRevision })
  await assert.rejects(() => assertOrdinaryToolRotation({
    root: sourceFixture.root, profile: drift.profile, transport: drift.transport,
    intent: drift.intent, receipt: drift.receipt, baseline: drift.baseline,
  }), error => error?.code === 'TOOL_ROTATION_SOURCE_INPUT_DRIFT')

  const wrongOwner = makeReceiptHarness()
  wrongOwner.profile.target = { ...wrongOwner.profile.target, projectId: 'another-project' }
  await assert.rejects(() => assertOrdinaryToolRotation({
    root: sourceFixture.root, profile: wrongOwner.profile, transport: wrongOwner.transport,
    intent: wrongOwner.intent, receipt: wrongOwner.receipt, baseline: wrongOwner.baseline,
  }), error => error?.code === 'TOOL_ROTATION_OWNER_INVALID')
  assertRotationCode(() => assertToolOwner({ ...wrongOwner.profile, target: { ...wrongOwner.profile.target, projectId: 'other' } }), 'OWNER_INVALID')
})

test('rejects a saved-plan reference whose own hash is detached from the sealed plan hash', async () => {
  const fixture = makeReceiptHarness()
  fixture.receipt.toolRotation.binaryPlanRef.sha256 = '9'.repeat(64)
  resealReceipt(fixture)
  await assert.rejects(() => validateRotationFixture(fixture), error => error?.code === 'TOOL_ROTATION_PLAN_HASH_INVALID')
})

test('requires the frozen before-state, original intent/infra, and control references', async () => {
  for (const field of ['beforeStateRef', 'baselineIntentRef', 'baselineInfraRef', 'controlSnapshotRef']) {
    const fixture = makeReceiptHarness()
    delete fixture.receipt.toolRotation[field]
    resealReceipt(fixture)
    await assert.rejects(() => validateRotationFixture(fixture))
  }
})

test('rejects plans whose sealed variables omit the rotation source or image bindings', async () => {
  const fixture = makeReceiptHarness()
  mutatePlanEvidence(fixture, plan => {
    delete plan.variables.source_revision
    delete plan.variables.migration_runner_image_digest
    delete plan.variables.controller_image_digest
    delete plan.variables.foundation_manifest_sha256
  })
  await assert.rejects(() => validateRotationFixture(fixture), error => error?.code === 'TOOL_ROTATION_PLAN_PROOF_INVALID')
})

test('binds build source identity and gzip archive hashes to the frozen Git revision', async () => {
  const badIdentity = makeReceiptHarness()
  mutateBuildEvidence(badIdentity, build => { build.sourceSha256 = 'f'.repeat(64) })
  const badArchive = makeReceiptHarness()
  mutateBuildEvidence(badArchive, build => { build.sourceObject.sha256 = 'e'.repeat(64) })

  const failures = await Promise.all([
    assert.rejects(() => validateRotationFixture(badIdentity), /^Error: TOOL_IMAGE_BUILD_TARGET_INVALID:source-build-args$/u),
    assert.rejects(() => validateRotationFixture(badArchive), /^Error: TOOL_ROTATION_SOURCE_PROOF_INVALID$/u),
  ])
  assert.equal(failures.length, 2)

  const linuxHeaderBytes = Buffer.from(sourceFixture.sourceArchiveBytes)
  linuxHeaderBytes[9] = 3
  assert.equal(gunzipSync(linuxHeaderBytes).compare(sourceFixture.sourceArchive), 0)
  assert.notEqual(sha256(linuxHeaderBytes), sourceFixture.sourceArchiveSha256)
  const linuxHeaderFixture = makeReceiptHarness({ sourceArchiveBytes: linuxHeaderBytes })
  const result = await validateRotationFixture(linuxHeaderFixture)
  assert.equal(result.migrationRunnerDigest, NEXT_IMAGE)
})

test('requires the hash-bound finalized control head and accepts an exact sealed pre-activation abort predecessor', async () => {
  const missingBinding = makeReceiptHarness()
  delete missingBinding.receipt.toolRotation.controlBaseline.sha256
  resealReceipt(missingBinding)

  const validAbort = makeReceiptHarness()
  const abort = bindPreActivationAbort(validAbort)
  const accepted = await validateRotationFixture(validAbort)
  assert.equal(accepted.migrationRunnerDigest, NEXT_IMAGE)
  assert.deepEqual(validAbort.receipt.toolRotation.controlAttemptIntentRef, abort.attemptRef)

  const badPrevious = makeReceiptHarness()
  const badAbort = bindPreActivationAbort(badPrevious)
  const { controlSha256: _oldControlHash, ...badControlCore } = badAbort.control
  badControlCore.previousRevision = 'orgmaster-prod-wrong'
  const badControl = { ...badControlCore, controlSha256: sha256(canonicalize(badControlCore)) }
  const badControlRef = badPrevious.putJson('control-head-aborted-wrong', badControl, `releases/${badAbort.attemptIntent.releaseId}`)
  badPrevious.receipt.toolRotation.controlSnapshotRef = badControlRef
  badPrevious.receipt.toolRotation.controlBaseline.sha256 = badControlRef.sha256
  resealReceipt(badPrevious)

  const badPrepare = makeReceiptHarness()
  const badPrepareAbort = bindPreActivationAbort(badPrepare)
  const foreignInfraRef = badPrepare.putJson('foreign-infra',
    badPrepare.jsonObjects.get(badPrepare.previousInfraRef.uri).value, 'foreign')
  const badPrepareRef = replaceJsonObject(badPrepare, badPrepareAbort.prepareRef,
    resealReceiptValue({ ...badPrepareAbort.prepare, facts: { ...badPrepareAbort.prepare.facts,
      prerequisiteRefs: { infra: foreignInfraRef } } }))
  badPrepare.receipt.toolRotation.controlPrepareRef = badPrepareRef
  resealReceipt(badPrepare)

  const badRollback = makeReceiptHarness()
  const badRollbackAbort = bindPreActivationAbort(badRollback)
  const badRollbackRef = replaceJsonObject(badRollback, badRollbackAbort.rollbackRef,
    resealReceiptValue({ ...badRollbackAbort.rollback, facts: { ...badRollbackAbort.rollback.facts,
      recoveryOrder: ['TAG_CLEANUP', 'TRAFFIC_ROLLBACK', 'ENTRYPOINT_BASELINE_RESTORE'] } }))
  badRollback.receipt.toolRotation.controlRollbackRef = badRollbackRef
  resealReceipt(badRollback)

  await Promise.all([
    assert.rejects(() => validateRotationFixture(missingBinding), error => error?.code === 'TOOL_ROTATION_BASELINE_INVALID'),
    assert.rejects(() => validateRotationFixture(badPrevious), error => error?.code === 'TOOL_ROTATION_BASELINE_INVALID'),
    assert.rejects(() => validateRotationFixture(badPrepare), error => error?.code === 'TOOL_ROTATION_BASELINE_INVALID'),
    assert.rejects(() => validateRotationFixture(badRollback), error => error?.code === 'TOOL_ROTATION_BASELINE_INVALID'),
  ])
})

test('loads the receipt-bound historical baseline when verifying an aborted rotation after baseline advancement', async () => {
  const staleFallback = makeReceiptHarness({ baselineUsesRotation: true })
  bindPreActivationAbort(staleFallback)
  await assert.rejects(() => validateRotationFixture(staleFallback),
    error => error?.code === 'TOOL_ROTATION_BASELINE_INVALID')

  const fixture = makeReceiptHarness({ baselineUsesRotation: true })
  bindPreActivationAbort(fixture)
  const historicalIntent = fixture.jsonObjects.get(fixture.originalBaselineIntentRef.uri).value
  let reads = 0
  const result = await assertOrdinaryToolRotation({
    root: sourceFixture.root, profile: fixture.profile, transport: fixture.transport,
    intent: fixture.intent, receipt: fixture.receipt, baseline: fixture.baseline,
    readHistoricalBaseline: async ({ baselineIntentRef }) => {
      reads += 1
      assert.deepEqual(baselineIntentRef, fixture.receipt.toolRotation.baselineIntentRef)
      return { intent: historicalIntent, bundle: null }
    },
  })
  assert.equal(reads, 1)
  assert.equal(result.migrationRunnerDigest, NEXT_IMAGE)
})

test('checks sealed runtime rollback evidence when verifying a saved rotation', async () => {
  const safe = makeReceiptHarness()
  bindPreActivationAbort(safe, { rolledBack: true })
  assert.equal((await validateRotationFixture(safe)).migrationRunnerDigest, NEXT_IMAGE)

  const changed = makeReceiptHarness()
  bindPreActivationAbort(changed, { rolledBack: true, entrypointChanged: true })
  await assert.rejects(() => validateRotationFixture(changed), /TOOL_ROTATION_BASELINE_INVALID/u)
})

test('accepts the legacy finalized abort head only when the candidate revision is owned and the abort proof is complete', async () => {
  const legacy = makeReceiptHarness()
  const abort = bindPreActivationAbort(legacy)
  const legacyControlCore = { ...abort.control, candidateRevision: 'orgmaster-prod-legacy-candidate' }
  delete legacyControlCore.controlSha256
  const legacyControlRef = replaceJsonObject(legacy, abort.controlRef,
    { ...legacyControlCore, controlSha256: sha256(canonicalize(legacyControlCore)) })
  legacy.receipt.toolRotation.controlSnapshotRef = legacyControlRef
  legacy.receipt.toolRotation.controlBaseline.sha256 = legacyControlRef.sha256
  resealReceipt(legacy)
  const accepted = await validateRotationFixture(legacy)
  assert.equal(accepted.migrationRunnerDigest, NEXT_IMAGE)

  const foreign = makeReceiptHarness()
  const foreignAbort = bindPreActivationAbort(foreign)
  const foreignControlCore = { ...foreignAbort.control, candidateRevision: 'pdm-prod-foreign-candidate' }
  delete foreignControlCore.controlSha256
  const foreignControlRef = replaceJsonObject(foreign, foreignAbort.controlRef,
    { ...foreignControlCore, controlSha256: sha256(canonicalize(foreignControlCore)) })
  foreign.receipt.toolRotation.controlSnapshotRef = foreignControlRef
  foreign.receipt.toolRotation.controlBaseline.sha256 = foreignControlRef.sha256
  resealReceipt(foreign)
  await assert.rejects(() => validateRotationFixture(foreign), error => error?.code === 'TOOL_ROTATION_BASELINE_INVALID')
})

test('retains a sealed abort-backed tool rotation after a later application-only release', async () => {
  const retained = makeReceiptHarness({ baselineUsesRotation: true })
  bindPreActivationAbort(retained)
  retained.baseline.activeRevision = 'orgmaster-prod-successor'

  const accepted = await validateRotationFixture(retained, { readHistoricalBaseline: readFixtureHistoricalBaseline(retained) })
  assert.equal(accepted.migrationRunnerDigest, NEXT_IMAGE)

  const tampered = makeReceiptHarness({ baselineUsesRotation: true })
  bindPreActivationAbort(tampered)
  tampered.baseline.activeRevision = 'orgmaster-prod-successor'
  const original = tampered.jsonObjects.get(tampered.originalBaselineTerminalRef.uri).value
  replaceJsonObject(tampered, tampered.originalBaselineTerminalRef, resealReceiptValue({
    ...original,
    facts: { ...original.facts, candidateRevision: 'orgmaster-prod-detached' },
  }))
  await assert.rejects(() => validateRotationFixture(tampered, { readHistoricalBaseline: readFixtureHistoricalBaseline(tampered) }),
    error => error?.code === 'TOOL_ROTATION_BASELINE_INVALID')
})

test('accepts the exact DEV-057 ProJED profile append from 60 to 63 and rejects drift', () => {
  const transition = assertToolInfrastructureTransition(sourceFixture.root,
    sourceFixture.administrationAppendSourceRevision, sourceFixture.projedAppendSourceRevision)
  assert.equal(transition.disposition, DEV057_PROJED_RELEASE_MODE)
  assert.equal(assertToolInfrastructureTransition(sourceFixture.root,
    sourceFixture.baselineSourceRevision, sourceFixture.projedAppendSourceRevision).disposition, DEV057_PROJED_RELEASE_MODE)

  const firstMigrationHashDrift = commitProfileVariant(sourceFixture.projedAppendSourceRevision,
    profile => { profile.migrations.entries[60].sourceSha256 = 'f'.repeat(64) }, 'drift ProJED 065 source hash')
  const secondMigrationHashDrift = commitProfileVariant(sourceFixture.projedAppendSourceRevision,
    profile => { profile.migrations.entries[61].appliedSha256 = 'f'.repeat(64) }, 'drift ProJED 066 applied hash')
  const prefixDrift = commitProfileVariant(sourceFixture.projedAppendSourceRevision,
    profile => { profile.migrations.entries[0].sourceSha256 = 'f'.repeat(64) }, 'drift ProJED inherited prefix')
  const unexpectedFourthMigration = commitProfileVariant(sourceFixture.projedAppendSourceRevision,
    profile => { profile.migrations.entries.push({ order: 64, version: 'dev057-orgmaster-068', path: 'db/migrations/068_unapproved.sql', sourceSha256: 'a'.repeat(64), appliedSha256: 'b'.repeat(64) }) },
    'append unexpected ProJED migration')
  const runtimeDrift = commitProfileVariant(sourceFixture.projedAppendSourceRevision,
    profile => { profile.runtime.timeoutSeconds += 1 }, 'drift ProJED runtime profile')
  const nonRecipeDrift = commitNonRecipeVariant(sourceFixture.projedAppendSourceRevision,
    file => fs.appendFileSync(file, '\n# ProJED non-recipe infrastructure drift fixture\n'), 'drift ProJED non-recipe infrastructure')

  for (const revision of [firstMigrationHashDrift, secondMigrationHashDrift, prefixDrift,
    unexpectedFourthMigration, runtimeDrift, nonRecipeDrift]) {
    assertRotationCode(() => assertToolInfrastructureTransition(sourceFixture.root,
      sourceFixture.appendSourceRevision, revision), 'SOURCE_INPUT_DRIFT')
  }
})


test('external tool source permits only the exact 64-to-65 qualification suffix',()=>{
 const successor=commitProfileVariant(sourceFixture.projedAppendSourceRevision,profile=>{profile.migrations.entries.push(DEV057_EXTERNAL_MIGRATION)},'append reviewed external qualification')
 assert.equal(assertToolInfrastructureTransition(sourceFixture.root,sourceFixture.projedAppendSourceRevision,successor).disposition,DEV057_EXTERNAL_RELEASE_MODE)
 const drift=commitProfileVariant(successor,profile=>{profile.migrations.entries[64].appliedSha256='f'.repeat(64)},'reject altered external qualification')
 assertRotationCode(()=>assertToolInfrastructureTransition(sourceFixture.root,sourceFixture.projedAppendSourceRevision,drift),'SOURCE_INPUT_DRIFT')
})

test('governance tool append binds the exact 90-entry prefix and excludes separate ERP authority',()=>{
 const baseline=JSON.parse(fs.readFileSync(PRODUCTION_PROFILE_PATH,'utf8')).migrations.entries.slice(0,90)
 const before=commitProfileVariant(sourceFixture.rotationSourceRevision,profile=>{profile.migrations.entries=baseline},'governance 90-entry predecessor')
 const after=commitProfileVariant(before,profile=>{profile.migrations.entries=[...baseline,...GOVERNANCE_READ_ENTRIES]},'append five reviewed governance readers')
 assert.equal(assertToolInfrastructureTransition(sourceFixture.root,before,after).disposition,GOVERNANCE_READ_MODE)
 const drift=commitProfileVariant(after,profile=>{profile.migrations.entries[90].appliedSha256='0'.repeat(64)},'altered governance reader')
 assertRotationCode(()=>assertToolInfrastructureTransition(sourceFixture.root,before,drift),'SOURCE_INPUT_DRIFT')
 const mixed=commitProfileVariant(before,profile=>{profile.migrations.entries=[...baseline,...ERP_EXPENSE_ENTRIES,...GOVERNANCE_READ_ENTRIES]},'mixed ERP governance authority')
 assertRotationCode(()=>assertToolInfrastructureTransition(sourceFixture.root,before,mixed),'SOURCE_INPUT_DRIFT')
})

test('login performance tool rotation permits only the sealed prefix plus reviewed migrations',()=>{
 const baseline=JSON.parse(fs.readFileSync(PRODUCTION_PROFILE_PATH,'utf8')).migrations.entries.slice(0,LOGIN_APPEND_START)
 const before=commitProfileVariant(sourceFixture.rotationSourceRevision,p=>{p.migrations.entries=baseline},'login performance predecessor')
 const after=commitProfileVariant(before,p=>{p.migrations.entries=[...baseline,...LOGIN_PERFORMANCE_PENDING]},'login performance exact successor')
 assert.equal(assertToolInfrastructureTransition(sourceFixture.root,before,after).disposition,LOGIN_PERFORMANCE_MODE)
 for(const index of [0,104,...LOGIN_PERFORMANCE_ENTRIES.map(entry=>entry.order-1)]) {
  const drift=commitProfileVariant(after,p=>{p.migrations.entries[index].appliedSha256='0'.repeat(64)},'login performance hash drift '+index)
  assertRotationCode(()=>assertToolInfrastructureTransition(sourceFixture.root,before,drift),'SOURCE_INPUT_DRIFT')
 }
 const runtime=commitProfileVariant(after,p=>{p.runtime.timeoutSeconds+=1},'login performance runtime drift')
 assertRotationCode(()=>assertToolInfrastructureTransition(sourceFixture.root,before,runtime),'SOURCE_INPUT_DRIFT')
 const extra=commitProfileVariant(after,p=>{p.migrations.entries.push({...LOGIN_PERFORMANCE_ENTRIES.at(-1),order:p.migrations.entries.length+1})},'unreviewed login suffix')
 assertRotationCode(()=>assertToolInfrastructureTransition(sourceFixture.root,before,extra),'SOURCE_INPUT_DRIFT')
})

test('AI tool transition requires the exact published prefix, runtime values and unchanged migration target', () => {
  const current = productionProfile()
  const before = commitProfileVariant(sourceFixture.rotationSourceRevision, p => {
    for (const k of Object.keys(p)) delete p[k]
    Object.assign(p, structuredClone(current))
    p.migrations.entries = current.migrations.entries.slice(0, 116)
    p.environment.requiredPlainEnvironmentNames = p.environment.requiredPlainEnvironmentNames.filter(k => !Object.hasOwn(AI_PRODUCTION_ENV, k))
    for (const key of Object.keys(AI_PRODUCTION_ENV)) delete p.environment.fixedValues[key]
  }, 'prior non-AI profile')
  const after = commitProfileVariant(before, p => Object.assign(p, current), 'AI runtime and migration pair')
  assert.equal(assertToolInfrastructureTransition(sourceFixture.root, before, after).disposition, AI_CONNECTION_MODE)
  for (const mutate of [
    p => { p.environment.fixedValues.ORGMASTER_AI_PLATFORM_SERVICE_SUBJECT = 'wrong' },
    p => { p.migrations.jobName = 'wrong' },
    p => { p.migrations.entries[116].sourceSha256 = '0'.repeat(64) },
  ]) {
    const drift = commitProfileVariant(after, mutate, 'reject AI source drift')
    assertRotationCode(() => assertToolInfrastructureTransition(sourceFixture.root, before, drift), 'SOURCE_INPUT_DRIFT')
  }
})
