import assert from 'node:assert/strict'
import test from 'node:test'
import { checkHostAuth } from './local-host-health.mjs'
import { sameOwner } from './local-host-control.mjs'
import { createHostControl } from './local-host-control.mjs'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const response = body => async () => ({ status: 200, json: async () => body })
test('solo refuses a healthy legacy sandbox or integrated server', async () => {
  for (const authMode of ['local_principal_sandbox', 'jenfu_firebase_bff']) {
    assert.equal((await checkHostAuth('http://localhost:1011', 'standalone', response({ authMode }))).ok, false)
  }
  assert.equal((await checkHostAuth('http://localhost:1011', 'standalone', response({ authMode: 'local_development' }))).ok, true)
})
test('joint requires native integrated marker and never accepts solo', async () => {
  assert.equal((await checkHostAuth('http://localhost:1010', 'integrated', response({ authMode: 'local_development' }))).ok, false)
  assert.equal((await checkHostAuth('http://localhost:1010', 'integrated', response({ authMode: 'jenfu_firebase_bff' }))).ok, false)
  assert.equal((await checkHostAuth('http://localhost:1010', 'integrated', response({ authMode: 'jenfu_firebase_bff', localHostIntegrated: true }))).ok, true)
})
test('stop identity rejects a reused PID or changed executable', () => {
  const owner = { pid: 42, startToken: '1234', executable: 'node.exe' }
  assert.equal(sameOwner(owner, { ...owner }), true)
  assert.equal(sameOwner(owner, { ...owner, startToken: '1235' }), false)
  assert.equal(sameOwner(owner, { ...owner, executable: 'other.exe' }), false)
  assert.equal(sameOwner(owner, undefined), false)
})

test('native stop requests only its recorded live owner and cleanup releases metadata', async () => {
 const root=await mkdtemp(path.join(tmpdir(),'org-native-control-'))
 const controller=new AbortController()
 const owner={pid:process.pid,startToken:'test-start',executable:'test-node'}
 let alive=true
 const common={root,mode:'standalone',origin:'http://localhost:1011',signal:controller.signal,abort:()=>controller.abort(),snapshot:()=>alive?[owner]:[]}
 try {
  const close=await createHostControl(common)
  assert.ok(close)
  await assert.rejects(createHostControl(common),/ALREADY_RUNNING/)
  const stopping=createHostControl({...common,command:'stop'})
  await new Promise(resolve=>controller.signal.addEventListener('abort',resolve,{once:true}))
  alive=false
  await close()
  await stopping
  await assert.rejects(readFile(path.join(root,'.codex-tmp/local-host/standalone.json')), {code:'ENOENT'})
 } finally {await rm(root,{recursive:true,force:true})}
})
test('PID reuse never sends a stop request to the replacement process',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'org-native-pid-reuse-'))
 const controller=new AbortController(),owner={pid:process.pid,startToken:'old',executable:'test-node'}
 let current=owner
 const common={root,mode:'standalone',origin:'http://localhost:1011',signal:controller.signal,abort:()=>controller.abort(),snapshot:()=>[current]}
 try {
  const close=await createHostControl(common)
  const record=JSON.parse(await readFile(path.join(root,'.codex-tmp/local-host/standalone.json'),'utf8'))
  current={...owner,startToken:'new'}
  await createHostControl({...common,command:'stop'})
  await assert.rejects(readFile(path.join(root,'.codex-tmp/local-host',record.runId+'.stop')),{code:'ENOENT'})
  assert.equal(controller.signal.aborted,false)
  await close()
 }finally{await rm(root,{recursive:true,force:true})}
})

test('simultaneous starts cannot replace each other’s owner record',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'org-native-double-start-'))
 const controller=new AbortController(),owner={pid:process.pid,startToken:'old',executable:'test-node'}
 const common={root,mode:'standalone',origin:'http://localhost:1011',signal:controller.signal,abort:()=>controller.abort(),snapshot:()=>[owner]}
 let close
 try {
  const results=await Promise.allSettled([createHostControl(common),createHostControl(common)])
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1)
  assert.equal(results.filter(x=>x.status==='rejected').length,1)
  close=results.find(x=>x.status==='fulfilled').value
  const record=JSON.parse(await readFile(path.join(root,'.codex-tmp/local-host/standalone.json'),'utf8'))
  assert.deepEqual(record.owner,owner)
 }finally{if(close)await close();await rm(root,{recursive:true,force:true})}
})
