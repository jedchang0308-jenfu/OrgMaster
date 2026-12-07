#!/usr/bin/env node
import fs from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { assertDev040ReleaseIntent, assertDev040V3Profile } from './lib/dev040-orgmaster-independent-release.mjs'
import { canonicalize, createOwnerTransport, releasePaths, sha256 } from './lib/dev012-owner-release-runtime.mjs'
import { inspectUnsealedCandidateTemplate } from './lib/dev012-unsealed-candidate-cleanup.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const profilePath = path.join(root, 'config/release/dev040-orgmaster-independent-production-v3.json')
const n1cPath = path.join(root, 'config/dev-010/n1c-orgmaster.json')
const H64 = /^[a-f0-9]{64}$/u
const PRE_ACTIVATION_STATES = new Set(['CANDIDATE_CREATED', 'ENTRYPOINT_CONFIGURED', 'CANDIDATE_VERIFIED'])
const CONTROL_KEYS = ['schemaVersion', 'inputFingerprint', 'ownerApplicationId', 'service', 'controlBucket', 'releaseId', 'sourceRevision', 'sourceLockSha256', 'candidateRevision', 'previousRevision', 'ownerRunRef', 'leaseExpiresAt', 'deadlineAt', 'state', 'result', 'controlSha256'].sort()

function fail(code) {
  const error = new Error(code)
  error.code = code
  throw error
}
const same=(left,right)=>canonicalize(left)===canonicalize(right)

function assertRecoveryControlShape(profile, control) {
  if (Object.keys(control ?? {}).sort().join('\n') !== CONTROL_KEYS.join('\n')) fail('RECOVERY_CONTROL_INVALID')
  const { controlSha256, ...core } = control ?? {}
  if (control?.schemaVersion !== 'jenfu.dev012.owner-control-head.v1' || control.ownerApplicationId !== profile.application.id ||
      control.service !== profile.target.serviceName || control.controlBucket !== profile.artifact.releaseBucket ||
      !H64.test(controlSha256 ?? '') || sha256(canonicalize(core)) !== controlSha256) fail('RECOVERY_CONTROL_INVALID')
  return control
}

