import assert from 'node:assert/strict'
import test from 'node:test'
import {SIX_SYSTEM_CAPACITY,evaluateSixSystemShape} from './lib/dev038-six-system-capacity-admission.mjs'
const bindings=Object.entries(SIX_SYSTEM_CAPACITY).map(([applicationId,row])=>({applicationId,serviceName:row.service,poolMax:row.pool,imageDigest:`${applicationId}@immutable`}))
const serving=()=>bindings.map(row=>({applicationId:row.applicationId,kind:'SERVING',maxInstances:1,poolMax:row.poolMax,imageDigest:row.imageDigest}))
test('six fixed source pools qualify 33 serving plus 5 operation slots plus 30 reserved below the unchanged exclusive70 gate',()=>{
 const result=evaluateSixSystemShape({bindings,resources:serving()});assert.equal(result.servingAndReplacementDemand,33);assert.equal(result.demand,38);assert.equal(result.total,68);assert.equal(result.releaseGateExclusive,70)
})
test('OrgMaster pool6 candidate replaces DB-free holding and cannot overlap old pool6',()=>{
 const original=serving(),rows=original.filter(row=>row.applicationId!=='orgmaster'),candidate={applicationId:'orgmaster',kind:'CANDIDATE',maxInstances:1,poolMax:6,imageDigest:'new@immutable'},holding={applicationId:'orgmaster',kind:'HOLDING',maxInstances:1,poolMax:0,dbFreeVerified:true,imageDigest:'holding@immutable'}
 assert.equal(evaluateSixSystemShape({bindings,resources:[...rows,holding,candidate]}).total,68)
 assert.throws(()=>evaluateSixSystemShape({bindings,resources:[...original,holding,candidate]}),/OLD_CANDIDATE_OVERLAP/)
})
test('unbound image, max2, forged holding and unknown resources cannot qualify',()=>{
 for(const mutate of [rows=>{rows[0].imageDigest='other'},rows=>{rows.find(row=>row.applicationId==='grease-trap').maxInstances=2},rows=>{rows[0]={...rows[0],kind:'HOLDING',poolMax:0}},rows=>{rows.push({applicationId:'unknown',kind:'SERVING',poolMax:1,maxInstances:1})}]){const rows=serving();mutate(rows);assert.throws(()=>evaluateSixSystemShape({bindings,resources:rows}),/DRIFT|SHAPE_INVALID|PROOF_INVALID|UNKNOWN_RESOURCE/)}
})
test('a concurrent job is rejected before a new owner release consumes the operation slots',()=>{assert.throws(()=>evaluateSixSystemShape({bindings,resources:serving(),activeExecutions:[{name:'running'}]}),/CONCURRENT_JOB_EXECUTION/)})
