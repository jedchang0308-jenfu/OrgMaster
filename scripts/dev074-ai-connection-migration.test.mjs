import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {buildOrgmasterPackage} from './dev010-n1c-orgmaster-package.mjs'
import {buildDev040OwnerMigrationBundle,unwrapMigrationTransaction,sourceSha256,assertDev040V3Profile} from './lib/dev040-orgmaster-independent-release.mjs'
import {parseDeployProductionArgs,selectDeployMigrationMode} from './dev040-deploy-production.mjs'
import {AI_CONNECTION_MODE,AI_CONNECTION_ENTRIES,AI_PRODUCTION_ENV,assertAiConnectionEntries,assertAiConnectionAppend,assertAiRuntimeAppend} from './lib/dev074-ai-connection-migration.mjs'
import {parseOrgmasterRunnerArgs,AI_CONNECTION_TARGET} from './dev040-production-migration-runner.mjs'
const json=p=>JSON.parse(readFileSync(new URL('../'+p,import.meta.url),'utf8'))
const profile=json('config/release/dev040-orgmaster-independent-production-v3.json'),n1c=json('config/dev-010/n1c-orgmaster.json')
const files=new Map(profile.migrations.entries.map(e=>[e.path,readFileSync(new URL('../'+e.path,import.meta.url))]))
const current=buildDev040OwnerMigrationBundle(profile,buildOrgmasterPackage(n1c),files,'a'.repeat(40),{releaseMode:AI_CONNECTION_MODE}).bundle
const previous={...current,entries:current.entries.slice(0,116)}
test('only the exact native AI suffix can append to the 121 generation',()=>{
 assertDev040V3Profile(profile,n1c)
 assert.equal(assertAiConnectionEntries(current.entries),current.entries)
 assert.equal(assertAiConnectionAppend(previous,current).pendingMigrationCount,2)
 for(const entry of AI_CONNECTION_ENTRIES){assert.equal(sourceSha256(files.get(entry.path)),entry.sourceSha256);assert.equal(sourceSha256(unwrapMigrationTransaction(files.get(entry.path))),entry.appliedSha256)}
 for(const count of [0,107,109,115,117,118])assert.throws(()=>assertAiConnectionAppend({...previous,entries:current.entries.slice(0,count)},current))
 for(const i of [0,115,116,117]){const changed=structuredClone(current);changed.entries[i].appliedSha256='0'.repeat(64);assert.throws(()=>assertAiConnectionAppend(previous,changed))}
})
test('closed CLI selects AI only with explicit append or already adopted exact manifest',()=>{
 const options=parseDeployProductionArgs(['--dev074-ai-connection-append'])
 assert.equal(selectDeployMigrationMode(options,profile,previous),AI_CONNECTION_MODE)
 assert.equal(selectDeployMigrationMode(parseDeployProductionArgs([]),profile,previous),null)
 assert.equal(selectDeployMigrationMode(parseDeployProductionArgs([]),profile,current),AI_CONNECTION_MODE)
 assert.throws(()=>parseDeployProductionArgs(['--dev074-ai-connection-append','--dev057-governance-read-append']))
 assert.equal(AI_CONNECTION_TARGET.entryCount,118)
 assert.deepEqual(AI_CONNECTION_TARGET.allowedExistingLedgerCounts,[116,117,118])
})
test('runtime transition changes exactly six public AI values and preserves all prior settings and secrets',()=>{
 const before={plainEnvironment:{EXISTING:'same'},secretVersions:{pepper:'7'},template:{same:true}},after={...before,plainEnvironment:{...before.plainEnvironment,...AI_PRODUCTION_ENV}}
 assertAiRuntimeAppend(before,after)
 for(const delta of [{secretVersions:{pepper:'8'}},{plainEnvironment:{...after.plainEnvironment,EXISTING:'changed'}},{plainEnvironment:{...after.plainEnvironment,ORGMASTER_AI_PLATFORM_SERVICE_SUBJECT:'wrong'}}])assert.throws(()=>assertAiRuntimeAppend(before,{...after,...delta}))
 assert.throws(()=>assertAiRuntimeAppend(after,after))
})
