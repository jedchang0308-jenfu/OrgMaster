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
