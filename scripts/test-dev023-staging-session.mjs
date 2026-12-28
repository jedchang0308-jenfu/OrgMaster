import assert from 'node:assert/strict'
import { readSessionAdmissionState } from '../server/orgmasterSessionRepository.ts'
import { readFile } from 'node:fs/promises'
import { createDisposablePostgresManager } from './lib/dev014-disposable-postgres.mjs'

const manager = createDisposablePostgresManager({ maxConnections: 8 })
const handle = await manager.startDisposablePostgres({ purpose: 'DEV023 STG 011 isolated native identity and session comparison' })
try {
  assert.equal(handle.targetClass,'task-owned-local')
  assert.equal(handle.host,'127.0.0.1')
  const db=handle.client
  const source=async name=>(await readFile(new URL('../db/migrations/'+name,import.meta.url),'utf8')).replaceAll('\r\n','\n')
  const compare=await source('101_dev057_session_admission_snapshot.sql')
  const candidate=await source('staging/011_dev023_staging_session.sql')
  const start='CREATE FUNCTION orgmaster_core.read_session_admission_snapshot_v1'
  const first='CREATE FUNCTION orgmaster_contract.read_orgmaster_session_principals_for_identity_v1'
  assert.ok(compare.includes(start) && candidate.includes(first))
  await db.query(`CREATE ROLE jenfu_orgmaster_migrator NOLOGIN; CREATE ROLE jenfu_orgmaster_runtime NOLOGIN;
    CREATE ROLE unrelated NOLOGIN;
    SET ROLE postgres;
    CREATE SCHEMA orgmaster_core AUTHORIZATION jenfu_orgmaster_migrator;
    CREATE SCHEMA orgmaster_contract AUTHORIZATION jenfu_orgmaster_migrator;
    CREATE SCHEMA platform_contract AUTHORIZATION jenfu_orgmaster_migrator;
    SET ROLE jenfu_orgmaster_migrator;
    GRANT USAGE ON SCHEMA orgmaster_core,orgmaster_contract TO jenfu_orgmaster_runtime,unrelated;
    CREATE TABLE orgmaster_core.app_sessions(id uuid PRIMARY KEY,app_id text, identity_issuer text,identity_subject text,
      principal_id text, employee_id text, revoked_at timestamptz, expires_at timestamptz, session_schema_version integer, epoch_kind text);
    INSERT INTO orgmaster_core.app_sessions VALUES ('00000000-0000-4000-a000-000000000001','orgmaster','issuer','sub','p','e',NULL,now()+interval '1 hour',2,'principal');
    ALTER TABLE orgmaster_core.app_sessions ADD COLUMN principal_auth_epoch bigint DEFAULT 1, ADD COLUMN session_id_hash text;
    CREATE TABLE orgmaster_core.ai_app_sessions_v1(token_hash text PRIMARY KEY,native_session_id uuid,guard_transaction_id xid8,authorization_version text);
    GRANT SELECT ON orgmaster_core.ai_app_sessions_v1 TO jenfu_orgmaster_runtime;
    GRANT SELECT ON orgmaster_core.app_sessions TO jenfu_orgmaster_runtime;
    CREATE TABLE orgmaster_core.accounts(principal_issuer text,principal_subject text,principal_id text,
      employee_id text,employee_status text,contract_version text,mapping_version bigint,published_at timestamptz);
    INSERT INTO orgmaster_core.accounts VALUES('issuer','sub','p','e','active','orgmaster.session-principal.v2',7,now());
    CREATE VIEW orgmaster_contract.v_orgmaster_session_principals_v2 AS SELECT * FROM orgmaster_core.accounts;
    GRANT SELECT ON orgmaster_contract.v_orgmaster_session_principals_v2 TO jenfu_orgmaster_runtime;
    CREATE TABLE orgmaster_core.synthetic_epoch(principal_id text, auth_epoch bigint, revoked_before timestamptz);
    INSERT INTO orgmaster_core.synthetic_epoch VALUES ('p',1,NULL);
    CREATE FUNCTION platform_contract.read_principal_auth_state_v3(text)
      RETURNS SETOF orgmaster_core.synthetic_epoch LANGUAGE sql AS 'SELECT * FROM orgmaster_core.synthetic_epoch WHERE principal_id=$1';
    CREATE TABLE orgmaster_core.session_admission_generation_v1(generation bigint,singleton boolean);
    INSERT INTO orgmaster_core.session_admission_generation_v1 VALUES (1,true);
    CREATE TABLE orgmaster_core.session_admission_snapshots_v1(session_id uuid,generation bigint,valid_until timestamptz);
    CREATE FUNCTION orgmaster_core.session_admission_has_local_proof_v1(text,text) RETURNS boolean LANGUAGE sql AS 'SELECT false';
  `)
  await db.query(compare.slice(compare.indexOf(start),compare.lastIndexOf('COMMIT;')).replaceAll('read_session_admission_snapshot_v1','reference_101_uncached'))
  await db.query(candidate.slice(candidate.indexOf(first)))
  const check=async(sql,expected)=>{
    if(sql) await db.query(sql)
    await db.query('SET ROLE jenfu_orgmaster_runtime')
    const read=async name=>(await db.query("SELECT * FROM orgmaster_core."+name+"('00000000-0000-4000-a000-000000000001')")).rows
    const actual=await read('read_session_admission_snapshot_v1')
    assert.deepEqual(actual,await read('reference_101_uncached'))
    const row=actual[0]
    assert.equal(row.admission_valid && row.principal_id==='p' && Number(row.auth_epoch)===1 && !row.revoked_before,expected)
    const identity=await db.query("SELECT * FROM orgmaster_contract.read_orgmaster_session_principals_for_identity_v1('issuer','sub') ORDER BY principal_id")
    const canonical=await db.query("SELECT * FROM orgmaster_contract.v_orgmaster_session_principals_v2 WHERE principal_issuer='issuer' AND principal_subject='sub' ORDER BY principal_id")
    assert.deepEqual(identity.rows,canonical.rows)
    await db.query('SET ROLE jenfu_orgmaster_migrator')
    return identity.rowCount
  }
  assert.equal(await check('',true),1)
  // Keep the native snapshot valid while the independent Portal proof changes.
  const readAdmission=()=>readSessionAdmissionState(db,'00000000-0000-4000-a000-000000000001')
  await db.query(`GRANT USAGE ON SCHEMA platform_contract TO jenfu_orgmaster_runtime;
    CREATE FUNCTION platform_contract.login_active_v1(text,bigint,text)
      RETURNS boolean LANGUAGE sql AS 'SELECT $1=''p'' AND $2=1 AND $3=''portal'' AND current_setting(''test.portal_active'')=''yes''';
    REVOKE ALL ON FUNCTION platform_contract.login_active_v1(text,bigint,text) FROM PUBLIC;
    SET ROLE jenfu_orgmaster_runtime`)
  await assert.rejects(readAdmission(),{code:'42501'})
  await db.query(`SET ROLE jenfu_orgmaster_migrator;
    GRANT EXECUTE ON FUNCTION platform_contract.login_active_v1(text,bigint,text) TO jenfu_orgmaster_runtime;
    SET ROLE jenfu_orgmaster_runtime; SET test.portal_active='yes'`)
  assert.equal((await readAdmission()).admissionValid,true)
  await db.query("SET test.portal_active='no'")
  assert.equal((await readAdmission()).admissionValid,false)
  await db.query('SET ROLE jenfu_orgmaster_migrator')
  await db.query("UPDATE orgmaster_core.app_sessions SET principal_auth_epoch=0; SET ROLE jenfu_orgmaster_runtime; SET test.portal_active='yes'")
  assert.equal((await readAdmission()).admissionValid,false)
  await db.query("SET ROLE jenfu_orgmaster_migrator; UPDATE orgmaster_core.app_sessions SET principal_auth_epoch=1")
  console.log('DEV075_PORTAL_PASS missing execute denied, active allowed, inactive denied at unchanged epoch')
  assert.equal(await check("INSERT INTO orgmaster_core.accounts SELECT principal_issuer,principal_subject,'other','other',employee_status,contract_version,mapping_version,published_at FROM orgmaster_core.accounts",false),2)
  await check("DELETE FROM orgmaster_core.accounts WHERE principal_id='other'",true)
  await check("UPDATE orgmaster_core.accounts SET employee_status='inactive'",false)
  await check("UPDATE orgmaster_core.accounts SET employee_status='active',employee_id='other'",false)
  await check("UPDATE orgmaster_core.accounts SET employee_id='e'; UPDATE orgmaster_core.synthetic_epoch SET auth_epoch=2",false)
  await check("UPDATE orgmaster_core.synthetic_epoch SET auth_epoch=1,revoked_before=now()",false)
  await check("UPDATE orgmaster_core.synthetic_epoch SET revoked_before=NULL; UPDATE orgmaster_core.app_sessions SET revoked_at=now()",false)
  await check("UPDATE orgmaster_core.app_sessions SET revoked_at=NULL,expires_at=now()-interval '1 minute'",false)
  await check("UPDATE orgmaster_core.app_sessions SET expires_at=now()+interval '1 hour',identity_issuer='wrong'",false)
  assert.equal(await check('DELETE FROM orgmaster_core.accounts',false),0)
  await db.query('SET ROLE unrelated')
  await assert.rejects(db.query("SELECT * FROM orgmaster_core.read_session_admission_snapshot_v1(gen_random_uuid())"),{code:'42501'})
  await assert.rejects(db.query("SELECT * FROM orgmaster_contract.read_orgmaster_session_principals_for_identity_v1('issuer','sub')"),{code:'42501'})
  console.log('STAGING_011_PASS 11 canonical comparisons and 2 ACL denials')
} finally {
  await manager.stopDisposablePostgres(handle)
}
