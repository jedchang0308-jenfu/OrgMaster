import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {compareAdmin,projectAdmin} from './dev057-erp149-contract.mjs'

const bytes=readFileSync(new URL('./dev057-erp149-definition.json',import.meta.url))
const now=1700000000000
const grant={source:'application_system_admin',applicationId:'erp-hcm',role:'ERP_ADMINISTRATOR',
  stableRoleId:'role-erp-administrator',version:'erp-hcm.admin.0.149.r3.1',
  sha256:createHash('sha256').update(bytes).digest('hex'),principalId:'p',employeeId:'e'}
const identity={principal_issuer:'urn:test',principal_subject:'subject'}
const row={...identity,contract_version:'proposal',application_id:'erp-hcm',principal_id:'p',
 employee_id:'e',role_codes:['ERP_ADMINISTRATOR','ERP_RD'],assignment_version:'7',
 next_boundary:new Date(now+5).toISOString(),erp_admin_grant:{...grant,employeeRoleCodes:['ERP_RD','ERP_SALES']}}
const snapshot={kind:'login',complete:true,blocked:false,contract:'proposal',epoch:2,sessionEpoch:2,
 grant:{...grant,active:true,explicit:true,reapproved:true,start:now-1,end:now+10},
 accounts:[{...identity,principalId:'p',employeeId:'e',codes:['ERP_RD']},
 {principalId:'alias',employeeId:'e',codes:['ERP_SALES']}],ordinaryCodes:['ERP_RD','ERP_SALES'],
 assignmentVersion:'7',otherBoundaries:[now+5]}
test('mixed and sole admin compare only, never grant release',()=>{
 assert.deepEqual(compareAdmin(bytes,row,snapshot,now),{comparison:'MATCH',capabilities:25,releaseAuthority:false})
 const r=structuredClone(row),s=structuredClone(snapshot)
 s.accounts.forEach(a=>a.codes=[]);r.role_codes.pop();r.erp_admin_grant.employeeRoleCodes=[]
 assert.equal(compareAdmin(bytes,r,s,now).comparison,'MATCH')
})
for(const [name,change] of Object.entries({
 legacy:r=>delete r.erp_admin_grant,wrongApp:r=>r.erp_admin_grant.applicationId='other',
 platform:r=>r.erp_admin_grant.source='platform_super_admin',digest:r=>r.erp_admin_grant.sha256='',
 alias:r=>r.erp_admin_grant.principalId='alias',employee:r=>r.employee_id='x',
 incomplete:r=>r.erp_admin_grant.employeeRoleCodes.pop(),leak:r=>r.role_codes.push('ERP_SALES'),
 reapproval:(_,s)=>s.grant.reapproved=false,blocked:(_,s)=>s.blocked=true,
 epoch:(_,s)=>s.epoch++,version:(_,s)=>s.assignmentVersion='8',issuer:r=>r.principal_issuer='bad',
 end:r=>r.next_boundary=null,unknown:(_,s)=>s.complete=false,expired:(_,s)=>s.grant.end=now
}))test('reject '+name,()=>{const r=structuredClone(row),s=structuredClone(snapshot)
 change(r,s);assert.throws(()=>compareAdmin(bytes,r,s,now))})
test('supervisor requires separate eligibility and freshness',()=>{
 const s={...snapshot,kind:'supervisor',canReview:true,uniqueSupervisor:true,applicantEmployee:'other'}
 assert.equal(compareAdmin(bytes,row,s,now).comparison,'MATCH')
 for(const delta of [{canReview:false},{uniqueSupervisor:false},{applicantEmployee:'e'}])
   assert.throws(()=>compareAdmin(bytes,row,{...s,...delta},now))
 assert.throws(()=>compareAdmin(bytes,{...row,assignment_version:undefined},s,now))
 assert.throws(()=>compareAdmin(bytes,row,s,now+5))
})

test('producer keeps alias roles out of the signed-in principal',()=>{
 const out=projectAdmin(bytes,snapshot,now)
 assert.deepEqual(out,row)
 assert.throws(()=>projectAdmin(bytes,{...snapshot,complete:false},now))
 assert.throws(()=>projectAdmin(bytes,{...snapshot,grant:{...snapshot.grant,reapproved:false}},now))
 assert.throws(()=>projectAdmin(bytes,{...snapshot,sessionEpoch:1},now))
})
test('supervisor output is a fresh subset without login subject',()=>{
 const s={...snapshot,kind:'supervisor',canReview:true,uniqueSupervisor:true,applicantEmployee:'other'}
 const out=projectAdmin(bytes,s,now)
 assert.equal(out.assignment_version,'7')
 assert.equal(out.next_boundary,row.next_boundary)
 assert.ok(!('principal_subject' in out))
 assert.throws(()=>projectAdmin(bytes,{...s,applicantEmployee:'e'},now))
})