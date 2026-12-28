import assert from 'node:assert/strict'
import test from 'node:test'
import {verifyPairedAuthority} from './lib/dev074-smoke-continuation.mjs'
import {readFileSync} from 'node:fs'
import {buildOrgmasterPackage} from './dev010-n1c-orgmaster-package.mjs'
import {buildDev040MigrationBundle,buildDev040OwnerMigrationBundle,buildDev040MigrationBundleForIntent,sourceSha256,unwrapMigrationTransaction} from './lib/dev040-orgmaster-independent-release.mjs'
import {assertMigrationReceipt} from './lib/dev012-owner-stage-executor.mjs'
import {canonicalize,sha256,createMigrationBundle,executeProductionMigration} from './lib/dev012-production-migration-runner.mjs'
import {parseDeployProductionArgs,selectDeployMigrationMode} from './dev040-deploy-production.mjs'
import {ERP_EXPENSE_ENTRIES,ERP_EXPENSE_ENTRY,ERP_EXPENSE_MODE,ERP_EXPENSE_SLICE,ERP_EXPENSE_REMEDIATION,assertErpExpenseEntries,assertErpExpenseAppend,assertErpExpenseReleaseAuthority} from './lib/dev057-erp-expense-migration.mjs'
import {ERP_EXPENSE_TARGET,parseOrgmasterRunnerArgs} from './dev040-production-migration-runner.mjs'
const read=path=>JSON.parse(readFileSync(new URL('../'+path,import.meta.url),'utf8'))
const currentProfile=read('config/release/dev040-orgmaster-independent-production-v3.json')
const profile=structuredClone(currentProfile)
assert.equal(profile.migrations.entries.length,118)
const files=new Map([...profile.migrations.entries,...ERP_EXPENSE_ENTRIES].map(entry=>[entry.path,readFileSync(new URL('../'+entry.path,import.meta.url))]))
import {PROJET_NAME_MODE,PROJET_NAME_ENTRY} from "./lib/dev057-projet-name-migration.mjs"
files.set(PROJET_NAME_ENTRY.path,readFileSync(PROJET_NAME_ENTRY.path))
const complete=buildDev040MigrationBundle(profile,buildOrgmasterPackage(read('config/dev-010/n1c-orgmaster.json')),files,'a'.repeat(40),{releaseMode:PROJET_NAME_MODE,executionMode:'full_release'}).bundle