export function assertFailedRecoveryOwnerWorkflowSource(source) {
  const inputBlock = source.match(/workflow_dispatch:[^\S\r\n]*\r?\n\s*inputs:[^\S\r\n]*\r?\n([\s\S]*?)\r?\n\s*concurrency:/)?.[1] ?? ''
  const recoveryJob = source.match(/^  cancelled-recovery:\s*\r?\n([\s\S]*?)^  prepare:/mu)?.[1] ?? ''
  const handledGate = "if: ${{ needs.cancelled-recovery.outputs.handled != 'true' }}"
  if (!inputBlock.includes('failedOwnerRunId:') || !recoveryJob.includes("if: ${{ inputs.failedOwnerRunId != '' }}") ||
      !recoveryJob.includes('id: probe-failed') || !recoveryJob.includes('test "$EXECUTION_MODE" = full_release') ||
      !source.includes("handled: ${{ steps.probe-failed.outputs.handled || steps.probe-cancelled.outputs.handled || 'false' }}") ||
      !recoveryJob.includes('--probe --capsule-ref "$RELEASE_CAPSULE_REF"') ||
      !recoveryJob.includes('--probe-failed --capsule-ref "$RELEASE_CAPSULE_REF" --owner-run-id "$FAILED_OWNER_RUN_ID"') ||
      !recoveryJob.includes("steps.probe-failed.outputs.eligible == 'true'") ||
      !recoveryJob.includes("steps.probe-failed.outputs.handled == 'true'") ||
      !recoveryJob.includes('ref="$RELEASE_CAPSULE_REF"') ||
      !recoveryJob.includes('--verify-final --capsule-ref "$RELEASE_CAPSULE_REF"') ||
      /^\s*(?:run:.*|ref=.*)\$\{\{\s*inputs\.releaseCapsuleRef/mu.test(recoveryJob) ||
      (recoveryJob.match(/--stage rollback/gu) ?? []).length !== 1 ||
      !source.includes(handledGate) || !source.includes('group: production-release-orgmaster-prod') ||
      !source.includes('cancel-in-progress: false') || !recoveryJob.includes('environment: production') ||
      !recoveryJob.includes('id-token: write') || !source.includes('dev012-verify-official-source.mjs') ||
      !recoveryJob.includes('--probe-failed') || !recoveryJob.includes('--verify-final') ||
      !recoveryJob.includes("date -u -d '+15 minutes'") ||
      !recoveryJob.includes('service_account: orgmaster-prod-deployer@jenfu-platform-prod.iam.gserviceaccount.com')) {
    fail('FAILED_RECOVERY_WORKFLOW_CONTRACT_INVALID')
  }
  return true
}

export function assertFailedRecoveryOwnerRun({run,ownerRunId,intent,profile}){
  if(!/^[1-9][0-9]*$/u.test(ownerRunId??'')||String(run?.id??'')!==ownerRunId||
    run.status!=='completed'||run.conclusion!=='failure'||run.event!=='workflow_dispatch'||
    run.headSha!==intent.sourceRevision||run.headBranch!==profile.application.branch||
    run.workflowPath!=='.github/workflows/deploy-orgmaster-independent-production.yml')fail('FAILED_RECOVERY_OWNER_RUN_INVALID')
  return true
}

export function assertCancelledRecoveryPreflight({ profile, intent, control, run, ownerRunId, nowMs = Date.now(), final = false }) {
  assertRecoveryControlShape(profile, control)
  if (control.releaseId !== intent.releaseId || control.sourceRevision !== intent.sourceRevision) fail('RECOVERY_OWNER_RUN_INVALID')
  if (final) {
    const recoveryRunId = /^https:\/\/api\.github\.com\/repos\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/actions\/runs\/([1-9][0-9]*)$/u.exec(control.ownerRunRef ?? '')?.[1]
    if (!recoveryRunId || String(run?.id ?? '') !== recoveryRunId || run.event !== 'workflow_dispatch' ||
        !['in_progress', 'completed'].includes(run.status) || !/^[a-f0-9]{40}$/u.test(run.headSha ?? '')) fail('RECOVERY_OWNER_RUN_INVALID')
    if (control.state !== 'FINALIZED' || !['PRE_ACTIVATION_ABORTED', 'ROLLED_BACK'].includes(control.result)) fail('RECOVERY_NOT_FINALIZED')
  } else {
    const expectedRunRef = `https://api.github.com/repos/${profile.application.repository}/actions/runs/${ownerRunId}`
    if (control.ownerRunRef !== expectedRunRef || String(run?.id ?? '') !== ownerRunId || run.headSha !== intent.sourceRevision ||
        run.event !== 'workflow_dispatch' || run.status !== 'completed' || run.conclusion !== 'cancelled') fail('RECOVERY_OWNER_RUN_INVALID')
    if (!PRE_ACTIVATION_STATES.has(control.state) || control.result !== null || !control.candidateRevision || !Number.isFinite(Date.parse(control.leaseExpiresAt)) ||
        nowMs <= Date.parse(control.leaseExpiresAt)) fail('RECOVERY_NOT_ELIGIBLE')
  }
  return { releaseId: intent.releaseId, sourceRevision: intent.sourceRevision, state: control.state, result: control.result }
}

function parseArgs(argv) {
  const result = { final: false, probe: false, probeFailed: false }
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--verify-final') result.final = true
    else if (argv[index] === '--probe') result.probe = true
    else if (argv[index] === '--probe-failed') result.probeFailed = true
    else if (argv[index] === '--capsule-ref') result.capsuleRef = argv[++index]
    else if (argv[index] === '--owner-run-id') result.ownerRunId = argv[++index]
    else fail('RECOVERY_ARGUMENT_INVALID')
  }
  const match = /^(gs:\/\/[^#]+\.json)#sha256=([a-f0-9]{64})$/u.exec(result.capsuleRef ?? '')
  if (!match || Number(result.final)+Number(result.probe)+Number(result.probeFailed)>1 ||
      (result.probeFailed ? !/^[1-9][0-9]*$/u.test(result.ownerRunId ?? '') :
        !result.probe && !result.final && !/^[1-9][0-9]*$/u.test(result.ownerRunId ?? ''))) fail('RECOVERY_ARGUMENT_INVALID')
  return { ...result, capsuleUri: match[1], capsuleSha256: match[2] }
}

async function writeProbeOutputs(eligible, handled, ownerRunId = '') {
  if (!process.env.GITHUB_OUTPUT) fail('RECOVERY_OUTPUT_UNAVAILABLE')
  await fs.appendFile(process.env.GITHUB_OUTPUT, `eligible=${eligible ? 'true' : 'false'}\nhandled=${handled ? 'true' : 'false'}\nowner_run_id=${ownerRunId}\n`)
}

async function readObject(transport,uri,bucket){
  const read=await transport.readBytes(uri,{prefixes:['receipts']})
  let value
  try{value=JSON.parse(read.bytes.toString('utf8'))}catch{fail('FAILED_RECOVERY_RECEIPT_INVALID')}
  if(read.ref.uri!==uri||read.ref.uri.split('/')[2]!==bucket)fail('FAILED_RECOVERY_RECEIPT_INVALID')
  return {...read,value}
}

function assertStage(value,profile,intent,stage){
  const {receiptSha256,...core}=value??{}
  if(value?.schemaVersion!=='jenfu.dev012.stage-receipt.v1'||value.ownerApplicationId!==profile.application.id||
    value.releaseId!==intent.releaseId||value.sourceRevision!==intent.sourceRevision||value.stage!==stage||
    value.status!=='PASS'||receiptSha256!==sha256(canonicalize(core)))fail('FAILED_RECOVERY_STAGE_INVALID')
}

async function assertExactFailedCandidateAttempt({profile,transport,intent,intentRef,control,ownerRunId}){
  const ownerRunRef='https://api.github.com/repos/'+profile.application.repository+'/actions/runs/'+ownerRunId
  const run=await transport.readOwnerRun(profile,ownerRunRef)
  assertFailedRecoveryOwnerRun({run,ownerRunId,intent,profile})
  if(control.state!=='FINALIZED'||!['RELEASED','PRE_ACTIVATION_ABORTED'].includes(control.result)||control.releaseId===intent.releaseId)
    fail('FAILED_RECOVERY_CONTROL_INVALID')
  const paths=releasePaths(profile,intent,intentRef.sha256)
  const [prepare,build,deployment,migration]=await Promise.all([
    readObject(transport,paths.prepare,profile.artifact.releaseBucket),
    readObject(transport,paths.build,profile.artifact.releaseBucket),
    readObject(transport,paths.deployment,profile.artifact.releaseBucket),
    readObject(transport,paths.migrate,profile.artifact.releaseBucket),
  ])
  assertStage(prepare.value,profile,intent,'prepare')
  assertStage(build.value,profile,intent,'build')
  if(build.value.previousReceiptRef?.uri!==prepare.ref.uri||build.value.previousReceiptRef?.sha256!==prepare.ref.sha256||
    deployment.value.schemaVersion!==profile.schemas.deploymentCapsule||deployment.value.ownerApplicationId!==profile.application.id||
    deployment.value.sourceRevision!==intent.sourceRevision||deployment.value.releaseIntentRef?.uri!==intentRef.uri||
    deployment.value.releaseIntentRef?.sha256!==intentRef.sha256||deployment.value.releaseIntentSha256!==intentRef.sha256||
    deployment.value.deadlineAt!==intent.deadlineAt||deployment.value.buildReceiptRef?.uri!==build.ref.uri||
    deployment.value.buildReceiptRef?.sha256!==build.ref.sha256||
    deployment.value.artifactDigest!==build.value.facts?.artifactDigest||
    !deployment.value.artifactDigest?.startsWith(profile.artifact.uri+'@sha256:'))fail('FAILED_RECOVERY_DEPLOYMENT_INVALID')
  if(migration.value?.schemaVersion==='jenfu.dev012.stage-receipt.v1'){
    assertStage(migration.value,profile,intent,'migrate')
    if(migration.value.facts?.manifestSha256!==intent.migrationManifestSha256)fail('FAILED_RECOVERY_MIGRATION_INVALID')
  }else if(migration.value?.schemaVersion!=='jenfu.dev012.migration-receipt.v1'||
    migration.value.ownerApplicationId!==profile.application.id||migration.value.sourceRevision!==intent.sourceRevision||
    migration.value.manifestSha256!==intent.migrationManifestSha256||migration.value.status!=='PASS'||
    migration.value.boundaryStatus!=='PASS')fail('FAILED_RECOVERY_MIGRATION_INVALID')
  const optional=await Promise.all(['candidate','entrypoint','verify','decision','activate','canonical','finalize','rollback','terminal']
    .map(async stage=>{try{return await readObject(transport,paths[stage],profile.artifact.releaseBucket)}catch(error){if(error?.code==='MISSING')return null;throw error}}))
  if(optional.some(Boolean))fail('FAILED_RECOVERY_ALREADY_ADVANCED')
  const fingerprint=sha256(canonicalize({ownerApplicationId:profile.application.id,releaseId:intent.releaseId,
    sourceRevision:intent.sourceRevision,releaseIntentSha256:intentRef.sha256}))
  const tag='candidate-'+fingerprint.slice(0,12)
  const candidateRevision=profile.target.serviceName+'-'+fingerprint.slice(0,12)
  const recoveryRevision=profile.target.serviceName+'-recover-'+tag.slice(-10)
  const service=await transport.getService(profile)
  if(transport.effectiveRevision(service)!==intent.previousRevision||service.traffic?.length!==1||
    service.traffic?.[0]?.revision!==intent.previousRevision||Number(service.traffic?.[0]?.percent)!==100||
    service.traffic?.some(row=>row.tag)||service.trafficStatuses?.some(row=>row.tag))fail('FAILED_RECOVERY_TRAFFIC_INVALID')
  const inspected=await inspectUnsealedCandidateTemplate({transport,profile,tag,candidateRevision,
    previousRevision:intent.previousRevision,candidateImage:deployment.value.artifactDigest,
    candidateOrigin:transport.candidateOrigin(profile,tag),recoveryRevision})
  if(!['NEEDS_RESTORE','RESTORE_PENDING','RESTORED'].includes(inspected.phase))fail('FAILED_RECOVERY_CANDIDATE_INVALID')
  return {runId:ownerRunId,releaseId:intent.releaseId,sourceRevision:intent.sourceRevision,tag,candidateRevision,
    previousRevision:intent.previousRevision,recoveryRevision,artifactDigest:deployment.value.artifactDigest,
    prepareRef:prepare.ref,buildRef:build.ref,deploymentRef:deployment.ref,migrationRef:migration.ref}
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const [profile, n1c] = await Promise.all([profilePath, n1cPath].map((file) => fs.readFile(file, 'utf8').then(JSON.parse)))
  assertDev040V3Profile(profile, n1c)
  if(args.probeFailed)assertFailedRecoveryOwnerWorkflowSource(await fs.readFile(path.join(root,'.github/workflows/deploy-orgmaster-independent-production.yml'),'utf8'))
  const transport = createOwnerTransport({ token: process.env.GOOGLE_OAUTH_ACCESS_TOKEN ?? '' })
  const [capsule, controlRead] = await Promise.all([
    transport.readJson({ uri: args.capsuleUri, sha256: args.capsuleSha256 }, profile.artifact.releaseBucket, ['receipts']),
    transport.readBytes(`gs://${profile.artifact.releaseBucket}/control/active.json`, { prefixes: ['control'] }),
  ])
  let control
  try { control = JSON.parse(controlRead.bytes.toString('utf8')) } catch { fail('RECOVERY_CONTROL_INVALID') }
  const intent = assertDev040ReleaseIntent(capsule.value, profile)
  assertRecoveryControlShape(profile, control)
  if(args.probeFailed){
    const proof=await assertExactFailedCandidateAttempt({profile,transport,intent,intentRef:capsule.ref,control,ownerRunId:args.ownerRunId})
    await writeProbeOutputs(true,true,args.ownerRunId)
    process.stdout.write(JSON.stringify({status:'PASS',mode:'failed-candidate-recovery',eligible:true,handled:true,...proof})+'\n')
    return
  }
  if (args.probe && (control.releaseId !== intent.releaseId || control.sourceRevision !== intent.sourceRevision)) {
    await writeProbeOutputs(false, false)
    process.stdout.write(`${JSON.stringify({ status: 'PASS', mode: 'probe', eligible: false, handled: false })}\n`)
    return
  }
  if (args.probe && control.state === 'FINALIZED') {
    await writeProbeOutputs(false, true)
    process.stdout.write(`${JSON.stringify({ status: 'PASS', mode: 'probe', eligible: false, handled: true })}\n`)
    return
  }
  const ownerRunId = args.final ? null : (args.ownerRunId ?? new RegExp(`^https://api\\.github\\.com/repos/${profile.application.repository.replace('/', '\\/')}/actions/runs/([1-9][0-9]*)$`, 'u').exec(control.ownerRunRef ?? '')?.[1])
  if (!args.final && !ownerRunId) fail('RECOVERY_OWNER_RUN_INVALID')
  const run = await transport.readOwnerRun(profile, control.ownerRunRef)
  const result = assertCancelledRecoveryPreflight({ profile, intent, control, run, ownerRunId, final: args.final })
  if (args.probe) await writeProbeOutputs(true, true, ownerRunId)
  process.stdout.write(`${JSON.stringify({ status: 'PASS', mode: args.probe ? 'probe' : (args.final ? 'final' : 'preflight'), ...(args.probe ? { eligible: true, handled: true } : {}), ...result })}\n`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { process.stderr.write(`${error.code ?? error.message}\n`); process.exitCode = 1 })
}
