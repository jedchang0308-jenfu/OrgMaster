import { spawnSync } from 'node:child_process'
import {normalizeCatalogPackagingResourceTree} from './dev070-catalog-packaging-inputs.mjs'
import { DEV057_PRINCIPAL_SMOKE_BLOBS, DEV057_PRINCIPAL_SMOKE_RECIPE, gitBlobOid, isDev057PrincipalSmokeBlobTransition } from './dev057-principal-smoke-transition.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { canonicalize, sha256, assertImmutableRef, assertControllerImageResolutionProof, releasePaths } from './dev012-owner-release-runtime.mjs'
import { principalOnlyRollbackRevision } from './dev057-principal-only-release.mjs'
import { assertDev040ReleaseIntent } from './dev040-orgmaster-independent-release.mjs'
import { validateReauthReceipt, EXPECTED } from './dev057-smoke-credential-reauth.mjs'
import { validateSharedSmokeCredentialEvidence } from './dev057-shared-smoke-credential-evidence.mjs'

const H64 = /^[a-f0-9]{64}$/u
const INFRA_PROFILE = 'config/release/dev040-production-release-infra-plan.json'
const RUNNER_DOCKER = 'infra/google-cloud/dev-040-production-release/migration-runner.Dockerfile'
const CONTROLLER_ROOT = 'tools/dev-040/abort-controller'
const RECIPE = 'infra/google-cloud/dev-040-production-release/candidate-smoke.tf'
const INFRA_ROOT = 'infra/google-cloud/dev-040-production-release'
const REUSE_SCHEMA = 'jenfu.dev012.app-infra-reuse-receipt.v1'
export const SMOKE_WORKFLOW_CONTRACT_CORRECTION_PROFILE = 'APP_INFRA_SMOKE_WORKFLOW_CONTRACT_CORRECTION'
export const MAX_SMOKE_REUSE_CHAIN_DEPTH = 32
function fail(code) { throw Object.assign(new Error(code), { code }) }
const same = (a, b) => canonicalize(a) === canonicalize(b)

export function assertPublishedSmokeRotationAdvance(publishedVersion, rotation) {
  const nextVersion = rotation?.candidateSmokeRefreshTokenSecretVersion
  const proof = rotation?.smokeRotation
  if (![publishedVersion, nextVersion].every(version => /^[1-9][0-9]*$/u.test(version ?? '') &&
      Number.isSafeInteger(Number(version)))) fail('SMOKE_REUSE_CHAIN_ROTATION_DRIFT')
  const direct = Number(nextVersion) === Number(publishedVersion) + 1
  const chained = Number(nextVersion) === Number(publishedVersion) + 2 &&
    proof?.previousVersion === publishedVersion && proof.nextVersion === nextVersion &&
    typeof proof.credentialPredecessorRef?.uri === 'string' && H64.test(proof.credentialPredecessorRef?.sha256 ?? '')
  if (!direct && !chained) fail('SMOKE_REUSE_CHAIN_ROTATION_DRIFT')
  return { previousVersion: publishedVersion, nextVersion, chained }
}
function gitIsAncestor(root, ancestor, descendant) {
  if (!/^[a-f0-9]{40}$/u.test(ancestor ?? '') || !/^[a-f0-9]{40}$/u.test(descendant ?? '')) return false
  const result = spawnSync('git', ['merge-base', '--is-ancestor', ancestor, descendant],
    { cwd: root, windowsHide: true, stdio: ['ignore', 'ignore', 'ignore'] })
  if (result.error) fail('SMOKE_ROTATION_CREDENTIAL_CHAIN_SOURCE_INVALID')
  return result.status === 0
}
export function readReleaseSourceFile(root, revision, file) {
  if (!/^[a-f0-9]{40}$/u.test(revision ?? '') || !/^[A-Za-z0-9._/-]+$/u.test(file ?? '') || file.includes('..')) fail('SMOKE_ROTATION_SOURCE_INVALID')
  const result = spawnSync('git', ['show', revision + ':' + file], { cwd: root, encoding: null, windowsHide: true })
  if (result.status !== 0 || !result.stdout?.length) fail('SMOKE_ROTATION_SOURCE_MISSING')
  return result.stdout
}
function assertOwner(profile) {
  if (profile?.application?.id !== EXPECTED.ownerApplicationId || profile.application.repository !== EXPECTED.repository ||
      profile.application.branch !== 'master' || profile.target?.projectId !== EXPECTED.projectId || profile.target.region !== 'asia-east1' ||
      profile.target.canonicalOrigin !== EXPECTED.ownerCanonicalOrigin || profile.artifact?.releaseBucket !== EXPECTED.releaseBucket ||
      profile.verification?.candidateWorkflowName !== 'orgmaster-prod-candidate-smoke' ||
      profile.verification.candidateRefreshTokenSecretId !== EXPECTED.secretId ||
      profile.verification.candidateSmokeMode !== 'WORKFLOWS_INTERNAL_OIDC_V2_PRINCIPAL_SSO') fail('SMOKE_ROTATION_OWNER_INVALID')
}
function sealedInfra(value, profile) {
  const { receiptSha256, ...core } = value ?? {}
  if (value?.schemaVersion !== 'jenfu.dev012.app-infra-receipt.v1' || value.ownerApplicationId !== profile.application.id ||
      value.projectId !== profile.target.projectId || value.region !== profile.target.region || value.status !== 'APPLIED' ||
      !/^[a-f0-9]{40}$/u.test(value.sourceRevision ?? '') ||
      value.releaseAuthority !== true || value.evidenceScope !== 'PRODUCTION_PROVIDER' || !H64.test(receiptSha256 ?? '') ||
      receiptSha256 !== sha256(canonicalize(core))) fail('SMOKE_ROTATION_INFRA_INVALID')
}
function executablePaths(read) {
  const copies = (file, prefix = '') => read(file).toString('utf8').split(/\r?\n/u)
    .filter((line) => line.startsWith('COPY ')).flatMap((line) => line.slice(5).trim().split(/\s+/u).slice(0, -1))
    .map((file) => prefix + file)
  const paths = [...new Set([RUNNER_DOCKER, ...copies(RUNNER_DOCKER), CONTROLLER_ROOT + '/Dockerfile',
    ...copies(CONTROLLER_ROOT + '/Dockerfile', CONTROLLER_ROOT + '/')])].sort()
  if (paths.some((file) => !/^[A-Za-z0-9._/-]+$/u.test(file) || file.includes('..'))) fail('SMOKE_ROTATION_EXECUTABLE_CHANGED')
  return paths
}
// Resolve only the historical apply-time predecessor. The caller keeps its latest
// released baseline and current control CAS; historical snapshots never select it.
async function smokeRotationAppliedPredecessor({ root, profile, transport, intent, baseline,
  rotation, readSourceFile, readInfrastructureTree, sourceReuse, predecessor = null, rotationHistoryDepth = 0 }) {
  if (!Number.isSafeInteger(rotationHistoryDepth) || rotationHistoryDepth < 0 ||
      rotationHistoryDepth > MAX_SMOKE_REUSE_CHAIN_DEPTH) fail('SMOKE_REUSE_CHAIN_DEPTH_EXCEEDED')
  const readRef = async (ref) => {
    assertImmutableRef(ref, EXPECTED.releaseBucket, ['receipts'])
    const result = await transport.readJson(ref, EXPECTED.releaseBucket, ['receipts'])
    if (!same(result.ref, ref) || !Buffer.isBuffer(result.bytes) || sha256(result.bytes) !== ref.sha256 ||
        !same(JSON.parse(result.bytes.toString('utf8')), result.value)) fail('SMOKE_REUSE_CHAIN_REF_INVALID')
    return result.value
  }
  if (predecessor) {
    sealedInfra(predecessor.receipt, profile)
    if (predecessor.receipt.toolRotation?.schemaVersion !== 'orgmaster.ordinary-tool-image-rotation.v1' ||
        !same(predecessor.receiptRef, rotation.smokeRotation?.toolRotationRef ?? predecessor.receiptRef) ||
        predecessor.continuationEvidence?.candidateSmokeRefreshTokenSecretVersion == null) fail('SMOKE_ROTATION_TOOL_PREDECESSOR_INVALID')
    return { ...predecessor.receipt, receiptRef: predecessor.receiptRef,
      candidateSmokeRefreshTokenSecretVersion: predecessor.continuationEvidence.candidateSmokeRefreshTokenSecretVersion }
  }
  const assertReleased = async (releaseIntent, intentRef, revision) => {
    const uri = releasePaths(profile, releaseIntent, intentRef.sha256).terminal
    const result = await transport.readBytes(uri, { prefixes: ['receipts'] })
    assertImmutableRef(result.ref, EXPECTED.releaseBucket, ['receipts'])
    if (result.ref.uri !== uri || !Buffer.isBuffer(result.bytes) || sha256(result.bytes) !== result.ref.sha256) fail('SMOKE_REUSE_CHAIN_REF_INVALID')
    const terminal = JSON.parse(result.bytes.toString('utf8'))
    const { receiptSha256, ...core } = terminal
    if (receiptSha256 !== sha256(canonicalize(core)) || terminal.schemaVersion !== 'jenfu.dev012.stage-receipt.v1' ||
        terminal.ownerApplicationId !== profile.application.id || terminal.releaseId !== releaseIntent.releaseId ||
        terminal.sourceRevision !== releaseIntent.sourceRevision || terminal.stage !== 'terminal' || terminal.status !== 'PASS' ||
        terminal.facts?.result !== 'RELEASED' || terminal.facts.remainingHumanAction !== 0 ||
        terminal.facts.candidateRevision !== revision) fail('SMOKE_REUSE_CHAIN_RELEASE_INVALID')
  }
  const assertReleasedIntent = async (releaseIntent, intentRef, revision) => {
    if (!same(await readRef(intentRef), releaseIntent)) fail('SMOKE_REUSE_CHAIN_SOURCE_INVALID')
    assertDev040ReleaseIntent(releaseIntent, profile)
    const lock = await readRef(releaseIntent.sourceLockRef)
    assertReuseSourceLock(lock, profile)
    if (lock.releaseId !== releaseIntent.releaseId || lock.sourceRevision !== releaseIntent.sourceRevision ||
        lock.sourceSha256 !== releaseIntent.sourceSha256 ||
        lock.migrationManifestSha256 !== releaseIntent.migrationManifestSha256) fail('SMOKE_REUSE_CHAIN_SOURCE_INVALID')
    await assertReleased(releaseIntent, intentRef, revision)
  }
  const resolveRotationBaseline = async (targetRef, releaseIntent, intentRef, revision) => {
    assertImmutableRef(targetRef, EXPECTED.releaseBucket, ['receipts'])
    const visitedIntents = new Set()
    let current = releaseIntent, currentRef = intentRef, expectedRevision = revision
    for (let depth = 0; depth <= MAX_SMOKE_REUSE_CHAIN_DEPTH; depth += 1) {
      if (visitedIntents.has(currentRef.uri)) fail('SMOKE_REUSE_CHAIN_CYCLE')
      visitedIntents.add(currentRef.uri)
      await assertReleasedIntent(current, currentRef, expectedRevision)
      if (same(currentRef, targetRef)) return currentRef
      if (depth === MAX_SMOKE_REUSE_CHAIN_DEPTH) fail('SMOKE_REUSE_CHAIN_DEPTH_EXCEEDED')
      if (!current.baselineIntentRef) fail('SMOKE_REUSE_CHAIN_SOURCE_INVALID')
      expectedRevision = current.previousRevision
      currentRef = current.baselineIntentRef
      current = await readRef(currentRef)
    }
    fail('SMOKE_REUSE_CHAIN_SOURCE_INVALID')
  }
  // A new applied credential rotation may follow a released source-reuse
  // baseline. Validate that baseline's original anchored rotation and its whole
  // released history first. It is the apply-time predecessor, never a replacement
  // for the current production baseline or its control CAS.
  const publishedInfra = await readRef(baseline.intent.infraReceiptRef)
  if (publishedInfra.schemaVersion === REUSE_SCHEMA &&
      !same(publishedInfra.reusedInfraReceiptRef, intent.infraReceiptRef)) {
    const publishedRotation = await readRef(publishedInfra.reusedInfraReceiptRef)
    sealedInfra(publishedRotation, profile)
    // Descend only through adjacent, strictly older numeric versions and state.
    // A sealed but cyclic/nonmonotonic history cannot trigger unbounded recursion.
    assertPublishedSmokeRotationAdvance(publishedRotation.candidateSmokeRefreshTokenSecretVersion, rotation)
    if (!Number.isSafeInteger(rotation.stateSerial) || !Number.isSafeInteger(publishedRotation.stateSerial) ||
        rotation.stateSerial <= publishedRotation.stateSerial || rotation.stateLineage !== publishedRotation.stateLineage)
      fail('SMOKE_REUSE_CHAIN_ROTATION_DRIFT')
    await assertAppliedSmokeRotation({ root, profile, transport,
      intent: { ...intent, infraReceiptRef: publishedInfra.reusedInfraReceiptRef },
      values: { infra: publishedRotation }, baseline, readSourceFile,
      readInfrastructureTree, sourceReuse: true, rotationHistoryDepth: rotationHistoryDepth + 1 })
    return publishedRotation
  }
  let currentIntent = baseline.intent, currentIntentRef = intent.baselineIntentRef
  let expectedActiveRevision = baseline.activeRevision
  let ref = currentIntent.infraReceiptRef
  const visited = new Set()
  let depth = 0
  let tree, executable, addresses
  while (true) {
    assertImmutableRef(ref, EXPECTED.releaseBucket, ['receipts'])
    if (visited.has(ref.uri)) fail('SMOKE_REUSE_CHAIN_CYCLE')
    visited.add(ref.uri)
    const value = await readRef(ref)
    if (value.schemaVersion !== REUSE_SCHEMA) {
      sealedInfra(value, profile)
      // A released application may retain an older applied image or smoke receipt.
      // Its source is historical provider provenance, not the released app source.
      const historicalProviderSource = value.sourceRevision !== currentIntent.sourceRevision &&
        ['APP_INFRA_IMAGE_ROTATION', 'APP_INFRA_SMOKE_CREDENTIAL_ROTATION'].includes(value.mutationProfile)
      if (value.sourceRevision !== currentIntent.sourceRevision && !historicalProviderSource) fail('SMOKE_REUSE_CHAIN_SOURCE_INVALID')
      if (depth || historicalProviderSource) {
        const expectedTree = tree ?? readInfrastructureTree(root, intent.sourceRevision)
        if (!expectedTree.equals(readInfrastructureTree(root, value.sourceRevision))
          || (historicalProviderSource && !expectedTree.equals(readInfrastructureTree(root, currentIntent.sourceRevision)))) fail('SMOKE_REUSE_CHAIN_INPUT_DRIFT')
        await assertReleasedIntent(currentIntent, currentIntentRef, expectedActiveRevision)
      }
      const rotationBaselineIntentRef = rotation.smokeRotation?.baselineIntentRef &&
        !same(rotation.smokeRotation.baselineIntentRef, currentIntentRef)
        ? sourceReuse
          ? await resolveRotationBaseline(rotation.smokeRotation.baselineIntentRef, currentIntent, currentIntentRef, expectedActiveRevision)
          : fail('SMOKE_REUSE_CHAIN_SOURCE_INVALID')
        : currentIntentRef
      if (value.mutationProfile === 'APP_INFRA_SMOKE_CREDENTIAL_ROTATION') {
        const toolRef = value.smokeRotation?.toolRotationRef
        const currentToolRef = rotation.smokeRotation?.toolRotationRef ?? toolRef
        if (!same(toolRef, currentToolRef) || !/^gs:\/\/jenfu-platform-prod-orgmaster-release\/receipts\/tool-rotations\/[a-f0-9]{40}\/app-infra\.json$/u.test(toolRef?.uri ?? '')) {
          fail('SMOKE_ROTATION_TOOL_PREDECESSOR_INVALID')
        }
        const tool = await readRef(toolRef)
        sealedInfra(tool, profile)
        if (tool.mutationProfile !== 'APP_INFRA_IMAGE_ROTATION') fail('SMOKE_ROTATION_TOOL_PREDECESSOR_INVALID')
        return { ...tool, receiptRef: toolRef,
          candidateSmokeRefreshTokenSecretVersion: value.candidateSmokeRefreshTokenSecretVersion,
          rotationBaselineIntentRef }
      }
      return { ...value, receiptRef: ref, rotationBaselineIntentRef }
    }
    if (!sourceReuse) fail('SMOKE_ROTATION_INFRA_INVALID')
    if (++depth > MAX_SMOKE_REUSE_CHAIN_DEPTH) fail('SMOKE_REUSE_CHAIN_DEPTH_EXCEEDED')
    if (!tree) {
      tree = readInfrastructureTree(root, intent.sourceRevision)
      executable = executablePaths((file) => readSourceFile(root, intent.sourceRevision, file))
        .map((file) => ({ path: file, sha256: sha256(readSourceFile(root, intent.sourceRevision, file)) }))
      const plan = JSON.parse(readSourceFile(root, intent.sourceRevision, INFRA_PROFILE))
      addresses = [...plan.stageA, ...plan.stageBAdditional].sort()
    }
    if (!same(await readRef(currentIntentRef), currentIntent)) fail('SMOKE_REUSE_CHAIN_SOURCE_INVALID')
    assertDev040ReleaseIntent(currentIntent, profile)
    const lock = await readRef(value.sourceLockRef)
    assertSmokeInfraReuseReceipt({ receipt: value, profile, sourceLock: lock, intent: currentIntent })
    const publishedLock = await readRef(currentIntent.sourceLockRef)
    assertReuseSourceLock(publishedLock, profile)
    if (lock.releaseId !== value.releaseId || publishedLock.releaseId !== currentIntent.releaseId ||
        publishedLock.migrationManifestSha256 !== currentIntent.migrationManifestSha256 || !same(currentIntent.infraReceiptRef, ref) ||
        !['sourceRevision', 'sourceSha256', 'sourceTree'].every(field => same(publishedLock[field], value[field]))) fail('SMOKE_REUSE_CHAIN_SOURCE_INVALID')
    await assertReleased(currentIntent, currentIntentRef, expectedActiveRevision)
    if (!same(value.reusedInfraReceiptRef, intent.infraReceiptRef)) {
      // This released parent belongs to the preceding rotation. Verify its entire
      // era against that anchor, without changing the actual current baseline.
      return smokeRotationAppliedPredecessor({ root, profile, transport,
        intent: { ...intent, baselineIntentRef: currentIntentRef },
        baseline: { intent: currentIntent, activeRevision: expectedActiveRevision },
        rotation, readSourceFile, readInfrastructureTree, sourceReuse: true,
        rotationHistoryDepth: rotationHistoryDepth + 1 })
    }
    if (value.reusedSourceRevision !== rotation.sourceRevision ||
        value.candidateSmokeRefreshTokenSecretVersion !== rotation.candidateSmokeRefreshTokenSecretVersion ||
        value.appliedObservedAt !== rotation.observedAt ||
        ['foundationManifestSha256', 'migrationRunnerDigest', 'controllerImageDigest', 'terraformAddressCount', 'terraformAddressesSha256',
          'stateLineage', 'stateSerial', 'stateJsonSha256', 'outputManifestSha256', 'credentialEvidenceRef']
          .some(field => !same(value[field], rotation[field])) || value.backendBucket !== 'tfstate-jenfu-platform-prod' ||
        value.backendKey !== profile.state.backendKey || value.terraformAddressCount !== addresses.length ||
        value.terraformAddressesSha256 !== sha256(canonicalize(addresses))) fail('SMOKE_REUSE_CHAIN_ROTATION_DRIFT')
    const layerExecutable = executablePaths((file) => readSourceFile(root, value.sourceRevision, file))
      .map((file) => ({ path: file, sha256: sha256(readSourceFile(root, value.sourceRevision, file)) }))
    if (!same(layerExecutable, executable) || value.executableInputCount !== executable.length ||
        value.executableInputsSha256 !== sha256(canonicalize(executable)) || value.infrastructureInputsSha256 !== sha256(tree) ||
        !tree.equals(readInfrastructureTree(root, value.sourceRevision)) ||
        !same(JSON.parse(readSourceFile(root, value.sourceRevision, INFRA_PROFILE)), JSON.parse(readSourceFile(root, intent.sourceRevision, INFRA_PROFILE))) ||
        value.providerReadback.workflowSourceSha256 !== sha256(expectedSmokeWorkflowSource({ root, profile,
          sourceRevision: value.sourceRevision, version: value.candidateSmokeRefreshTokenSecretVersion, readSourceFile }))) fail('SMOKE_REUSE_CHAIN_INPUT_DRIFT')
    if (visited.has(value.priorInfraReceiptRef.uri)) fail('SMOKE_REUSE_CHAIN_CYCLE')
    const parentIntent = await readRef(value.baselineIntentRef)
    assertDev040ReleaseIntent(parentIntent, profile)
    if (!same(value.priorInfraReceiptRef, parentIntent.infraReceiptRef)) fail('SMOKE_REUSE_CHAIN_REF_INVALID')
    expectedActiveRevision = currentIntent.previousRevision
    currentIntent = parentIntent; currentIntentRef = value.baselineIntentRef; ref = value.priorInfraReceiptRef
  }
}

