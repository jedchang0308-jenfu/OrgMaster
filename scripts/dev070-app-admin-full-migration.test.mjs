import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {buildOrgmasterPackage} from './dev010-n1c-orgmaster-package.mjs'
import {buildDev040MigrationBundle,sourceSha256,unwrapMigrationTransaction} from './lib/dev040-orgmaster-independent-release.mjs'
import {assertMigrationReceipt} from './lib/dev012-owner-stage-executor.mjs'
import {canonicalize,sha256} from './lib/dev012-production-migration-runner.mjs'
import {parseDeployProductionArgs} from './dev040-deploy-production.mjs'
import {APP_ADMIN_FULL_ENTRIES,APP_ADMIN_FULL_MODE,APP_ADMIN_FULL_SLICE,APP_ADMIN_FULL_REMEDIATION,assertAppAdminFullEntries,assertAppAdminFullAppend,assertAppAdminFullReleaseAuthority} from './lib/dev070-app-admin-full-migration.mjs'
import {APP_ADMIN_FULL_TARGET,parseOrgmasterRunnerArgs} from './dev040-production-migration-runner.mjs'
const read=path=>JSON.parse(readFileSync(new URL('../'+path,import.meta.url),'utf8'))
const profile=read('config/release/dev040-orgmaster-independent-production-v3.json')
const files=new Map(profile.migrations.entries.map(entry=>[entry.path,readFileSync(new URL('../'+entry.path,import.meta.url))]))
const complete=buildDev040MigrationBundle(profile,buildOrgmasterPackage(read('config/dev-010/n1c-orgmaster.json')),files,'a'.repeat(40),{releaseMode:APP_ADMIN_FULL_MODE}).bundle
const previous={...complete,sourceRevision:'b'.repeat(40),entries:complete.entries.slice(0,79)}
test('082 through 087 append exactly six immutable owner migrations after 081',()=>{
 for(const entry of APP_ADMIN_FULL_ENTRIES){const bytes=files.get(entry.path)
 assert.equal(sourceSha256(bytes),entry.sourceSha256)
 assert.equal(sourceSha256(unwrapMigrationTransaction(bytes)),entry.appliedSha256)}
 assert.equal(assertAppAdminFullEntries(complete.entries),complete.entries)
 assert.equal(assertAppAdminFullAppend(previous,complete).pendingMigrationCount,6)
 assert.throws(()=>assertAppAdminFullAppend(complete,complete))
 for(const index of [0,78,79,80,81,82,83,84]){const changed=structuredClone(complete);changed.entries[index].appliedSha256='0'.repeat(64);assert.throws(()=>assertAppAdminFullAppend(previous,changed))}
 assert.throws(()=>assertAppAdminFullEntries([...complete.entries,complete.entries.at(-1)]))
})
test('full administrator append requires exact owner source and closed authority',()=>{
 assert.equal(parseDeployProductionArgs(['--dev070-app-admin-full-append']).dev070AppAdminFullAppend,true)
 for(const other of ['--dev070-governance-update-append','--dev070-full-application-admin-append','--dev038-grease-trap-administrator-append','--reuse-aborted-app-artifact'])assert.throws(()=>parseDeployProductionArgs(['--dev070-app-admin-full-append',other]))
 const intent={sourceRevision:'a'.repeat(40),releaseId:'ORGMASTER-APP-ADMIN-FULL',baselineIntentRef:{uri:'gs://jenfu-platform-prod-orgmaster-release/receipts/baseline.json',sha256:'b'.repeat(64)}}
 const common={...intent,ownerApplicationId:'orgmaster',devId:'DEV-070',slice:APP_ADMIN_FULL_SLICE,remediation:APP_ADMIN_FULL_REMEDIATION}
 const readiness={...common,schemaVersion:'orgmaster.routine-release-readiness.v1'}
 const authorization={...common,schemaVersion:'orgmaster.routine-release-authorization.v1',authorizationBasis:'OPERATOR_INVOKED_DEPLOY_PRODUCTION'}
 assert.equal(assertAppAdminFullReleaseAuthority(readiness,authorization,intent).releaseMode,APP_ADMIN_FULL_MODE)
 for(const change of [{ownerApplicationId:'ai-pdm'},{sourceRevision:'c'.repeat(40)},{remediation:{}},{slice:'070-GOVERNANCE-UPDATE'}])assert.throws(()=>assertAppAdminFullReleaseAuthority(readiness,{...authorization,...change},intent))
 assert.equal(APP_ADMIN_FULL_TARGET.entryCount,85)
 assert.deepEqual(APP_ADMIN_FULL_TARGET.allowedExistingLedgerCounts,[79,80,81,82,83,84,85])
 assert.throws(()=>parseOrgmasterRunnerArgs(['--migration-mode','ARBITRARY_SQL']))
})
test('receipt accepts exact apply or replay and rejects partial ledger or extra writes',()=>{
 const intent={sourceRevision:'a'.repeat(40),migrationManifestSha256:complete.manifestSha256}
 const base={schemaVersion:'jenfu.dev012.migration-receipt.v1',ownerApplicationId:'orgmaster',sourceRevision:intent.sourceRevision,manifestSha256:complete.manifestSha256,status:'PASS',boundaryStatus:'PASS',database:'jenfu_prod',ledger:'orgmaster_core.schema_migrations',baselineCount:10,minimumLedgerCount:10,ledgerCount:85,applied:6,replayed:79,crossDatabaseDenials:[{database:'jenfu_dev',denied:true},{database:'jenfu_stg',denied:true}]}
 const check=core=>assertMigrationReceipt({...core,receiptSha256:sha256(canonicalize(core))},{application:{id:'orgmaster'}},intent,{allowForward:true,forwardPlan:{releaseMode:APP_ADMIN_FULL_MODE,pendingMigrationCount:6}})
 for(const applied of [0,1,2,3,4,5,6])assert.doesNotThrow(()=>check({...base,applied,replayed:85-applied}))
 for(const change of [{ledgerCount:83},{applied:7,replayed:77},{crossDatabaseDenials:[]},{database:'jenfu_dev'}])assert.throws(()=>check({...base,...change}),/MIGRATION_RECEIPT_INVALID/)
})
