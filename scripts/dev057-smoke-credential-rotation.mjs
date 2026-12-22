#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createOwnerTransport, canonicalize, sha256 } from './lib/dev012-owner-release-runtime.mjs'
import { readGitAuthority } from './lib/dev012-owner-prerequisite-producer.mjs'
import { readGitBlob } from './lib/dev012-owner-stage-executor.mjs'
import { verifyOfficialMergedSource } from './lib/dev012-official-source-review.mjs'
import { readRoutineBaseline, resolveRoutineControlBaseline } from './lib/dev040-routine-release.mjs'
import { assertDev040ReleaseIntent } from './lib/dev040-orgmaster-independent-release.mjs'
import { assertOrdinaryToolRotation, MIGRATION_JOB_ADDRESS } from './lib/dev040-tool-image-rotation.mjs'
import { assertRequiredToolSourceQc } from './dev040-tool-image-rotation.mjs'
import { createToolTerraform, terraformVariablesFromState } from './lib/dev040-tool-terraform.mjs'
import { readAbortedSmokeStep, assertAbortedSmokeState, assertSmokeCredentialRotationPlan, expectedSmokeWorkflowSource, readSmokeReuseControl,
  readSmokeWorkflowCorrectionBaseline, assertSmokeWorkflowCorrectionReadback, assertSmokeWorkflowContractCorrectionContinuation,
  assertSmokeWorkflowCorrectionState, SMOKE_WORKFLOW_CONTRACT_CORRECTION_PROFILE } from './lib/dev057-smoke-rotation-continuation.mjs'
import { validateReauthReceipt } from './lib/dev057-smoke-credential-reauth.mjs'
import { validateSharedSmokeCredentialEvidence } from './lib/dev057-shared-smoke-credential-evidence.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const H64 = /^[a-f0-9]{64}$/u
function fail(code) { throw Object.assign(new Error(code), { code }) }
const same = (left, right) => canonicalize(left) === canonicalize(right)
const seal = value => ({ ...value, receiptSha256: sha256(canonicalize(value)) })

function assertSeal(value, schemaVersion, code) {
  const { receiptSha256, ...core } = value ?? {}
  if (value?.schemaVersion !== schemaVersion || receiptSha256 !== sha256(canonicalize(core))) fail(code)
  return value
}

export function workflowControlPlane(value) {
  const { sourceContents, revisionCreateTime, revisionId, updateTime, ...stable } = value ?? {}
  return stable
}

export function smokeRotationBaselineVersion({ toolVersion, baselineInfra = null, continuation = null }) {
  if (!/^[1-9][0-9]*$/u.test(toolVersion ?? '') || !Number.isSafeInteger(Number(toolVersion))) {
    fail('SMOKE_ROTATION_VERSION_BASELINE_INVALID')
  }
  if (baselineInfra?.mutationProfile !== 'APP_INFRA_SMOKE_CREDENTIAL_ROTATION') return toolVersion
  if (baselineInfra.schemaVersion !== 'jenfu.dev012.app-infra-receipt.v1' ||
      continuation?.evidenceScope !== 'OWNER_SEALED_RELEASED_ROTATION_BASELINE' ||
      !same(continuation.infraReceiptRef, baselineInfra.receiptRef) ||
      continuation.newVersion !== baselineInfra.candidateSmokeRefreshTokenSecretVersion ||
      !/^[1-9][0-9]*$/u.test(continuation.newVersion ?? '') || !Number.isSafeInteger(Number(continuation.newVersion))) {
    fail('SMOKE_ROTATION_VERSION_BASELINE_INVALID')
  }
  return continuation.newVersion
}

export function smokeRotationToolAdmissionIntent({ baselineIntent, baselineIntentRef, sourceRevision, toolRotationRef }) {
  return { ...baselineIntent, sourceRevision, infraReceiptRef: toolRotationRef, baselineIntentRef }
}

// Join the already verified runner, released smoke and new credential evidence.
// A replacement runner must preserve the old Workflow until its own rotation.
export function assertSmokeToolSuccessor({ baselineInfraRef, baselineInfra, toolRotationRef, toolRead, toolEvidence,
  baselineIntentRef, previousVersion, nextVersion, versionChain, sharedCredential, binding, abortedStep }) {
  const tool = toolRead.value
  const proof = tool.toolRotation
  const historical = baselineInfraRef.sha256 === 'cb77dd001f6c3ed7365d1152cbf618ae11e458b2611a3565f791d3782ea649a2' &&
    toolRotationRef.sha256 === '48eeb2ea1f1c6563f63311cf5d6678d406e4684f72ad2c498ba4d6f694443cf9' &&
    previousVersion === '25' && nextVersion === '26'
  const startingVersion = abortedStep?.applied.candidateSmokeRefreshTokenSecretVersion ?? baselineInfra.candidateSmokeRefreshTokenSecretVersion
  const successor = sharedCredential && binding && same(versionChain, [previousVersion, nextVersion]) &&
    /^[1-9][0-9]*$/u.test(previousVersion) && Number.isSafeInteger(Number(nextVersion)) &&
    String(Number(previousVersion) + 1) === nextVersion && startingVersion === previousVersion &&
    same(proof.baselineInfraRef, baselineInfraRef) && proof.baselineSourceRevision === baselineInfra.sourceRevision &&
    proof.previousMigrationRunnerDigest === baselineInfra.migrationRunnerDigest &&
    tool.controllerImageDigest === baselineInfra.controllerImageDigest && tool.foundationManifestSha256 === baselineInfra.foundationManifestSha256 &&
    tool.stateLineage === baselineInfra.stateLineage && Number.isSafeInteger(tool.stateSerial) &&
    Number.isSafeInteger(baselineInfra.stateSerial) && tool.stateSerial > baselineInfra.stateSerial &&
    toolEvidence.liveJobReadback === 'VERIFIED' && toolEvidence.ddlExecuted === 0 &&
    same(tool.imageRotation.updates.map(row => row.address), [MIGRATION_JOB_ADDRESS])
  if ((!historical && !successor) || !same(toolRead.ref, toolRotationRef) || !same(proof.baselineIntentRef, baselineIntentRef) ||
      toolEvidence.candidateSmokeRefreshTokenSecretVersion !== baselineInfra.candidateSmokeRefreshTokenSecretVersion)
    fail('SMOKE_ROTATION_VERSION_BASELINE_INVALID')
}