// Reconstruct the single unapplied-to-traffic Workflow step from the sealed
// abort. There is no operator-supplied alternative baseline or new release.
export async function readAbortedSmokeStep({ root, profile, transport, baselineIntentRef, baseline, head,
  predecessor, previousVersion, binding, readSourceFile, readInfrastructureTree }) {
  const control = await validateSmokeControl({ profile, transport, baselineIntentRef, baseline, head })
  const bucket = profile.artifact.releaseBucket
  if (control.result !== 'PRE_ACTIVATION_ABORTED' || !control.rollbackRef || !binding ||
      !predecessor?.receipt?.toolRotation) fail('SMOKE_ABORT_CHAIN_INVALID')
  const load = async ref => {
    assertImmutableRef(ref, bucket, ['receipts'])
    const row = await transport.readJson(ref, bucket, ['receipts'])
    if (!same(row.ref, ref) || sha256(row.bytes) !== ref.sha256 ||
        !same(JSON.parse(row.bytes.toString('utf8')), row.value)) fail('SMOKE_ABORT_CHAIN_INVALID')
    return row.value
  }
  const attempt = await load(control.attemptIntentRef)
  assertDev040ReleaseIntent(attempt, profile)
  const rollback = await load(control.rollbackRef)
  const released = await load(baseline.intent.infraReceiptRef)
  sealedInfra(released, profile)
  const applied = await load(attempt.infraReceiptRef)
  const proof = applied.smokeRotation
  const tool = predecessor.receipt.toolRotation
  if (rollback.facts?.databaseDisposition !== 'UNCHANGED_VERIFIED' ||
      released.mutationProfile !== 'APP_INFRA_SMOKE_CREDENTIAL_ROTATION' ||
      !same(tool.baselineInfraRef, baseline.intent.infraReceiptRef) || !same(tool.baselineIntentRef, baselineIntentRef) ||
      !same(proof?.toolRotationRef, predecessor.receiptRef) || !proof?.platformCredentialRef ||
      proof.previousVersion !== released.candidateSmokeRefreshTokenSecretVersion ||
      proof.previousVersion !== predecessor.continuationEvidence.candidateSmokeRefreshTokenSecretVersion ||
      proof.nextVersion !== previousVersion || applied.candidateSmokeRefreshTokenSecretVersion !== previousVersion ||
      !gitIsAncestor(root, applied.sourceRevision, attempt.sourceRevision)) fail('SMOKE_ABORT_CHAIN_INVALID')
  assertPublishedSmokeRotationAdvance(proof.previousVersion, applied)
  const oldIdentity = await load(applied.credentialEvidenceRef)
  if (!Number.isSafeInteger(oldIdentity.platformCredentialBinding?.authTime) ||
      !Number.isSafeInteger(binding.authTime) || binding.authTime <= oldIdentity.platformCredentialBinding.authTime ||
      binding.receiptSha256 === oldIdentity.platformCredentialBinding.receiptSha256) fail('SMOKE_ABORT_CHAIN_INVALID')
  await assertAppliedSmokeRotation({ root, profile, transport, intent: attempt, values: { infra: applied },
    baseline, predecessor, sourceReuse: true, readSourceFile, readInfrastructureTree })
  return { applied, workflow: await load(proof.providerWorkflowAfterRef) }
}

export function assertAbortedSmokeState(step, state, workflow) {
  if (step && (state?.stateMeta?.serial !== step.applied.stateSerial ||
      state.stateMeta.lineage !== step.applied.stateLineage ||
      state.manifest?.source_revision !== step.applied.sourceRevision ||
      !same(step.workflow, workflow))) fail('SMOKE_ABORT_STATE_DRIFT')
}

