import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { canonicalize, sha256 } from './lib/dev012-owner-release-runtime.mjs'
import { assertCancelledRecoveryPreflight, assertFailedRecoveryOwnerRun, assertFailedRecoveryOwnerWorkflowSource } from './dev040-cancelled-release-recovery.mjs'

const profile = { application: { id: 'orgmaster', repository: 'jedchang0308-jenfu/OrgMaster', branch: 'master' }, target: { serviceName: 'orgmaster-prod' }, artifact: { releaseBucket: 'jenfu-platform-prod-orgmaster-release' } }
const intent = { releaseId: 'ORGMASTER-REL-TEST-001', sourceRevision: 'a'.repeat(40) }
const run = { id: '42494658983', headSha: intent.sourceRevision, event: 'workflow_dispatch', status: 'completed', conclusion: 'cancelled' }
const recoveryRun = { id: '42500606458', headSha: 'd'.repeat(40), event: 'workflow_dispatch', status: 'completed', conclusion: 'failure' }
function control(overrides = {}) {
  const core = { schemaVersion: 'jenfu.dev012.owner-control-head.v1', inputFingerprint: 'b'.repeat(64), ownerApplicationId: 'orgmaster', service: 'orgmaster-prod', controlBucket: 'jenfu-platform-prod-orgmaster-release', releaseId: intent.releaseId, sourceRevision: intent.sourceRevision, sourceLockSha256: 'c'.repeat(64), candidateRevision: 'orgmaster-prod-candidate', previousRevision: 'orgmaster-prod-previous', ownerRunRef: 'https://api.github.com/repos/jedchang0308-jenfu/OrgMaster/actions/runs/42494658983', leaseExpiresAt: '2026-11-08T15:36:04.899Z', deadlineAt: '2026-11-08T19:24:17.831Z', state: 'CANDIDATE_VERIFIED', result: null, ...overrides }
  return { ...core, controlSha256: sha256(canonicalize(core)) }
}

test('accepts only an expired cancelled exact owner attempt', () => {
  assert.equal(assertCancelledRecoveryPreflight({ profile, intent, control: control(), run, ownerRunId: run.id, nowMs: Date.parse('2026-11-08T15:37:00Z') }).state, 'CANDIDATE_VERIFIED')
})

test('rejects running, successful, mismatched, live-lease and finalized attempts', () => {
  for (const change of [
    { run: { ...run, status: 'in_progress', conclusion: null } },
    { run: { ...run, conclusion: 'success' } },
    { ownerRunId: '42494658984' },
    { nowMs: Date.parse('2026-11-08T15:35:00Z') },
    { control: control({ state: 'FINALIZED', result: 'PRE_ACTIVATION_ABORTED' }) },
  ]) assert.throws(() => assertCancelledRecoveryPreflight({ profile, intent, control: control(), run, ownerRunId: run.id, nowMs: Date.parse('2026-11-08T15:37:00Z'), ...change }))
})

test('final readback accepts only a sealed abort or rollback', () => {
  const finalized = control({ state: 'FINALIZED', result: 'PRE_ACTIVATION_ABORTED', ownerRunRef: 'https://api.github.com/repos/jedchang0308-jenfu/OrgMaster/actions/runs/42500606458' })
  assert.equal(assertCancelledRecoveryPreflight({ profile, intent, control: finalized, run: recoveryRun, final: true }).result, 'PRE_ACTIVATION_ABORTED')
  assert.throws(() => assertCancelledRecoveryPreflight({ profile, intent, control: control(), run, ownerRunId: run.id, final: true }))
})

test('trusted owner workflow integrates only the exact cancelled rollback stage', async () => {
  const workflow = await readFile(new URL('../.github/workflows/deploy-orgmaster-independent-production.yml', import.meta.url), 'utf8')
  const recovery = workflow.split(/^  cancelled-recovery:\s*$/mu)[1]?.split(/^  prepare:\s*$/mu)[0] ?? ''
  assert.equal((recovery.match(/--stage rollback/gu) ?? []).length, 1)
  for (const stage of ['prepare', 'build', 'migrate', 'candidate', 'decision', 'activate', 'canonical', 'finalize']) {
    assert.equal(recovery.includes(`--stage ${stage}`), false)
  }
  assert.match(recovery, /environment: production/u)
  assert.match(recovery, /service_account: orgmaster-prod-deployer/u)
  assert.match(workflow, /needs\.cancelled-recovery\.outputs\.handled != 'true'/u)
  assert.match(workflow, /cancel-in-progress: false/u)
  await assert.rejects(readFile(new URL('../.github/workflows/recover-cancelled-orgmaster-production.yml', import.meta.url), 'utf8'), { code: 'ENOENT' })
})

test('failed-attempt recovery uses the already trusted exact-capsule owner workflow and stays rollback-only',async()=>{
  const source=await readFile(new URL('../.github/workflows/deploy-orgmaster-independent-production.yml',import.meta.url),'utf8')
  assert.equal(assertFailedRecoveryOwnerWorkflowSource(source),true)
  assert.throws(()=>assertFailedRecoveryOwnerWorkflowSource(source.replace('--stage rollback','--stage activate')),
    /FAILED_RECOVERY_WORKFLOW_CONTRACT_INVALID/u)
  assert.throws(()=>assertFailedRecoveryOwnerWorkflowSource(source.replace('--probe-failed --capsule-ref','--probe --capsule-ref')),
    /FAILED_RECOVERY_WORKFLOW_CONTRACT_INVALID/u)
  assert.throws(()=>assertFailedRecoveryOwnerWorkflowSource(source.replace('failedOwnerRunId:','extraInput:')),
    /FAILED_RECOVERY_WORKFLOW_CONTRACT_INVALID/u)
})

test('failed candidate recovery binds run ID, dispatch result, source and owner workflow path exactly',()=>{
  const exact={id:'47779497223',status:'completed',conclusion:'failure',event:'workflow_dispatch',
    headSha:intent.sourceRevision,headBranch:'master',workflowPath:'.github/workflows/deploy-orgmaster-independent-production.yml'}
  assert.equal(assertFailedRecoveryOwnerRun({run:exact,ownerRunId:exact.id,intent,profile}),true)
  for(const change of [{id:'47779497224'},{status:'in_progress'},{conclusion:'cancelled'},
    {event:'push'},{headSha:'f'.repeat(40)},{headBranch:'feature'},{workflowPath:'.github/workflows/other.yml'}]){
    assert.throws(()=>assertFailedRecoveryOwnerRun({run:{...exact,...change},ownerRunId:exact.id,intent,profile}),
      /FAILED_RECOVERY_OWNER_RUN_INVALID/u)
  }
  assert.throws(()=>assertFailedRecoveryOwnerRun({run:exact,ownerRunId:'0',intent,profile}),
    /FAILED_RECOVERY_OWNER_RUN_INVALID/u)
})
