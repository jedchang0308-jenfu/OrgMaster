import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {verify,holdCode} from './erp149-decision.mjs'
const code=readFileSync(new URL('./erp149-decision.mjs',import.meta.url),'utf8')
const [a,b]=JSON.parse(code.match(/const owners = (.*)/)[1].replaceAll("'",'"'))
const original=[a,b].map((owner_hash,i)=>({owner_hash,principal_id:'p'+i,employee_id:'e'+i,principal_subject:'s'+i,
 proof:['g'+i,'8c64585572da7c57a55d52afd94714a1a43f2549a5c8bf18fa35f6128e64c723'],binding:String(i).repeat(64)}))
const expected=original.map(x=>x.binding).join('')
function fixture(rows,states,valid=true){
 return {async query(q){
   if (q.startsWith('WITH')) return {rows}
   if(q.includes('apply_erp_admin_decision_v1')) return {rows:[{status:states.shift()}]}
   return {rowCount:valid?1:0}
 }}
}
test('only both existing, independent, exact appointments may be recorded',async()=>{
 for(const status of ['APPLIED','RECORDED','NOT_FOUND']){
  assert.equal((await verify(fixture(original,[status,status]),status==='APPLIED',expected)).status,status)
 }
 for(const rows of [[original[0]],original.toReversed(),[original[0],{...original[1],employee_id:'e0'}],
  [original[0],{...original[1],proof:null}]])
   await assert.rejects(verify(fixture(rows,['APPLIED','APPLIED']),true,expected))
 await assert.rejects(verify(fixture(original,['APPLIED','APPLIED']),true,expected+'1'))
 await assert.rejects(verify(fixture(original,['APPLIED','RECORDED']),true,expected))
 await assert.rejects(verify(fixture(original,['RECORDED','RECORDED'],false),false))
})

test('diagnostic is read only, closed and returns only allowlisted steps',async()=>{
 for(const [i,key] of ['DIRECTORY','LINK','ACCOUNT','APPOINTMENT','VISIBILITY'].entries()){
  const db={async query(q){
   assert.doesNotMatch(q,/INSERT|UPDATE|DELETE|apply_erp_admin_decision/)
   if(q.startsWith('WITH managed')) return {rows:[]}
   return {rows:[{pair:i>0,linked:i>1,active:i>2,appointed:i>3}]}
  }}
  await assert.rejects(verify(db,false))
  assert.equal(holdCode({message:'private',code:'private'}),'ERP_CONTROL_HOLD_'+key+'_REJECTED')
  assert.equal(holdCode({code:'42501'}),'ERP_CONTROL_HOLD_'+key+'_42501')
  await assert.rejects(verify(db,true,expected))
  assert.equal(holdCode(),'ERP_CONTROL_HOLD_CARDINALITY_REJECTED')
 }
})

test('both managed and directory identities require the signed Firebase and Google pair in order',async()=>{
 const rows=structuredClone(original)
 let seen=false
 const db=fixture(rows,['NOT_FOUND','NOT_FOUND'])
 const query=db.query
 db.query=async(q,args)=>{
  if(q.startsWith('WITH managed')){
   seen=true
   assert.deepEqual(args[0],[a,b])
   assert.equal(new Set(args[1]).size,2)
   assert(args[1].every(x=>/^[a-f0-9]{64}$/.test(x)))
   assert(q.includes("v.principal_issuer='https://securetoken.google.com/jenfu-platform-prod'"))
   assert(q.includes('($2::text[])[array_position($1::text[],m.owner_hash)]'))
  }
  return query(q)
 }
 await verify(db,false)
 assert(seen)
})
