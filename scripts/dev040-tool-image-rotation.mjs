#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { readFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { canonicalize, sha256, createOwnerTransport, releasePaths } from './lib/dev012-owner-release-runtime.mjs'
import { readGitAuthority } from './lib/dev012-owner-prerequisite-producer.mjs'
import { createGitSourceIdentity, readGitBlob } from './lib/dev012-owner-stage-executor.mjs'
import { latestSuccessfulProductionSourceQc, verifyOfficialMergedSource } from './lib/dev012-official-source-review.mjs'
import { readRoutineBaseline, resolveRoutineControlBaseline } from './lib/dev040-routine-release.mjs'
import { buildMigrationToolImage, reuseMigrationToolImage } from './lib/dev040-tool-image-build.mjs'
import { createToolTerraform, terraformVariablesFromState } from './lib/dev040-tool-terraform.mjs'
import { assertDev040ReleaseIntent } from './lib/dev040-orgmaster-independent-release.mjs'
import { assertSameAbortedRotation, assertToolOwner, assertToolRotationPlan, assertToolRotationState, sealToolEvidence,
  assertToolInfrastructureTransition, hasReviewedPrincipalSmokeTransition, rotationAddresses, assertOrdinaryToolRotation, assertToolSeal, assertToolBuildProof,
  assertToolArtifactAssociation, assertToolRecoveredControl, assertToolStateSourceContinuation, TOOL_ROTATION_FINAL_CONTROL_RESULTS,
  assertAppliedToolInfrastructureBaseline,assertReusableAfterStateEvidence,assertToolInfrastructureBasis,
  readToolNoopCentralEmployeeRecoveryEvidence } from './lib/dev040-tool-image-rotation.mjs'