export function assertReleasedSmokeRotationBaseline({ baselineInfra, baselineInfraRef, baselineIntent,
  toolRotationRef, toolReceipt, currentSourceRevision, isAncestor }) {
  const receipt = assertSeal(baselineInfra, 'jenfu.dev012.app-infra-receipt.v1', 'SMOKE_ROTATION_VERSION_BASELINE_INVALID')
  const proof = receipt.smokeRotation
  if (!same(baselineIntent?.infraReceiptRef, baselineInfraRef) || receipt.ownerApplicationId !== 'orgmaster' ||
      receipt.projectId !== 'jenfu-platform-prod' || receipt.region !== 'asia-east1' ||
      receipt.mutationProfile !== 'APP_INFRA_SMOKE_CREDENTIAL_ROTATION' || receipt.status !== 'APPLIED' ||
      receipt.releaseAuthority !== true || receipt.evidenceScope !== 'PRODUCTION_PROVIDER' ||
      !/^[a-f0-9]{40}$/u.test(receipt.sourceRevision ?? '') || isAncestor(receipt.sourceRevision, currentSourceRevision) !== true ||
      !/^[1-9][0-9]*$/u.test(receipt.candidateSmokeRefreshTokenSecretVersion ?? '') ||
      !Number.isSafeInteger(Number(receipt.candidateSmokeRefreshTokenSecretVersion)) ||
      proof?.schemaVersion !== 'orgmaster.smoke-credential-rotation.v1' || !same(proof.toolRotationRef, toolRotationRef) ||
      !same(proof.credentialEvidenceRef, receipt.credentialEvidenceRef) || proof.nextVersion !== receipt.candidateSmokeRefreshTokenSecretVersion ||
      !/^[1-9][0-9]*$/u.test(proof.previousVersion ?? '') || Number(proof.previousVersion) >= Number(proof.nextVersion) ||
      proof.sourceProof?.sourceRevision !== receipt.sourceRevision || proof.sourceProof.status !== 'OFFICIAL_MERGED_PR_VERIFIED' ||
      proof.sourceProof.branchProtected !== true || proof.sourceProof.requiredSourceQc !== 'SUCCESS' ||
      ['foundationManifestSha256', 'migrationRunnerDigest', 'controllerImageDigest'].some((field) => !same(receipt[field], toolReceipt?.[field]))) {
    fail('SMOKE_ROTATION_VERSION_BASELINE_INVALID')
  }
  return { evidenceScope: 'OWNER_SEALED_RELEASED_ROTATION_BASELINE', infraReceiptRef: baselineInfraRef,
    newVersion: receipt.candidateSmokeRefreshTokenSecretVersion }
}

function command(name, args) {
  const result = spawnSync(name, args, { cwd: root, encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024 })
  if (result.error || result.status !== 0) fail('SMOKE_ROTATION_COMMAND_FAILED')
  return result.stdout.trim()
}

function gitIsAncestor(root, ancestor, descendant) {
  if (!/^[a-f0-9]{40}$/u.test(ancestor ?? '') || !/^[a-f0-9]{40}$/u.test(descendant ?? '')) return false
  const result = spawnSync('git', ['merge-base', '--is-ancestor', ancestor, descendant],
    { cwd: root, windowsHide: true, stdio: ['ignore', 'ignore', 'ignore'] })
  if (result.error) fail('SMOKE_ROTATION_CREDENTIAL_CHAIN_SOURCE_INVALID')
  return result.status === 0
}

export function validateSmokeCredentialChain({ root, sourceRevision, credential, predecessor = null,
  nowMs = Date.now(), isAncestor = (ancestor, descendant) => gitIsAncestor(root, ancestor, descendant) }) {
  validateReauthReceipt(credential, { sourceRevision,
    expectedPreviousVersion: credential?.secret?.previousVersion, expectedNewVersion: credential?.secret?.newVersion, nowMs })
  if (!predecessor) return { previousVersion: credential.secret.previousVersion,
    nextVersion: credential.secret.newVersion, versionChain: [credential.secret.previousVersion, credential.secret.newVersion] }
  const predecessorObservedAt = Date.parse(predecessor.observedAt)
  validateReauthReceipt(predecessor, { sourceRevision: predecessor.sourceRevision,
    expectedPreviousVersion: predecessor?.secret?.previousVersion, expectedNewVersion: predecessor?.secret?.newVersion,
    nowMs: predecessorObservedAt })
  if (!Number.isFinite(predecessorObservedAt) || predecessorObservedAt > Date.parse(credential.authenticatedAt) ||
      isAncestor(predecessor.sourceRevision, sourceRevision) !== true ||
      predecessor.secret.newVersion !== credential.secret.previousVersion ||
      predecessor.identityPairSha256 !== credential.identityPairSha256 ||
      predecessor.principalId !== credential.principalId || predecessor.employeeId !== credential.employeeId) {
    fail('SMOKE_ROTATION_CREDENTIAL_CHAIN_INVALID')
  }
  return { previousVersion: predecessor.secret.previousVersion, nextVersion: credential.secret.newVersion,
    versionChain: [predecessor.secret.previousVersion, predecessor.secret.newVersion, credential.secret.newVersion] }
}

function parseRef(value, expression, code) {
  const match = expression.exec(value ?? '')
  if (!match) fail(code)
  return { uri: value.slice(0, value.lastIndexOf('#')), sha256: match.groups.sha256 }
}

async function optionalJson(transport, uri, bucket) {
  try { return await transport.readJson({ uri, sha256: (await transport.readBytes(uri, { prefixes: ['receipts'] })).ref.sha256 }, bucket, ['receipts']) }
  catch (error) { if (error?.code === 'MISSING') return null; throw error }
}

function workflowName(profile) {
  return `projects/${profile.target.projectId}/locations/${profile.target.region}/workflows/${profile.verification.candidateWorkflowName}`
}

async function readWorkflow(transport, profile) {
  const name = workflowName(profile)
  const workflow = await transport.request(`https://workflows.googleapis.com/v1/${name}`)
  if (workflow.name !== name || workflow.state !== 'ACTIVE' || typeof workflow.revisionId !== 'string' || !workflow.revisionId) fail('SMOKE_ROTATION_WORKFLOW_READBACK_INVALID')
  return workflow
}

export function assertSharedSmokeWorkflowBaseline({ root, profile, sourceRevision, previousVersion, workflow }) {
  const expectedSource = expectedSmokeWorkflowSource({ root, profile, sourceRevision, version: previousVersion })
  if (workflow?.state !== 'ACTIVE' || typeof workflow.revisionId !== 'string' || !workflow.revisionId ||
      workflow.sourceContents !== expectedSource) fail('SMOKE_ROTATION_VERSION_BASELINE_INVALID')
  return { sourceRevision, previousVersion, revisionId: workflow.revisionId }
}

export async function submitSmokeRotationApplyOnce({ fenceRead, expectedFence, beforeSubmit, readBaseline,
  assertBaseline, readBinaryPlan, putFence, applyPlan }) {
  if (fenceRead && !same(fenceRead.value, expectedFence)) fail('SMOKE_ROTATION_APPLY_FENCE_INVALID')
  if (fenceRead) return { submitted: false, fenced: true }
  await beforeSubmit()
  assertBaseline(await readBaseline())
  const binaryPlan = await readBinaryPlan()
  const claim = await putFence(expectedFence)
  if (!claim.reused) {
    try { await applyPlan(binaryPlan) } catch {}
  }
  return { submitted: !claim.reused, fenced: true }
}

