import test from 'node:test'
import assert from 'node:assert/strict'
import {journeyPlan,summarizeJourneys} from './lib/dev057-journey-plan.mts'

function observations(plan) {
  return plan.flat().map(v=>({...v,status:'PASS',responses503:0,
    metrics:new Proxy({},{get:()=>v.warmup?90_000:200}),sql:new Proxy({},{get:()=>1})}))
}

test('each entry and population has six warmups and 24 measurements across balanced blocks',()=>{
  const plan=journeyPlan(false)
  const report=summarizeJourneys(plan,observations(plan),false)
  assert.equal(report.planned,180)
  assert.equal(report.verdict,'PASS')
  assert.equal(report.rows.length,6)
  for(const row of report.rows){
    assert.equal(row.warmups,6)
    assert.equal(row.measuredSuccesses,24)
    assert.deepEqual(row.browserMs.allSearch,{n:24,p50:200,p95:200})
    for(const position of [0,1,2]){
      assert.equal(plan.filter(([v],i)=>i%3===position&&v.group===row.group).length,2)
    }
  }
})

test('growth, absolute and cross-app limits remain independent; failures and omissions remain visible',()=>{
  const plan=journeyPlan(false),samples=observations(plan)
  for(const s of samples) s.metrics={...Object.fromEntries(['handoff','authorize','callback','meReady','governanceSession',
    'usersHttp','domReady','aiPdmFilter','tokenHeaders'].map(k=>[k,200])),
    allSearch:s.group==='history'?1800:1600,throughFilter:s.group==='users'?2500:2000}
  const result=summarizeJourneys(plan,samples,false)
  assert.equal(result.verdict,'OVER_LIMIT')
  assert.ok(result.gates.some(g=>!g.pass&&g.name==='crossApp.p50Ms'))
  assert.ok(result.gates.some(g=>!g.pass&&g.name==='allSearch.growthPercent'&&g.group==='history'))
  assert.ok(result.gates.some(g=>!g.pass&&g.name==='throughFilter.growthPercent'&&g.group==='users'))
  samples[0].status='FAILED';samples[0].timeout=true;samples[0].responses503=1
  samples.pop()
  const failed=summarizeJourneys(plan,samples,false)
  assert.equal(failed.verdict,'INCOMPLETE')
  assert.equal(failed.rows[0].warmupFailures,1)
  assert.equal(failed.rows[0].responses503,1)
  assert.equal(failed.rows[0].timeouts,1)
  assert.equal(failed.missing.length,1)
})

test('the six-login wiring check never yields a percentile or an acceptance verdict',()=>{
  const plan=journeyPlan(true)
  const report=summarizeJourneys(plan,observations(plan),true)
  assert.equal(report.verdict,'NOT_MEASURED')
  assert.equal(report.planned,6)
  assert.ok(report.rows.every(r=>r.browserMs.allSearch.p95===null))
})
