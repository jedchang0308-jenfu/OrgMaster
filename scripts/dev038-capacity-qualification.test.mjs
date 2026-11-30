import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { sha256 } from './lib/dev012-production-capacity-runner.mjs'
import { PINNED_NATIVE_POOL_ARTIFACTS, verifyPinnedArtifactPoolBinding, buildOwnerCapacityAdmission, classifyPoolEntryChanges } from './lib/dev038-capacity-qualification.mjs'
test('only exact previously verified native artifact tuples can create branded pool bindings',async()=>{
 for(const [id,pinned]of Object.entries(PINNED_NATIVE_POOL_ARTIFACTS)){
  const evidenceBytes=Buffer.from(fs.readFileSync(`scripts/lib/test-fixtures/dev038-${id==='grease-trap'?'grease':id}-pool-evidence.base64`,'utf8').trim(),'base64')
  const calls=[]
  const transport={request:async url=>{calls.push(url);return url.startsWith('https://cloudbuild.googleapis.com/')?{status:'SUCCESS',sourceProvenance:{resolvedStorageSource:{bucket:pinned.bucket,object:pinned.object,generation:pinned.generation}},results:{images:[{name:pinned.imageDigest.split('@')[0]+':historical',digest:pinned.imageDigest.split('@')[1]}]}}:{generation:pinned.generation,crc32c:'native-crc'}}}
  const row=await verifyPinnedArtifactPoolBinding({applicationId:id,transport,evidenceBytes})
  assert.equal(row.imageDigest,pinned.imageDigest);assert.equal(calls.length,2)
  await assert.rejects(verifyPinnedArtifactPoolBinding({applicationId:id,transport,evidenceBytes:Buffer.concat([evidenceBytes,Buffer.from(' ')])}),/PROOF_INVALID/)
  const drift={request:async url=>url.startsWith('https://cloudbuild.googleapis.com/')?{status:'SUCCESS',sourceProvenance:{resolvedStorageSource:{bucket:pinned.bucket,object:pinned.object,generation:'other'}},results:{images:[{name:pinned.imageDigest.split('@')[0],digest:pinned.imageDigest.split('@')[1]}]}}:{}}
  await assert.rejects(verifyPinnedArtifactPoolBinding({applicationId:id,transport:drift,evidenceBytes}),/PROVENANCE_DRIFT/)
 }
 assert.throws(()=>buildOwnerCapacityAdmission({qualification:{status:'PASS'},bindings:[]}),/VERIFIED_INPUTS_REQUIRED/)
})
test('factory equality alone cannot admit a newly added SQL constructor, alias or direct network path',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'dev038-pool-classification-'))
 const git=args=>execFileSync('git',args,{cwd:root,encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','pipe']}).trim()
 try{
  git(['init','--quiet']);git(['config','user.name','DEV038 disposable fixture']);git(['config','user.email','dev038-fixture@example.invalid']);git(['config','core.autocrlf','false'])
  fs.mkdirSync(path.join(root,'src'));const factory="import {Pool} from 'pg'; export const pool = new Pool({max:4});\n"
  fs.writeFileSync(path.join(root,'src/db.ts'),factory);fs.writeFileSync(path.join(root,'src/service.ts'),'export const value = 1;\n')
  git(['add','.']);git(['commit','--quiet','-m','baseline']);const baselineRevision=git(['rev-parse','HEAD'])
  const factoryFiles={'src/db.ts':sha256(Buffer.from(factory))}
  fs.writeFileSync(path.join(root,'src/service.ts'),'export const url = new URL("https://example.invalid");\n')
  git(['add','.']);git(['commit','--quiet','-m','no database change']);const neutral=git(['rev-parse','HEAD'])
  assert.deepEqual(classifyPoolEntryChanges({root,baselineRevision,sourceRevision:neutral,factoryFiles}).newDirectConnectionPaths,[])
  for(const source of ["import {Pool as Alias} from 'pg'; const stamp=new Date(); const extra=new Alias({max:4});\n","import net from 'node:net'; net.connect(5432);\n"]){
   fs.writeFileSync(path.join(root,'src/service.ts'),source);git(['add','.']);git(['commit','--quiet','-m','additional connection'])
   assert.throws(()=>classifyPoolEntryChanges({root,baselineRevision,sourceRevision:git(['rev-parse','HEAD']),factoryFiles}),/CONNECTION_PATH_REVIEW_REQUIRED/)
  }
 }finally{
  const resolved=path.resolve(root),parent=path.resolve(os.tmpdir())+path.sep
  assert.ok(resolved.startsWith(parent)&&path.basename(resolved).startsWith('dev038-pool-classification-'))
  fs.rmSync(resolved,{recursive:true,force:true})
 }
})