export {assertReusableAfterStateEvidence} from './lib/dev040-tool-image-rotation.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
function fail(code) { throw Object.assign(new Error(`TOOL_ROTATION_${code}`), { code: `TOOL_ROTATION_${code}` }) }
const same = (a, b) => canonicalize(a) === canonicalize(b)
function capture(command, args) {
  const result = spawnSync(command, args, { cwd: root, windowsHide: true, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
  if (result.error || result.status !== 0) fail('COMMAND_FAILED')
  return result.stdout.trim()
}
async function optionalJson(transport, uri, bucket) {
  if (!uri.startsWith(`gs://${bucket}/receipts/`)) fail('REF_INVALID')
  try {
    const read = await transport.readBytes(uri, { prefixes: ['receipts'] })
    return { ...read, value: JSON.parse(read.bytes.toString('utf8')) }
  } catch (error) {
    if (error.code === 'MISSING') return null
    throw error
  }
}
export function assertRequiredToolSourceQc(checks, revision) {
  const latest = latestSuccessfulProductionSourceQc(checks, revision)
  if (!latest) fail('REQUIRED_SOURCE_QC_MISSING')
  return latest
}
export function assertAppliedRecoverySourceProof({ preparedSourceProof, currentSourceProof, revision, sourceTree, commit, pulls, checks }) {
  const merged = (pulls ?? []).filter(pull => pull.state === 'closed' && pull.merge_commit_sha === revision
    && pull.base?.ref === currentSourceProof?.branch && pull.base?.repo?.full_name === currentSourceProof?.repository
    && Number.isFinite(Date.parse(pull.merged_at ?? '')))
  const check = assertRequiredToolSourceQc(checks, revision)
  if (commit?.sha !== revision || commit?.tree?.sha !== sourceTree || merged.length !== 1
    || preparedSourceProof?.schemaVersion !== 'jenfu.dev012.official-merged-source.v1'
    || preparedSourceProof.repository !== currentSourceProof.repository || preparedSourceProof.branch !== currentSourceProof.branch
    || preparedSourceProof.sourceRevision !== revision || preparedSourceProof.sourceTree !== sourceTree
    || preparedSourceProof.branchProtected !== true || preparedSourceProof.reviewMode !== currentSourceProof.reviewMode
    || preparedSourceProof.rulesetId !== currentSourceProof.rulesetId
    || !same(preparedSourceProof.requiredChecks, currentSourceProof.requiredChecks)
    || preparedSourceProof.pullRequestNumber !== merged[0].number || preparedSourceProof.pullRequestUrl !== merged[0].html_url
    || preparedSourceProof.mergedAt !== merged[0].merged_at || preparedSourceProof.status !== 'OFFICIAL_MERGED_PR_VERIFIED'
    || preparedSourceProof.requiredSourceQc !== 'SUCCESS' || check.conclusion !== 'success') fail('RECOVERY_SOURCE_INVALID')
  return preparedSourceProof
}
export async function readHistoricalToolBuildSource({ root, profile, sourceRevision, providerBuild, readGithub }) {
  const revisions = providerBuild?.steps?.[0]?.args?.filter(value => value.startsWith('SOURCE_REVISION=')) ?? []
  if (revisions.length !== 1 || !/^SOURCE_REVISION=[a-f0-9]{40}$/u.test(revisions[0])) fail('ARTIFACT_SOURCE_INVALID')
  const revision = revisions[0].slice('SOURCE_REVISION='.length)
  const [commit, pulls, checks] = await Promise.all([
    readGithub(`git/commits/${revision}`), readGithub(`commits/${revision}/pulls?per_page=100`), readGithub(`commits/${revision}/check-runs?per_page=100`),
  ])
  const merged = pulls.filter(pull => pull.state === 'closed' && pull.merge_commit_sha === revision
    && pull.base?.ref === profile.application.branch && pull.base.repo?.full_name === profile.application.repository
    && Number.isFinite(Date.parse(pull.merged_at ?? '')))
  if (commit.sha !== revision || merged.length !== 1) fail('ARTIFACT_SOURCE_INVALID')
  const check = assertRequiredToolSourceQc(checks, revision)
  const proof = { schemaVersion: 'orgmaster.reviewed-tool-build-source.v1', sourceRevision: revision,
    rotationSourceRevision: sourceRevision, sourceTree: commit.tree.sha, repository: profile.application.repository,
    branch: profile.application.branch, pullRequestNumber: merged[0].number, pullRequestUrl: merged[0].html_url,
    mergedAt: merged[0].merged_at, requiredSourceQc: 'SUCCESS', requiredSourceQcCheckId: check.id, status: 'HISTORICAL_MERGED_SOURCE_VERIFIED' }
  assertToolArtifactAssociation({ root, profile, sourceRevision, buildSourceRevision: revision, proof })
  return { providerBuild, sourceRevision: revision, sourceProof: proof }
}
export async function executeToolImageRotation({ root, profile, git, sourceProof, transport, terraform,
  build = buildMigrationToolImage, reuseBuild = null, apply = false, prepareOnly = false, now = () => new Date().toISOString(),
  verifySource = () => readGitAuthority(root, profile), readBaseline = readRoutineBaseline,
  resolveControlBaseline = resolveRoutineControlBaseline,
  validateExistingRotation = assertOrdinaryToolRotation,
  appliedInfraBaselineSource = null, validateAppliedInfraBaseline = assertAppliedToolInfrastructureBaseline,
  variablesFromState = terraformVariablesFromState }) {
  if (prepareOnly && apply) fail('ARGUMENT_INVALID')
  assertToolOwner(profile)
  if (sourceProof?.sourceRevision !== git.sourceRevision || sourceProof.status !== 'OFFICIAL_MERGED_PR_VERIFIED'
    || sourceProof.requiredSourceQc !== 'SUCCESS' || git.clean !== true || git.branch !== 'master') fail('OFFICIAL_SOURCE_REQUIRED')
  const bucket = profile.artifact.releaseBucket
  if (reuseBuild) assertToolArtifactAssociation({ root, profile, sourceRevision: git.sourceRevision,
    buildSourceRevision: reuseBuild.sourceRevision, proof: reuseBuild.sourceProof })
  const prefix = `gs://${bucket}/receipts/tool-rotations/${git.sourceRevision}`
  const infraProfile = JSON.parse(readGitBlob(root, 'config/release/dev040-production-release-infra-plan.json', git.sourceRevision))
  const head = await transport.readBytes(`gs://${bucket}/control/active.json`, { prefixes: ['control'] })
  const control = JSON.parse(head.bytes.toString('utf8'))
  const { controlSha256, ...controlCore } = control
  if (controlSha256 !== sha256(canonicalize(controlCore)) || control.state !== 'FINALIZED'
    || !TOOL_ROTATION_FINAL_CONTROL_RESULTS.includes(control.result)
    || control.ownerApplicationId !== 'orgmaster' || control.service !== 'orgmaster-prod') fail('CONTROL_NOT_RELEASED')
  const intentRead = await transport.readBytes(`gs://${bucket}/receipts/releases/${control.releaseId}/release-intent.json`, { prefixes: ['receipts'] })
  const controlIntent = JSON.parse(intentRead.bytes.toString('utf8'))
  const attempt = { ...intentRead, value: controlIntent }
  const baselineIntentRef = control.result === 'RELEASED'
    ? intentRead.ref
    : await resolveControlBaseline({ profile, transport, control, attempt })
  const controlAttemptIntent = control.result !== 'RELEASED'
    ? assertDev040ReleaseIntent(controlIntent, profile)
    : null
  let controlPrepareRead = null, controlRollbackRead = null, controlTerminalRead = null
  if (controlAttemptIntent) {
    const paths = releasePaths(profile, controlIntent, intentRead.ref.sha256)
    ;[controlPrepareRead, controlRollbackRead, controlTerminalRead] = await Promise.all([
      transport.readBytes(paths.prepare, { prefixes: ['receipts'] }),
      transport.readBytes(paths.rollback, { prefixes: ['receipts'] }),
      transport.readBytes(paths.terminal, { prefixes: ['receipts'] }),
    ])
  }
  const baseline = await readBaseline({ profile, transport, baselineIntentRef })
  if ((control.result === 'RELEASED'
    && (baseline.intent.sourceRevision !== control.sourceRevision || baseline.activeRevision !== control.candidateRevision))
    || (controlAttemptIntent && baseline.activeRevision !== control.previousRevision)) fail('BASELINE_INVALID')
  const service = await transport.getService(profile)
  transport.assertServiceSettled(service); transport.assertCanonicalEntrypoint(profile, service)
  if (transport.effectiveRevision(service) !== baseline.activeRevision || [...(service.traffic ?? []), ...(service.trafficStatuses ?? [])].some(row => row.tag)) fail('BASELINE_INVALID')
  let previousInfraRef = baseline.intent.infraReceiptRef
  let previousInfra = (await transport.readJson(previousInfraRef, bucket, ['receipts'])).value
  const existing = await optionalJson(transport, `${prefix}/app-infra.json`, bucket)
  // Once this rotation has an immutable apply fence, the preceding image is
  // historical. Validate its sealed proof without comparing it to the new
  // live image. The fence, prepared plan, applied state and current Job are
  // still verified below before an authority receipt can be published.
  const applyFenceRead = await optionalJson(transport, `${prefix}/apply-attempt.json`, bucket)
  let appliedInfraBaseline = null
  if (appliedInfraBaselineSource) {
    if (controlAttemptIntent?.sourceRevision === appliedInfraBaselineSource) fail('APPLIED_INFRA_BASELINE_CONTROL_INVALID')
    const appliedRead = await optionalJson(transport,
      `gs://${bucket}/receipts/tool-rotations/${appliedInfraBaselineSource}/app-infra.json`, bucket)
    if (!appliedRead) fail('APPLIED_INFRA_BASELINE_MISSING')
    if (controlAttemptIntent) assertSameAbortedRotation(controlCore,{
      controlBaseline:head.ref,controlGeneration:String(head.metadata.generation),baselineIntentRef,
      controlAttemptIntentRef:intentRead.ref,controlPrepareRef:controlPrepareRead.ref,
      controlRollbackRef:controlRollbackRead.ref,controlTerminalRef:controlTerminalRead.ref
    },appliedRead.value.toolRotation)
    appliedInfraBaseline = { schemaVersion: 'orgmaster.applied-tool-infra-baseline.v1',
      sourceRevision: appliedInfraBaselineSource, infraReceiptRef: appliedRead.ref,
      serviceDataBaselineIntentRef: baselineIntentRef }
    const validated = await validateAppliedInfraBaseline({ root, profile, transport, appliedBaseline: appliedInfraBaseline,
      currentSourceRevision: git.sourceRevision, baselineIntentRef, baseline, readLiveJob: !existing && !applyFenceRead,
      receiptRead: appliedRead,readHistoricalBaseline:readBaseline })
    previousInfraRef = validated.ref
    previousInfra = validated.receipt
  }
  if (controlAttemptIntent && !appliedInfraBaseline && !same(controlAttemptIntent.infraReceiptRef, previousInfraRef)) {
    const appliedRotation = await transport.readJson(controlAttemptIntent.infraReceiptRef, bucket, ['receipts'])
    await validateExistingRotation({ root, profile, transport, intent: controlAttemptIntent,
      receipt: appliedRotation.value, baseline, readLiveJob: !existing && !applyFenceRead,readHistoricalBaseline:readBaseline })
    previousInfraRef = appliedRotation.ref
    previousInfra = appliedRotation.value
  }
  // An applied predecessor validates this same abort recursively against its original infra.
  if (controlAttemptIntent && !appliedInfraBaseline) {
    const stageRead = read => ({ ...read, value: JSON.parse(read.bytes.toString('utf8')) })
    const rollbackStage = stageRead(controlRollbackRead)
    const recoveryEvidence = controlCore.result === 'PRE_ACTIVATION_ABORTED'
      && rollbackStage.value.facts?.databaseDisposition === 'FORWARD_APPLIED'
      ? await readToolNoopCentralEmployeeRecoveryEvidence({ transport, profile,
        attemptIntent: controlAttemptIntent, attemptRef: intentRead.ref })
      : null
    assertToolRecoveredControl({ profile, attemptIntent: controlAttemptIntent, attemptRef: intentRead.ref,
      baselineIntentRef, infraRef: previousInfraRef, priorInfra: previousInfra,
      baselineActiveRevision: baseline.activeRevision, control: controlCore,
      prepareRead: stageRead(controlPrepareRead), rollbackRead: rollbackStage, terminalRead: stageRead(controlTerminalRead),
      root, baselineIntent: baseline.intent, baselineMigrationBundleRead: baseline.bundle, recoveryEvidence })
  }
  const allowReviewedPrincipalSmokeWorkflowUpdate = hasReviewedPrincipalSmokeTransition(root,
    previousInfra.sourceRevision, git.sourceRevision)
  assertToolInfrastructureTransition(root, previousInfra.sourceRevision, git.sourceRevision,
    { allowReviewedPrincipalSmokeTransition: allowReviewedPrincipalSmokeWorkflowUpdate })
  const previousImage = previousInfra.migrationRunnerDigest
  const controllerImage = previousInfra.controllerImageDigest
  const jobName = `projects/${profile.target.projectId}/locations/${profile.target.region}/jobs/orgmaster-prod-migration-runner`
  const readJob = () => transport.request(`https://run.googleapis.com/v2/${jobName}`)
  const put = (name, value) => transport.putJson(`${prefix}/${name}.json`, value, { bucket, prefix: 'receipts' })
  const sameControl = async () => {
    if (!same(await verifySource(), git)) fail('SOURCE_CHANGED')
    const current = await transport.readBytes(head.ref.uri, { prefixes: ['control'] })
    if (!current.bytes.equals(head.bytes) || String(current.metadata.generation) !== String(head.metadata.generation)) fail('CONTROL_CAS_CHANGED')
  }
  if (existing) {
    await assertOrdinaryToolRotation({ root, profile, transport, intent: { sourceRevision: git.sourceRevision,
      infraReceiptRef: existing.ref, baselineIntentRef }, receipt: existing.value, baseline,readHistoricalBaseline:readBaseline })
    if (appliedInfraBaseline && !same(existing.value.toolRotation?.appliedInfraBaseline, appliedInfraBaseline)) {
      fail('APPLIED_INFRA_BASELINE_CHANGED')
    }
    return { status: 'APPLIED', reused: true, ref: existing.ref }
  }
  await terraform.initialize()
  const preparedRead = await optionalJson(transport, `${prefix}/prepared.json`, bucket)
  let prepared
  if (preparedRead) {
    prepared = preparedRead.value
    assertToolSeal(prepared)
    if (prepared.schemaVersion !== 'orgmaster.tool-image-rotation-prepared.v1'
      || prepared.sourceRevision !== git.sourceRevision || !same(prepared.baselineIntentRef, baselineIntentRef)
      || !same(prepared.baselineInfraRef, previousInfraRef)
      || !same(prepared.controlAttemptIntentRef ?? null, controlAttemptIntent ? intentRead.ref : null)
      || !same(prepared.controlPrepareRef ?? null, controlPrepareRead?.ref ?? null)
      || !same(prepared.controlRollbackRef ?? null, controlRollbackRead?.ref ?? null)
      || !same(prepared.controlTerminalRef ?? null, controlTerminalRead?.ref ?? null)
      || !same(prepared.appliedInfraBaseline ?? null, appliedInfraBaseline)
      || prepared.baselineSourceRevision !== previousInfra.sourceRevision || !same(prepared.sourceProof, sourceProof)
      || !same(prepared.artifactSourceProof ?? null, reuseBuild?.sourceProof ?? null)
      || prepared.controlBaseline.sha256 !== head.ref.sha256 || prepared.controlGeneration !== String(head.metadata.generation)) fail('PREPARED_BASELINE_CHANGED')
  } else {
    const beforeState = await terraform.read()
    const manifest = beforeState.manifest
    const reusedBasis=await assertToolInfrastructureBasis({root,profile,transport,baselineIntent:baseline.intent,
      infraRef:previousInfraRef,infra:previousInfra,currentSourceRevision:git.sourceRevision,beforeState,readHistoricalBaseline:readBaseline,readLiveProvider:true})
    if(!reusedBasis)assertToolStateSourceContinuation(root, previousInfra.sourceRevision, manifest.source_revision, git.sourceRevision)
    if (manifest.migration_runner_digest !== previousImage || manifest.controller_image_digest !== controllerImage
      || manifest.foundation_manifest_sha256 !== previousInfra.foundationManifestSha256) fail('STATE_BASELINE_CHANGED')
    if (appliedInfraBaseline) {
      const recordedState = await transport.readJson(previousInfra.toolRotation.afterStateRef, bucket, ['receipts'])
      assertReusableAfterStateEvidence(recordedState.value, beforeState)
    }
    const variables = variablesFromState({ state: beforeState.stateMeta, profile, sourceRevision: git.sourceRevision, nextImage: previousImage })
    const readinessPlan = await terraform.plan({ variables })
    assertToolRotationPlan({ plan: readinessPlan.plan, infraProfile, previousImage, nextImage: previousImage, allowNoop: true,
      allowReviewedPrincipalSmokeWorkflowUpdate })
    await sameControl()
    if (!apply && !prepareOnly) return { status: reuseBuild ? 'READY_FOR_EXISTING_BUILD_REUSE' : 'READY_FOR_IMAGE_BUILD', releaseAuthority: false, sourceRevision: git.sourceRevision,
      ...(reuseBuild ? { buildSourceRevision: reuseBuild.sourceRevision, buildId: reuseBuild.providerBuild.id } : {}),
      baselineIntentRef, addressCount: rotationAddresses(infraProfile).length, ddlExecuted: 0 }
    const buildResult = reuseBuild ? await reuseMigrationToolImage({ root, profile, sourceRevision: reuseBuild.sourceRevision,
      currentSourceRevision: git.sourceRevision, providerBuild: reuseBuild.providerBuild, transport,
      deadlineAt: new Date(Date.now() + 60 * 60 * 1000).toISOString() }) : await build({ root, profile, sourceRevision: git.sourceRevision,
      sourceSha256: sha256(createGitSourceIdentity(root, git.sourceRevision)),
      releaseId: `ORGMASTER-TOOL-${git.sourceRevision.slice(0, 12).toUpperCase()}`, transport,
      deadlineAt: new Date(Date.now() + 60 * 60 * 1000).toISOString() })
    const nextImage = buildResult.imageDigest
    const imagePlan = await terraform.plan({ variables: { ...variables, migration_runner_image_digest: nextImage } })
    const rotation = assertToolRotationPlan({ plan: imagePlan.plan, infraProfile, previousImage, nextImage,
      allowReviewedPrincipalSmokeWorkflowUpdate })
    const freshState = await terraform.read()
    if (freshState.stateMeta.serial !== beforeState.stateMeta.serial || freshState.stateMeta.lineage !== beforeState.stateMeta.lineage) fail('STATE_CAS_CHANGED')
    const beforeJob = await readJob()
    if (beforeJob.name !== jobName || typeof beforeJob.uid !== 'string' || !beforeJob.uid
      || beforeJob.template?.template?.containers?.[0]?.image !== previousImage || beforeJob.reconciling === true
      || String(beforeJob.generation) !== String(beforeJob.observedGeneration)) fail('JOB_BASELINE_CHANGED')
    await sameControl()
    const [binary, plan, before, job, buildProof, controlSnapshot] = await Promise.all([
      transport.putBytes(`${prefix}/plan.bin`, imagePlan.binaryPlan, { bucket, prefix: 'receipts', contentType: 'application/octet-stream' }),
      put('plan', imagePlan.plan), put('before-state', beforeState), put('provider-job-before', beforeJob), put('build-proof', buildResult.buildProof),
      transport.putBytes(`${prefix}/control-baseline.json`, head.bytes, { bucket, prefix: 'receipts', contentType: 'application/json' }),
    ])
    prepared = sealToolEvidence({ schemaVersion: 'orgmaster.tool-image-rotation-prepared.v1', sourceRevision: git.sourceRevision,
      baselineIntentRef, baselineInfraRef: previousInfraRef, baselineSourceRevision: previousInfra.sourceRevision,
      ...(appliedInfraBaseline ? { appliedInfraBaseline } : {}),
      ...(controlAttemptIntent ? { controlAttemptIntentRef: intentRead.ref,
        controlPrepareRef: controlPrepareRead.ref, controlRollbackRef: controlRollbackRead.ref, controlTerminalRef: controlTerminalRead.ref } : {}),
      controlBaseline: head.ref, controlSnapshotRef: controlSnapshot.ref, controlGeneration: String(head.metadata.generation), sourceProof,
      ...(reuseBuild ? { artifactSourceProof: reuseBuild.sourceProof } : {}),
      previousImage, nextImage, controllerImage, foundationHash: manifest.foundation_manifest_sha256,
      beforeStateRef: before.ref, providerJobBeforeRef: job.ref, buildProofRef: buildProof.ref,
      binaryPlanRef: binary.ref, planJsonRef: plan.ref, imageRotation: { ...rotation, sourceRevision: git.sourceRevision, planJsonSha256: plan.ref.sha256 },
      beforeSerial: beforeState.stateMeta.serial, stateLineage: beforeState.stateMeta.lineage, observedAt: now() })
    await put('prepared', prepared)
  }
  if(previousInfra.mutationProfile==='APP_INFRA_REUSE'){
    const recordedBefore=await transport.readJson(prepared.beforeStateRef,bucket,['receipts'])
    await assertToolInfrastructureBasis({root,profile,transport,baselineIntent:baseline.intent,infraRef:previousInfraRef,
      infra:previousInfra,currentSourceRevision:git.sourceRevision,beforeState:recordedBefore.value,readHistoricalBaseline:readBaseline})
  }
  // A prebuild seals the existing plan and build proof only. The normal apply
  // still has to verify the entire saved plan, provider state and CAS fence.
  if (!apply) return { status: 'PREPARED', releaseAuthority: false, sourceRevision: git.sourceRevision,
    buildProofRef: prepared.buildProofRef, imageDigest: prepared.nextImage }
  const fence = applyFenceRead
  if (fence && (fence.value.sourceRevision !== git.sourceRevision || !same(fence.value.binaryPlanRef, prepared.binaryPlanRef)
    || fence.value.preparedReceiptSha256 !== prepared.receiptSha256 || fence.value.expectedStateSerial !== prepared.beforeSerial)) fail('APPLY_FENCE_INVALID')
  const [savedPlan, savedBuild] = await Promise.all([
    transport.readJson(prepared.planJsonRef, bucket, ['receipts']), transport.readJson(prepared.buildProofRef, bucket, ['receipts']),
  ])
  const rotation = assertToolRotationPlan({ plan: savedPlan.value, infraProfile, previousImage, nextImage: prepared.nextImage,
    allowReviewedPrincipalSmokeWorkflowUpdate })
  if (!same(prepared.imageRotation, { ...rotation, sourceRevision: git.sourceRevision, planJsonSha256: prepared.planJsonRef.sha256 })
    || prepared.previousImage !== previousImage || prepared.controllerImage !== controllerImage
    || prepared.foundationHash !== previousInfra.foundationManifestSha256
    || savedPlan.value.variables?.source_revision?.value !== git.sourceRevision
    || savedPlan.value.variables?.migration_runner_image_digest?.value !== prepared.nextImage
    || savedPlan.value.variables?.controller_image_digest?.value !== controllerImage
    || savedPlan.value.variables?.foundation_manifest_sha256?.value !== prepared.foundationHash) fail('PREPARED_PLAN_INVALID')
  assertToolArtifactAssociation({ root, profile, sourceRevision: git.sourceRevision,
    buildSourceRevision: savedBuild.value.sourceRevision, proof: prepared.artifactSourceProof })
  await assertToolBuildProof({ root, profile, build: savedBuild.value, sourceRevision: savedBuild.value.sourceRevision, imageDigest: prepared.nextImage, transport })
  if (!fence) {
    await sameControl()
    const state = await terraform.read()
    if (state.stateMeta.serial !== prepared.beforeSerial || state.stateMeta.lineage !== prepared.stateLineage) fail('STATE_CAS_CHANGED')
    await assertToolInfrastructureBasis({root,profile,transport,baselineIntent:baseline.intent,infraRef:previousInfraRef,
      infra:previousInfra,currentSourceRevision:git.sourceRevision,beforeState:state,readHistoricalBaseline:readBaseline,readLiveProvider:true})
    const beforeJob = await transport.readJson(prepared.providerJobBeforeRef, bucket, ['receipts'])
    if (!same(await readJob(), beforeJob.value)) fail('LIVE_JOB_BASELINE_CHANGED')
    const bytes = (await transport.readBytes(prepared.binaryPlanRef.uri, { prefixes: ['receipts'], expectedSha256: prepared.binaryPlanRef.sha256 })).bytes
    // The adapter consumes these exact saved bytes, never an automatically refreshed plan.
    const claim = await put('apply-attempt', { sourceRevision: git.sourceRevision, binaryPlanRef: prepared.binaryPlanRef,
      preparedReceiptSha256: prepared.receiptSha256, expectedStateSerial: prepared.beforeSerial, submittedAt: now() })
    if (claim.reused) fail('APPLY_OUTCOME_UNRESOLVED')
    try {
      await terraform.apply({ binaryPlan: bytes, binaryPlanSha256: prepared.binaryPlanRef.sha256 })
    } catch {
      // Unknown completion is resolved below by state + provider readback; never resubmit.
    }
  }
  const [afterState, afterJob] = await Promise.all([terraform.read(), readJob()])
  const manifest = assertToolRotationState({ state: afterState, infraProfile, profile, sourceRevision: git.sourceRevision,
    image: prepared.nextImage, controllerImage: prepared.controllerImage, foundationHash: prepared.foundationHash })
  if (afterState.stateMeta.lineage !== prepared.stateLineage || afterState.stateMeta.serial <= prepared.beforeSerial
    || afterJob.template?.template?.containers?.[0]?.image !== prepared.nextImage || afterJob.reconciling === true
    || String(afterJob.generation) !== String(afterJob.observedGeneration)) fail('APPLY_OUTCOME_UNRESOLVED')
  await sameControl()
  const existingAfterState = fence ? await optionalJson(transport, `${prefix}/after-state.json`, bucket) : null
  const [outputRead, jobRead] = await Promise.all([
    put('output-manifest', manifest), put('provider-job-after', afterJob),
  ])
  const stateRead = existingAfterState
    ? { ...existingAfterState, value: assertReusableAfterStateEvidence(existingAfterState.value, afterState) }
    : await put('after-state', afterState)
  const receipt = sealToolEvidence({ schemaVersion: 'jenfu.dev012.app-infra-receipt.v1', ownerApplicationId: 'orgmaster',
    projectId: profile.target.projectId, region: profile.target.region, sourceRevision: git.sourceRevision,
    foundationManifestSha256: prepared.foundationHash, migrationRunnerDigest: prepared.nextImage,
    controllerImageDigest: prepared.controllerImage, terraformAddressCount: rotationAddresses(infraProfile).length,
    terraformAddressesSha256: sha256(canonicalize(rotationAddresses(infraProfile))),
    binaryPlanSha256: prepared.binaryPlanRef.sha256, planJsonSha256: prepared.planJsonRef.sha256,
    stateLineage: afterState.stateMeta.lineage, stateSerial: afterState.stateMeta.serial,
    stateJsonSha256: stateRead.ref.sha256, outputManifestSha256: outputRead.ref.sha256,
    mutationProfile: 'APP_INFRA_IMAGE_ROTATION', imageRotation: prepared.imageRotation,
    toolRotation: { schemaVersion: 'orgmaster.ordinary-tool-image-rotation.v1', ddlExecuted: 0,
      baselineIntentRef, baselineInfraRef: prepared.baselineInfraRef, baselineSourceRevision: prepared.baselineSourceRevision,
      ...(prepared.appliedInfraBaseline ? { appliedInfraBaseline: prepared.appliedInfraBaseline } : {}),
      ...(prepared.controlAttemptIntentRef ? { controlAttemptIntentRef: prepared.controlAttemptIntentRef,
        controlPrepareRef: prepared.controlPrepareRef, controlRollbackRef: prepared.controlRollbackRef,
        controlTerminalRef: prepared.controlTerminalRef } : {}),
      previousMigrationRunnerDigest: prepared.previousImage, previousControllerImageDigest: prepared.controllerImage,
      controlBaseline: prepared.controlBaseline, controlSnapshotRef: prepared.controlSnapshotRef, controlGeneration: prepared.controlGeneration,
      binaryPlanRef: prepared.binaryPlanRef, planJsonRef: prepared.planJsonRef, beforeStateRef: prepared.beforeStateRef,
      afterStateRef: stateRead.ref, outputManifestRef: outputRead.ref, buildProofRef: prepared.buildProofRef,
      providerJobBeforeRef: prepared.providerJobBeforeRef, providerJobAfterRef: jobRead.ref, jobUid: afterJob.uid,
      sourceProof: prepared.sourceProof, ...(prepared.artifactSourceProof ? { artifactSourceProof: prepared.artifactSourceProof } : {}) },
    status: 'APPLIED', releaseAuthority: true, evidenceScope: 'PRODUCTION_PROVIDER', observedAt: now() })
  // Re-run the same consumer before publishing APPLIED; an invalid proof cannot
  // be upgraded into an owner release prerequisite by an operator-only shortcut.
  await assertOrdinaryToolRotation({ root, profile, transport, intent: { sourceRevision: git.sourceRevision,
    infraReceiptRef: { uri: `${prefix}/app-infra.json`, sha256: sha256(Buffer.from(`${canonicalize(receipt)}\n`)) }, baselineIntentRef }, receipt, baseline,readHistoricalBaseline:readBaseline })
  const result = await put('app-infra', receipt)
  return { status: 'APPLIED', ref: result.ref, migrationRunnerDigest: receipt.migrationRunnerDigest, ddlExecuted: 0 }
}

export function parseToolRotationArgs(argv) {
  const mode = argv[0]
  const options = argv.slice(1)
  const reuse = options.filter(value => value.startsWith('--reuse-build-id='))
  const recovery = options.filter(value => value.startsWith('--recover-applied-source='))
  const appliedBaseline = options.filter(value => value.startsWith('--applied-infra-baseline-source='))
  const reuseId = reuse[0]?.match(/^--reuse-build-id=([a-f0-9]{8}-[a-f0-9-]{27})$/u)?.[1] ?? null
  const recoveryRevision = recovery[0]?.match(/^--recover-applied-source=([a-f0-9]{40})$/u)?.[1] ?? null
  const appliedInfraBaselineSource = appliedBaseline[0]?.match(/^--applied-infra-baseline-source=([a-f0-9]{40})$/u)?.[1] ?? null
  if (!['--check', '--prepare-only', '--apply'].includes(mode) || options.length > 1 || reuse.length > 1 || recovery.length > 1 || appliedBaseline.length > 1
    || (options.length === 1 && !reuseId && !recoveryRevision && !appliedInfraBaselineSource)
    || [reuseId, recoveryRevision, appliedInfraBaselineSource].filter(Boolean).length > 1
    || (recoveryRevision && mode !== '--apply')) fail('ARGUMENT_INVALID')
  return { apply: mode === '--apply', ...(mode === '--prepare-only' ? {prepareOnly:true} : {}), reuseId, recoveryRevision, appliedInfraBaselineSource }
}

async function main() {
  const { apply, prepareOnly, reuseId, recoveryRevision, appliedInfraBaselineSource } = parseToolRotationArgs(process.argv.slice(2))
  const profile = JSON.parse(readGitBlob(root, 'config/release/dev040-orgmaster-independent-production-v3.json'))
  const currentGit = readGitAuthority(root, profile)
  let git = currentGit
  if (recoveryRevision) {
    assertToolStateSourceContinuation(root, recoveryRevision, currentGit.sourceRevision, currentGit.sourceRevision)
    git = { ...currentGit, sourceRevision: recoveryRevision,
      sourceTree: capture('git', ['rev-parse', `${recoveryRevision}^{tree}`]), remoteRevision: recoveryRevision }
  }
  const githubToken = process.env.GITHUB_TOKEN || capture('gh', ['auth', 'token'])
  const currentSourceProof = await verifyOfficialMergedSource({ repository: profile.application.repository, branch: profile.application.branch,
    revision: currentGit.sourceRevision, sourceTree: currentGit.sourceTree, token: githubToken, rulesetId: 24077876 })
  const currentChecks = JSON.parse(capture('gh', ['api', `repos/${profile.application.repository}/commits/${currentGit.sourceRevision}/check-runs?per_page=100`]))
  assertRequiredToolSourceQc(currentChecks, currentGit.sourceRevision)
  currentSourceProof.requiredSourceQc = 'SUCCESS'
  const token = process.env.GOOGLE_OAUTH_ACCESS_TOKEN || capture(process.platform === 'win32' ? 'pwsh' : 'gcloud',
    process.platform === 'win32' ? ['-NoProfile', '-Command', 'gcloud auth print-access-token'] : ['auth', 'print-access-token'])
  const transport = createOwnerTransport({ token })
  let sourceProof = currentSourceProof
  if (recoveryRevision) {
    const preparedRead = await transport.readBytes(`gs://${profile.artifact.releaseBucket}/receipts/tool-rotations/${recoveryRevision}/prepared.json`, { prefixes: ['receipts'] })
    let prepared
    try { prepared = JSON.parse(preparedRead.bytes.toString('utf8')) } catch { fail('RECOVERY_SOURCE_INVALID') }
    const commit = JSON.parse(capture('gh', ['api',
      `repos/${profile.application.repository}/git/commits/${recoveryRevision}`]))
    const pulls = JSON.parse(capture('gh', ['api',
      `repos/${profile.application.repository}/commits/${recoveryRevision}/pulls?per_page=100`]))
    const checks = JSON.parse(capture('gh', ['api',
      `repos/${profile.application.repository}/commits/${recoveryRevision}/check-runs?per_page=100`]))
    sourceProof = assertAppliedRecoverySourceProof({ preparedSourceProof: prepared.sourceProof, currentSourceProof,
      revision: recoveryRevision, sourceTree: git.sourceTree, commit, pulls, checks })
  }
  const reuseBuild = reuseId ? await readHistoricalToolBuildSource({ root, profile, sourceRevision: git.sourceRevision,
    providerBuild: await transport.request(`https://cloudbuild.googleapis.com/v1/projects/${profile.target.projectId}/locations/${profile.target.region}/builds/${reuseId}`),
    readGithub: async endpoint => JSON.parse(capture('gh', ['api', `repos/${profile.application.repository}/${endpoint}`])) }) : null
  const outputDirectory = path.join(root, 'output', 'tool-rotation-native', git.sourceRevision)
  await mkdir(outputDirectory, { recursive: true })
  const terraform = createToolTerraform({ root, outputDirectory, environment: { ...process.env, GOOGLE_OAUTH_ACCESS_TOKEN: token } })
  const verifySource = recoveryRevision ? () => {
    const observed = readGitAuthority(root, profile)
    if (!same(observed, currentGit)) fail('SOURCE_CHANGED')
    return git
  } : undefined
  const result = await executeToolImageRotation({ root, profile, git, sourceProof, transport, terraform, reuseBuild, apply, prepareOnly,
    appliedInfraBaselineSource, ...(verifySource ? { verifySource } : {}) })
  process.stdout.write(`${JSON.stringify(result)}\n`)
}
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main().catch(error => { process.stderr.write(`${error.code ?? 'TOOL_ROTATION_FAILED'}\n`); process.exitCode = 1 })
}