export async function executeSmokeCredentialRotation({ root, profile, git, sourceProof, transport, terraform,
  credentialRef, platformCredentialRef = null, predecessorCredentialRef = null, toolRotationRef, apply = false,
  now = () => new Date().toISOString(),
  verifySource = () => readGitAuthority(root, profile) }) {
  const bucket = profile.artifact.releaseBucket
  if (git.clean !== true || git.branch !== 'master' || sourceProof?.sourceRevision !== git.sourceRevision ||
      sourceProof.status !== 'OFFICIAL_MERGED_PR_VERIFIED' || sourceProof.requiredSourceQc !== 'SUCCESS') fail('SMOKE_ROTATION_OFFICIAL_SOURCE_REQUIRED')
  if (platformCredentialRef && predecessorCredentialRef) fail('SMOKE_ROTATION_CREDENTIAL_CHAIN_INVALID')
  const sharedCredential = platformCredentialRef !== null
  const credentialRead = await transport.readJson(credentialRef, bucket,
    [sharedCredential ? 'receipts/identity' : 'receipts/credential-reauth'])
  const credential = credentialRead.value
  const platformCredentialRead = sharedCredential
    ? await transport.readJson(platformCredentialRef, 'jenfu-platform-prod-platform-release', ['receipts/credential-reauth'])
    : null
  const predecessorRead = predecessorCredentialRef
    ? await transport.readJson(predecessorCredentialRef, bucket, ['receipts/credential-reauth']) : null
  if (predecessorRead && !same(predecessorRead.ref, predecessorCredentialRef)) fail('SMOKE_ROTATION_CREDENTIAL_CHAIN_REF_INVALID')
  const validateCredentialChain = (nowMs = Date.now()) => sharedCredential
    ? validateSharedSmokeCredentialEvidence({ identity: credential, platformCredential: platformCredentialRead.value, nowMs })
    : validateSmokeCredentialChain({ root, sourceRevision: git.sourceRevision,
      credential, predecessor: predecessorRead?.value ?? null, nowMs })
  const { previousVersion, nextVersion, versionChain } = validateCredentialChain(sharedCredential
    ? Date.now() : Number.isInteger(credential.authTime) ? credential.authTime * 1000 : Number.NaN)
  const controlRead = await transport.readBytes(`gs://${bucket}/control/active.json`, { prefixes: ['control'] })
  const control = JSON.parse(controlRead.bytes.toString('utf8'))
  const { controlSha256, ...controlCore } = control
  if (controlSha256 !== sha256(canonicalize(controlCore)) || control.state !== 'FINALIZED' ||
      !['RELEASED', 'PRE_ACTIVATION_ABORTED'].includes(control.result) || control.ownerApplicationId !== 'orgmaster') fail('SMOKE_ROTATION_CONTROL_INVALID')
  const attemptedIntent = await transport.readBytes(`gs://${bucket}/receipts/releases/${control.releaseId}/release-intent.json`, { prefixes: ['receipts'] })
  const baselineIntentRef = await resolveRoutineControlBaseline({ profile, transport, control,
    attempt: { ...attemptedIntent, value: JSON.parse(attemptedIntent.bytes.toString('utf8')) } })
  const baseline = await readRoutineBaseline({ profile, transport, baselineIntentRef })
  const toolRead = await transport.readJson(toolRotationRef, bucket, ['receipts/tool-rotations'])
  const toolEvidence = await assertOrdinaryToolRotation({ root, profile, transport,readHistoricalBaseline:readRoutineBaseline,
    intent: smokeRotationToolAdmissionIntent({ baselineIntent: baseline.intent, baselineIntentRef,
      sourceRevision: git.sourceRevision, toolRotationRef }),
    receipt: toolRead.value, baseline })
  const workflowBaselineSourceRevision = toolRead.value.sourceRevision
  const baselineInfraRead = await transport.readJson(baseline.intent.infraReceiptRef, bucket, ['receipts'])
  if (!same(baselineInfraRead.ref, baseline.intent.infraReceiptRef)) fail('SMOKE_ROTATION_VERSION_BASELINE_INVALID')
  const baselineInfra = baselineInfraRead.value
  let continuation = null, abortedStep = null
  if (baselineInfra?.mutationProfile === 'APP_INFRA_SMOKE_CREDENTIAL_ROTATION') {
    // A verified successor tool can preserve the released credential. Check the old pair against its own tool.
    const priorRef = baselineInfra.smokeRotation?.toolRotationRef
    let prior = toolRead
    if (!same(priorRef, toolRotationRef)) {
      if (sharedCredential && previousVersion !== baselineInfra.candidateSmokeRefreshTokenSecretVersion) {
        abortedStep = await readAbortedSmokeStep({ root, profile, transport, baselineIntentRef, baseline, head: controlRead,
          predecessor: { receipt: toolRead.value, receiptRef: toolRead.ref, continuationEvidence: toolEvidence },
          previousVersion, binding: credential.platformCredentialBinding })
      }
      assertSmokeToolSuccessor({ abortedStep, baselineInfraRef: baselineInfraRead.ref, baselineInfra, toolRotationRef, toolRead, toolEvidence,
        baselineIntentRef, previousVersion, nextVersion, versionChain, sharedCredential, binding: credential.platformCredentialBinding })
      prior = await transport.readJson(priorRef, bucket, ['receipts/tool-rotations'])
      if (!same(prior.ref, priorRef)) fail('SMOKE_ROTATION_VERSION_BASELINE_INVALID')
    }
    continuation = assertReleasedSmokeRotationBaseline({ baselineInfra, baselineInfraRef: baselineInfraRead.ref,
      baselineIntent: baseline.intent, toolRotationRef: prior.ref, toolReceipt: prior.value, currentSourceRevision: git.sourceRevision,
      isAncestor: (from, to) => {
        try { command('git', ['merge-base', '--is-ancestor', from, to]); return true } catch { return false }
      } })
  }
  let baselineVersion = smokeRotationBaselineVersion({
    toolVersion: toolEvidence.candidateSmokeRefreshTokenSecretVersion,
    baselineInfra: baselineInfra?.mutationProfile === 'APP_INFRA_SMOKE_CREDENTIAL_ROTATION'
      ? { ...baselineInfra, receiptRef: baselineInfraRead.ref } : null,
    continuation,
  })
  if (abortedStep) baselineVersion = abortedStep.applied.candidateSmokeRefreshTokenSecretVersion
  if (baselineVersion !== previousVersion) {
    if (!sharedCredential) fail('SMOKE_ROTATION_VERSION_BASELINE_INVALID')
    assertSharedSmokeWorkflowBaseline({ root, profile, sourceRevision: workflowBaselineSourceRevision,
      previousVersion, workflow: await readWorkflow(transport, profile) })
    baselineVersion = previousVersion
  }
  const service = await transport.getService(profile)
  transport.assertServiceSettled(service); transport.assertCanonicalEntrypoint(profile, service)
  if (transport.effectiveRevision(service) !== baseline.activeRevision || [...(service.traffic ?? []), ...(service.trafficStatuses ?? [])].some(row => row.tag)) fail('SMOKE_ROTATION_SERVICE_BASELINE_INVALID')
  const sameControl = async () => {
    if (!same(await verifySource(), git)) fail('SMOKE_ROTATION_SOURCE_CHANGED')
    const current = await transport.readBytes(controlRead.ref.uri, { prefixes: ['control'] })
    if (!current.bytes.equals(controlRead.bytes) || String(current.metadata.generation) !== String(controlRead.metadata.generation)) fail('SMOKE_ROTATION_CONTROL_CAS_CHANGED')
  }
  const releaseId = `ORGMASTER-SMOKE-V${nextVersion}-${git.sourceRevision.slice(0, 12).toUpperCase()}`
  const prefix = `gs://${bucket}/receipts/releases/${releaseId}`
  const put = (name, value) => transport.putJson(`${prefix}/${name}.json`, value, { bucket, prefix: 'receipts' })
  const existing = await optionalJson(transport, `${prefix}/app-infra.json`, bucket)
  if (existing) {
    const receipt = assertSeal(existing.value, 'jenfu.dev012.app-infra-receipt.v1', 'SMOKE_ROTATION_RECEIPT_INVALID')
    if (receipt.ownerApplicationId !== 'orgmaster' || receipt.sourceRevision !== git.sourceRevision ||
        receipt.mutationProfile !== 'APP_INFRA_SMOKE_CREDENTIAL_ROTATION' || receipt.status !== 'APPLIED' ||
        receipt.releaseAuthority !== true || receipt.candidateSmokeRefreshTokenSecretVersion !== nextVersion ||
        !same(receipt.credentialEvidenceRef, credentialRef) || !same(receipt.smokeRotation?.toolRotationRef, toolRotationRef) ||
        !same(receipt.platformCredentialRef ?? null, platformCredentialRef) ||
        !same(receipt.smokeRotation?.platformCredentialRef ?? null, platformCredentialRef) ||
        !same(receipt.smokeRotation?.credentialPredecessorRef ?? null, predecessorCredentialRef ?? null) ||
        !same(receipt.smokeRotation?.credentialEvidenceRef, credentialRef) || !same(receipt.smokeRotation?.sourceProof, sourceProof)) {
      fail('SMOKE_ROTATION_RECEIPT_INVALID')
    }
    return { status: 'APPLIED', reused: true, ref: existing.ref }
  }
  await terraform.initialize()
  const infraProfile = JSON.parse(readGitBlob(root, 'config/release/dev040-production-release-infra-plan.json', git.sourceRevision))
  const preparedRead = await optionalJson(transport, `${prefix}/prepared.json`, bucket)
  let prepared, preparedRef, beforeState, beforeWorkflow, manifest, planProof
  if (preparedRead) {
    prepared = assertSeal(preparedRead.value, 'orgmaster.smoke-credential-rotation-prepared.v1', 'SMOKE_ROTATION_PREPARED_INVALID')
    preparedRef = preparedRead
    if (prepared.ownerApplicationId !== 'orgmaster' || prepared.sourceRevision !== git.sourceRevision || prepared.releaseId !== releaseId ||
        !same(prepared.baselineIntentRef, baselineIntentRef) || !same(prepared.toolRotationRef, toolRotationRef) ||
        !same(prepared.credentialEvidenceRef, credentialRef) ||
        !same(prepared.platformCredentialRef ?? null, platformCredentialRef) ||
        !same(prepared.credentialPredecessorRef ?? null, predecessorCredentialRef ?? null) || prepared.previousVersion !== previousVersion ||
        prepared.nextVersion !== nextVersion || !same(prepared.sourceProof, sourceProof) ||
        !same(prepared.controlBaseline, controlRead.ref) || prepared.controlGeneration !== String(controlRead.metadata.generation) ||
        prepared.applyClaimAt !== prepared.observedAt || !Number.isFinite(Date.parse(prepared.applyClaimAt))) {
      fail('SMOKE_ROTATION_PREPARED_BASELINE_CHANGED')
    }
    validateCredentialChain(Date.parse(prepared.applyClaimAt))
    const [savedPlan, savedState, savedWorkflow, savedControl] = await Promise.all([
      transport.readJson(prepared.planJsonRef, bucket, ['receipts']),
      transport.readJson(prepared.beforeStateRef, bucket, ['receipts']),
      transport.readJson(prepared.providerWorkflowBeforeRef, bucket, ['receipts']),
      transport.readBytes(prepared.controlSnapshotRef.uri, { prefixes: ['receipts'], expectedSha256: prepared.controlSnapshotRef.sha256 }),
    ])
    await transport.readBytes(prepared.binaryPlanRef.uri, { prefixes: ['receipts'], expectedSha256: prepared.binaryPlanRef.sha256 })
    if (!same(savedPlan.ref, prepared.planJsonRef) || !same(savedState.ref, prepared.beforeStateRef) ||
        !same(savedWorkflow.ref, prepared.providerWorkflowBeforeRef) || !same(savedControl.ref, prepared.controlSnapshotRef) ||
        !savedControl.bytes.equals(controlRead.bytes)) fail('SMOKE_ROTATION_PREPARED_REF_INVALID')
    beforeState = savedState.value; beforeWorkflow = savedWorkflow.value; manifest = beforeState.manifest
    assertAbortedSmokeState(abortedStep, beforeState, beforeWorkflow)
    planProof = assertSmokeCredentialRotationPlan({ root, profile, sourceRevision: git.sourceRevision,
      previousSourceRevision: workflowBaselineSourceRevision,
      plan: savedPlan.value, infraProfile, previousVersion, nextVersion, versionChain })
    const expectedBeforeSource = expectedSmokeWorkflowSource({ root, profile, sourceRevision: workflowBaselineSourceRevision, version: previousVersion })
    if (!same(planProof, prepared.planProof) || beforeState.stateMeta.serial !== prepared.beforeSerial ||
        (prepared.workflowBaselineSourceRevision ?? prepared.sourceRevision) !== workflowBaselineSourceRevision ||
        beforeState.stateMeta.lineage !== prepared.stateLineage || beforeWorkflow.sourceContents !== expectedBeforeSource ||
        manifest.migration_runner_digest !== toolRead.value.migrationRunnerDigest ||
        manifest.controller_image_digest !== toolRead.value.controllerImageDigest ||
        manifest.foundation_manifest_sha256 !== toolRead.value.foundationManifestSha256) fail('SMOKE_ROTATION_PREPARED_PLAN_INVALID')
  } else {
    beforeState = await terraform.read()
    manifest = beforeState.manifest
    if (manifest.migration_runner_digest !== toolRead.value.migrationRunnerDigest ||
        manifest.controller_image_digest !== toolRead.value.controllerImageDigest ||
        manifest.foundation_manifest_sha256 !== toolRead.value.foundationManifestSha256) fail('SMOKE_ROTATION_STATE_BASELINE_INVALID')
    const variables = terraformVariablesFromState({ state: beforeState.stateMeta, profile, sourceRevision: git.sourceRevision,
      candidateSmokeRefreshTokenSecretVersion: nextVersion })
    if (variables.candidate_smoke_refresh_token_secret_version !== nextVersion) fail('SMOKE_ROTATION_VERSION_BASELINE_INVALID')
    const planResult = await terraform.plan({ variables })
    planProof = assertSmokeCredentialRotationPlan({ root, profile, sourceRevision: git.sourceRevision,
      previousSourceRevision: workflowBaselineSourceRevision,
      plan: planResult.plan, infraProfile, previousVersion, nextVersion, versionChain })
    beforeWorkflow = await readWorkflow(transport, profile)
    assertAbortedSmokeState(abortedStep, beforeState, beforeWorkflow)
    const expectedBeforeSource = expectedSmokeWorkflowSource({ root, profile, sourceRevision: workflowBaselineSourceRevision, version: previousVersion })
    if (beforeWorkflow.sourceContents !== expectedBeforeSource) fail('SMOKE_ROTATION_WORKFLOW_BASELINE_INVALID')
    await sameControl()
    if (!apply) return { status: 'READY', releaseAuthority: false, sourceRevision: git.sourceRevision,
      previousVersion, nextVersion, addressCount: planProof.addressActions.length, imageBuilds: 0, ddlExecuted: 0 }
    const observedAt = now()
    validateCredentialChain(Date.parse(observedAt))
    const [binaryPlan, planJson, beforeStateRef, beforeWorkflowRef, controlSnapshot] = await Promise.all([
      transport.putBytes(`${prefix}/plan.bin`, planResult.binaryPlan, { bucket, prefix: 'receipts', contentType: 'application/octet-stream' }),
      put('plan', planResult.plan), put('before-state', beforeState), put('provider-workflow-before', beforeWorkflow),
      transport.putBytes(`${prefix}/control-baseline.json`, controlRead.bytes, { bucket, prefix: 'receipts', contentType: 'application/json' }),
    ])
    prepared = seal({ schemaVersion: 'orgmaster.smoke-credential-rotation-prepared.v1', ownerApplicationId: 'orgmaster',
      sourceRevision: git.sourceRevision, releaseId, baselineIntentRef, toolRotationRef, credentialEvidenceRef: credentialRef,
      ...(platformCredentialRef ? { platformCredentialRef } : {}),
      ...(workflowBaselineSourceRevision === git.sourceRevision ? {} : { workflowBaselineSourceRevision }),
      ...(predecessorCredentialRef ? { credentialPredecessorRef: predecessorCredentialRef } : {}),
      previousVersion, nextVersion, sourceProof, controlBaseline: controlRead.ref, controlSnapshotRef: controlSnapshot.ref,
      controlGeneration: String(controlRead.metadata.generation), beforeSerial: beforeState.stateMeta.serial,
      stateLineage: beforeState.stateMeta.lineage, binaryPlanRef: binaryPlan.ref, planJsonRef: planJson.ref,
      beforeStateRef: beforeStateRef.ref, providerWorkflowBeforeRef: beforeWorkflowRef.ref, planProof,
      applyClaimAt: observedAt, observedAt })
    preparedRef = await put('prepared', prepared)
  }
  if (!apply) {
    validateCredentialChain()
    return { status: 'PREPARED', releaseAuthority: false, sourceRevision: git.sourceRevision,
      previousVersion, nextVersion, addressCount: planProof.addressActions.length, imageBuilds: 0, ddlExecuted: 0 }
  }
  const fenceUri = `${prefix}/apply-attempt.json`
  const fenceRead = await optionalJson(transport, fenceUri, bucket)
  const expectedFence = { schemaVersion: 'orgmaster.smoke-credential-rotation-apply.v1', sourceRevision: git.sourceRevision,
    preparedRef: preparedRef.ref, preparedReceiptSha256: prepared.receiptSha256, binaryPlanRef: prepared.binaryPlanRef,
    expectedStateSerial: prepared.beforeSerial, submittedAt: prepared.applyClaimAt }
  await submitSmokeRotationApplyOnce({ fenceRead, expectedFence, beforeSubmit: async () => {
    validateCredentialChain()
    await sameControl()
  },
    readBaseline: async () => {
      const [state, workflow] = await Promise.all([terraform.read(), readWorkflow(transport, profile)])
      return { state, workflow }
    },
    assertBaseline: ({ state, workflow }) => {
      if (state.stateMeta.serial !== prepared.beforeSerial || state.stateMeta.lineage !== prepared.stateLineage ||
          !same(workflow, beforeWorkflow)) fail('SMOKE_ROTATION_STATE_CAS_CHANGED')
    },
    readBinaryPlan: () => transport.readBytes(prepared.binaryPlanRef.uri,
      { prefixes: ['receipts'], expectedSha256: prepared.binaryPlanRef.sha256 }),
    putFence: value => transport.putJson(fenceUri, value, { bucket, prefix: 'receipts' }),
    applyPlan: binaryPlan => terraform.apply({ binaryPlan: binaryPlan.bytes, binaryPlanSha256: prepared.binaryPlanRef.sha256 }),
  })
  const [afterState, afterWorkflow] = await Promise.all([terraform.read(), readWorkflow(transport, profile)])
  const expectedAfterSource = expectedSmokeWorkflowSource({ root, profile, sourceRevision: git.sourceRevision, version: nextVersion })
  if (afterState.stateMeta.lineage !== prepared.stateLineage || afterState.stateMeta.serial <= prepared.beforeSerial ||
      afterWorkflow.sourceContents !== expectedAfterSource || !same(workflowControlPlane(afterWorkflow), workflowControlPlane(beforeWorkflow)) ||
      afterWorkflow.name !== beforeWorkflow.name || afterWorkflow.revisionId === beforeWorkflow.revisionId ||
      afterState.manifest.source_revision !== git.sourceRevision ||
      afterState.manifest.migration_runner_digest !== manifest.migration_runner_digest ||
      afterState.manifest.controller_image_digest !== manifest.controller_image_digest ||
      afterState.manifest.foundation_manifest_sha256 !== manifest.foundation_manifest_sha256) fail('SMOKE_ROTATION_APPLY_OUTCOME_UNRESOLVED')
  await sameControl()
  const [afterStateRef, outputManifestRef, afterWorkflowRef] = await Promise.all([
    put('after-state', afterState), put('output-manifest', afterState.manifest), put('provider-workflow-after', afterWorkflow),
  ])
  const addresses = [...infraProfile.stageA, ...infraProfile.stageBAdditional].sort()
  const proof = { schemaVersion: 'orgmaster.smoke-credential-rotation.v1', baselineIntentRef, toolRotationRef,
    credentialEvidenceRef: credentialRef, sourceProof, controlBaseline: controlRead.ref, controlSnapshotRef: prepared.controlSnapshotRef,
    ...(platformCredentialRef ? { platformCredentialRef } : {}),
    ...(workflowBaselineSourceRevision === git.sourceRevision ? {} : { workflowBaselineSourceRevision }),
    ...(predecessorCredentialRef ? { credentialPredecessorRef: predecessorCredentialRef } : {}),
    controlGeneration: String(controlRead.metadata.generation), previousVersion, nextVersion, preparedRef: preparedRef.ref,
    binaryPlanRef: prepared.binaryPlanRef, planJsonRef: prepared.planJsonRef, beforeStateRef: prepared.beforeStateRef,
    afterStateRef: afterStateRef.ref, outputManifestRef: outputManifestRef.ref,
    providerWorkflowBeforeRef: prepared.providerWorkflowBeforeRef, providerWorkflowAfterRef: afterWorkflowRef.ref,
    beforeSerial: prepared.beforeSerial, stateLineage: prepared.stateLineage, planProof }
  const receipt = seal({ schemaVersion: 'jenfu.dev012.app-infra-receipt.v1', ownerApplicationId: 'orgmaster',
    projectId: profile.target.projectId, region: profile.target.region, sourceRevision: git.sourceRevision,
    foundationManifestSha256: manifest.foundation_manifest_sha256, migrationRunnerDigest: manifest.migration_runner_digest,
    controllerImageDigest: manifest.controller_image_digest, terraformAddressCount: addresses.length,
    terraformAddressesSha256: sha256(canonicalize(addresses)), binaryPlanSha256: prepared.binaryPlanRef.sha256,
    planJsonSha256: prepared.planJsonRef.sha256, stateLineage: afterState.stateMeta.lineage, stateSerial: afterState.stateMeta.serial,
    stateJsonSha256: afterStateRef.ref.sha256, outputManifestSha256: outputManifestRef.ref.sha256,
    mutationProfile: 'APP_INFRA_SMOKE_CREDENTIAL_ROTATION', candidateSmokeRefreshTokenSecretVersion: nextVersion,
    credentialEvidenceRef: credentialRef, ...(platformCredentialRef ? { platformCredentialRef } : {}),
    smokeRotation: proof, status: 'APPLIED', releaseAuthority: true,
    evidenceScope: 'PRODUCTION_PROVIDER', observedAt: prepared.applyClaimAt })
  if (!H64.test(receipt.receiptSha256) || receipt.credentialEvidenceRef.sha256 !== credentialRead.ref.sha256 ||
      (platformCredentialRead && platformCredentialRead.ref.sha256 !== platformCredentialRef.sha256)) fail('SMOKE_ROTATION_RECEIPT_INVALID')
  const result = await put('app-infra', receipt)
  return { status: 'APPLIED', ref: result.ref, previousVersion, nextVersion, imageBuilds: 0, ddlExecuted: 0 }
}

