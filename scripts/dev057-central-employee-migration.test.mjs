import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {buildOrgmasterPackage} from './dev010-n1c-orgmaster-package.mjs'
import {buildDev040MigrationBundle,sourceSha256,unwrapMigrationTransaction} from './lib/dev040-orgmaster-independent-release.mjs'
import {assertMigrationReceipt} from './lib/dev012-owner-stage-executor.mjs'
import {canonicalize,sha256} from './lib/dev012-production-migration-runner.mjs'
import {parseDeployProductionArgs} from './dev040-deploy-production.mjs'
import {CENTRAL_EMPLOYEE_ENTRY,CENTRAL_EMPLOYEE_MODE,CENTRAL_EMPLOYEE_SLICE,CENTRAL_EMPLOYEE_REMEDIATION,assertCentralEmployeeEntries,assertCentralEmployeeAppend,assertCentralEmployeeReleaseAuthority} from './lib/dev057-central-employee-migration.mjs'
import {CENTRAL_EMPLOYEE_TARGET,parseOrgmasterRunnerArgs} from './dev040-production-migration-runner.mjs'
const read=path=>JSON.parse(readFileSync(new URL('../'+path,import.meta.url),'utf8'))
const profile=read('config/release/dev040-orgmaster-independent-production-v3.json')
const files=new Map(profile.migrations.entries.map(entry=>[entry.path,readFileSync(new URL('../'+entry.path,import.meta.url))]))
const complete=buildDev040MigrationBundle(profile,buildOrgmasterPackage(read('config/dev-010/n1c-orgmaster.json')),files,'a'.repeat(40),{releaseMode:CENTRAL_EMPLOYEE_MODE}).bundle
const previous={...complete,sourceRevision:'b'.repeat(40),entries:complete.entries.slice(0,86)}

test('central employment repair appends only immutable 089 after the applied 086-entry owner manifest',()=>{
 const bytes=files.get(CENTRAL_EMPLOYEE_ENTRY.path)
 assert.equal(sourceSha256(bytes),CENTRAL_EMPLOYEE_ENTRY.sourceSha256)
 assert.equal(sourceSha256(unwrapMigrationTransaction(bytes)),CENTRAL_EMPLOYEE_ENTRY.appliedSha256)
 assert.equal(assertCentralEmployeeEntries(complete.entries),complete.entries)
 assert.equal(assertCentralEmployeeAppend(previous,complete).pendingMigrationCount,1)
 assert.throws(()=>assertCentralEmployeeAppend(complete,complete))
 for(const index of [0,78,79,84,85,86]){const changed=structuredClone(complete);changed.entries[index].appliedSha256='0'.repeat(64);assert.throws(()=>assertCentralEmployeeAppend(previous,changed))}
 assert.throws(()=>assertCentralEmployeeAppend({...previous,entries:previous.entries.slice(0,85)},complete))
 assert.throws(()=>assertCentralEmployeeEntries([...complete.entries,complete.entries.at(-1)]))
})

test('central employment CLI and authority bind one exact owner migration',()=>{
 const flag='--dev057-central-employee-append'
 assert.equal(parseDeployProductionArgs([flag]).dev057CentralEmployeeAppend,true)
 for(const other of ['--dev070-app-admin-full-append','--dev057-projed-employee-link-append','--reuse-aborted-app-artifact'])assert.throws(()=>parseDeployProductionArgs([flag,other]))
 const intent={sourceRevision:'a'.repeat(40),releaseId:'ORGMASTER-CENTRAL-EMPLOYEE',baselineIntentRef:{uri:'gs://jenfu-platform-prod-orgmaster-release/receipts/baseline.json',sha256:'b'.repeat(64)}}
 const common={...intent,ownerApplicationId:'orgmaster',devId:'DEV-057',slice:CENTRAL_EMPLOYEE_SLICE,remediation:CENTRAL_EMPLOYEE_REMEDIATION}
 const readiness={...common,schemaVersion:'orgmaster.routine-release-readiness.v1'}
 const authorization={...common,schemaVersion:'orgmaster.routine-release-authorization.v1',authorizationBasis:'OPERATOR_INVOKED_DEPLOY_PRODUCTION'}
 assert.equal(assertCentralEmployeeReleaseAuthority(readiness,authorization,intent).releaseMode,CENTRAL_EMPLOYEE_MODE)
 for(const change of [{ownerApplicationId:'projed'},{sourceRevision:'c'.repeat(40)},{remediation:{}},{slice:'057-PROJED-EMPLOYEE-LINK'},{toolRotationRef:{uri:'gs://other',sha256:'c'.repeat(64)}}])assert.throws(()=>assertCentralEmployeeReleaseAuthority(readiness,{...authorization,...change},intent))
 assert.equal(CENTRAL_EMPLOYEE_TARGET.entryCount,87)
 assert.deepEqual(CENTRAL_EMPLOYEE_TARGET.allowedExistingLedgerCounts,[86,87])
 assert.throws(()=>parseOrgmasterRunnerArgs(['--migration-mode','ARBITRARY_SQL']))
})

test('central employment receipt requires the full 87-entry ledger and only one possible append',()=>{
 const intent={sourceRevision:'a'.repeat(40),migrationManifestSha256:complete.manifestSha256}
 const base={schemaVersion:'jenfu.dev012.migration-receipt.v1',ownerApplicationId:'orgmaster',sourceRevision:intent.sourceRevision,manifestSha256:complete.manifestSha256,status:'PASS',boundaryStatus:'PASS',database:'jenfu_prod',ledger:'orgmaster_core.schema_migrations',baselineCount:10,minimumLedgerCount:10,ledgerCount:87,applied:1,replayed:86,crossDatabaseDenials:[{database:'jenfu_dev',denied:true},{database:'jenfu_stg',denied:true}]}
 const check=core=>assertMigrationReceipt({...core,receiptSha256:sha256(canonicalize(core))},{application:{id:'orgmaster'}},intent,{allowForward:true,forwardPlan:{releaseMode:CENTRAL_EMPLOYEE_MODE,pendingMigrationCount:1}})
 for(const applied of [0,1])assert.doesNotThrow(()=>check({...base,applied,replayed:87-applied}))
 for(const change of [{ledgerCount:86},{applied:2,replayed:85},{crossDatabaseDenials:[]},{database:'jenfu_dev'}])assert.throws(()=>check({...base,...change}),/MIGRATION_RECEIPT_INVALID/)
})