import {UNIFIED_ROOT_MODE, UNIFIED_ROOT_ENTRY, UNIFIED_ROOT_ENTRIES, assertUnifiedRootAppend, assertUnifiedRootReleaseAuthority, UNIFIED_ROOT_SLICE, UNIFIED_ROOT_REMEDIATION} from './lib/dev070-unified-root-migration.mjs'
import {UNIFIED_ROOT_TARGET} from './dev040-production-migration-runner.mjs'
for(const entry of UNIFIED_ROOT_ENTRIES) files.set(entry.path,readFileSync(entry.path))
const pkg=buildOrgmasterPackage(read('config/dev-010/n1c-orgmaster.json'))
const revision='a'.repeat(40)
const current=buildDev040MigrationBundle(profile,pkg,files,revision,{releaseMode:UNIFIED_ROOT_MODE,executionMode:'full_release'}).bundle
test('failure creating activation event rolls back inherited projections and all new ledger rows',async()=>{
 const statements=[]
 const database={async query(sql){
   statements.push(sql)
   if(sql.startsWith('SELECT current_database'))return {rows:[{database:'jenfu_prod',user:UNIFIED_ROOT_TARGET.login,postgresMajor:17,migratorMember:true,runtimeCanCreateCore:false}]}
   if(sql.startsWith('SELECT version,'))return {rows:complete.entries.map(e=>({...e,checksum_sha256:e.appliedSha256}))}
   if(sql.includes('DO $activation$'))throw Error('event unavailable')
   return {rows:[]}
 }}
 await assert.rejects(executeProductionMigration({database,target:UNIFIED_ROOT_TARGET,bundle:current,sourceRevision:revision}),/event unavailable/)
 assert.deepEqual(statements.filter(s=>['BEGIN','COMMIT','ROLLBACK'].includes(s)),['BEGIN','ROLLBACK'])
 assert.equal(statements.filter(s=>s.startsWith('INSERT INTO')).length,3)
})
test('only 134 to 138 with exact immutable predecessor, no mixed modes',()=>{
  assert.equal(assertUnifiedRootAppend(complete,current).pendingMigrationCount,4)
  assert.deepEqual(UNIFIED_ROOT_TARGET.allowedExistingLedgerCounts,[134,138])
  assert.throws(()=>assertUnifiedRootAppend(current,current))
  assert.throws(()=>assertUnifiedRootAppend({...complete,entries:complete.entries.slice(0,124)},current))
  assert.throws(()=>assertUnifiedRootAppend(complete,{...current,entries:current.entries.slice(0,135)}))
  assert.throws(()=>assertUnifiedRootAppend(complete,{...current,entries:current.entries.slice(0,136)}))
  for(const index of [0,133,134,135,136,137]){
    const drift=structuredClone(current)
    drift.entries[index].sourceSha256='0'.repeat(64)
    assert.throws(()=>assertUnifiedRootAppend(complete,drift))
  }
  const flag='--dev070-unified-root-append'
  assert.equal(selectDeployMigrationMode(parseDeployProductionArgs([flag]),profile,complete),UNIFIED_ROOT_MODE)
  assert.equal(selectDeployMigrationMode({},profile,current),UNIFIED_ROOT_MODE)
  for(const other of ['--migration-only','--dev057-erp-expense-append'])assert.throws(()=>parseDeployProductionArgs([flag,other]))
})
test('140 preserves the DEV-006 owner writer except schema names and final publication order',()=>{
  const previous=readFileSync('db/migrations/003_dev006_orgmaster_runtime_repository.sql','utf8').replaceAll('\r\n','\n')
  const updated=files.get(UNIFIED_ROOT_ENTRIES[2].path).toString('utf8').replaceAll('\r\n','\n')
  function writer(sql) {
    const block=sql.match(/CREATE OR REPLACE FUNCTION \w+\.write_active_persistence_artifacts_v1\([\s\S]*?\n\$function\$;/u)
    assert.ok(block)
    return block[0].replaceAll('orgmaster.','orgmaster_core.').replace(/\s+/gu,' ')
  }
  const original=writer(previous)
  const retirement="UPDATE orgmaster_core.persistence_batches SET status = 'retired', retired_at = v_now WHERE id = v_active_batch.id; "
  const pointer='UPDATE orgmaster_core.persistence_authority SET active_batch_id'
  assert.ok(original.includes(retirement+pointer))
  assert.equal(writer(updated),original.replace(retirement,'').replace('RETURN QUERY SELECT',retirement+'RETURN QUERY SELECT'))
})
test('reconstruct both sealed generations and reject modified SQL',()=>{
  for(const bundle of [complete,current]){
    const intent={sourceRevision:revision,migrationManifestSha256:bundle.manifestSha256}
    assert.equal(buildDev040MigrationBundleForIntent(profile,pkg,files,intent).bundle.manifestSha256,bundle.manifestSha256)
    assert.equal(buildDev040OwnerMigrationBundle(profile,pkg,files,revision,{expectedManifestSha256:bundle.manifestSha256,executionMode:'full_release'}).bundle.manifestSha256,bundle.manifestSha256)
  }
  assert.throws(()=>buildDev040MigrationBundle(profile,pkg,new Map(files).set(UNIFIED_ROOT_ENTRY.path,'SELECT 1'),revision,{releaseMode:UNIFIED_ROOT_MODE,executionMode:'full_release'}))
})
test('only the scope-bound owner readiness and authorization permit an append',()=>{
 const common={ownerApplicationId:'orgmaster',devId:'DEV-070',slice:UNIFIED_ROOT_SLICE,remediation:UNIFIED_ROOT_REMEDIATION}
 const ready={...common,schemaVersion:'orgmaster.routine-release-readiness.v1'}
 const auth={...common,schemaVersion:'orgmaster.routine-release-authorization.v1',authorizationBasis:'OPERATOR_INVOKED_DEPLOY_PRODUCTION'}
 assert.equal(assertUnifiedRootReleaseAuthority(ready,auth).releaseMode,UNIFIED_ROOT_MODE)
 const tool={uri:'gs://jenfu-platform-prod-orgmaster-release/receipts/tool-rotations/'+ '8ea0502f04e88d0c558987b6986f1ae27d366ca9/app-infra.json',sha256:'48eeb2ea1f1c6563f63311cf5d6678d406e4684f72ad2c498ba4d6f694443cf9'}
 const ref={uri:'gs://jenfu-platform-prod-orgmaster-release/receipts/releases/ORGMASTER-SMOKE-V26-AAAAAAAAAAAA/app-infra.json',sha256:'b'.repeat(64)}
 const proof={schemaVersion:'orgmaster.smoke-credential-rotation.v1',previousVersion:'25',nextVersion:'26',toolRotationRef:tool,baselineIntentRef:{uri:'baseline'},credentialEvidenceRef:{uri:'owner'}}
 const infra={mutationProfile:'APP_INFRA_SMOKE_CREDENTIAL_ROTATION',sourceRevision:revision,candidateSmokeRefreshTokenSecretVersion:'26',credentialEvidenceRef:proof.credentialEvidenceRef}
 const binding={sourceRevision:revision,baselineIntentRef:proof.baselineIntentRef,releaseId:"test",toolRotationRef:tool}
 const check=change=>verifyPairedAuthority({readiness:{...ready,...binding},authorization:{...auth,...binding},infra:{...infra,smokeRotation:{...proof,...change}}},{...binding,infraReceiptRef:ref},assertUnifiedRootReleaseAuthority)
 assert.equal(check({}).releaseMode,UNIFIED_ROOT_MODE)
 for(const change of [{previousVersion:'24'},{nextVersion:'27'},{toolRotationRef:null},{credentialEvidenceRef:null},{platformCredentialRef:{}},{baselineIntentRef:null}])assert.throws(()=>check(change))
 assert.throws(()=>assertUnifiedRootReleaseAuthority(ready,{...auth,slice:ERP_EXPENSE_SLICE}))
 assert.throws(()=>assertUnifiedRootReleaseAuthority(ready,{...auth,appArtifactReuse:true}))
})

test('138 through 141 require the complete ledger and exact planned append count and retained cross-database denials',()=>{
 const pendingCount=4,entryCount=138
 const intent={sourceRevision:'a'.repeat(40),migrationManifestSha256:current.manifestSha256}
 const base={schemaVersion:'jenfu.dev012.migration-receipt.v1',ownerApplicationId:'orgmaster',sourceRevision:intent.sourceRevision,manifestSha256:current.manifestSha256,status:'PASS',boundaryStatus:'PASS',database:'jenfu_prod',ledger:'orgmaster_core.schema_migrations',baselineCount:10,minimumLedgerCount:10,ledgerCount:entryCount,applied:pendingCount,replayed:134,crossDatabaseDenials:[{database:'jenfu_dev',denied:true},{database:'jenfu_stg',denied:true}]}
 const check=(core,pendingMigrationCount=pendingCount)=>assertMigrationReceipt({...core,receiptSha256:sha256(canonicalize(core))},{application:{id:'orgmaster'}},intent,{allowForward:true,forwardPlan:{releaseMode:UNIFIED_ROOT_MODE,pendingMigrationCount}})
 for(const applied of Array.from({length:pendingCount+1},(_,index)=>index))assert.doesNotThrow(()=>check({...base,applied,replayed:entryCount-applied}))
 for(const change of [{ledgerCount:entryCount-1},{applied:pendingCount+1,replayed:133},{crossDatabaseDenials:[]},{database:'jenfu_dev'},{replayed:135}])assert.throws(()=>check({...base,...change}),/MIGRATION_RECEIPT_INVALID/)
 for(const count of [0,1,pendingCount-1,pendingCount+1])assert.throws(()=>check(base,count),/MIGRATION_RECEIPT_INVALID/)
})

import { RELEASE_NOTICE_ENTRY, assertReleaseNoticeAppend, releaseNoticeEntry } from './lib/dev025-release-notice-append.mjs'

test('notice accepts only the exact released 138 entries plus the transaction body of 142', () => {
  const bytes = readFileSync(RELEASE_NOTICE_ENTRY.path)
  const candidate = createMigrationBundle({ target: UNIFIED_ROOT_TARGET, sourceRevision: revision,
    entries: [...current.entries, releaseNoticeEntry(bytes)] }).bundle
  assert.equal(assertReleaseNoticeAppend(current, candidate, revision, bytes).pendingMigrationCount, 1)
  assert.throws(() => assertReleaseNoticeAppend(candidate, candidate, revision, bytes))
  assert.throws(() => assertReleaseNoticeAppend(current, candidate, 'b'.repeat(40), bytes), /NOTICE_APPEND_DRIFT/)
  assert.throws(() => assertReleaseNoticeAppend(current, candidate, revision, Buffer.concat([bytes, Buffer.from('-- drift')])), /NOTICE_SOURCE_DRIFT/)
  for (const index of [0, 133, 137, 138]) {
    const entries = structuredClone(candidate.entries)
    entries[index].name = 'other'
    const drift = createMigrationBundle({ target: UNIFIED_ROOT_TARGET, sourceRevision: revision, entries }).bundle
    assert.throws(() => assertReleaseNoticeAppend(current, drift, revision, bytes), /NOTICE_APPEND_DRIFT/)
  }
  const changed = structuredClone(current.entries)
  changed[0].name = 'unexpected'
  const prior = createMigrationBundle({ target: UNIFIED_ROOT_TARGET, sourceRevision: revision, entries: changed }).bundle
  assert.throws(() => assertReleaseNoticeAppend(prior, candidate, revision, bytes))
  for (const drift of [{ database: 'other' }, { ledger: 'other' }, { manifestSha256: '0'.repeat(64) },
    { entries: candidate.entries.slice(0, 138) }, { entries: [...candidate.entries, candidate.entries.at(-1)] }])
    assert.throws(() => assertReleaseNoticeAppend(current, { ...candidate, ...drift }, revision, bytes), /NOTICE_APPEND_DRIFT/)
  assert.deepEqual(UNIFIED_ROOT_TARGET.allowedExistingLedgerCounts, [134,138])
})

test('isolated atomic notice append rejects partial ledgers and rolls back failed recording, repeat applies zero', async () => {
  const target = NOTICE_TARGET
  const bytes = readFileSync(RELEASE_NOTICE_ENTRY.path)
  const bundle = createMigrationBundle({ target, sourceRevision: revision, entries: [...current.entries, releaseNoticeEntry(bytes)] }).bundle
  assertReleaseNoticeAppend(current, bundle, revision, bytes)
  const rows = current.entries.map(e => ({ ...e, checksum_sha256: e.appliedSha256 }))
  let rejectInsert = true
  const statements = []
  const database = { async query(sql, values) {
    statements.push(sql)
    if (sql.startsWith('SELECT current_database')) return { rows: [{ database: 'jenfu_prod', user: target.login,
      postgresMajor: 17, migratorMember: true, runtimeCanCreateCore: false }] }
    if (sql.startsWith('SELECT version,')) return { rows: rows.slice() }
    if (sql.startsWith('INSERT INTO')) {
      if (rejectInsert) throw Error('ledger unavailable')
      const [version, name, checksum_sha256] = values
      rows.push({version, name, checksum_sha256})
    }
    return { rows: [] }
  } }
  const run = () => executeProductionMigration({ database, target, bundle, sourceRevision: revision, denyDatabaseConnect: async () => true })
  const last = rows.pop()
  await assert.rejects(run(), /MIGRATION_EXISTING_LEDGER_COUNT_INVALID/)
  rows.push({ ...last, checksum_sha256: '0'.repeat(64) })
  await assert.rejects(run(), /MIGRATION_LEDGER_PREFIX_MISMATCH/)
  assert.ok(!statements.includes('BEGIN'))
  rows[137] = last
  await assert.rejects(run(), /ledger unavailable/)
  assert.ok(statements.includes('ROLLBACK'))
  rejectInsert = false
  assert.equal((await run()).applied, 1)
  assert.equal((await run()).applied, 0)
  assert.equal(rows.length, 139)
  assert.equal(statements.filter(sql => sql === 'COMMIT').length, 1)
})

test('notice owner rejects malformed generation readback, inherited input and unsafe increments', async () => {
  const { changeNotice, noticeGeneration } = await import('./lib/release-notice-owner.mjs')
  const cancel = { action: 'cancel', eventId: '9aec7363-62c8-4b04-bca8-bcf31a2436e0', generation: 0 }
  const digest = 'a'.repeat(64)
  const client = { query: async () => { throw Error('unexpected query') } }
  for (const change of [null, Object.create(cancel), { ...cancel, generation: Number.MAX_SAFE_INTEGER }, { ...cancel, scope: 'all' }])
    await assert.rejects(changeNotice(client, digest, change), /NOTICE_INPUT_INVALID/)
  for (const generation of [null, '01', '-1', '9007199254740992']) {
    const bad = { query: async () => ({ rowCount: 1, rows: [{ generation }] }) }
    await assert.rejects(noticeGeneration(bad), /NOTICE_GENERATION_INVALID/)
    await assert.rejects(changeNotice(bad, digest, cancel), /NOTICE_GENERATION_INVALID/)
  }
})

import { AI_ACCESS_TARGET, EFFECTIVE_TARGET, NOTICE_TARGET } from './dev040-production-migration-runner.mjs'
import { parseNoticeCommand, readIncidentReceipts } from './lib/dev025-release-notice-job.mjs'
test('incident readback is read-only, matches both receipts and never projects principals', async () => {
  const { fmsPublicationCommand } = await import('./lib/orgmaster-fms-publication.mts')
  const args = ['--operation-mode','DEV025_FMS_READBACK','ORGMASTER-REL-20261223000000000-ABCDEF1','d'.repeat(64)]
  assert.equal(parseNoticeCommand([...args,'read']).action,'fms-receipts')
  for (const tail of [['cancel'],['read','sql'],['schedule']]) assert.throws(()=>parseNoticeCommand([...args,...tail]))
  const uuid = n => '00000000-0000-0000-0000-00000000000'+n
  const row = { operation_id:uuid(1), baseline_version:'1', publication_version:'2',
    fms_principal_ids:['synthetic-employee'],fms_prepare_event_id:uuid(2), fms_terminal_event_id:uuid(3), decision:'cancelled' }
  const queries=[]
  const db={async query(sql){queries.push(sql);return {rows:[row]}}}
  const receipt=(phase,id,prior)=> {
    const {operationId,eventId,digest}=fmsPublicationCommand(row,phase,prior)
    return {contractVersion:'jf-fms.session-revocation-receipt.v1',operationId,eventId,digest,phase,receiptId:id,appliedAt:'2026-12-22T13:31:00.000Z'}
  }
  const read=async()=> (await readIncidentReceipts(db)).operations[0]
  assert.equal((await read()).status,'PREPARE_UNCONFIRMED')
  row.fms_prepare_receipt=receipt('prepare',uuid(4),null)
  assert.equal((await read()).status,'TERMINAL_UNCONFIRMED')
  row.fms_terminal_receipt=receipt('cancelled',uuid(5),uuid(4))
  const result=await read()
  assert.equal(result.status,'MATCHED')
  assert.ok(!JSON.stringify(result).includes('synthetic-employee'))
  row.fms_terminal_receipt=receipt('cancelled',uuid(5),uuid(6))
  await assert.rejects(read,/FMS_REVOCATION_RECEIPT_INVALID/)
  assert.equal(queries[0],'BEGIN READ ONLY')
  assert.equal(queries.at(-1),'ROLLBACK')
  assert.ok(queries.every(q=>/^(BEGIN READ ONLY|SET LOCAL|SELECT |ROLLBACK)/u.test(q)))
})
import { AI_ACCESS_BASE_MODE, AI_ACCESS_BASE_ENTRIES, AI_ACCESS_ENTRIES, AI_ACCESS_MODE, AI_ACCESS_REMEDIATION, AI_ACCESS_SLICE, EFFECTIVE_MODE, EFFECTIVE_ENTRY, EFFECTIVE_SLICE, EFFECTIVE_REMEDIATION, NOTICE_MODE, NOTICE_SLICE, NOTICE_REMEDIATION, noticeAuthority } from './lib/dev025-release-notice-contract.mjs'
for (const [flag,mode,slice,remediation,target,count] of [
  ['--dev025-notice-append', NOTICE_MODE, NOTICE_SLICE, NOTICE_REMEDIATION, NOTICE_TARGET, 139],
  ['--dev075-ai-access-append', AI_ACCESS_MODE, AI_ACCESS_SLICE, AI_ACCESS_REMEDIATION, AI_ACCESS_TARGET, AI_ACCESS_ENTRIES.at(-1).order],
  ['--dev025-effective-append', EFFECTIVE_MODE, EFFECTIVE_SLICE, EFFECTIVE_REMEDIATION, EFFECTIVE_TARGET, 140],
]) test(flag + ' must bind its exact tool, full release, new generation, and receipt including denials', () => {
  const source = new Map(files).set(RELEASE_NOTICE_ENTRY.path,readFileSync(RELEASE_NOTICE_ENTRY.path))
  const effective = mode === EFFECTIVE_MODE
  const access = mode === AI_ACCESS_MODE
  const pending = 1
  if (access) for (const row of [EFFECTIVE_ENTRY,...AI_ACCESS_ENTRIES]) source.set(row.path,readFileSync(row.path))
  const previous = access ? buildDev040OwnerMigrationBundle(profile,pkg,source,revision,{releaseMode:AI_ACCESS_BASE_MODE,executionMode:'full_release'}).bundle : effective ? buildDev040OwnerMigrationBundle(profile,pkg,source,revision,{releaseMode:NOTICE_MODE,executionMode:'full_release'}).bundle : current
  if (effective) source.set(EFFECTIVE_ENTRY.path,readFileSync(EFFECTIVE_ENTRY.path))
  const ref = { uri: 'gs://jenfu-platform-prod-orgmaster-release/receipts/tool-rotations/' + revision + '/app-infra.json', sha256: 'd'.repeat(64) }
  const args = [flag, '--tool-image-rotation-ref=' + ref.uri + '#sha256=' + ref.sha256]
  assert.equal(selectDeployMigrationMode(parseDeployProductionArgs(args), profile, previous), mode)
  assert.throws(() => parseDeployProductionArgs([flag]))
  for (const extra of ['--dev075-ai-access-append','--dev025-notice-append', '--dev025-effective-append', '--migration-only', '--dev070-unified-root-append', '--dev057-erp-expense-append'])
    assert.throws(() => parseDeployProductionArgs([...args, extra]))
  const context = {releaseMode:mode,executionMode:'full_release'}
  const next = buildDev040OwnerMigrationBundle(profile,pkg,source,revision,context).bundle
  assert.deepEqual(target.allowedExistingLedgerCounts, [count-pending,count])
  assert.equal(assertReleaseNoticeAppend(previous,next,revision,undefined,access ? mode : effective).pendingMigrationCount, pending)
  assert.equal(selectDeployMigrationMode({},profile,next), mode)
  assert.throws(() => buildDev040OwnerMigrationBundle(profile,pkg,source,revision,{...context,executionMode:'migration_only'}))
  if (access) {
    assert.equal(target.atomicAppend,true)
    assert.equal(selectDeployMigrationMode({},profile,previous),AI_ACCESS_BASE_MODE)
    assert.deepEqual(remediation.migrationEntries,[AI_ACCESS_ENTRIES.at(-1)])
    assert.equal(previous.entries.at(-1).version,AI_ACCESS_BASE_ENTRIES.at(-1).version)
    for (const count of [140,141,142,AI_ACCESS_ENTRIES.at(-1).order]) {
      const other={entries:next.entries.slice(0,count)}
      assert.throws(()=>selectDeployMigrationMode(parseDeployProductionArgs(args),profile,other),/AI_ACCESS_BASELINE_INVALID/)
      assert.throws(()=>assertReleaseNoticeAppend(other,next,revision,undefined,mode))
    }
    const historicalFiles=new Map(source)
    historicalFiles.delete(AI_ACCESS_ENTRIES.at(-1).path)
    assert.equal(buildDev040MigrationBundleForIntent(profile,pkg,historicalFiles,
      {sourceRevision:revision,migrationManifestSha256:previous.manifestSha256}).bundle.manifestSha256,previous.manifestSha256)
    assert.throws(()=>buildDev040OwnerMigrationBundle(profile,pkg,historicalFiles,revision,context))
    for (const change of [rows=>rows.pop(),rows=>rows.splice(-2,2,...rows.slice(-2).reverse()),rows=>rows.at(-2).sqlBase64='AA==',rows=>rows.at(-1).sqlBase64='AA==']) {
      const corrupt = structuredClone(next)
      change(corrupt.entries)
      assert.throws(()=>assertReleaseNoticeAppend(previous,corrupt,revision,undefined,mode))
    }
  }
  if (effective) {
    assert.throws(() => assertReleaseNoticeAppend(current,next,revision,undefined,true))
    assert.throws(() => assertReleaseNoticeAppend(previous,next,revision))
    const corrupted = structuredClone(next)
    corrupted.entries.at(-1).sqlBase64 = 'AA=='
    assert.throws(() => assertReleaseNoticeAppend(previous,corrupted,revision,undefined,true))
  }
  for (const bundle of [previous,next]) {
    assert.equal(buildDev040MigrationBundleForIntent(profile,pkg,source,{sourceRevision:revision,migrationManifestSha256:bundle.manifestSha256}).bundle.manifestSha256,bundle.manifestSha256)
    assert.equal(buildDev040OwnerMigrationBundle(profile,pkg,source,revision,{expectedManifestSha256:bundle.manifestSha256,executionMode:'full_release'}).bundle.manifestSha256,bundle.manifestSha256)
  }
  const binding = {ownerApplicationId:'orgmaster',sourceRevision:revision,releaseId:'ORGMASTER-REL-TEST',baselineIntentRef:{uri:'old'}}
  const common = {...binding,devId:access?'DEV-075':'DEV-025',slice:slice,remediation:remediation,toolRotationRef:ref}
  const intent = {...binding,infraReceiptRef:ref,migrationManifestSha256:next.manifestSha256}
  const ready = {...common,schemaVersion:'orgmaster.routine-release-readiness.v1'}
  const auth = {...common,schemaVersion:'orgmaster.routine-release-authorization.v1',authorizationBasis:'OPERATOR_INVOKED_DEPLOY_PRODUCTION'}
  assert.equal(noticeAuthority(ready,auth,intent).releaseMode,mode)
  for (const change of [{toolRotationRef:null},{toolRotationRef:{...ref,uri:ref.uri.replace(revision,'e'.repeat(40))}},{releaseId:'other'},{remediation:{}},{appArtifactReuse:{}}])
    assert.throws(() => noticeAuthority(ready,{...auth,...change},intent))
  const base={schemaVersion:'jenfu.dev012.migration-receipt.v1',ownerApplicationId:'orgmaster',sourceRevision:revision,manifestSha256:next.manifestSha256,status:'PASS',boundaryStatus:'PASS',database:'jenfu_prod',ledger:'orgmaster_core.schema_migrations',baselineCount:10,minimumLedgerCount:10,ledgerCount:count,applied:pending,replayed:count-pending,crossDatabaseDenials:[{database:'jenfu_dev',denied:true},{database:'jenfu_stg',denied:true}]}
  const verify=(core,pendingMigrationCount=pending)=>assertMigrationReceipt({...core,receiptSha256:sha256(canonicalize(core))},{application:{id:'orgmaster'}},intent,{allowForward:true,forwardPlan:{releaseMode:mode,pendingMigrationCount}})
  verify(base)
  verify({...base,applied:0,replayed:count})
  for (const change of [{applied:3-pending,replayed:count-3+pending},{ledgerCount:count-1},{crossDatabaseDenials:[]},{database:'jenfu_dev'}]) assert.throws(()=>verify({...base,...change}))
  assert.throws(()=>verify(base,3-pending))
})