async function executeSmokeWorkflowCorrection({ root, profile, git, sourceProof, transport, terraform, priorRef, apply }) {
  const bucket = profile.artifact.releaseBucket
  const head = await transport.readBytes(`gs://${bucket}/control/active.json`, { prefixes: ['control'] })
  const control = JSON.parse(head.bytes.toString('utf8'))
  if (!/^[A-Z0-9][A-Z0-9-]{5,63}$/u.test(control.releaseId ?? '')) fail('SMOKE_WORKFLOW_CORRECTION_CONTROL_INVALID')
  const attempted = await transport.readBytes(`gs://${bucket}/receipts/releases/${control.releaseId}/release-intent.json`, { prefixes: ['receipts'] })
  const baselineIntentRef = await resolveRoutineControlBaseline({ profile, transport, control,
    attempt: { ...attempted, value: JSON.parse(attempted.bytes.toString('utf8')) } })
  const baseline = await readRoutineBaseline({ profile, transport, baselineIntentRef })
  const attemptIntent = assertDev040ReleaseIntent(JSON.parse(attempted.bytes.toString('utf8')), profile)
  const controlProof = await readSmokeReuseControl({ profile, transport, baselineIntentRef, baseline })
  if (!same(controlProof.ref, head.ref)) fail('SMOKE_WORKFLOW_CORRECTION_CONTROL_INVALID')
  const toolRead = await transport.readJson(attemptIntent.infraReceiptRef, bucket, ['receipts/tool-rotations', 'receipts/releases'])
  const reused = toolRead.value.mutationProfile === 'APP_INFRA_REUSE'
  if (!reused && !attemptIntent.infraReceiptRef.uri.startsWith('gs://' + bucket + '/receipts/tool-rotations/')) fail('SMOKE_WORKFLOW_CORRECTION_TOOL_BASELINE_INVALID')
  const toolRotation = reused ? toolRead.value : await assertOrdinaryToolRotation({ root, profile, transport, intent: attemptIntent, receipt: toolRead.value,
    baseline, readLiveJob: true, readHistoricalBaseline: readRoutineBaseline })
  const { prior, before, version, workflowSourceRevision } = await readSmokeWorkflowCorrectionBaseline({ root, profile, transport, priorRef,
    baselineIntentRef, baseline, sourceRevision: git.sourceRevision, toolRotationRef: attemptIntent.infraReceiptRef,
    toolRotationReceipt: toolRead.value, toolAttemptIntent: attemptIntent,
    toolVersion: toolRotation.candidateSmokeRefreshTokenSecretVersion })
  const correctionBaseline = { ...prior, sourceRevision: toolRead.value.sourceRevision,
    stateLineage: toolRead.value.stateLineage, stateSerial: toolRead.value.stateSerial,
    terraformAddressCount: toolRead.value.terraformAddressCount,
    terraformAddressesSha256: toolRead.value.terraformAddressesSha256,
    foundationManifestSha256: toolRead.value.foundationManifestSha256,
    migrationRunnerDigest: toolRead.value.migrationRunnerDigest,
    controllerImageDigest: toolRead.value.controllerImageDigest }
  const prefix = `gs://${bucket}/receipts/releases/ORGMASTER-SMOKE-FIX-V${version}-${git.sourceRevision.slice(0, 12).toUpperCase()}`
  const put = (name, value) => transport.putJson(`${prefix}/${name}.json`, value, { bucket, prefix: 'receipts' })
  const get = name => optionalJson(transport, `${prefix}/${name}.json`, bucket)
  const boundSource = { sourceRevision: git.sourceRevision, baselineIntentRef,
    toolRotationRef: attemptIntent.infraReceiptRef, toolAttemptIntentRef: attempted.ref }
  const verifyReceipt = ({ ref, value }) => assertSmokeWorkflowContractCorrectionContinuation({
    root, profile, transport, intent: { ...boundSource, infraReceiptRef: ref }, values: { infra: value }, baseline,
  })
  const assertCurrentBoundary = async () => {
    if (!same(readGitAuthority(root, profile), git) ||
        !same(await readSmokeReuseControl({ profile, transport, baselineIntentRef, baseline }), controlProof)) {
      fail('SMOKE_WORKFLOW_CORRECTION_CONTROL_CHANGED')
    }
    const service = await transport.getService(profile)
    transport.assertServiceSettled(service)
    transport.assertCanonicalEntrypoint(profile, service)
    if (transport.effectiveRevision(service) !== baseline.activeRevision ||
        [...(service.traffic ?? []), ...(service.trafficStatuses ?? [])].some(row => row.tag)) fail('SMOKE_WORKFLOW_CORRECTION_SERVICE_DRIFT')
    const secretBase = `projects/${profile.target.projectNumber}/secrets/${profile.verification.candidateRefreshTokenSecretId}/versions/`
    for (const selector of [version, 'latest']) {
      const metadata = await transport.request('https://secretmanager.googleapis.com/v1/' + secretBase + selector)
      if (metadata.name !== secretBase + version || metadata.state !== 'ENABLED') fail('SMOKE_WORKFLOW_CORRECTION_SECRET_DRIFT')
    }
  }
  await assertCurrentBoundary()
  const previous = await get('app-infra')
  if (previous) {
    const result = await verifyReceipt(previous)
    const live = await readWorkflow(transport, profile)
    if (live.revisionId !== result.workflowRevisionId || !same(live, (await get('provider-workflow-after'))?.value)) {
      fail('SMOKE_WORKFLOW_CORRECTION_WORKFLOW_DRIFT')
    }
    return { status: 'APPLIED', ref: previous.ref, reused: true }
  }
  await terraform.initialize()
  const infraProfile = JSON.parse(readGitBlob(root, 'config/release/dev040-production-release-infra-plan.json', git.sourceRevision))
  const checkPlan = plan => assertSmokeCredentialRotationPlan({ root, profile, sourceRevision: git.sourceRevision,
    previousSourceRevision: workflowSourceRevision, plan, infraProfile, previousVersion: version, nextVersion: version,
    contractCorrection: true })
  const checkBefore = async state => {
    if (state.stateMeta.lineage !== correctionBaseline.stateLineage || state.stateMeta.serial !== correctionBaseline.stateSerial ||
        state.manifest.source_revision !== workflowSourceRevision ||
        state.manifest.migration_runner_digest !== correctionBaseline.migrationRunnerDigest ||
        state.manifest.controller_image_digest !== correctionBaseline.controllerImageDigest ||
        state.manifest.foundation_manifest_sha256 !== correctionBaseline.foundationManifestSha256 ||
        !same(await readWorkflow(transport, profile), before)) fail('SMOKE_WORKFLOW_CORRECTION_BASELINE_DRIFT')
  }
  const priorPrepared = await get('prepared')
  let prepared = priorPrepared?.value
  let preparedRef = priorPrepared?.ref
  if (prepared) {
    assertSeal(prepared, 'orgmaster.smoke-workflow-contract-correction-prepared.v1', 'SMOKE_WORKFLOW_CORRECTION_PREPARED_INVALID')
    if (!same(prepared.boundSource, boundSource) || !same(prepared.priorRef, priorRef) ||
        !same(prepared.controlProof, controlProof)) fail('SMOKE_WORKFLOW_CORRECTION_PREPARED_INVALID')
    checkPlan((await transport.readJson(prepared.planRef, bucket, ['receipts/releases'])).value)
  } else {
    const state = await terraform.read()
    await checkBefore(state)
    const variables = terraformVariablesFromState({ state: state.stateMeta, profile, sourceRevision: git.sourceRevision,
      candidateSmokeRefreshTokenSecretVersion: version })
    const plan = await terraform.plan({ variables })
    const planProof = checkPlan(plan.plan)
    if (!apply) return { status: 'READY', sourceRevision: git.sourceRevision, version, addressCount: planProof.addressActions.length }
    const [planRead, binaryPlan] = await Promise.all([put('plan', plan.plan),
      transport.putBytes(`${prefix}/plan.bin`, plan.binaryPlan, { bucket, prefix: 'receipts', contentType: 'application/octet-stream' })])
    prepared = seal({ schemaVersion: 'orgmaster.smoke-workflow-contract-correction-prepared.v1',
      boundSource, priorRef, controlProof, beforeSerial: state.stateMeta.serial,
      planRef: planRead.ref, binaryPlanRef: binaryPlan.ref, observedAt: new Date().toISOString() })
    preparedRef = (await put('prepared', prepared)).ref
  }
  if (!apply) return { status: 'PREPARED', sourceRevision: git.sourceRevision, version }
  const fence = await get('apply-attempt')
  await submitSmokeRotationApplyOnce({ fenceRead: fence,
    expectedFence: { schemaVersion: 'orgmaster.smoke-workflow-contract-correction-apply.v1', preparedRef },
    beforeSubmit: assertCurrentBoundary,
    readBaseline: async () => {
      const state = await terraform.read()
      await checkBefore(state)
      return state
    },
    assertBaseline: state => {
      if (state.stateMeta.serial !== prepared.beforeSerial) fail('SMOKE_WORKFLOW_CORRECTION_STATE_DRIFT')
    },
    readBinaryPlan: () => transport.readBytes(prepared.binaryPlanRef.uri,
      { prefixes: ['receipts/releases'], expectedSha256: prepared.binaryPlanRef.sha256 }),
    putFence: value => put('apply-attempt', value),
    applyPlan: binary => terraform.apply({ binaryPlan: binary.bytes, binaryPlanSha256: prepared.binaryPlanRef.sha256 }),
  })
  const [state, workflow] = await Promise.all([terraform.read(), readWorkflow(transport, profile)])
  assertSmokeWorkflowCorrectionReadback({ root, profile, before, after: workflow, sourceRevision: git.sourceRevision, version })
  assertSmokeWorkflowCorrectionState({ state, prior: correctionBaseline, beforeSerial: prepared.beforeSerial, sourceRevision: git.sourceRevision, workflow })
  await assertCurrentBoundary()
  const [stateRead, manifestRead, workflowRead] = await Promise.all([
    put('after-state', state), put('output-manifest', state.manifest), put('provider-workflow-after', workflow),
  ])
  const { receiptSha256, smokeRotation, ...priorCore } = prior
  const receipt = seal({ ...priorCore, sourceRevision: git.sourceRevision, stateSerial: state.stateMeta.serial,
    stateLineage: correctionBaseline.stateLineage, terraformAddressCount: correctionBaseline.terraformAddressCount,
    terraformAddressesSha256: correctionBaseline.terraformAddressesSha256,
    foundationManifestSha256: correctionBaseline.foundationManifestSha256,
    migrationRunnerDigest: correctionBaseline.migrationRunnerDigest, controllerImageDigest: correctionBaseline.controllerImageDigest,
    mutationProfile: SMOKE_WORKFLOW_CONTRACT_CORRECTION_PROFILE, observedAt: prepared.observedAt,
    binaryPlanSha256: prepared.binaryPlanRef.sha256, planJsonSha256: prepared.planRef.sha256,
    stateJsonSha256: stateRead.ref.sha256, outputManifestSha256: manifestRead.ref.sha256,
    workflowContractCorrection: { schemaVersion: 'orgmaster.smoke-workflow-contract-correction.v1', priorRef,
      baselineIntentRef, sourceProof, toolRotationRef: attemptIntent.infraReceiptRef, toolAttemptIntentRef: attempted.ref,
      toolRotationSourceRevision: toolRead.value.sourceRevision, toolRotationStateSerial: toolRead.value.stateSerial,
      beforeSerial: prepared.beforeSerial, planRef: prepared.planRef,
      binaryPlanRef: prepared.binaryPlanRef, stateRef: stateRead.ref, manifestRef: manifestRead.ref, workflowRef: workflowRead.ref },
  })
  const ref = (await put('app-infra', receipt)).ref
  await verifyReceipt({ ref, value: receipt })
  return { status: 'APPLIED', ref, version, workflowRevisionId: workflow.revisionId }
}