async function assertAppliedSmokeRotation({ root, profile, transport, intent, values, baseline,
  readSourceFile = readReleaseSourceFile, readInfrastructureTree = readSmokeReuseInfrastructureTree, nowMs = Date.now(), sourceReuse = false, predecessor = null, rotationHistoryDepth = 0 }) {
  assertOwner(profile)
  assertImmutableRef(intent.infraReceiptRef, EXPECTED.releaseBucket, ['receipts/releases'])
  if (!/^gs:\/\/jenfu-platform-prod-orgmaster-release\/receipts\/releases\/[A-Z0-9][A-Z0-9-]{5,63}\/app-infra\.json$/u.test(intent.infraReceiptRef.uri)) fail('SMOKE_ROTATION_REF_INVALID')
  const rotation = (await transport.readJson(intent.infraReceiptRef, EXPECTED.releaseBucket)).value
  sealedInfra(rotation, profile)
  const prior = await smokeRotationAppliedPredecessor({ root, profile, transport, intent, baseline, rotation,
    readSourceFile, readInfrastructureTree, sourceReuse, predecessor, rotationHistoryDepth })
  const rotationKeys = ['schemaVersion', 'ownerApplicationId', 'projectId', 'region', 'sourceRevision', 'foundationManifestSha256',
    'migrationRunnerDigest', 'controllerImageDigest', 'terraformAddressCount', 'terraformAddressesSha256', 'binaryPlanSha256',
    'planJsonSha256', 'stateLineage', 'stateSerial', 'stateJsonSha256', 'outputManifestSha256', 'mutationProfile',
    'candidateSmokeRefreshTokenSecretVersion', 'credentialEvidenceRef', 'status', 'releaseAuthority', 'evidenceScope', 'observedAt', 'receiptSha256']
  if (rotation.platformCredentialRef) rotationKeys.push('platformCredentialRef')
  if (rotation.smokeRotation) rotationKeys.push('smokeRotation')
  if (!same(Object.keys(rotation).sort(), rotationKeys.sort())) fail('SMOKE_ROTATION_INFRA_SHAPE_INVALID')
  if (!same(rotation, values.infra) || (!sourceReuse && rotation.sourceRevision !== intent.sourceRevision) ||
      rotation.mutationProfile !== 'APP_INFRA_SMOKE_CREDENTIAL_ROTATION') fail('SMOKE_ROTATION_INFRA_INVALID')
  for (const field of ['foundationManifestSha256', 'migrationRunnerDigest', 'controllerImageDigest', 'terraformAddressCount', 'terraformAddressesSha256', 'stateLineage']) {
    if (!same(rotation[field], prior[field])) fail('SMOKE_ROTATION_INFRA_DRIFT')
  }
  if (profile.artifact.migrationRunnerUri !== 'asia-east1-docker.pkg.dev/jenfu-platform-prod/orgmaster-release/orgmaster-migration-runner' ||
      !/^asia-east1-docker\.pkg\.dev\/jenfu-platform-prod\/orgmaster-release\/orgmaster-migration-runner@sha256:[a-f0-9]{64}$/u.test(rotation.migrationRunnerDigest ?? '') ||
      !/^asia-east1-docker\.pkg\.dev\/jenfu-platform-prod\/orgmaster-release\/orgmaster-abort-controller@sha256:[a-f0-9]{64}$/u.test(rotation.controllerImageDigest ?? '') ||
      !Number.isSafeInteger(rotation.stateSerial) || !Number.isSafeInteger(prior.stateSerial) || rotation.stateSerial <= prior.stateSerial ||
      !/^[a-f0-9-]{20,}$/iu.test(rotation.stateLineage ?? '') ||
      ['foundationManifestSha256', 'terraformAddressesSha256', 'binaryPlanSha256', 'planJsonSha256', 'stateJsonSha256', 'outputManifestSha256'].some((key) => !H64.test(rotation[key] ?? ''))) fail('SMOKE_ROTATION_INFRA_INVALID')
  const read = (revision, file) => readSourceFile(root, revision, file)
  const beforeProfile = JSON.parse(read(predecessor ? prior.sourceRevision : baseline.intent.sourceRevision, INFRA_PROFILE))
  const afterProfile = JSON.parse(read(intent.sourceRevision, INFRA_PROFILE))
  const addresses = [...(afterProfile.stageA ?? []), ...(afterProfile.stageBAdditional ?? [])].sort()
  if (!same(beforeProfile, afterProfile) || !same(JSON.parse(read(prior.sourceRevision, INFRA_PROFILE)), afterProfile) ||
      afterProfile.schemaVersion !== 'jenfu.dev040.production-release-infra-plan.v2' || afterProfile.ownerApplicationId !== EXPECTED.ownerApplicationId ||
      afterProfile.projectId !== EXPECTED.projectId || afterProfile.region !== profile.target.region || afterProfile.backendKey !== profile.state.backendKey ||
      !addresses.length || new Set(addresses).size !== addresses.length || addresses.some((address) => typeof address !== 'string') ||
      rotation.terraformAddressCount !== addresses.length || rotation.terraformAddressesSha256 !== sha256(canonicalize(addresses))) fail('SMOKE_ROTATION_ADDRESS_SET_INVALID')
  const oldRead = (file) => read(predecessor ? prior.sourceRevision : baseline.intent.sourceRevision, file)
  const newRead = (file) => read(intent.sourceRevision, file)
  const priorRead = (file) => read(prior.sourceRevision, file)
  const rotationRead = (file) => read(rotation.sourceRevision, file)
  const paths = executablePaths(newRead)
  if (!same(paths, executablePaths(oldRead)) || !same(paths, executablePaths(priorRead)) || !same(paths, executablePaths(rotationRead)) ||
      paths.some((file) => !oldRead(file).equals(newRead(file)) || !priorRead(file).equals(newRead(file)) || !rotationRead(file).equals(newRead(file)))) fail('SMOKE_ROTATION_EXECUTABLE_CHANGED')
  const credentialRef = rotation.credentialEvidenceRef
  const platformCredentialRef = rotation.platformCredentialRef ?? rotation.smokeRotation?.platformCredentialRef ?? null
  if (rotation.smokeRotation && !same(rotation.smokeRotation.platformCredentialRef ?? null, platformCredentialRef)) {
    fail('SMOKE_ROTATION_CREDENTIAL_CHAIN_INVALID')
  }
  const sharedCredential = platformCredentialRef !== null
  assertImmutableRef(credentialRef, EXPECTED.releaseBucket,
    [sharedCredential ? 'receipts/identity' : 'receipts/credential-reauth'])
  const credential = (await transport.readJson(credentialRef, EXPECTED.releaseBucket,
    [sharedCredential ? 'receipts/identity' : 'receipts/credential-reauth'])).value
  let sharedEvidence = null
  if (sharedCredential) {
    assertImmutableRef(platformCredentialRef, 'jenfu-platform-prod-platform-release', ['receipts/credential-reauth'])
    const platformCredential = (await transport.readJson(platformCredentialRef,
      'jenfu-platform-prod-platform-release', ['receipts/credential-reauth'])).value
    sharedEvidence = validateSharedSmokeCredentialEvidence({ identity: credential, platformCredential, nowMs })
  }
  const observedAtMs = Date.parse(rotation.observedAt)
  if (!Number.isFinite(observedAtMs) || observedAtMs > nowMs + 30000 || observedAtMs < Date.parse(credential.observedAt)) fail('SMOKE_ROTATION_APPLY_TIME_INVALID')
  // Revalidate the original completed mutation or the single shared identity synchronization,
  // not permission for another credential mutation now.
  if (!sharedCredential) validateReauthReceipt(credential, { sourceRevision: rotation.sourceRevision,
    expectedPreviousVersion: credential.secret?.previousVersion,
    expectedNewVersion: rotation.candidateSmokeRefreshTokenSecretVersion, nowMs: observedAtMs })
  const credentialPredecessorRef = rotation.smokeRotation?.credentialPredecessorRef ?? null
  if (sharedCredential && credentialPredecessorRef) fail('SMOKE_ROTATION_CREDENTIAL_CHAIN_INVALID')
  let previousVersion = sharedCredential ? sharedEvidence.previousVersion : credential.secret.previousVersion
  let nextVersion = sharedCredential ? sharedEvidence.nextVersion : credential.secret.newVersion
  let versionChain = sharedCredential ? sharedEvidence.versionChain : [credential.secret.previousVersion, credential.secret.newVersion]
  if (credentialPredecessorRef) {
    assertImmutableRef(credentialPredecessorRef, EXPECTED.releaseBucket, ['receipts/credential-reauth'])
    const predecessorRead = await transport.readJson(credentialPredecessorRef, EXPECTED.releaseBucket, ['receipts/credential-reauth'])
    if (!same(predecessorRead.ref, credentialPredecessorRef)) fail('SMOKE_ROTATION_CREDENTIAL_CHAIN_REF_INVALID')
    const predecessorCredential = predecessorRead.value
    const predecessorObservedAt = Date.parse(predecessorCredential.observedAt)
    validateReauthReceipt(predecessorCredential, { sourceRevision: predecessorCredential.sourceRevision,
      expectedPreviousVersion: predecessorCredential.secret?.previousVersion,
      expectedNewVersion: predecessorCredential.secret?.newVersion, nowMs: predecessorObservedAt })
    if (!Number.isFinite(predecessorObservedAt) || predecessorObservedAt > Date.parse(credential.authenticatedAt) ||
        !gitIsAncestor(root, predecessorCredential.sourceRevision, rotation.sourceRevision) ||
        predecessorCredential.secret.newVersion !== credential.secret.previousVersion ||
        predecessorCredential.identityPairSha256 !== credential.identityPairSha256 ||
        predecessorCredential.principalId !== credential.principalId || predecessorCredential.employeeId !== credential.employeeId) {
      fail('SMOKE_ROTATION_CREDENTIAL_CHAIN_INVALID')
    }
    previousVersion = predecessorCredential.secret.previousVersion
    versionChain = [predecessorCredential.secret.previousVersion, predecessorCredential.secret.newVersion, credential.secret.newVersion]
  }
  if (prior.candidateSmokeRefreshTokenSecretVersion != null &&
      prior.candidateSmokeRefreshTokenSecretVersion !== previousVersion) {
    const providerBoundPrevious = rotation.smokeRotation?.previousVersion
    if (!rotation.smokeRotation || providerBoundPrevious !== previousVersion ||
        !same(rotation.smokeRotation.toolRotationRef, prior.receiptRef)) {
      fail('SMOKE_ROTATION_VERSION_INVALID')
    }
  }
  if (rotation.smokeRotation) await assertNativeSmokeRotationProof({ root, profile, transport, intent, rotation, prior,
    rotationBaselineIntentRef: prior.rotationBaselineIntentRef ?? intent.baselineIntentRef,
    baseline, predecessor, binding: credential.platformCredentialBinding, readInfrastructureTree,
    infraProfile: afterProfile, platformCredentialRef, credentialPredecessorRef, previousVersion, nextVersion, versionChain,
    readSourceFile })
  return { evidenceScope: 'OWNER_SEALED_APPLIED_ROTATION', infraReceiptRef: intent.infraReceiptRef,
    credentialEvidenceRef: credentialRef, sourceRevision: intent.sourceRevision,
    ...(predecessor ? { toolRotationRef: predecessor.receiptRef } : {}),
    ...(platformCredentialRef ? { platformCredentialRef } : {}),
    previousVersion, newVersion: nextVersion,
    principalId: sharedCredential ? sharedEvidence.principalId : credential.principalId,
    employeeId: sharedCredential ? sharedEvidence.employeeId : credential.employeeId,
    assuranceLevel: sharedCredential ? sharedEvidence.assuranceLevel : credential.assuranceLevel,
    appliedObservedAt: rotation.observedAt, executableInputCount: paths.length,
    terraformAddressCount: addresses.length, terraformAddressesSha256: rotation.terraformAddressesSha256,
    providerCurrentReadback: false, credentialMaterialPresent: false }
}

async function assertNativeSmokeRotationProof({ root, profile, transport, intent, rotation, prior, rotationBaselineIntentRef, infraProfile,
  baseline, predecessor, binding, readInfrastructureTree, platformCredentialRef, credentialPredecessorRef, previousVersion, nextVersion, versionChain, readSourceFile }) {
  const proof = rotation.smokeRotation
  if (proof?.schemaVersion !== 'orgmaster.smoke-credential-rotation.v1' ||
      !same(proof.baselineIntentRef, rotationBaselineIntentRef) || !same(proof.toolRotationRef, prior.receiptRef) ||
      !same(proof.credentialEvidenceRef, rotation.credentialEvidenceRef) || proof.previousVersion !== previousVersion ||
      !same(proof.platformCredentialRef ?? null, platformCredentialRef) ||
      !same(proof.credentialPredecessorRef ?? null, credentialPredecessorRef) ||
      proof.nextVersion !== nextVersion || proof.stateLineage !== rotation.stateLineage || !Number.isSafeInteger(proof.beforeSerial) ||
      proof.beforeSerial >= rotation.stateSerial || proof.sourceProof?.sourceRevision !== rotation.sourceRevision ||
      proof.sourceProof.status !== 'OFFICIAL_MERGED_PR_VERIFIED' || proof.sourceProof.branchProtected !== true ||
      proof.sourceProof.requiredSourceQc !== 'SUCCESS') fail('SMOKE_ROTATION_NATIVE_PROOF_INVALID')
  const read = async (ref) => {
    assertImmutableRef(ref, EXPECTED.releaseBucket, ['receipts'])
    const value = await transport.readJson(ref, EXPECTED.releaseBucket, ['receipts'])
    if (!same(value.ref, ref) || !Buffer.isBuffer(value.bytes) || sha256(value.bytes) !== ref.sha256 ||
        !same(JSON.parse(value.bytes.toString('utf8')), value.value)) fail('SMOKE_ROTATION_NATIVE_REF_INVALID')
    return value
  }
  const [prepared, plan, beforeState, afterState, output, workflowBefore, workflowAfter, control] = await Promise.all([
    read(proof.preparedRef), read(proof.planJsonRef), read(proof.beforeStateRef), read(proof.afterStateRef),
    read(proof.outputManifestRef), read(proof.providerWorkflowBeforeRef), read(proof.providerWorkflowAfterRef),
    read(proof.controlSnapshotRef),
  ])
  assertImmutableRef(proof.binaryPlanRef, EXPECTED.releaseBucket, ['receipts'])
  const binary = await transport.readBytes(proof.binaryPlanRef.uri, { prefixes: ['receipts'], expectedSha256: proof.binaryPlanRef.sha256 })
  if (binary.ref.sha256 !== rotation.binaryPlanSha256 || plan.ref.sha256 !== rotation.planJsonSha256 ||
      afterState.ref.sha256 !== rotation.stateJsonSha256 || output.ref.sha256 !== rotation.outputManifestSha256) fail('SMOKE_ROTATION_NATIVE_HASH_INVALID')
  const workflowBaselineSourceRevision = proof.workflowBaselineSourceRevision ?? rotation.sourceRevision
  if (workflowBaselineSourceRevision !== prior.sourceRevision) fail('SMOKE_ROTATION_NATIVE_PROOF_INVALID')
  const planProof = assertSmokeCredentialRotationPlan({ root, profile, sourceRevision: rotation.sourceRevision,
    previousSourceRevision: workflowBaselineSourceRevision,
    plan: plan.value, infraProfile, previousVersion, nextVersion, versionChain, readSourceFile })
  if (!same(planProof, proof.planProof) || prepared.value?.schemaVersion !== 'orgmaster.smoke-credential-rotation-prepared.v1' ||
      prepared.value.receiptSha256 !== sha256(canonicalize(Object.fromEntries(Object.entries(prepared.value).filter(([key]) => key !== 'receiptSha256')))) ||
      !same(prepared.value.binaryPlanRef, proof.binaryPlanRef) || !same(prepared.value.planJsonRef, proof.planJsonRef) ||
      !same(prepared.value.platformCredentialRef ?? null, proof.platformCredentialRef ?? null) ||
      !same(prepared.value.credentialPredecessorRef ?? null, proof.credentialPredecessorRef ?? null) ||
      (prepared.value.workflowBaselineSourceRevision ?? prepared.value.sourceRevision) !== workflowBaselineSourceRevision ||
      !same(prepared.value.beforeStateRef, proof.beforeStateRef) || !same(prepared.value.providerWorkflowBeforeRef, proof.providerWorkflowBeforeRef) ||
      prepared.value.beforeSerial !== proof.beforeSerial || prepared.value.stateLineage !== proof.stateLineage) fail('SMOKE_ROTATION_NATIVE_PREPARED_INVALID')
  if (beforeState.value.stateMeta?.serial !== proof.beforeSerial || beforeState.value.stateMeta?.lineage !== proof.stateLineage ||
      afterState.value.stateMeta?.serial !== rotation.stateSerial || afterState.value.stateMeta?.lineage !== rotation.stateLineage ||
      !same(afterState.value.manifest, output.value) || output.value.migration_runner_digest !== rotation.migrationRunnerDigest ||
      output.value.controller_image_digest !== rotation.controllerImageDigest ||
      output.value.foundation_manifest_sha256 !== rotation.foundationManifestSha256 || output.value.source_revision !== rotation.sourceRevision) {
    fail('SMOKE_ROTATION_NATIVE_STATE_INVALID')
  }
  const expectedBefore = expectedSmokeWorkflowSource({ root, profile, sourceRevision: workflowBaselineSourceRevision, version: previousVersion, readSourceFile })
  const expectedAfter = expectedSmokeWorkflowSource({ root, profile, sourceRevision: rotation.sourceRevision, version: nextVersion, readSourceFile })
  if (workflowBefore.value.name !== workflowAfter.value.name || workflowBefore.value.serviceAccount !== workflowAfter.value.serviceAccount ||
      workflowBefore.value.revisionId === workflowAfter.value.revisionId || workflowBefore.value.sourceContents !== expectedBefore ||
      workflowAfter.value.sourceContents !== expectedAfter || workflowAfter.value.state !== 'ACTIVE') fail('SMOKE_ROTATION_NATIVE_WORKFLOW_INVALID')
  if (platformCredentialRef && predecessor && previousVersion !== prior.candidateSmokeRefreshTokenSecretVersion &&
      predecessor.receipt.toolRotation?.baselineInfraRef?.uri === baseline.intent.infraReceiptRef.uri) {
    const step = await readAbortedSmokeStep({ root, profile, transport, baseline, predecessor,
      baselineIntentRef: rotationBaselineIntentRef, previousVersion, binding, readSourceFile, readInfrastructureTree,
      head: { ...control, metadata: { generation: proof.controlGeneration } } })
    assertAbortedSmokeState(step, beforeState.value, workflowBefore.value)
  }
  const { controlSha256, ...controlCore } = control.value ?? {}
  if (!same(control.ref, proof.controlSnapshotRef) || proof.controlBaseline?.sha256 !== control.ref.sha256 ||
      controlSha256 !== sha256(canonicalize(controlCore)) || controlCore.state !== 'FINALIZED' ||
      !['RELEASED', 'PRE_ACTIVATION_ABORTED'].includes(controlCore.result)) fail('SMOKE_ROTATION_NATIVE_CONTROL_INVALID')
  return true
}

