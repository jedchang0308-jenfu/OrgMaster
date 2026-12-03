import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { buildOrgmasterPackage } from './dev010-n1c-orgmaster-package.mjs'
import { buildDev040MigrationBundle, sourceSha256, unwrapMigrationTransaction } from './lib/dev040-orgmaster-independent-release.mjs'
import { assertMigrationReceipt } from './lib/dev012-owner-stage-executor.mjs'
import { canonicalize, sha256 } from './lib/dev012-production-migration-runner.mjs'
import { parseDeployProductionArgs } from './dev040-deploy-production.mjs'
import { GOVERNANCE_UPDATE_ENTRIES, GOVERNANCE_UPDATE_MODE, GOVERNANCE_UPDATE_REMEDIATION, GOVERNANCE_UPDATE_SLICE, assertGovernanceUpdateAppend, assertGovernanceUpdateEntries, assertGovernanceUpdateReleaseAuthority } from './lib/dev070-governance-update-migration.mjs'
import { GOVERNANCE_UPDATE_TARGET, parseOrgmasterRunnerArgs } from './dev040-production-migration-runner.mjs'

const readJson = path => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'))
const profile = readJson('config/release/dev040-orgmaster-independent-production-v3.json')
const files = new Map(profile.migrations.entries.map(entry => [entry.path, readFileSync(new URL(`../${entry.path}`, import.meta.url))]))
const current = buildDev040MigrationBundle(profile, buildOrgmasterPackage(readJson('config/dev-010/n1c-orgmaster.json')), files, 'a'.repeat(40)).bundle
const complete = {...current,entries:current.entries.slice(0,78)}
const previous = {...complete, sourceRevision:'b'.repeat(40),entries:complete.entries.slice(0,76)}

test('080 and 081 append only their reviewed SQL after immutable 079',()=>{
 for(const entry of GOVERNANCE_UPDATE_ENTRIES){const bytes=files.get(entry.path);assert.equal(sourceSha256(bytes),entry.sourceSha256);assert.equal(sourceSha256(unwrapMigrationTransaction(bytes)),entry.appliedSha256)}
 assert.equal(assertGovernanceUpdateEntries(complete.entries),complete.entries)
 assert.equal(assertGovernanceUpdateAppend(previous,complete).pendingMigrationCount,2)
 assert.throws(()=>assertGovernanceUpdateAppend(complete,complete))
 for(const index of [0,75,76,77]){const changed=structuredClone(complete);changed.entries[index].appliedSha256='0'.repeat(64);assert.throws(()=>assertGovernanceUpdateAppend(previous,changed))}
 assert.throws(()=>assertGovernanceUpdateEntries([...complete.entries,complete.entries.at(-1)]))
})
test('governance migration authority is exact and mutually exclusive',()=>{
 assert.equal(parseDeployProductionArgs(['--dev070-governance-update-append']).dev070GovernanceUpdateAppend,true)
 for(const other of ['--dev070-full-application-admin-append','--dev038-grease-trap-administrator-append','--dev070-administration-append','--reuse-aborted-app-artifact'])assert.throws(()=>parseDeployProductionArgs(['--dev070-governance-update-append',other]))
 const intent={sourceRevision:'a'.repeat(40),releaseId:'ORGMASTER-GOVERNANCE-UPDATE',baselineIntentRef:{uri:'gs://jenfu-platform-prod-orgmaster-release/receipts/baseline.json',sha256:'b'.repeat(64)}}
 const common={...intent,ownerApplicationId:'orgmaster',devId:'DEV-070',slice:GOVERNANCE_UPDATE_SLICE,remediation:GOVERNANCE_UPDATE_REMEDIATION}
 const readiness={...common,schemaVersion:'orgmaster.routine-release-readiness.v1'}
 const authorization={...common,schemaVersion:'orgmaster.routine-release-authorization.v1',authorizationBasis:'OPERATOR_INVOKED_DEPLOY_PRODUCTION'}
 assert.equal(assertGovernanceUpdateReleaseAuthority(readiness,authorization,intent).releaseMode,GOVERNANCE_UPDATE_MODE)
 for(const change of [{ownerApplicationId:'ai-pdm'},{sourceRevision:'c'.repeat(40)},{remediation:{}},{slice:'070-ADMINISTRATION'}])assert.throws(()=>assertGovernanceUpdateReleaseAuthority(readiness,{...authorization,...change},intent))
 assert.equal(GOVERNANCE_UPDATE_TARGET.entryCount,78);assert.deepEqual(GOVERNANCE_UPDATE_TARGET.allowedExistingLedgerCounts,[76,77,78])
})
test('receipt binds both append rows and production boundary, permits exact replay',()=>{
 const intent={sourceRevision:'a'.repeat(40),migrationManifestSha256:complete.manifestSha256}
 const base={schemaVersion:'jenfu.dev012.migration-receipt.v1',ownerApplicationId:'orgmaster',sourceRevision:intent.sourceRevision,manifestSha256:complete.manifestSha256,status:'PASS',boundaryStatus:'PASS',database:'jenfu_prod',ledger:'orgmaster_core.schema_migrations',baselineCount:10,minimumLedgerCount:10,ledgerCount:78,applied:2,replayed:76,crossDatabaseDenials:[{database:'jenfu_dev',denied:true},{database:'jenfu_stg',denied:true}]}
 const check=core=>assertMigrationReceipt({...core,receiptSha256:sha256(canonicalize(core))},{application:{id:'orgmaster'}},intent,{allowForward:true,forwardPlan:{releaseMode:GOVERNANCE_UPDATE_MODE,pendingMigrationCount:2}})
 for(const applied of [0,1,2])assert.doesNotThrow(()=>check({...base,applied,replayed:78-applied}))
 for(const change of [{ledgerCount:77},{applied:3,replayed:75},{crossDatabaseDenials:[]},{database:'jenfu_dev'}])assert.throws(()=>check({...base,...change}),/MIGRATION_RECEIPT_INVALID/)
})