async function operatorInputs(outputKind) {
  const profile = JSON.parse(readGitBlob(root, 'config/release/dev040-orgmaster-independent-production-v3.json'))
  const git = readGitAuthority(root, profile)
  const githubToken = process.env.GITHUB_TOKEN || command('gh', ['auth', 'token'])
  const sourceProof = await verifyOfficialMergedSource({ repository: profile.application.repository, branch: profile.application.branch,
    revision: git.sourceRevision, sourceTree: git.sourceTree, token: githubToken, rulesetId: 24077876 })
  const checks = JSON.parse(command('gh', ['api', `repos/${profile.application.repository}/commits/${git.sourceRevision}/check-runs?per_page=100`]))
  assertRequiredToolSourceQc(checks, git.sourceRevision)
  sourceProof.requiredSourceQc = 'SUCCESS'
  const token = process.env.GOOGLE_OAUTH_ACCESS_TOKEN || command(process.platform === 'win32' ? 'pwsh' : 'gcloud',
    process.platform === 'win32' ? ['-NoProfile', '-Command', 'gcloud auth print-access-token'] : ['auth', 'print-access-token'])
  const transport = createOwnerTransport({ token })
  const outputDirectory = path.join(root, 'output', outputKind, git.sourceRevision)
  await fs.mkdir(outputDirectory, { recursive: true })
  const terraform = createToolTerraform({ root, outputDirectory, environment: { ...process.env, GOOGLE_OAUTH_ACCESS_TOKEN: token } })
  return { root, profile, git, sourceProof, transport, terraform }
}