export async function assertSmokeRotationContinuation(input) {
  return assertAppliedSmokeRotation({ ...input, sourceReuse: input.sourceReuse === true })
}

function candidateSmokeVersionFromState(state) {
  const resource=state?.resources?.find(row=>row.mode==='managed'&&row.type==='google_workflows_workflow'&&row.name==='candidate_smoke')
  const source=resource?.instances?.[0]?.attributes?.source_contents
  const marker='orgmaster-prod-smoke-firebase-refresh-token'
  const offset=typeof source==='string'?source.indexOf(marker):-1
  const match=offset<0?null:/\bversion\s*:\s*["']([1-9][0-9]*)["']/u.exec(source.slice(offset,offset+240))
  if(!match||!Number.isSafeInteger(Number(match[1])))return null
  return match[1]
}

// Source repair and credential rotation share the same complete-address plan check.
export async function readSmokeWorkflowCorrectionBaseline({ root, profile, transport, priorRef, baselineIntentRef,
  baseline, sourceRevision, toolRotationRef, toolRotationReceipt, toolAttemptIntent, toolVersion,
  readSourceFile = readReleaseSourceFile }) {
  assertOwner(profile)
  const bucket = profile.artifact.releaseBucket
  assertImmutableRef(priorRef, bucket, ['receipts/releases'])
  const prior = (await transport.readJson(priorRef, bucket, ['receipts/releases'])).value
  sealedInfra(prior, profile)
  const proof = prior.smokeRotation
  const reused = toolRotationReceipt?.mutationProfile === 'APP_INFRA_REUSE'
  if (reused) {
    if (!same(toolRotationReceipt.reusedInfraReceiptRef, priorRef) ||
        !same(toolAttemptIntent?.infraReceiptRef, toolRotationRef) ||
        !same(toolAttemptIntent?.baselineIntentRef, baselineIntentRef) ||
        toolAttemptIntent.sourceRevision !== toolRotationReceipt.sourceRevision ||
        toolRotationReceipt.stateSerial !== prior.stateSerial ||
        toolRotationReceipt.candidateSmokeRefreshTokenSecretVersion !== prior.candidateSmokeRefreshTokenSecretVersion ||
        !gitIsAncestor(root, toolRotationReceipt.sourceRevision, sourceRevision)) fail('SMOKE_WORKFLOW_CORRECTION_REUSE_INVALID')
    const sourceLock = (await transport.readJson(toolRotationReceipt.sourceLockRef, bucket, ['receipts/releases'])).value
    await assertSmokeInfraReuseEvidence({ root, profile, transport, intent: toolAttemptIntent,
      values: { infra: toolRotationReceipt, sourceLock }, baseline, readSourceFile })
  }
  const version = prior.candidateSmokeRefreshTokenSecretVersion
  if (prior.mutationProfile !== 'APP_INFRA_SMOKE_CREDENTIAL_ROTATION' ||
      proof?.schemaVersion !== 'orgmaster.smoke-credential-rotation.v1' ||
      !same(proof.baselineIntentRef, baselineIntentRef) ||
      !proof.toolRotationRef?.uri?.startsWith('gs://' + bucket + '/receipts/tool-rotations/') ||
      !H64.test(proof.toolRotationRef?.sha256 ?? '') ||
      !same(prior.credentialEvidenceRef, proof.credentialEvidenceRef) || proof.nextVersion !== version ||
      !/^[1-9][0-9]*$/u.test(version ?? '') || !Number.isSafeInteger(Number(version)) ||
      proof.sourceProof?.sourceRevision !== prior.sourceRevision || proof.sourceProof.status !== 'OFFICIAL_MERGED_PR_VERIFIED' ||
      proof.sourceProof.branchProtected !== true || proof.sourceProof.requiredSourceQc !== 'SUCCESS' ||
      !toolRotationRef || !same(toolAttemptIntent?.infraReceiptRef, toolRotationRef) ||
      !same(toolAttemptIntent?.baselineIntentRef, baselineIntentRef) ||
      (!reused && (toolRotationReceipt?.schemaVersion !== 'jenfu.dev012.app-infra-receipt.v1' ||
      toolRotationReceipt.mutationProfile !== 'APP_INFRA_IMAGE_ROTATION' || toolRotationReceipt.status !== 'APPLIED' ||
      toolRotationReceipt.evidenceScope !== 'PRODUCTION_PROVIDER' || toolRotationReceipt.ddlExecuted !== 0 ||
      !gitIsAncestor(root,toolRotationReceipt.sourceRevision,toolAttemptIntent.sourceRevision)||
      toolVersion !== version ||
      !Number.isSafeInteger(toolRotationReceipt.stateSerial) || toolRotationReceipt.stateSerial <= prior.stateSerial)) ||
      !gitIsAncestor(root, prior.sourceRevision, sourceRevision) ||
      !gitIsAncestor(root, toolRotationReceipt.sourceRevision, sourceRevision)) fail('SMOKE_WORKFLOW_CORRECTION_BASELINE_INVALID')
  if (reused) toolRotationReceipt = prior
  const previousTree = readSmokeReuseInfrastructureTree(root, toolRotationReceipt.sourceRevision).toString('utf8').split('\0')
  const nextTree = readSmokeReuseInfrastructureTree(root, sourceRevision).toString('utf8').split('\0')
  const withoutRecipe = rows => rows.filter(row => !row.endsWith('\t' + RECIPE))
  if (!same(withoutRecipe(previousTree), withoutRecipe(nextTree))) fail('SMOKE_WORKFLOW_CORRECTION_INFRA_DRIFT')
  const beforeBlob = gitBlobOid(readSourceFile(root, toolRotationReceipt.sourceRevision, RECIPE))
  const afterBlob = gitBlobOid(readSourceFile(root, sourceRevision, RECIPE))
  if (beforeBlob !== (reused ? DEV057_PRINCIPAL_SMOKE_BLOBS.callback90s : DEV057_PRINCIPAL_SMOKE_BLOBS.managedLogin) ||
      afterBlob !== (reused ? DEV057_PRINCIPAL_SMOKE_BLOBS.sessionEmployee : DEV057_PRINCIPAL_SMOKE_BLOBS.callback90s)) fail('SMOKE_WORKFLOW_CORRECTION_SOURCE_INVALID')
  assertImmutableRef(proof.providerWorkflowAfterRef, bucket, ['receipts/releases'])
  const before = (await transport.readJson(proof.providerWorkflowAfterRef, bucket, ['receipts/releases'])).value
  assertCorrectionWorkflow(profile, before, expectedSmokeWorkflowSource({ root, profile,
    sourceRevision: toolRotationReceipt.sourceRevision, version, readSourceFile }))
  const stateBaseline = { ...prior, sourceRevision: toolRotationReceipt.sourceRevision,
    stateLineage: toolRotationReceipt.stateLineage, stateSerial: toolRotationReceipt.stateSerial,
    terraformAddressCount: toolRotationReceipt.terraformAddressCount,
    terraformAddressesSha256: toolRotationReceipt.terraformAddressesSha256,
    foundationManifestSha256: toolRotationReceipt.foundationManifestSha256,
    migrationRunnerDigest: toolRotationReceipt.migrationRunnerDigest,
    controllerImageDigest: toolRotationReceipt.controllerImageDigest }
  return { prior, stateBaseline, before, version, workflowSourceRevision: toolRotationReceipt.sourceRevision,
    toolRotationRef, toolRotationReceipt }
}

function assertCorrectionWorkflow(profile, workflow, source) {
  const project = 'projects/' + profile.target.projectId
  if (workflow?.name !== project + '/locations/' + profile.target.region + '/workflows/' + profile.verification.candidateWorkflowName ||
      workflow.serviceAccount !== project + '/serviceAccounts/' + profile.identities.smoke ||
      workflow.state !== 'ACTIVE' || typeof workflow.revisionId !== 'string' || !workflow.revisionId ||
      workflow.sourceContents !== source) fail('SMOKE_WORKFLOW_CORRECTION_WORKFLOW_INVALID')
}

export function assertSmokeWorkflowCorrectionReadback({ root, profile, before, after, sourceRevision, version,
  readSourceFile = readReleaseSourceFile }) {
  assertCorrectionWorkflow(profile, after, expectedSmokeWorkflowSource({ root, profile, sourceRevision, version, readSourceFile }))
  const stable = ({ sourceContents, revisionId, updateTime, revisionCreateTime, ...fields }) => fields
  if (before.revisionId === after.revisionId || before.sourceContents === after.sourceContents ||
      !same(stable(before), stable(after))) fail('SMOKE_WORKFLOW_CORRECTION_WORKFLOW_INVALID')
}

export function assertSmokeWorkflowCorrectionState({ state, prior, beforeSerial, sourceRevision, workflow }) {
  const resources = state.stateJson?.values?.root_module?.resources
  const addresses = Array.isArray(resources) ? resources.map(row => row.address).sort() : []
  const deployed = resources?.find(row => row.address === 'google_workflows_workflow.candidate_smoke[0]')?.values
  if (state.stateMeta?.lineage !== prior.stateLineage || !Number.isSafeInteger(state.stateMeta?.serial) ||
      state.stateMeta.serial <= beforeSerial || state.manifest?.source_revision !== sourceRevision ||
      state.manifest.migration_runner_digest !== prior.migrationRunnerDigest ||
      state.manifest.controller_image_digest !== prior.controllerImageDigest ||
      state.manifest.foundation_manifest_sha256 !== prior.foundationManifestSha256 ||
      addresses.length !== prior.terraformAddressCount || sha256(canonicalize(addresses)) !== prior.terraformAddressesSha256 ||
      deployed?.id !== workflow.name || deployed.source_contents !== workflow.sourceContents ||
      deployed.revision_id !== workflow.revisionId) fail('SMOKE_WORKFLOW_CORRECTION_STATE_INVALID')
}

export async function assertSmokeWorkflowContractCorrectionContinuation({ root, profile, transport, intent, values, baseline,
  readSourceFile = readReleaseSourceFile }) {
  const bucket = profile.artifact.releaseBucket
  assertImmutableRef(intent.infraReceiptRef, bucket, ['receipts/releases'])
  const receipt = (await transport.readJson(intent.infraReceiptRef, bucket, ['receipts/releases'])).value
  sealedInfra(receipt, profile)
  const proof = receipt.workflowContractCorrection
  if (receipt.mutationProfile !== SMOKE_WORKFLOW_CONTRACT_CORRECTION_PROFILE || !same(receipt, values.infra) ||
      proof?.schemaVersion !== 'orgmaster.smoke-workflow-contract-correction.v1' ||
      !same(proof.baselineIntentRef, intent.baselineIntentRef) ||
      proof.sourceProof?.sourceRevision !== receipt.sourceRevision || proof.sourceProof?.branch !== profile.application.branch ||
      proof.sourceProof?.status !== 'OFFICIAL_MERGED_PR_VERIFIED' || proof.sourceProof?.branchProtected !== true ||
      proof.sourceProof?.requiredSourceQc !== 'SUCCESS') fail('SMOKE_WORKFLOW_CORRECTION_PROOF_INVALID')
  if (receipt.sourceRevision !== intent.sourceRevision) {
    const from = file => readSourceFile(root, receipt.sourceRevision, file)
    const to = file => readSourceFile(root, intent.sourceRevision, file)
    if (!gitIsAncestor(root, receipt.sourceRevision, intent.sourceRevision) ||
        !readSmokeReuseInfrastructureTree(root, receipt.sourceRevision).equals(readSmokeReuseInfrastructureTree(root, intent.sourceRevision)) ||
        executablePaths(from).some(file => !from(file).equals(to(file)))) fail('SMOKE_WORKFLOW_CORRECTION_SOURCE_DRIFT')
  }
  assertImmutableRef(proof.toolRotationRef, bucket, ['receipts/tool-rotations', 'receipts/releases'])
  assertImmutableRef(proof.toolAttemptIntentRef, bucket, ['receipts/releases'])
  const [toolRead,toolAttemptRead]=await Promise.all([
    transport.readJson(proof.toolRotationRef,bucket,['receipts/tool-rotations', 'receipts/releases']),
    transport.readJson(proof.toolAttemptIntentRef,bucket,['receipts/releases']),
  ])
  const tool=toolRead.value,toolAttempt=toolAttemptRead.value
  let toolVersion
  if (tool.mutationProfile === 'APP_INFRA_REUSE') {
    if (tool.sourceRevision !== proof.toolRotationSourceRevision || tool.stateSerial !== proof.toolRotationStateSerial ||
        toolAttempt?.schemaVersion !== 'jenfu.dev040.orgmaster-release-intent.v2' ||
        toolAttempt.ownerApplicationId !== profile.application.id) fail('SMOKE_WORKFLOW_CORRECTION_REUSE_INVALID')
    toolVersion = tool.candidateSmokeRefreshTokenSecretVersion
  } else {
  sealedInfra(tool,profile)
  assertImmutableRef(tool.toolRotation?.afterStateRef,bucket,['receipts'])
  const toolState=(await transport.readJson(tool.toolRotation.afterStateRef,bucket,['receipts'])).value
  toolVersion=candidateSmokeVersionFromState(toolState.stateMeta)
  if(tool.schemaVersion!=='jenfu.dev012.app-infra-receipt.v1'||tool.mutationProfile!=='APP_INFRA_IMAGE_ROTATION'||
    tool.status!=='APPLIED'||tool.releaseAuthority!==true||tool.evidenceScope!=='PRODUCTION_PROVIDER'||tool.ddlExecuted!==0||
    tool.toolRotation?.schemaVersion!=='orgmaster.ordinary-tool-image-rotation.v1'||
    tool.toolRotation?.sourceProof?.sourceRevision!==tool.sourceRevision||
    tool.toolRotation?.sourceProof?.status!=='OFFICIAL_MERGED_PR_VERIFIED'||
    tool.toolRotation?.sourceProof?.branch!==profile.application.branch||
    tool.toolRotation?.sourceProof?.branchProtected!==true||tool.toolRotation?.sourceProof?.requiredSourceQc!=='SUCCESS'||
    tool.sourceRevision!==proof.toolRotationSourceRevision||tool.stateSerial!==proof.toolRotationStateSerial||
    toolVersion!==receipt.candidateSmokeRefreshTokenSecretVersion||
    toolAttempt?.schemaVersion!=='jenfu.dev040.orgmaster-release-intent.v2'||
    toolAttempt.ownerApplicationId!==profile.application.id||!H40.test(toolAttempt.sourceRevision??'')||
    !same(toolAttempt.infraReceiptRef,proof.toolRotationRef)||
    !same(toolAttempt.baselineIntentRef,proof.baselineIntentRef))fail('SMOKE_WORKFLOW_CORRECTION_TOOL_PROOF_INVALID')
  }
  const { prior, stateBaseline, before, version, workflowSourceRevision } = await readSmokeWorkflowCorrectionBaseline({ root, profile, transport,
    priorRef: proof.priorRef, baselineIntentRef: intent.baselineIntentRef, baseline, sourceRevision: receipt.sourceRevision,
    toolRotationRef: proof.toolRotationRef, toolRotationReceipt: tool, toolAttemptIntent: toolAttempt,
    toolVersion, readSourceFile })
  const unchanged = ['candidateSmokeRefreshTokenSecretVersion', 'credentialEvidenceRef', 'platformCredentialRef',
    'stateLineage', 'terraformAddressCount', 'terraformAddressesSha256']
  if (unchanged.some(key => !same(receipt[key] ?? null, key in stateBaseline ? stateBaseline[key] ?? null : prior[key] ?? null)) ||
      receipt.foundationManifestSha256!==tool.foundationManifestSha256||receipt.migrationRunnerDigest!==tool.migrationRunnerDigest||
      receipt.controllerImageDigest!==tool.controllerImageDigest||receipt.stateLineage!==tool.stateLineage||
      receipt.terraformAddressCount!==tool.terraformAddressCount||receipt.terraformAddressesSha256!==tool.terraformAddressesSha256||
      !Number.isSafeInteger(proof.beforeSerial) || proof.beforeSerial !== tool.stateSerial ||
      !Number.isSafeInteger(receipt.stateSerial) || receipt.stateSerial <= proof.beforeSerial) fail('SMOKE_WORKFLOW_CORRECTION_DRIFT')
  const read = async ref => {
    assertImmutableRef(ref, bucket, ['receipts/releases'])
    return (await transport.readJson(ref, bucket, ['receipts/releases'])).value
  }
  const [plan, after, afterState, manifest] = await Promise.all([
    read(proof.planRef), read(proof.workflowRef), read(proof.stateRef), read(proof.manifestRef),
  ])
  assertImmutableRef(proof.binaryPlanRef, bucket, ['receipts/releases'])
  if (receipt.binaryPlanSha256 !== proof.binaryPlanRef.sha256 || receipt.planJsonSha256 !== proof.planRef.sha256 ||
      receipt.stateJsonSha256 !== proof.stateRef.sha256 || receipt.outputManifestSha256 !== proof.manifestRef.sha256 ||
      afterState.stateMeta?.serial !== receipt.stateSerial ||
      !same(afterState.manifest, manifest)) fail('SMOKE_WORKFLOW_CORRECTION_STATE_INVALID')
  const infraProfile = JSON.parse(readSourceFile(root, receipt.sourceRevision, INFRA_PROFILE))
  const planProof = assertSmokeCredentialRotationPlan({ root, profile, sourceRevision: receipt.sourceRevision,
    previousSourceRevision: workflowSourceRevision, plan, infraProfile, previousVersion: version, nextVersion: version,
    contractCorrection: true, readSourceFile })
  const addresses = planProof.addressActions.map(([address]) => address).sort()
  if (addresses.length !== receipt.terraformAddressCount || receipt.terraformAddressesSha256 !== sha256(canonicalize(addresses))) {
    fail('SMOKE_WORKFLOW_CORRECTION_ADDRESS_SET_INVALID')
  }
  assertSmokeWorkflowCorrectionReadback({ root, profile, before, after, sourceRevision: receipt.sourceRevision, version, readSourceFile })
  assertSmokeWorkflowCorrectionState({ state: afterState, prior: stateBaseline, beforeSerial: proof.beforeSerial,
    sourceRevision: receipt.sourceRevision, workflow: after })
  return { evidenceScope: 'OWNER_SEALED_APPLIED_WORKFLOW_CONTRACT_CORRECTION', infraReceiptRef: intent.infraReceiptRef,
    sourceRevision: intent.sourceRevision, previousVersion: version, newVersion: version,
    workflowRevisionId: after.revisionId, credentialMaterialPresent: false }
}

export function expectedSmokeWorkflowSource({ root, sourceRevision, profile, version, readSourceFile = readReleaseSourceFile }) {
  assertOwner(profile)
  const recipe = readSourceFile(root, sourceRevision, RECIPE).toString('utf8').replaceAll('\r\n', '\n')
  const match = /source_contents = <<-YAML\n([\s\S]*?)\n  YAML/u.exec(recipe)
  if (!match) fail('SMOKE_ROTATION_RECIPE_INVALID')
  const lines = match[1].split('\n')
  const indentation = Math.min(...lines.filter((line) => line.trim()).map((line) => /^ */u.exec(line)[0].length))
  let body = lines.map((line) => line.slice(indentation)).join('\n') + '\n'
  const locals = readSourceFile(root, sourceRevision, 'infra/google-cloud/dev-040-production-release/locals.tf').toString('utf8')
  for (const key of ['app', 'candidate_smoke_secret', 'candidate_smoke_probe_path', 'candidate_smoke_negative_path', 'candidate_smoke_image_pattern']) {
    const value = new RegExp('^\\s*' + key + '\\s*=\\s*"([^"\\r\\n]*)"', 'mu').exec(locals)?.[1]
    if (value == null) fail('SMOKE_ROTATION_RECIPE_INVALID')
    body = body.replaceAll('$' + '{local.' + key + '}', value)
  }
  body = body.replaceAll('$' + '{var.project_id}', profile.target.projectId)
    .replaceAll('$' + '{coalesce(var.candidate_smoke_refresh_token_secret_version, "0")}', version)
    .replaceAll('$$' + '{', '$' + '{')
  if (body.includes('$' + '{local.') || body.includes('$' + '{var.') || body.includes('$' + '{coalesce(')) fail('SMOKE_ROTATION_RECIPE_INVALID')
  return body
}

export function assertSmokeCredentialRotationPlan({ root, profile, sourceRevision, previousSourceRevision = sourceRevision, plan, infraProfile, previousVersion, nextVersion,
  versionChain = [previousVersion, nextVersion], contractCorrection = false, readSourceFile = readReleaseSourceFile }) {
  if (!Array.isArray(versionChain) || versionChain.length < 2 || versionChain.length > 8 ||
      versionChain[0] !== previousVersion || versionChain.at(-1) !== nextVersion ||
      !versionChain.every(value => /^[1-9][0-9]*$/u.test(value ?? '') && Number.isSafeInteger(Number(value))) ||
      (contractCorrection ? (versionChain.length !== 2 || previousVersion !== nextVersion || previousSourceRevision === sourceRevision)
        : versionChain.some((value, index) => index > 0 && Number(value) !== Number(versionChain[index - 1]) + 1)) ||
      plan?.errored === true || plan?.complete === false ||
      !Array.isArray(plan?.resource_changes) || (plan.deferred_changes?.length ?? 0)) fail('SMOKE_ROTATION_PLAN_INVALID')
  const addresses = [...(infraProfile?.stageA ?? []), ...(infraProfile?.stageBAdditional ?? [])].sort()
  if (infraProfile?.ownerApplicationId !== EXPECTED.ownerApplicationId || infraProfile.projectId !== EXPECTED.projectId ||
      infraProfile.region !== profile.target.region || infraProfile.backendKey !== profile.state.backendKey || addresses.length !== 75 ||
      new Set(addresses).size !== addresses.length) fail('SMOKE_ROTATION_ADDRESS_SET_INVALID')
  const rows = [...plan.resource_changes]
  const missing = addresses.filter(address => !rows.some(row => row.address === address))
  if (missing.length) {
    const prior = plan.prior_state?.values?.root_module
    if ((prior?.child_modules?.length ?? 0) || !same(prior?.resources?.map(row => row.address).sort(), addresses)) fail('SMOKE_ROTATION_ADDRESS_SET_INVALID')
    for (const address of missing) {
      const row = prior.resources.find(value => value.address === address)
      if (!address.startsWith('data.') || row?.mode !== 'data' || !row.values) fail('SMOKE_ROTATION_ADDRESS_SET_INVALID')
      rows.push({ address, mode: 'data', change: { actions: ['no-op'], before: row.values, after: row.values } })
    }
  }
  if (!same(rows.map(row => row.address).sort(), addresses) || new Set(rows.map(row => row.address)).size !== rows.length) fail('SMOKE_ROTATION_ADDRESS_SET_INVALID')
  const workflowAddress = 'google_workflows_workflow.candidate_smoke[0]'
  for (const row of rows) {
    const actions = row.change?.actions
    const expected = row.address === workflowAddress ? 'update' : row.mode === 'data'
      ? ['read', 'no-op'].find(action => same(actions, [action])) : 'no-op'
    if (!expected || !same(actions, [expected]) || (row.mode === 'data') !== row.address.startsWith('data.') ||
        row.change?.importing != null || (row.change?.replace_paths?.length ?? 0)) fail('SMOKE_ROTATION_ACTION_DENIED')
    if (expected === 'no-op' && !same(row.change.before, row.change.after)) fail('SMOKE_ROTATION_NON_WORKFLOW_CHANGE_DENIED')
  }
  const workflow = rows.find(row => row.address === workflowAddress)
  const before = structuredClone(workflow.change.before), after = structuredClone(workflow.change.after)
  if (previousSourceRevision !== sourceRevision) {
    const beforeBlob = gitBlobOid(readSourceFile(root, previousSourceRevision, DEV057_PRINCIPAL_SMOKE_RECIPE))
    const afterBlob = gitBlobOid(readSourceFile(root, sourceRevision, DEV057_PRINCIPAL_SMOKE_RECIPE))
    const selfProbe = contractCorrection && beforeBlob === DEV057_PRINCIPAL_SMOKE_BLOBS.callback90s &&
      afterBlob === DEV057_PRINCIPAL_SMOKE_BLOBS.sessionEmployee
    if (beforeBlob !== afterBlob && !selfProbe && !isDev057PrincipalSmokeBlobTransition(beforeBlob, afterBlob)) fail('SMOKE_ROTATION_WORKFLOW_INVALID')
  }
  const expectedBefore = expectedSmokeWorkflowSource({ root, profile, sourceRevision: previousSourceRevision, version: previousVersion, readSourceFile })
  const expectedAfter = expectedSmokeWorkflowSource({ root, profile, sourceRevision, version: nextVersion, readSourceFile })
  if (contractCorrection && expectedBefore === expectedAfter) fail('SMOKE_ROTATION_WORKFLOW_INVALID')
  if (before?.project !== EXPECTED.projectId || before.region !== profile.target.region || before.name !== profile.verification.candidateWorkflowName ||
      after?.project !== before.project || after.region !== before.region || after.name !== before.name ||
      before.source_contents !== expectedBefore || after.source_contents !== expectedAfter) fail('SMOKE_ROTATION_WORKFLOW_INVALID')
  before.source_contents = after.source_contents = '__BOUND_WORKFLOW_SOURCE__'
  for (const field of ['revision_id', 'update_time']) { delete before[field]; delete after[field] }
  if (!same(before, after)) fail('SMOKE_ROTATION_NON_VERSION_CHANGE_DENIED')
  if (plan.variables?.candidate_smoke_refresh_token_secret_version?.value !== nextVersion ||
      plan.variables?.source_revision?.value !== sourceRevision) fail('SMOKE_ROTATION_VARIABLE_INVALID')
  return { schemaVersion: 'orgmaster.smoke-credential-rotation-plan.v1',
    addressActions: rows.map(row => [row.address, row.change.actions[0]]).sort((left, right) => left[0].localeCompare(right[0])),
    update: { address: workflowAddress, before: workflow.change.before, after: workflow.change.after },
    ...(previousSourceRevision === sourceRevision ? {} : { previousSourceRevision }),
    previousVersion, nextVersion }
}

export async function readSmokeRotationProvider({ root, profile, transport, continuation, readSourceFile = readReleaseSourceFile }) {
  assertOwner(profile)
  const expectedSource = expectedSmokeWorkflowSource({ root, profile, sourceRevision: continuation.sourceRevision,
    version: continuation.newVersion, readSourceFile })
  const workflowName = 'projects/' + profile.target.projectId + '/locations/' + profile.target.region + '/workflows/' + profile.verification.candidateWorkflowName
  const workflow = await transport.request('https://workflows.googleapis.com/v1/' + workflowName)
  const account = 'projects/' + profile.target.projectId + '/serviceAccounts/' + profile.identities.smoke
  if (workflow.name !== workflowName || workflow.state !== 'ACTIVE' || typeof workflow.revisionId !== 'string' || !workflow.revisionId ||
      workflow.serviceAccount !== account || workflow.sourceContents !== expectedSource) fail('SMOKE_ROTATION_WORKFLOW_DRIFT')
  const secretBase = 'projects/' + profile.target.projectNumber + '/secrets/' + EXPECTED.secretId + '/versions/'
  for (const version of [continuation.newVersion, 'latest']) {
    const metadata = await transport.request('https://secretmanager.googleapis.com/v1/' + secretBase + version)
    if (metadata.name !== secretBase + continuation.newVersion || metadata.state !== 'ENABLED') fail('SMOKE_ROTATION_PROVIDER_VERSION_INVALID')
  }
  return { evidenceScope: 'OPERATOR_PROVIDER_CURRENT_METADATA', observedAt: transport.now?.() ?? new Date().toISOString(),
    workflowName, workflowRevisionId: workflow.revisionId, workflowSourceSha256: sha256(expectedSource),
    secretId: EXPECTED.secretId, exactNumericVersion: continuation.newVersion, secretState: 'ENABLED',
    releaseAuthority: false, credentialMaterialPresent: false }
}

function assertReuseSourceLock(lock, profile) {
  if (lock?.schemaVersion !== 'jenfu.dev012.owner-source-lock.v1' || lock.ownerApplicationId !== profile.application.id ||
      lock.repository !== profile.application.repository || lock.branch !== profile.application.branch || lock.clean !== true ||
      lock.remoteRef !== 'refs/heads/' + profile.application.branch || lock.remoteRevision !== lock.sourceRevision ||
      !/^[a-f0-9]{40}$/u.test(lock.sourceRevision ?? '') || !/^[a-f0-9]{40}$/u.test(lock.sourceTree ?? '') ||
      !H64.test(lock.sourceSha256 ?? '') || lock.status !== 'SOURCE_FROZEN' || lock.releaseAuthority !== true ||
      lock.evidenceScope !== 'PRODUCTION_BOUND') fail('SMOKE_REUSE_SOURCE_INVALID')
}

export function readSmokeReuseInfrastructureTree(root, revision) {
  if (!/^[a-f0-9]{40}$/u.test(revision ?? '')) fail('SMOKE_REUSE_SOURCE_INVALID')
  const result = spawnSync('git', ['ls-tree', '-r', '-z', revision, '--', INFRA_ROOT, INFRA_PROFILE,
    'config/release/dev040-orgmaster-independent-production-v3.json', 'config/dev-010/n1c-orgmaster.json'],
  { cwd: root, encoding: null, windowsHide: true })
  if (result.status !== 0 || !result.stdout?.length) fail('SMOKE_REUSE_SOURCE_INVALID')
  return normalizeCatalogPackagingResourceTree(result.stdout)
}

// Mutable control is read twice by the producer. Only its exact finalized owner
// attempt and sealed terminal/rollback may select the retained release baseline.
export async function readSmokeReuseControl({ profile, transport, baselineIntentRef, baseline }) {
  assertOwner(profile)
  const bucket = profile.artifact.releaseBucket
  const head = await transport.readBytes('gs://' + bucket + '/control/active.json', { prefixes: ['control'] })
  return validateSmokeControl({ profile, transport, baselineIntentRef, baseline, head })
}

async function validateSmokeControl({ profile, transport, baselineIntentRef, baseline, head }) {
  const bucket = profile.artifact.releaseBucket
  const control = JSON.parse(head.bytes.toString('utf8'))
  const { controlSha256, ...core } = control
  const keys = ['schemaVersion', 'inputFingerprint', 'ownerApplicationId', 'service', 'controlBucket', 'releaseId', 'sourceRevision',
    'sourceLockSha256', 'candidateRevision', 'previousRevision', 'ownerRunRef', 'leaseExpiresAt', 'deadlineAt', 'state', 'result', 'controlSha256']
  if (!same(Object.keys(control).sort(), keys.sort()) || controlSha256 !== sha256(canonicalize(core)) ||
      control.schemaVersion !== 'jenfu.dev012.owner-control-head.v1' || control.state !== 'FINALIZED' ||
      control.ownerApplicationId !== profile.application.id || control.service !== profile.target.serviceName || control.controlBucket !== bucket ||
      !/^[A-Z0-9][A-Z0-9-]{5,63}$/u.test(control.releaseId ?? '') || !['RELEASED', 'PRE_ACTIVATION_ABORTED'].includes(control.result) ||
      !/^[1-9][0-9]*$/u.test(String(head.metadata?.generation ?? '')) || head.ref.sha256 !== sha256(head.bytes) ||
      !Number.isFinite(Date.parse(control.leaseExpiresAt)) || Date.parse(control.leaseExpiresAt) >= Date.now()) fail('SMOKE_REUSE_CONTROL_INVALID')
  const attemptRefUri = 'gs://' + bucket + '/receipts/releases/' + control.releaseId + '/release-intent.json'
  const attempt = await transport.readBytes(attemptRefUri, { prefixes: ['receipts'] })
  const intent = JSON.parse(attempt.bytes.toString('utf8'))
  const fingerprint = sha256(canonicalize({ ownerApplicationId: profile.application.id, releaseId: intent.releaseId,
    sourceRevision: intent.sourceRevision, releaseIntentSha256: attempt.ref.sha256 }))
  if (intent.schemaVersion !== profile.schemas.releaseIntent || intent.ownerApplicationId !== profile.application.id ||
      intent.releaseId !== control.releaseId || intent.sourceRevision !== control.sourceRevision ||
      intent.sourceLockRef?.sha256 !== control.sourceLockSha256 || intent.deadlineAt !== control.deadlineAt ||
      control.inputFingerprint !== fingerprint || !/^https:\/\/api\.github\.com\/repos\/jedchang0308-jenfu\/OrgMaster\/actions\/runs\/[1-9][0-9]*$/u.test(control.ownerRunRef ?? '')) fail('SMOKE_REUSE_CONTROL_INVALID')
  const paths = releasePaths(profile, intent, attempt.ref.sha256)
  const terminal = await transport.readBytes(paths.terminal, { prefixes: ['receipts'] })
  const terminalValue = JSON.parse(terminal.bytes.toString('utf8'))
  const sealedStage = (value, stage) => {
    const { receiptSha256, ...stageCore } = value ?? {}
    if (receiptSha256 !== sha256(canonicalize(stageCore)) || value.schemaVersion !== 'jenfu.dev012.stage-receipt.v1' ||
        value.ownerApplicationId !== profile.application.id || value.releaseId !== intent.releaseId ||
        value.sourceRevision !== intent.sourceRevision || value.stage !== stage || value.status !== 'PASS') fail('SMOKE_REUSE_CONTROL_INVALID')
    return value.facts
  }
  const facts = sealedStage(terminalValue, 'terminal')
  if (facts.result !== control.result) fail('SMOKE_REUSE_CONTROL_INVALID')
  let rollbackRef = null
  if (control.result === 'RELEASED') {
    if (!same(attempt.ref, baselineIntentRef) || control.candidateRevision !== baseline.activeRevision ||
        facts.candidateRevision !== baseline.activeRevision) fail('SMOKE_REUSE_BASELINE_INVALID')
  } else {
    const rollback = await transport.readBytes(paths.rollback, { prefixes: ['receipts'] })
    const rollbackValue = JSON.parse(rollback.bytes.toString('utf8'))
    const rollbackFacts = sealedStage(rollbackValue, 'rollback')
    const rollbackRevision = principalOnlyRollbackRevision(intent)
    if (!same(intent.baselineIntentRef, baselineIntentRef) || intent.previousRevision !== baseline.activeRevision ||
        control.previousRevision !== rollbackRevision || facts.previousRevision !== rollbackRevision ||
        rollbackFacts.previousRevision !== rollbackRevision || rollbackFacts.result !== control.result ||
        !same(terminalValue.previousReceiptRef, rollback.ref) || facts.databaseDisposition !== rollbackFacts.databaseDisposition ||
        !same(facts.entrypointRecovery, rollbackFacts.entrypointRecovery) ||
        !same(rollbackFacts.recoveryOrder, ['TRAFFIC_ROLLBACK', 'TAG_CLEANUP', 'ENTRYPOINT_BASELINE_RESTORE'])) fail('SMOKE_REUSE_BASELINE_INVALID')
    rollbackRef = rollback.ref
  }
  return { ref: head.ref, generation: String(head.metadata.generation), controlSha256, sourceRevision: control.sourceRevision,
    releaseId: control.releaseId, result: control.result, attemptIntentRef: attempt.ref, terminalRef: terminal.ref, rollbackRef }
}

function terraformJson(root, args) {
  const directory = path.join(root, INFRA_ROOT)
  let backend
  try { backend = JSON.parse(fs.readFileSync(path.join(directory, '.terraform/terraform.tfstate'), 'utf8')).backend }
  catch { fail('SMOKE_REUSE_BACKEND_INVALID') }
  if (backend?.type !== 'gcs' || backend.config?.bucket !== 'tfstate-jenfu-platform-prod' ||
      backend.config.prefix !== 'dev-040-r2/production-release/default.tfstate') fail('SMOKE_REUSE_BACKEND_INVALID')
  const result = spawnSync(process.env.TERRAFORM_EXECUTABLE || 'terraform', args,
    { cwd: directory, encoding: 'utf8', windowsHide: true, maxBuffer: 256 * 1024 * 1024 })
  if (result.error || result.status !== 0) fail('SMOKE_REUSE_STATE_READ_FAILED')
  try { return JSON.parse(result.stdout) } catch { fail('SMOKE_REUSE_STATE_READ_FAILED') }
}

const BLOCKS = new Set(['template', 'resources', 'scaling', 'vpcAccess', 'valueSource', 'secretKeyRef', 'cloudSqlInstance',
  'startupProbe', 'livenessProbe', 'httpGet', 'tcpSocket', 'grpc', 'binaryAuthorization', 'nodeSelector'])

// Convert Terraform's singleton blocks and snake_case fields to API names, then
// normalize only protobuf empty defaults and own project-qualified identifiers.
// Every remaining field participates; unexpected env/args/volumes also differ.
export function smokeInfraTemplateProjection(value, profile, { terraform = false } = {}) {
  const convert = (item, key = '', map = false) => {
    if (Array.isArray(item)) {
      if (terraform && BLOCKS.has(key)) {
        if (item.length > 1) fail('SMOKE_REUSE_TEMPLATE_INVALID')
        return item.length ? convert(item[0], key) : undefined
      }
      const rows = item.map((row) => convert(row, key)).filter((row) => row !== undefined)
      if (key === 'env') {
        if (new Set(rows.map((row) => row.name)).size !== rows.length) fail('SMOKE_REUSE_TEMPLATE_INVALID')
        rows.sort((a, b) => a.name.localeCompare(b.name))
      }
      return rows.length ? rows : undefined
    }
    if (item && typeof item === 'object') {
      const rows = Object.entries(item).map(([field, child]) => {
        const name = terraform && !map ? field.replace(/_([a-z])/gu, (_, letter) => letter.toUpperCase()) : field
        return [name, convert(child, name, ['labels', 'annotations', 'limits'].includes(name))]
      }).filter(([, child]) => child !== undefined)
      return rows.length ? Object.fromEntries(rows) : undefined
    }
    if (item == null || item === '' || item === false || item === 0 ||
        (typeof item === 'string' && item.endsWith('_UNSPECIFIED'))) return undefined
    if (typeof item === 'string' && ['network', 'subnetwork', 'secret'].includes(key) && item.startsWith('projects/')) {
      const patterns = { network: '^projects/' + profile.target.projectId + '/global/networks/([^/]+)$',
        subnetwork: '^projects/' + profile.target.projectId + '/regions/' + profile.target.region + '/subnetworks/([^/]+)$',
        secret: '^projects/(?:' + profile.target.projectId + '|' + profile.target.projectNumber + ')/secrets/([^/]+)$' }
      const match = new RegExp(patterns[key], 'u').exec(item)
      if (!match) fail('SMOKE_REUSE_TEMPLATE_INVALID')
      return match[1]
    }
    return item
  }
  return convert(value) ?? {}
}

export async function readSmokeReuseLiveTemplates({ profile, transport, expectedTemplates }) {
  assertOwner(profile)
  const prefix = 'projects/' + profile.target.projectId + '/locations/' + profile.target.region + '/'
  const expectedNames = { migrationJob: prefix + 'jobs/orgmaster-prod-migration-runner',
    abortController: prefix + 'services/orgmaster-prod-abort-controller' }
  const result = {}
  for (const kind of ['migrationJob', 'abortController']) {
    const expected = expectedTemplates?.[kind]
    if (expected?.name !== expectedNames[kind] || !H64.test(expected.expectedTemplateSha256 ?? '') ||
        typeof expected.expectedUid !== 'string' || !expected.expectedUid ||
        expected.expectedTemplateSha256 !== sha256(canonicalize(expected.expectedTemplate))) fail('SMOKE_REUSE_TEMPLATE_INVALID')
    const actual = await transport.request('https://run.googleapis.com/v2/' + expected.name)
    const body = { template: actual.template, ...(kind === 'abortController' ? {
      ingress: actual.ingress, invokerIamDisabled: actual.invokerIamDisabled, defaultUriDisabled: actual.defaultUriDisabled,
      binaryAuthorization: actual.binaryAuthorization,
    } : { binaryAuthorization: actual.binaryAuthorization }) }
    const projection = smokeInfraTemplateProjection(body, profile)
    if (actual.name !== expected.name || actual.uid !== expected.expectedUid || actual.reconciling === true || actual.observedGeneration !== actual.generation ||
        sha256(canonicalize(projection)) !== expected.expectedTemplateSha256) fail('SMOKE_REUSE_LIVE_TEMPLATE_DRIFT')
    result[kind] = { ...expected, actualTemplateSha256: sha256(canonicalize(projection)),
      etag: actual.etag, generation: String(actual.generation) }
    if (typeof actual.etag !== 'string' || !actual.etag || !/^[1-9][0-9]*$/u.test(result[kind].generation)) fail('SMOKE_REUSE_TEMPLATE_INVALID')
    if (kind === 'abortController') {
      const revisionName = (value) => {
        if (typeof value !== 'string' || !value) fail('SMOKE_REUSE_CONTROLLER_SERVING_INVALID')
        const full = value.startsWith('projects/') ? value : expected.name + '/revisions/' + value
        if (!full.startsWith(expected.name + '/revisions/') || !/^[a-z0-9-]+$/u.test(full.slice((expected.name + '/revisions/').length))) fail('SMOKE_REUSE_CONTROLLER_SERVING_INVALID')
        return full
      }
      const servingRevision = revisionName(actual.latestReadyRevision)
      if (revisionName(actual.latestCreatedRevision) !== servingRevision ||
          (actual.template.revision && revisionName(actual.template.revision) !== servingRevision)) fail('SMOKE_REUSE_CONTROLLER_SERVING_INVALID')
      for (const rows of [actual.traffic, actual.trafficStatuses]) {
        if (!Array.isArray(rows) || rows.length !== 1 || Number(rows[0].percent) !== 100 || rows[0].tag ||
            !['TRAFFIC_TARGET_ALLOCATION_TYPE_LATEST', 'TRAFFIC_TARGET_ALLOCATION_TYPE_REVISION'].includes(rows[0].type) ||
            (rows[0].revision ? revisionName(rows[0].revision) !== servingRevision : rows[0].type !== 'TRAFFIC_TARGET_ALLOCATION_TYPE_LATEST')) fail('SMOKE_REUSE_CONTROLLER_SERVING_INVALID')
      }
      const revision = await transport.request('https://run.googleapis.com/v2/' + servingRevision)
      const expectedContainer = expected.expectedTemplate.template.containers
      if (revision.name !== servingRevision || revision.conditions?.find((row) => row.type === 'Ready')?.state !== 'CONDITION_SUCCEEDED' ||
          !Array.isArray(revision.containers) || revision.containers.length !== 1 || expectedContainer.length !== 1 ||
          revision.containers[0].name !== 'controller' ||
          revision.serviceAccount !== expected.expectedTemplate.template.serviceAccount) fail('SMOKE_REUSE_CONTROLLER_SERVING_INVALID')
      const servingImageResolution = await transport.readControllerImageResolution(profile, expectedContainer[0].image, revision.containers[0].image)
      assertControllerImageResolutionProof({ profile, parentImage: expectedContainer[0].image,
        servingImage: revision.containers[0].image, proof: servingImageResolution })
      result[kind].servingRevision = servingRevision
      result[kind].servingImageDigest = revision.containers[0].image
      result[kind].servingImageResolution = servingImageResolution
    }
  }
  return result
}

export async function readSmokeReuseProviderState({ root, profile, transport, rotation, sourceRevision, readSourceFile = readReleaseSourceFile, terraformReader = terraformJson }) {
  assertOwner(profile)
  const state = terraformReader(root, ['show', '-json'])
  const stateMeta = terraformReader(root, ['state', 'pull'])
  const manifest = terraformReader(root, ['output', '-json', 'app_release_infra_manifest'])
  let stateMatchesReceipt = sha256(canonicalize(state)) === rotation.stateJsonSha256
  let manifestMatchesReceipt = sha256(canonicalize(manifest)) === rotation.outputManifestSha256
  if (rotation.smokeRotation) {
    const readArtifact = async (ref) => {
      assertImmutableRef(ref, EXPECTED.releaseBucket, ['receipts'])
      const value = await transport.readJson(ref, EXPECTED.releaseBucket, ['receipts'])
      if (!same(value.ref, ref) || !Buffer.isBuffer(value.bytes) || sha256(value.bytes) !== ref.sha256 ||
          !same(JSON.parse(value.bytes.toString('utf8')), value.value)) fail('SMOKE_REUSE_STATE_DRIFT')
      return value.value
    }
    const [sealedState, sealedManifest] = await Promise.all([
      readArtifact(rotation.smokeRotation.afterStateRef),
      readArtifact(rotation.smokeRotation.outputManifestRef),
    ])
    if (rotation.smokeRotation.afterStateRef?.sha256 !== rotation.stateJsonSha256 ||
        rotation.smokeRotation.outputManifestRef?.sha256 !== rotation.outputManifestSha256 ||
        sealedState?.stateMeta?.lineage !== rotation.stateLineage || sealedState?.stateMeta?.serial !== rotation.stateSerial ||
        !same(sealedState?.manifest, sealedManifest)) fail('SMOKE_REUSE_STATE_DRIFT')
    stateMatchesReceipt = same(state, sealedState.stateJson)
    manifestMatchesReceipt = same(manifest, sealedManifest)
  }
  const resources = (module) => [...(module?.resources ?? []), ...(module?.child_modules ?? []).flatMap(resources)]
  // The frozen profile and applied receipt bind all 75 addresses, including data resources.
  const rows = resources(state?.values?.root_module)
  const addresses = rows.map((row) => row.address).sort()
  const infraProfile = JSON.parse(readSourceFile(root, sourceRevision, INFRA_PROFILE))
  const expectedAddresses = [...infraProfile.stageA, ...infraProfile.stageBAdditional].sort()
  if (profile.state.backendKey !== 'dev-040-r2/production-release/default.tfstate' ||
      !same(addresses, expectedAddresses) || new Set(addresses).size !== addresses.length ||
      addresses.length !== rotation.terraformAddressCount || sha256(canonicalize(addresses)) !== rotation.terraformAddressesSha256 ||
      stateMeta.lineage !== rotation.stateLineage || stateMeta.serial !== rotation.stateSerial ||
      !stateMatchesReceipt || !manifestMatchesReceipt ||
      !same(state.outputs?.app_release_infra_manifest?.value ?? state.values?.outputs?.app_release_infra_manifest?.value, manifest) ||
      manifest.project_id !== profile.target.projectId || manifest.region !== profile.target.region ||
      manifest.source_revision !== rotation.sourceRevision || manifest.foundation_manifest_sha256 !== rotation.foundationManifestSha256 ||
      manifest.application_service !== profile.target.serviceName || manifest.runtime_identity !== profile.target.runtimeServiceAccount ||
      manifest.release_bucket !== profile.artifact.releaseBucket || manifest.candidate_smoke_secret !== EXPECTED.secretId ||
      manifest.incident_runtime !== true || manifest.migration_runner_digest !== rotation.migrationRunnerDigest ||
      manifest.controller_image_digest !== rotation.controllerImageDigest) fail('SMOKE_REUSE_STATE_DRIFT')
  const workflow = rows.find((row) => row.address === 'google_workflows_workflow.candidate_smoke[0]')
  const expectedSource = expectedSmokeWorkflowSource({ root, sourceRevision, profile, version: rotation.candidateSmokeRefreshTokenSecretVersion, readSourceFile })
  if (workflow?.values?.source_contents !== expectedSource || workflow.values.name !== profile.verification.candidateWorkflowName ||
      workflow.values.project !== profile.target.projectId || workflow.values.region !== profile.target.region) fail('SMOKE_REUSE_STATE_DRIFT')
  const expectedTemplates = {}
  for (const [kind, address, type, name] of [
    ['migrationJob', 'google_cloud_run_v2_job.migration[0]', 'jobs', 'orgmaster-prod-migration-runner'],
    ['abortController', 'google_cloud_run_v2_service.abort_controller[0]', 'services', 'orgmaster-prod-abort-controller'],
  ]) {
    const value = rows.find((row) => row.address === address)?.values
    if (value?.name !== name || value.project !== profile.target.projectId || value.location !== profile.target.region ||
        typeof value.uid !== 'string' || !value.uid ||
        !Array.isArray(value.template) || value.template.length !== 1) fail('SMOKE_REUSE_STATE_DRIFT')
    const template = smokeInfraTemplateProjection({ template: value.template, binary_authorization: value.binary_authorization,
      ...(kind === 'abortController' ? { ingress: value.ingress, invoker_iam_disabled: value.invoker_iam_disabled, default_uri_disabled: value.default_uri_disabled } : {}) }, profile, { terraform: true })
    expectedTemplates[kind] = { name: 'projects/' + profile.target.projectId + '/locations/' + profile.target.region + '/' + type + '/' + name,
      expectedUid: value.uid,
      expectedTemplate: template, expectedTemplateSha256: sha256(canonicalize(template)) }
  }
  const liveTemplates = await readSmokeReuseLiveTemplates({ profile, transport, expectedTemplates })
  return { backendBucket: 'tfstate-jenfu-platform-prod', backendKey: profile.state.backendKey,
    stateLineage: stateMeta.lineage, stateSerial: stateMeta.serial, stateJsonSha256: rotation.stateJsonSha256,
    outputManifestSha256: rotation.outputManifestSha256, terraformAddressCount: addresses.length,
    terraformAddressesSha256: rotation.terraformAddressesSha256, liveTemplates }
}

export function assertSmokeInfraReuseReceipt({ receipt, profile, sourceLock, intent = null }) {
  assertOwner(profile)
  assertReuseSourceLock(sourceLock, profile)
  const { receiptSha256, ...core } = receipt ?? {}
  const refs = ['sourceLockRef', 'baselineIntentRef', 'reusedInfraReceiptRef', 'priorInfraReceiptRef']
  if (receipt?.schemaVersion !== REUSE_SCHEMA || receipt.ownerApplicationId !== profile.application.id ||
      receipt.projectId !== profile.target.projectId || receipt.region !== profile.target.region ||
      !/^[A-Z0-9][A-Z0-9-]{5,63}$/u.test(receipt.releaseId ?? '') || receipt.sourceRevision !== sourceLock.sourceRevision ||
      receipt.sourceSha256 !== sourceLock.sourceSha256 || receipt.sourceTree !== sourceLock.sourceTree ||
      !/^[a-f0-9]{40}$/u.test(receipt.reusedSourceRevision ?? '') || receipt.reusedSourceRevision === receipt.sourceRevision ||
      receipt.mutationProfile !== 'APP_INFRA_REUSE' || receipt.reuseBasis !== 'APPLICATION_SOURCE_ONLY_NO_INFRA_EXECUTABLE_INPUT_CHANGE' ||
      receipt.status !== 'APPLIED' || receipt.releaseAuthority !== true || receipt.evidenceScope !== 'PRODUCTION_PROVIDER_REUSE' ||
      receipt.credentialMaterialPresent !== false || receiptSha256 !== sha256(canonicalize(core)) ||
      !Number.isFinite(Date.parse(receipt.observedAt)) || (intent && (!same(receipt.baselineIntentRef, intent.baselineIntentRef) ||
        receipt.sourceRevision !== intent.sourceRevision || receipt.sourceSha256 !== intent.sourceSha256))) fail('SMOKE_REUSE_RECEIPT_INVALID')
  for (const field of refs) assertImmutableRef(receipt[field], EXPECTED.releaseBucket, ['receipts'])
  if (receipt.reusedInfraReceiptRef.uri === receipt.sourceLockRef.uri ||
      !/^gs:\/\/jenfu-platform-prod-orgmaster-release\/receipts\/releases\/[A-Z0-9][A-Z0-9-]{5,63}\/app-infra\.json$/u.test(receipt.reusedInfraReceiptRef.uri)) fail('SMOKE_REUSE_RECEIPT_INVALID')
  const sharedCredential = receipt.credentialEvidenceRef?.uri?.includes('/receipts/identity/shared-sync-') === true
  assertImmutableRef(receipt.credentialEvidenceRef, EXPECTED.releaseBucket,
    [sharedCredential ? 'receipts/identity' : 'receipts/credential-reauth'])
  if (sharedCredential) assertImmutableRef(receipt.platformCredentialRef,
    'jenfu-platform-prod-platform-release', ['receipts/credential-reauth'])
  else if (receipt.platformCredentialRef != null) fail('SMOKE_REUSE_RECEIPT_INVALID')
  const provider = receipt.providerReadback
  if (!provider || provider.evidenceScope !== 'OPERATOR_PROVIDER_CURRENT_METADATA' || provider.exactNumericVersion !== receipt.candidateSmokeRefreshTokenSecretVersion ||
      !/^([1-9][0-9]*)$/u.test(provider.exactNumericVersion ?? '') || !Number.isSafeInteger(Number(provider.exactNumericVersion)) || provider.secretState !== 'ENABLED' || provider.secretId !== EXPECTED.secretId ||
      provider.credentialMaterialPresent !== false || !H64.test(provider.workflowSourceSha256 ?? '') ||
      !receipt.controlHead || receipt.controlHead.ref?.uri !== 'gs://' + EXPECTED.releaseBucket + '/control/active.json' ||
      !H64.test(receipt.controlHead.ref.sha256 ?? '') || !/^[1-9][0-9]*$/u.test(receipt.controlHead.generation ?? '') ||
      ['foundationManifestSha256', 'terraformAddressesSha256', 'stateJsonSha256', 'outputManifestSha256', 'executableInputsSha256', 'infrastructureInputsSha256']
        .some((field) => !H64.test(receipt[field] ?? ''))) fail('SMOKE_REUSE_RECEIPT_INVALID')
  const prefix = 'projects/' + profile.target.projectId + '/locations/' + profile.target.region + '/'
  for (const [kind, name, image, account] of [
    ['migrationJob', prefix + 'jobs/orgmaster-prod-migration-runner', receipt.migrationRunnerDigest,
      profile.identities.migratorDbLogin + '.gserviceaccount.com'],
    ['abortController', prefix + 'services/orgmaster-prod-abort-controller', receipt.controllerImageDigest, profile.identities.controller],
  ]) {
    const row = receipt.liveTemplates?.[kind]
    const template = kind === 'migrationJob' ? row?.expectedTemplate?.template?.template : row?.expectedTemplate?.template
    if (row?.name !== name || typeof row.expectedUid !== 'string' || !row.expectedUid || !H64.test(row.expectedTemplateSha256 ?? '') ||
        row.expectedTemplateSha256 !== sha256(canonicalize(row.expectedTemplate)) || row.actualTemplateSha256 !== row.expectedTemplateSha256 ||
        typeof row.etag !== 'string' || !row.etag || !/^[1-9][0-9]*$/u.test(row.generation ?? '') ||
        template?.serviceAccount !== account || template.containers?.length !== 1 || template.containers[0].image !== image ||
        (kind === 'abortController' && (!row.servingRevision?.startsWith(name + '/revisions/') ||
          !/^[a-z0-9-]+$/u.test(row.servingRevision.slice((name + '/revisions/').length))))) fail('SMOKE_REUSE_RECEIPT_INVALID')
    if (kind === 'abortController') assertControllerImageResolutionProof({ profile, parentImage: image,
      servingImage: row.servingImageDigest, proof: row.servingImageResolution })
  }
}

export async function buildSmokeInfraReuseReceipt({ root, profile, transport, releaseId, sourceLock, sourceLockRef, baselineIntentRef,
  baseline, rotationRef, observedAt, readSourceFile = readReleaseSourceFile, readInfrastructureTree = readSmokeReuseInfrastructureTree,
  terraformReader = terraformJson }) {
  assertReuseSourceLock(sourceLock, profile)
  if (sourceLock.releaseId !== releaseId || !Number.isFinite(Date.parse(observedAt))) fail('SMOKE_REUSE_SOURCE_INVALID')
  const rotation = (await transport.readJson(rotationRef, EXPECTED.releaseBucket, ['receipts'])).value
  if (rotation.sourceRevision === sourceLock.sourceRevision) fail('SMOKE_REUSE_SOURCE_INVALID')
  const intent = { sourceRevision: sourceLock.sourceRevision, infraReceiptRef: rotationRef, baselineIntentRef }
  const continuation = await assertAppliedSmokeRotation({ root, profile, transport, intent, values: { infra: rotation }, baseline,
    readSourceFile, readInfrastructureTree, sourceReuse: true })
  const prior = (await transport.readJson(baseline.intent.infraReceiptRef, EXPECTED.releaseBucket)).value
  const tree = readInfrastructureTree(root, sourceLock.sourceRevision)
  if (![baseline.intent.sourceRevision, prior.sourceRevision, rotation.sourceRevision]
    .every((revision) => tree.equals(readInfrastructureTree(root, revision)))) fail('SMOKE_REUSE_INFRA_CHANGED')
  const executable = executablePaths((file) => readSourceFile(root, sourceLock.sourceRevision, file))
    .map((file) => ({ path: file, sha256: sha256(readSourceFile(root, sourceLock.sourceRevision, file)) }))
  const readCurrent = async () => ({
    controlHead: await readSmokeReuseControl({ profile, transport, baselineIntentRef, baseline }),
    providerState: await readSmokeReuseProviderState({ root, profile, transport, rotation, sourceRevision: sourceLock.sourceRevision, readSourceFile, terraformReader }),
    providerReadback: await readSmokeRotationProvider({ root, profile, transport, continuation, readSourceFile }),
  })
  const before = await readCurrent(), after = await readCurrent()
  // Timestamps may advance; no mutable execution binding may drift while sealed.
  const normalize = (value) => ({ ...value, providerReadback: { ...value.providerReadback, observedAt: null } })
  if (!same(normalize(before), normalize(after))) fail('SMOKE_REUSE_PROVIDER_CAS_CHANGED')
  const core = { schemaVersion: REUSE_SCHEMA, ownerApplicationId: profile.application.id, projectId: profile.target.projectId,
    region: profile.target.region, releaseId, sourceRevision: sourceLock.sourceRevision, sourceSha256: sourceLock.sourceSha256,
    sourceTree: sourceLock.sourceTree, sourceLockRef, baselineIntentRef, reusedInfraReceiptRef: rotationRef,
    priorInfraReceiptRef: baseline.intent.infraReceiptRef, reusedSourceRevision: rotation.sourceRevision,
    foundationManifestSha256: rotation.foundationManifestSha256, migrationRunnerDigest: rotation.migrationRunnerDigest,
    controllerImageDigest: rotation.controllerImageDigest, candidateSmokeRefreshTokenSecretVersion: continuation.newVersion,
    credentialEvidenceRef: continuation.credentialEvidenceRef, appliedObservedAt: continuation.appliedObservedAt,
    ...(continuation.platformCredentialRef ? { platformCredentialRef: continuation.platformCredentialRef } : {}),
    executableInputCount: executable.length, executableInputsSha256: sha256(canonicalize(executable)),
    infrastructureInputsSha256: sha256(tree), ...after.providerState, controlHead: after.controlHead,
    providerReadback: after.providerReadback, mutationProfile: 'APP_INFRA_REUSE',
    reuseBasis: 'APPLICATION_SOURCE_ONLY_NO_INFRA_EXECUTABLE_INPUT_CHANGE', status: 'APPLIED',
    releaseAuthority: true, evidenceScope: 'PRODUCTION_PROVIDER_REUSE', credentialMaterialPresent: false, observedAt }
  const receipt = { ...core, receiptSha256: sha256(canonicalize(core)) }
  assertSmokeInfraReuseReceipt({ receipt, profile, sourceLock })
  return receipt
}

export async function assertSmokeInfraReuseEvidence({ root, profile, transport, intent, values, baseline,
  readSourceFile = readReleaseSourceFile, readInfrastructureTree = readSmokeReuseInfrastructureTree }) {
  const receipt = (await transport.readJson(intent.infraReceiptRef, EXPECTED.releaseBucket)).value
  if (!same(receipt, values.infra)) fail('SMOKE_REUSE_RECEIPT_INVALID')
  assertSmokeInfraReuseReceipt({ receipt, profile, sourceLock: values.sourceLock, intent })
  const lock = (await transport.readJson(receipt.sourceLockRef, EXPECTED.releaseBucket)).value
  assertReuseSourceLock(lock, profile)
  if (lock.sourceRevision !== receipt.sourceRevision || lock.sourceSha256 !== receipt.sourceSha256 || lock.sourceTree !== receipt.sourceTree ||
      lock.releaseId !== receipt.releaseId || !same(receipt.priorInfraReceiptRef, baseline.intent.infraReceiptRef)) fail('SMOKE_REUSE_RECEIPT_INVALID')
  const rotation = (await transport.readJson(receipt.reusedInfraReceiptRef, EXPECTED.releaseBucket)).value
  const continuation = await assertAppliedSmokeRotation({ root, profile, transport,
    intent: { ...intent, infraReceiptRef: receipt.reusedInfraReceiptRef }, values: { infra: rotation }, baseline, readSourceFile, readInfrastructureTree, sourceReuse: true })
  for (const field of ['foundationManifestSha256', 'migrationRunnerDigest', 'controllerImageDigest', 'terraformAddressCount',
    'terraformAddressesSha256', 'stateLineage', 'stateSerial', 'stateJsonSha256', 'outputManifestSha256', 'credentialEvidenceRef']) {
    if (!same(receipt[field], rotation[field])) fail('SMOKE_REUSE_RECEIPT_INVALID')
  }
  if (!same(receipt.platformCredentialRef ?? null, continuation.platformCredentialRef ?? null)) fail('SMOKE_REUSE_RECEIPT_INVALID')
  const tree = readInfrastructureTree(root, intent.sourceRevision)
  if (sha256(tree) !== receipt.infrastructureInputsSha256 || ![baseline.intent.sourceRevision, rotation.sourceRevision]
    .every((revision) => tree.equals(readInfrastructureTree(root, revision)))) fail('SMOKE_REUSE_INFRA_CHANGED')
  const executable = executablePaths((file) => readSourceFile(root, intent.sourceRevision, file))
    .map((file) => ({ path: file, sha256: sha256(readSourceFile(root, intent.sourceRevision, file)) }))
  if (sha256(canonicalize(executable)) !== receipt.executableInputsSha256 || executable.length !== receipt.executableInputCount ||
      receipt.appliedObservedAt !== continuation.appliedObservedAt || receipt.reusedSourceRevision !== rotation.sourceRevision ||
      receipt.candidateSmokeRefreshTokenSecretVersion !== continuation.newVersion ||
      receipt.providerReadback.workflowSourceSha256 !== sha256(expectedSmokeWorkflowSource({ root, profile,
        sourceRevision: intent.sourceRevision, version: continuation.newVersion, readSourceFile }))) fail('SMOKE_REUSE_RECEIPT_INVALID')
  return { ...continuation, evidenceScope: 'OWNER_SEALED_APPLIED_ROTATION_REUSE', infraReceiptRef: intent.infraReceiptRef,
    reusedInfraReceiptRef: receipt.reusedInfraReceiptRef, reusedSourceRevision: receipt.reusedSourceRevision }
}

export async function assertSmokeInfraReuseContinuation(input) {
  const result = await assertSmokeInfraReuseEvidence(input)
  if (!same(input.values.infra.controlHead, await readSmokeReuseControl({ profile:input.profile,transport:input.transport,
    baselineIntentRef:input.intent.baselineIntentRef,baseline:input.baseline }))) fail('SMOKE_REUSE_RECEIPT_INVALID')
  return result
}
