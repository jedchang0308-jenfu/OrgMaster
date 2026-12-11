import assert from 'node:assert/strict'
import test from 'node:test'
import {alignStagingMainline} from './dev024-staging-mainline-alignment.mjs'

function fixture({badTarget = false, badHistory = false} = {}) {
  let receipt
  const statements = []
  const history = [{version: 'dev057-orgmaster-090', name: 'retained_erp_history',
    checksum_sha256: badHistory ? '0'.repeat(64) : '0bb5c8def4531544af6ff23ea6175340c66e4ddba1cdf48da8ad0847686cdd65', source_revision: 'a'.repeat(40)}]
  const client = {async query(sql, values) {
    statements.push(sql)
    if (sql.includes('current_database() AS database')) return {rows:[{database:badTarget ? 'jenfu_prod' : 'jenfu_stg',
      login:'dev010-stg-orgmaster-migrator@jenfu-platform-nonprod.iam',version:170010,
      marker:'JENFU_ENVIRONMENT=staging;DEV=DEV-010;SLICE=N1C'}]}
    if (sql.includes('ORDER BY version')) return {rows: false && receipt ? [...history, {
      version:receipt.version, name:receipt.name, checksum_sha256:receipt.checksum, source_revision:receipt.source_revision}] : history}
    if (sql.includes('WHERE version=$1')) return {rows:receipt ? [receipt] : []}
    if (sql.startsWith('INSERT INTO')) receipt = {version:values[0],name:values[1],checksum:values[2],source_revision:values[3]}
    return {rows:[]}
  }}
  return {client, statements, options:{client,projectId:'jenfu-platform-nonprod',sourceRevision:'b'.repeat(40),
    sourceRoot:new URL('../',import.meta.url)}}
}

test('staging alignment preserves ERP history and never repeats a committed migration',async()=>{
  const f=fixture()
  const plan=await alignStagingMainline(f.options)
  assert.equal(plan.status,'PENDING')
  assert(!f.statements.some(sql=>sql.includes('-- DB-CHANGE')))
  const first=await alignStagingMainline({...f.options,action:'apply'})
  const second=await alignStagingMainline({...f.options,action:'apply'})
  assert.equal(first.applied,1)
  assert.equal(second.applied,0)
  assert.equal(second.status,'PRESENT')
  assert.equal(f.statements.filter(sql=>sql.includes('-- DB-CHANGE')).length,1)
})

test('production target and changed ERP receipt fail before DDL',async()=>{
  for (const flags of [{badTarget:true},{badHistory:true}]) {
    const f=fixture(flags)
    await assert.rejects(alignStagingMainline({...f.options,action:'apply'}))
    assert(!f.statements.some(sql=>sql.includes('-- DB-CHANGE')))
    assert.equal(f.statements.at(-1),'ROLLBACK')
  }
})