async function main() {
  const args = process.argv.slice(2)
  const priorPrefix = '--correct-workflow-from='
  if (args.length === 2 && ['--check', '--apply'].includes(args[0]) && args[1].startsWith(priorPrefix)) {
    const priorRef = parseRef(args[1].slice(priorPrefix.length),
      /^gs:\/\/jenfu-platform-prod-orgmaster-release\/receipts\/releases\/[A-Z0-9][A-Z0-9-]{5,63}\/app-infra\.json#sha256=(?<sha256>[a-f0-9]{64})$/u,
      'SMOKE_WORKFLOW_CORRECTION_REF_INVALID')
    const result = await executeSmokeWorkflowCorrection({ ...await operatorInputs('smoke-workflow-correction'),
      priorRef, apply: args[0] === '--apply' })
    process.stdout.write(`${JSON.stringify(result)}\n`)
    return
  }
  if (![3, 4, 5].includes(args.length) || !['--check', '--apply'].includes(args[0])) fail('SMOKE_ROTATION_ARGUMENT_INVALID')
  if (!args[1].startsWith('--credential-ref=') || !args[2].startsWith('--tool-image-rotation-ref=')) fail('SMOKE_ROTATION_ARGUMENT_INVALID')
  const credentialRef = parseRef(args[1].slice('--credential-ref='.length),
    /^gs:\/\/jenfu-platform-prod-orgmaster-release\/receipts\/(?:credential-reauth\/[A-Za-z0-9_.-]+|identity\/shared-sync-[A-Za-z0-9_.-]+)\.json#sha256=(?<sha256>[a-f0-9]{64})$/u,
    'SMOKE_ROTATION_CREDENTIAL_REF_INVALID')
  const toolRotationRef = parseRef(args[2].slice('--tool-image-rotation-ref='.length),
    /^gs:\/\/jenfu-platform-prod-orgmaster-release\/receipts\/tool-rotations\/[a-f0-9]{40}\/app-infra\.json#sha256=(?<sha256>[a-f0-9]{64})$/u, 'SMOKE_ROTATION_TOOL_REF_INVALID')
  const optional = args.slice(3)
  const predecessorArgument = optional.find(value => value.startsWith('--predecessor-credential-ref='))
  const platformArgument = optional.find(value => value.startsWith('--platform-credential-ref='))
  if (optional.length !== Number(Boolean(predecessorArgument)) + Number(Boolean(platformArgument))) fail('SMOKE_ROTATION_ARGUMENT_INVALID')
  const predecessorCredentialRef = predecessorArgument
    ? parseRef(predecessorArgument.slice('--predecessor-credential-ref='.length),
      /^gs:\/\/jenfu-platform-prod-orgmaster-release\/receipts\/credential-reauth\/[A-Za-z0-9_.-]+\.json#sha256=(?<sha256>[a-f0-9]{64})$/u,
      'SMOKE_ROTATION_PREDECESSOR_CREDENTIAL_REF_INVALID')
    : null
  const platformCredentialRef = platformArgument
    ? parseRef(platformArgument.slice('--platform-credential-ref='.length),
      /^gs:\/\/jenfu-platform-prod-platform-release\/receipts\/credential-reauth\/[A-Za-z0-9_.-]+\.json#sha256=(?<sha256>[a-f0-9]{64})$/u,
      'SMOKE_ROTATION_PLATFORM_CREDENTIAL_REF_INVALID')
    : null
  if (credentialRef.uri.includes('/receipts/identity/') !== Boolean(platformCredentialRef) ||
      (platformCredentialRef && predecessorCredentialRef)) fail('SMOKE_ROTATION_ARGUMENT_INVALID')
  const result = await executeSmokeCredentialRotation({ ...await operatorInputs('smoke-credential-rotation'),
    credentialRef, platformCredentialRef, predecessorCredentialRef, toolRotationRef, apply: args[0] === '--apply' })
  process.stdout.write(`${JSON.stringify(result)}\n`)
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main().catch(error => { process.stderr.write(`${error.code ?? error.message}\n`); process.exitCode = 1 })
}
