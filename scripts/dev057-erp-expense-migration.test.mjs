import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {buildOrgmasterPackage} from './dev010-n1c-orgmaster-package.mjs'
import {buildDev040MigrationBundle,sourceSha256,unwrapMigrationTransaction} from './lib/dev040-orgmaster-independent-release.mjs'
import {assertMigrationReceipt} from './lib/dev012-owner-stage-executor.mjs'
import {canonicalize,sha256} from './lib/dev012-production-migration-runner.mjs'
import {parseDeployProductionArgs} from './dev040-deploy-production.mjs'
import {ERP_EXPENSE_ENTRY,ERP_EXPENSE_MODE,ERP_EXPENSE_SLICE,ERP_EXPENSE_REMEDIATION,assertErpExpenseEntries,assertErpExpenseAppend,assertErpExpenseReleaseAuthority} from './lib/dev057-erp-expense-migration.mjs'
import {ERP_EXPENSE_TARGET,parseOrgmasterRunnerArgs} from './dev040-production-migration-runner.mjs'
const read=path=>JSON.parse(readFileSync(new URL('../'+path,import.meta.url),'utf8'))
const currentProfile=read('config/release/dev040-orgmaster-independent-production-v3.json')
const profile={...currentProfile,migrations:{...currentProfile.migrations,entries:[...currentProfile.migrations.entries.slice(0,87),ERP_EXPENSE_ENTRY]}}
const files=new Map(profile.migrations.entries.map(entry=>[entry.path,readFileSync(new URL('../'+entry.path,import.meta.url))]))
const complete=buildDev040MigrationBundle(profile,buildOrgmasterPackage(read('config/dev-010/n1c-orgmaster.json')),files,'a'.repeat(40),{releaseMode:ERP_EXPENSE_MODE,executionMode:'full_release'}).bundle
const previous={...complete,sourceRevision:'b'.repeat(40),entries:complete.entries.slice(0,87)}

test('ERP expense authority appends only immutable 090 to the existing 87-entry owner manifest',()=>{
 const bytes=files.get(ERP_EXPENSE_ENTRY.path)
 assert.equal(sourceSha256(bytes),ERP_EXPENSE_ENTRY.sourceSha256)
 assert.equal(sourceSha256(unwrapMigrationTransaction(bytes)),ERP_EXPENSE_ENTRY.appliedSha256)
 assert.equal(assertErpExpenseEntries(complete.entries),complete.entries)
 assert.equal(assertErpExpenseAppend(previous,complete).pendingMigrationCount,1)
 assert.throws(()=>assertErpExpenseAppend(complete,complete))
 for(const index of [0,78,79,84,86,87]){const changed=structuredClone(complete);changed.entries[index].appliedSha256='0'.repeat(64);assert.throws(()=>assertErpExpenseAppend(previous,changed))}
 assert.throws(()=>assertErpExpenseAppend({...previous,entries:previous.entries.slice(0,79)},complete))
 assert.throws(()=>assertErpExpenseEntries([...complete.entries,complete.entries.at(-1)]))
})

test('ERP expense authority CLI and authority bind one exact owner migration',()=>{
 const flag='--dev057-erp-expense-append'
 assert.equal(parseDeployProductionArgs([flag]).dev057ErpExpenseAppend,true)
 for(const other of ['--dev057-central-employee-append','--dev070-app-admin-full-append','--dev057-projet-signin-append','--migration-only','--reuse-aborted-app-artifact'])assert.throws(()=>parseDeployProductionArgs([flag,other]))
 const intent={sourceRevision:'a'.repeat(40),releaseId:'ORGMASTER-ERP-EXPENSE',baselineIntentRef:{uri:'gs://jenfu-platform-prod-orgmaster-release/receipts/baseline.json',sha256:'b'.repeat(64)}}
 const common={...intent,ownerApplicationId:'orgmaster',devId:'DEV-057',slice:ERP_EXPENSE_SLICE,remediation:ERP_EXPENSE_REMEDIATION}
 const readiness={...common,schemaVersion:'orgmaster.routine-release-readiness.v1'}
 const authorization={...common,schemaVersion:'orgmaster.routine-release-authorization.v1',authorizationBasis:'OPERATOR_INVOKED_DEPLOY_PRODUCTION'}
 assert.equal(assertErpExpenseReleaseAuthority(readiness,authorization,intent).releaseMode,ERP_EXPENSE_MODE)
 for(const change of [{ownerApplicationId:'projed'},{sourceRevision:'c'.repeat(40)},{remediation:{}},{slice:'057-PROJED-EMPLOYEE-LINK'},{toolRotationRef:{uri:'gs://other',sha256:'c'.repeat(64)}}])assert.throws(()=>assertErpExpenseReleaseAuthority(readiness,{...authorization,...change},intent))
 assert.equal(ERP_EXPENSE_TARGET.entryCount,88)
 assert.deepEqual(ERP_EXPENSE_TARGET.allowedExistingLedgerCounts,[87,88])
 assert.throws(()=>parseOrgmasterRunnerArgs(['--migration-mode','ARBITRARY_SQL']))
})

test('ERP expense authority receipt requires the full 88-entry ledger and only one possible append',()=>{
 const intent={sourceRevision:'a'.repeat(40),migrationManifestSha256:complete.manifestSha256}
 const base={schemaVersion:'jenfu.dev012.migration-receipt.v1',ownerApplicationId:'orgmaster',sourceRevision:intent.sourceRevision,manifestSha256:complete.manifestSha256,status:'PASS',boundaryStatus:'PASS',database:'jenfu_prod',ledger:'orgmaster_core.schema_migrations',baselineCount:10,minimumLedgerCount:10,ledgerCount:88,applied:1,replayed:87,crossDatabaseDenials:[{database:'jenfu_dev',denied:true},{database:'jenfu_stg',denied:true}]}
 const check=core=>assertMigrationReceipt({...core,receiptSha256:sha256(canonicalize(core))},{application:{id:'orgmaster'}},intent,{allowForward:true,forwardPlan:{releaseMode:ERP_EXPENSE_MODE,pendingMigrationCount:1}})
 for(const applied of [0,1])assert.doesNotThrow(()=>check({...base,applied,replayed:88-applied}))
 for(const change of [{ledgerCount:87},{applied:2,replayed:86},{crossDatabaseDenials:[]},{database:'jenfu_dev'}])assert.throws(()=>check({...base,...change}),/MIGRATION_RECEIPT_INVALID/)
})
