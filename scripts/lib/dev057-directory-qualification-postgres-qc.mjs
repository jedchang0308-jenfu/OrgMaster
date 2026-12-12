import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import path from 'node:path'

// Reuse the controlled PG CI canonical-session producer fixture. Every input
// variation remains owned by that fixture, and both readers observe its same
// current state. This is a tuple/denial contract regression, not UI/performance
// or sibling-owner acceptance evidence.
export async function prepareDirectoryQualificationContract({admin,root}){
  const target=(await admin.query('SELECT current_database() database,host(inet_server_addr()) host')).rows[0]
  assert.equal(target.host,'127.0.0.1')
  assert.match(target.database,/^(?:dev014_[a-f0-9]{20}|jenfu_local_dev070_ci_\d+_\d+_[a-z0-9_]+)$/u)
  const canonicalSignature='orgmaster_contract.read_orgmaster_session_principals_administration_v1()'
  const before=(await admin.query('SELECT pg_get_functiondef($1::regprocedure) definition',[canonicalSignature])).rows[0].definition
  if(!(await admin.query("SELECT to_regprocedure('orgmaster_core.read_user_directory_v2(jsonb,text)') function")).rows[0].function){
    const sql=await readFile(path.join(root,'db/migrations/097_dev057_scoped_user_directory.sql'),'utf8')
    const start=sql.indexOf('CREATE FUNCTION orgmaster_core.read_user_directory_v2('),end=sql.indexOf('$directory$;',start)
    assert.ok(start>=0&&end>start)
    await admin.query('SET ROLE jenfu_orgmaster_migrator')
    try{await admin.query(sql.slice(start,end+'$directory$;'.length))}finally{await admin.query('RESET ROLE')}
  }
  await admin.query(await readFile(path.join(root,'db/migrations/112_dev057_directory_orgmaster_qualification.sql'),'utf8'))
  assert.equal((await admin.query('SELECT pg_get_functiondef($1::regprocedure) definition',[canonicalSignature])).rows[0].definition,before)
  let observations=0
  const observe=async sql=>{
    await admin.query('SAVEPOINT qualification_observation')
    try{return {rows:(await admin.query(sql)).rows.map(v=>JSON.stringify(v)).sort()}}
    catch(error){await admin.query('ROLLBACK TO SAVEPOINT qualification_observation');return {error:{code:error.code,message:error.message}}}
  }
  return {async verifyCurrent(label){
    await admin.query('BEGIN READ ONLY')
    try{
      const canonical=await observe('SELECT * FROM '+canonicalSignature)
      const candidate=await observe('SELECT * FROM orgmaster_core.read_user_directory_orgmaster_principals_v1()')
      assert.deepEqual(candidate,canonical,'112 canonical full tuple/denial drift: '+label)
      observations++;return {label,rows:canonical.rows?.length??0,error:canonical.error?.code??null,observations}
    }finally{await admin.query('ROLLBACK')}
  }}
}
