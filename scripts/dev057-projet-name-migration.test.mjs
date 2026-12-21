import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {buildOrgmasterPackage} from './dev010-n1c-orgmaster-package.mjs'
import {buildDev040MigrationBundle,buildDev040OwnerMigrationBundle,buildDev040MigrationBundleForIntent,sourceSha256,unwrapMigrationTransaction} from './lib/dev040-orgmaster-independent-release.mjs'
import {assertMigrationReceipt} from './lib/dev012-owner-stage-executor.mjs'
import {canonicalize,sha256,createMigrationBundle} from './lib/dev012-production-migration-runner.mjs'
import {parseDeployProductionArgs,selectDeployMigrationMode} from './dev040-deploy-production.mjs'
import {ERP_EXPENSE_ENTRIES,ERP_EXPENSE_ENTRY,ERP_EXPENSE_MODE,ERP_EXPENSE_SLICE,ERP_EXPENSE_REMEDIATION,assertErpExpenseEntries,assertErpExpenseAppend,assertErpExpenseReleaseAuthority} from './lib/dev057-erp-expense-migration.mjs'
import {ERP_EXPENSE_TARGET,parseOrgmasterRunnerArgs} from './dev040-production-migration-runner.mjs'
const read=path=>JSON.parse(readFileSync(new URL('../'+path,import.meta.url),'utf8'))
const currentProfile=read('config/release/dev040-orgmaster-independent-production-v3.json')
const profile=structuredClone(currentProfile)
assert.equal(profile.migrations.entries.length,118)
const files=new Map([...profile.migrations.entries,...ERP_EXPENSE_ENTRIES].map(entry=>[entry.path,readFileSync(new URL('../'+entry.path,import.meta.url))]))
const complete=buildDev040MigrationBundle(profile,buildOrgmasterPackage(read('config/dev-010/n1c-orgmaster.json')),files,'a'.repeat(40),{releaseMode:ERP_EXPENSE_MODE,executionMode:'full_release'}).bundle

import {PROJET_NAME_MODE, PROJET_NAME_ENTRY, assertProjetNameAppend, assertProjetNameReleaseAuthority, PROJET_NAME_SLICE, PROJET_NAME_REMEDIATION} from './lib/dev057-projet-name-migration.mjs'
import {PROJET_NAME_TARGET} from './dev040-production-migration-runner.mjs'
files.set(PROJET_NAME_ENTRY.path,readFileSync(PROJET_NAME_ENTRY.path))
const pkg=buildOrgmasterPackage(read('config/dev-010/n1c-orgmaster.json'))
const revision='a'.repeat(40)
const current=buildDev040MigrationBundle(profile,pkg,files,revision,{releaseMode:PROJET_NAME_MODE,executionMode:'full_release'}).bundle
test('only 133 to 134 with exact immutable predecessor, no mixed modes',()=>{
  assert.equal(assertProjetNameAppend(complete,current).pendingMigrationCount,1)
  assert.deepEqual(PROJET_NAME_TARGET.allowedExistingLedgerCounts,[133,134])
  assert.throws(()=>assertProjetNameAppend(current,current))
  assert.throws(()=>assertProjetNameAppend({...complete,entries:complete.entries.slice(0,124)},current))
  for(const index of [0,132,133]){
    const drift=structuredClone(current)
    drift.entries[index].sourceSha256='0'.repeat(64)
    assert.throws(()=>assertProjetNameAppend(complete,drift))
  }
  const flag='--dev057-projet-name-append'
  assert.equal(selectDeployMigrationMode(parseDeployProductionArgs([flag]),profile,complete),PROJET_NAME_MODE)
  assert.equal(selectDeployMigrationMode({},profile,current),PROJET_NAME_MODE)
  for(const other of ['--migration-only','--dev057-erp-expense-append'])assert.throws(()=>parseDeployProductionArgs([flag,other]))
})
test('reconstruct both sealed generations and reject modified SQL',()=>{
  for(const bundle of [complete,current]){
    const intent={sourceRevision:revision,migrationManifestSha256:bundle.manifestSha256}
    assert.equal(buildDev040MigrationBundleForIntent(profile,pkg,files,intent).bundle.manifestSha256,bundle.manifestSha256)
    assert.equal(buildDev040OwnerMigrationBundle(profile,pkg,files,revision,{expectedManifestSha256:bundle.manifestSha256,executionMode:'full_release'}).bundle.manifestSha256,bundle.manifestSha256)
  }
  assert.throws(()=>buildDev040MigrationBundle(profile,pkg,new Map(files).set(PROJET_NAME_ENTRY.path,'SELECT 1'),revision,{releaseMode:PROJET_NAME_MODE,executionMode:'full_release'}))
})
test('only the scope-bound owner readiness and authorization permit an append',()=>{
 const common={ownerApplicationId:'orgmaster',devId:'DEV-057',slice:PROJET_NAME_SLICE,remediation:PROJET_NAME_REMEDIATION}
 const ready={...common,schemaVersion:'orgmaster.routine-release-readiness.v1'}
 const auth={...common,schemaVersion:'orgmaster.routine-release-authorization.v1',authorizationBasis:'OPERATOR_INVOKED_DEPLOY_PRODUCTION'}
 assert.equal(assertProjetNameReleaseAuthority(ready,auth).releaseMode,PROJET_NAME_MODE)
 assert.throws(()=>assertProjetNameReleaseAuthority(ready,{...auth,slice:ERP_EXPENSE_SLICE}))
 assert.throws(()=>assertProjetNameReleaseAuthority(ready,{...auth,appArtifactReuse:true}))
})
import {assertProjetNameDeploymentAuthority,verifyProjetNamePredecessorJob} from './lib/dev074-smoke-continuation.mjs'

