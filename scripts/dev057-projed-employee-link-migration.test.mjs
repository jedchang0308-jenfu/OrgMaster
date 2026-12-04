import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {buildOrgmasterPackage} from './dev010-n1c-orgmaster-package.mjs'
import {buildDev040MigrationBundle,sourceSha256,unwrapMigrationTransaction} from './lib/dev040-orgmaster-independent-release.mjs'
import {assertMigrationReceipt} from './lib/dev012-owner-stage-executor.mjs'
import {canonicalize,sha256} from './lib/dev012-production-migration-runner.mjs'
import {parseDeployProductionArgs} from './dev040-deploy-production.mjs'
import {EMPLOYEE_LINK_TARGET,parseOrgmasterRunnerArgs} from './dev040-production-migration-runner.mjs'
import {EMPLOYEE_LINK_ENTRY,EMPLOYEE_LINK_MODE,EMPLOYEE_LINK_SLICE,EMPLOYEE_LINK_REMEDIATION,
 assertEmployeeLinkEntries,assertEmployeeLinkAppend,assertEmployeeLinkReleaseAuthority} from './lib/dev057-projed-employee-link-migration.mjs'
const read=p=>JSON.parse(readFileSync(new URL('../'+p,import.meta.url),'utf8'))
const profile=read('config/release/dev040-orgmaster-independent-production-v3.json')
const files=new Map(profile.migrations.entries.map(e=>[e.path,readFileSync(new URL('../'+e.path,import.meta.url))]))
const full=buildDev040MigrationBundle(profile,buildOrgmasterPackage(read('config/dev-010/n1c-orgmaster.json')),files,'a'.repeat(40)).bundle
const {manifestSha256:_fullHash,...core}=full
const prefix={...core,entries:full.entries.slice(0,79)}
const complete={...prefix,manifestSha256:sha256(canonicalize(prefix))}
const previous={...complete,sourceRevision:'b'.repeat(40),entries:complete.entries.slice(0,78)}
test('082 is the sole byte-pinned additive entry after the reviewed 78-row generation',()=>{
 assert.equal(sourceSha256(files.get(EMPLOYEE_LINK_ENTRY.path)),EMPLOYEE_LINK_ENTRY.sourceSha256)
 assert.equal(sourceSha256(unwrapMigrationTransaction(files.get(EMPLOYEE_LINK_ENTRY.path))),EMPLOYEE_LINK_ENTRY.appliedSha256)
 assert.equal(assertEmployeeLinkEntries(complete.entries),complete.entries)
 assert.equal(assertEmployeeLinkAppend(previous,complete).pendingMigrationCount,1)
 for(const index of [0,75,77,78]){const changed=structuredClone(complete);changed.entries[index].appliedSha256='0'.repeat(64);assert.throws(()=>assertEmployeeLinkAppend(previous,changed))}
 for(const count of [77,79])assert.throws(()=>assertEmployeeLinkAppend({...previous,entries:complete.entries.slice(0,count)},complete))
 assert.throws(()=>assertEmployeeLinkEntries([...complete.entries,complete.entries.at(-1)]))
})
test('employee-link authority is exact, source/baseline bound and cannot combine another operation',()=>{
 assert.equal(parseDeployProductionArgs(['--dev057-projed-employee-link-append']).dev057ProjedEmployeeLinkAppend,true)
 for(const other of ['--dev070-governance-update-append','--dev057-projed-users-append','--dev070-administration-append','--reuse-aborted-app-artifact'])assert.throws(()=>parseDeployProductionArgs(['--dev057-projed-employee-link-append',other]))
 const intent={sourceRevision:'a'.repeat(40),releaseId:'ORGMASTER-EMPLOYEE-LINK',baselineIntentRef:{uri:'gs://jenfu-platform-prod-orgmaster-release/receipts/baseline.json',sha256:'b'.repeat(64)}}
 const common={...intent,ownerApplicationId:'orgmaster',devId:'DEV-057',slice:EMPLOYEE_LINK_SLICE,remediation:EMPLOYEE_LINK_REMEDIATION}
 const ready={...common,schemaVersion:'orgmaster.routine-release-readiness.v1'},auth={...common,schemaVersion:'orgmaster.routine-release-authorization.v1',authorizationBasis:'OPERATOR_INVOKED_DEPLOY_PRODUCTION'}
 assert.equal(assertEmployeeLinkReleaseAuthority(ready,auth,intent).releaseMode,EMPLOYEE_LINK_MODE)
 for(const change of [{ownerApplicationId:'projed'},{sourceRevision:'c'.repeat(40)},{remediation:{}},{slice:'057-PROJED-USERS'},{appArtifactReuse:{}}])assert.throws(()=>assertEmployeeLinkReleaseAuthority(ready,{...auth,...change},intent))
 assert.equal(EMPLOYEE_LINK_TARGET.entryCount,79);assert.deepEqual(EMPLOYEE_LINK_TARGET.allowedExistingLedgerCounts,[78,79])
 assert.equal(parseOrgmasterRunnerArgs(['--migration-mode',EMPLOYEE_LINK_MODE,'--bundle-ref','gs://bundle','--bundle-sha256','a'.repeat(64),'--source-revision','b'.repeat(40),'--output-ref','gs://receipt']).migrationMode,EMPLOYEE_LINK_MODE)
})
test('receipt permits one forward apply or verified replay, rejects missing row, data scope and mixed denial proof',()=>{
 const intent={sourceRevision:'a'.repeat(40),migrationManifestSha256:complete.manifestSha256}
 const base={schemaVersion:'jenfu.dev012.migration-receipt.v1',ownerApplicationId:'orgmaster',sourceRevision:intent.sourceRevision,manifestSha256:complete.manifestSha256,status:'PASS',boundaryStatus:'PASS',database:'jenfu_prod',ledger:'orgmaster_core.schema_migrations',baselineCount:10,minimumLedgerCount:10,ledgerCount:79,applied:1,replayed:78,crossDatabaseDenials:[{database:'jenfu_dev',denied:true},{database:'jenfu_stg',denied:true}]}
 const check=core=>assertMigrationReceipt({...core,receiptSha256:sha256(canonicalize(core))},{application:{id:'orgmaster'}},intent,{allowForward:true,forwardPlan:{releaseMode:EMPLOYEE_LINK_MODE,pendingMigrationCount:1}})
 for(const applied of [0,1])assert.doesNotThrow(()=>check({...base,applied,replayed:79-applied}))
 for(const change of [{ledgerCount:78},{applied:2,replayed:77},{crossDatabaseDenials:[]},{database:'jenfu_dev'},{ownerApplicationId:'projed'}])assert.throws(()=>check({...base,...change}),/MIGRATION_RECEIPT_INVALID/)
})