test('137 accepts paired tool + smoke only with sealed, matching proof and live runner',async()=>{
 const root='gs://jenfu-platform-prod-orgmaster-release/receipts/'
 const tool={uri:root+'tool-rotations/'+revision+'/app-infra.json',sha256:'1'.repeat(64)}
 const smoke={uri:root+'releases/ORGMASTER-SMOKE-V25-AAAAAAAAAAAA/app-infra.json',sha256:'2'.repeat(64)}
 const arg=(name,ref)=>'--'+name+'='+ref.uri+'#sha256='+ref.sha256
 const flag='--dev057-projet-name-append', sm=arg('smoke-rotation-ref',smoke), tr=arg('tool-image-rotation-ref',tool)
 assert.throws(()=>parseDeployProductionArgs([flag,sm]))
 assert.throws(()=>parseDeployProductionArgs(['--dev057-erp-expense-append',tr,sm]))
 assert.equal(parseDeployProductionArgs([flag,tr,sm]).dev057ProjetNameAppend,true)
 const intent={sourceRevision:revision,releaseId:'release',baselineIntentRef:{uri:'base'},infraReceiptRef:smoke}
 const common={sourceRevision:revision,releaseId:intent.releaseId,baselineIntentRef:intent.baselineIntentRef,ownerApplicationId:'orgmaster',devId:'DEV-057',slice:PROJET_NAME_SLICE,remediation:PROJET_NAME_REMEDIATION,toolRotationRef:tool}
 const readiness={...common,schemaVersion:'orgmaster.routine-release-readiness.v1'}
 const authorization={...common,schemaVersion:'orgmaster.routine-release-authorization.v1',authorizationBasis:'OPERATOR_INVOKED_DEPLOY_PRODUCTION'}
 const proof={schemaVersion:'orgmaster.smoke-credential-rotation.v1',nextVersion:'25',toolRotationRef:tool,baselineIntentRef:intent.baselineIntentRef,platformCredentialRef:{uri:'platform'},credentialEvidenceRef:{uri:'evidence'}}
 const infra={mutationProfile:'APP_INFRA_SMOKE_CREDENTIAL_ROTATION',sourceRevision:revision,smokeRotation:proof,candidateSmokeRefreshTokenSecretVersion:'25',platformCredentialRef:proof.platformCredentialRef,credentialEvidenceRef:proof.credentialEvidenceRef,migrationRunnerDigest:'runner'}
 assert.equal(assertProjetNameDeploymentAuthority({readiness,authorization,infra},intent).releaseMode,PROJET_NAME_MODE)
 for(const change of [{nextVersion:'24'},{toolRotationRef:null},{platformCredentialRef:null},{baselineIntentRef:null}]){
   assert.throws(()=>assertProjetNameDeploymentAuthority({readiness,authorization,infra:{...infra,smokeRotation:{...proof,...change}}},intent))
 }
 const sealed='73ab0186c6fc7d58437901c8e19a6a5d7838fa89'
 const appliedTool={uri:root+'tool-rotations/'+sealed+'/app-infra.json',sha256:'0da73348b708e5c78b6e14fb2759bcf4e03cb8358d7ab9fc139f157595ae0f71'}
 const appliedSmoke={uri:root+'releases/ORGMASTER-SMOKE-V25-73AB0186C6FC/app-infra.json',sha256:'cb77dd001f6c3ed7365d1152cbf618ae11e458b2611a3565f791d3782ea649a2'}
 const successor={readiness:{...readiness,toolRotationRef:appliedTool},authorization:{...authorization,toolRotationRef:appliedTool},infra:{...infra,sourceRevision:sealed,smokeRotation:{...proof,toolRotationRef:appliedTool}}}
 const next={...intent,infraReceiptRef:appliedSmoke}
 assert.equal(assertProjetNameDeploymentAuthority(successor,next).releaseMode,PROJET_NAME_MODE)
 assert.throws(()=>assertProjetNameDeploymentAuthority(successor,{...next,infraReceiptRef:{...appliedSmoke,sha256:'0'.repeat(64)}}))
 assert.throws(()=>assertProjetNameDeploymentAuthority(successor,{...next,sourceRevision:'b'.repeat(40)}))
 assert.throws(()=>assertProjetNameDeploymentAuthority({...successor,infra:{...successor.infra,sourceRevision:'b'.repeat(40)}},next))
 const routine={controlledTransition:{releaseMode:PROJET_NAME_MODE},smokeRotationContinuation:{infraReceiptRef:smoke,toolRotationRef:tool},toolImageRotationPredecessor:{sourceRevision:revision,evidenceScope:'OWNER_SEALED_TOOL_IMAGE_ROTATION',ddlExecuted:0,migrationRunnerDigest:'runner'}}
 const input={routine,intent,infra,profile:{artifact:{}},transport:{readJson:async()=>({ref:tool,value:{sourceRevision:revision,migrationRunnerDigest:'runner'}})},verifyToolJobReadback:async()=>({migrationRunnerDigest:'runner'})}
 await verifyProjetNamePredecessorJob(input)
 await assert.rejects(verifyProjetNamePredecessorJob({...input,verifyToolJobReadback:async()=>({migrationRunnerDigest:'other'})}))
})
