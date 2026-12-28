import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stagingDirectory,stagingGovernance,stagingRelationshipFence} from './lib/dev075-staging-governance.mjs'
import {startDisposablePostgres} from './lib/dev014-disposable-postgres.mjs'

const read=p=>readFileSync(new URL('../db/migrations/staging/'+p,import.meta.url),'utf8')
const versions=read('010_dev023_staging_ai_login.sql').match(/CREATE FUNCTION orgmaster_core\.governance_versions_for_id_v1[\s\S]*?\$versions\$;/)[0]
const previous=read('018_dev075_staging_login_plans.sql').match(/ALTER TABLE orgmaster_core\.staging_schema_migrations ADD CONSTRAINT staging_migration_name_pair_v18 CHECK [^;]+;/)[0]
const {sql,name,version}=stagingGovernance()
assert.ok(sql.includes("current_setting('server_version_num')::integer <> 170012"))
assert.ok(sql.includes('orgmaster_core.staging_schema_migrations) <> 18'))
const handle=await startDisposablePostgres({purpose:'DEV-075 STG governance owner projections'})
const db=handle.client
try{
  assert.equal(handle.targetClass,'task-owned-local')
  assert.equal(handle.host,'127.0.0.1')
  assert.match(handle.databaseName,/^dev014_[a-f0-9]{20}$/)
  // The directory is a separate dependency of the user list. The existing
  // trigger alone must not count as an installed directory reader.
  const directory=stagingDirectory()
  const ledger=sql=>sql.match(/ALTER TABLE orgmaster_core\.staging_schema_migrations ADD CONSTRAINT [^;]+;/)[0]
  const predecessor=stagingRelationshipFence().sql
  assert.match(directory.sql,/staging_schema_migrations\) <> 22/)
  assert.match(directory.sql,/assert_administration_session_v1\(p_actor,actor_id,false\)/)
  assert.match(directory.sql,/USER_DIRECTORY_ADMIN_REQUIRED/)
  assert.doesNotMatch(directory.sql,/CREATE OR REPLACE|GRANT SELECT|GRANT .* TO PUBLIC/)
  assert.equal(directory.sql.match(/^CREATE FUNCTION /gm).length,10)
  assert.deepEqual(directory.sql.match(/^GRANT .+$/gm),[
    'GRANT EXECUTE ON FUNCTION orgmaster_core.read_user_directory_v2(jsonb,text) TO jenfu_orgmaster_runtime;',
    'GRANT EXECUTE ON FUNCTION orgmaster_contract.read_principal_employee_relationships_v1(text[]) TO jenfu_orgmaster_runtime;'
  ])
  await db.query(`BEGIN; CREATE SCHEMA orgmaster_core;
    CREATE TABLE orgmaster_core.staging_schema_migrations(version text,name text);
    ${ledger(predecessor)}`)
  const prior=[...ledger(predecessor).matchAll(/version='([^']+)' AND name='([^']+)'/g)]
  assert.equal(prior.length,22)
  for(const [,v,n] of prior)await db.query('INSERT INTO orgmaster_core.staging_schema_migrations VALUES($1,$2)',[v,n])
  await db.query(directory.sql.slice(directory.sql.indexOf('-- Ledger extension'),directory.sql.indexOf('CREATE FUNCTION')))
  await db.query('INSERT INTO orgmaster_core.staging_schema_migrations VALUES($1,$2)',[directory.version,directory.name])
  await assert.rejects(db.query("INSERT INTO orgmaster_core.staging_schema_migrations VALUES('wrong',$1)",[directory.name]),{code:'23514'})
  await db.query('ROLLBACK')
  await db.query(`BEGIN;
    CREATE ROLE jenfu_orgmaster_migrator;
    CREATE ROLE jenfu_orgmaster_runtime;
    CREATE SCHEMA orgmaster_core AUTHORIZATION jenfu_orgmaster_migrator;
    CREATE SCHEMA orgmaster_contract AUTHORIZATION jenfu_orgmaster_migrator;
    SET LOCAL ROLE jenfu_orgmaster_migrator;
    CREATE TABLE orgmaster_core.staging_schema_migrations(version text,name text);
    ${previous}
    CREATE TABLE orgmaster_core.persistence_authority(singleton boolean,active_batch_id uuid);
    CREATE TABLE orgmaster_core.persistence_batches(id uuid,status text);
    CREATE TABLE orgmaster_core.persistence_artifacts(batch_id uuid,artifact_key text,artifact_kind text,canonical_sha256 char(64),payload jsonb);
    ${versions}
    CREATE TABLE orgmaster_contract.v_active_principal_accounts_v1(contract_version text,principal_issuer text,principal_subject text,principal_id text,employee_id text,account_type text,employee_status text,mapping_version bigint,published_at timestamptz);
    CREATE TABLE orgmaster_core.principal_owners_v2(principal_id text,principal_kind text,employee_id text,account_type text);
    CREATE TABLE orgmaster_core.managed_daily_identities(identity_record_id uuid,employee_id text,principal_id text,auth_issuer text,auth_subject text,link_state text,admission_revision bigint,admission_changed_at timestamptz);
    CREATE TABLE orgmaster_core.managed_identity_admission_authority(singleton boolean,admission_enabled boolean);
    CREATE TABLE orgmaster_core.managed_identity_observations(identity_record_id uuid,directory_state text);
    CREATE TABLE orgmaster_core.managed_identity_lifecycle_outbox(employee_id text,status text);
    CREATE TABLE orgmaster_core.principal_ownership_reservations(principal_id text,employee_id text,account_type text);
    CREATE TABLE orgmaster_core.principal_identity_reservations(employee_id text,principal_id text);
    CREATE FUNCTION orgmaster_core.read_employee_mappings_at_v1(text,timestamptz,boolean)
      RETURNS TABLE(contract_version text,principal_issuer text,principal_subject text,principal_id text,employee_id text,employee_status text,mapping_version bigint,published_at timestamptz)
      LANGUAGE sql AS 'SELECT ''v1'',''issuer'',''subject'',''P'',''E'',''active'',1::bigint,now()';
    INSERT INTO orgmaster_core.principal_owners_v2 VALUES('P','employee','E',null);
    INSERT INTO orgmaster_core.principal_ownership_reservations VALUES('P','E','human_personal');
    INSERT INTO orgmaster_core.persistence_batches VALUES(gen_random_uuid(),'active');
    INSERT INTO orgmaster_core.persistence_authority SELECT true,id FROM orgmaster_core.persistence_batches;
    ${sql.slice(sql.indexOf('-- Ledger extension'))}`)
  await db.query('INSERT INTO orgmaster_core.staging_schema_migrations VALUES ($1,$2)',[version,name])
  const active={id:'live',kind:'assignment-governance-v3',policy:{identityLinks:[{id:'L',principalId:'P',employeeId:'E',issuer:'issuer',subject:'subject',status:'active'}],principalAdmissions:[{identityLinkId:'L',status:'active',accountType:'human_personal'}]}}
  const source={schemaVersion:3,activePolicyVersionId:'live',publishedVersions:[{id:'old'},active]}
  await db.query("INSERT INTO orgmaster_core.persistence_artifacts SELECT id,'orgmaster-governance.v3.json','governance',repeat('a',64),$1 FROM orgmaster_core.persistence_batches",[source])
  const accounts=async()=> (await db.query("SELECT account_type FROM orgmaster_core.evaluate_pdm_accounts_v1('P',null,null,false,now(),false)")).rows
  assert.deepEqual(await accounts(),[{account_type:'human_personal'}])
  const one=async sql=>(await db.query(sql)).rows[0]
  assert.deepEqual((await one('SELECT orgmaster_core.read_administration_publication_v1() p')).p,active)
  assert.deepEqual((await one('SELECT document FROM orgmaster_core.read_current_governance_document_v1()')).document.publishedVersions,[active])
  assert.equal((await one("SELECT orgmaster_core.login_publication_v1()#>'{policy,identityLinks}' links")).links,null)
  const bundle=stagingRelationshipFence()
  const original=read('../088_dev057_central_employee_relationship.sql').replaceAll('\r\n','\n')
  const nested=read('../103_dev057_managed_refresh_relationship_fence.sql')
  const ddl=bundle.sql.slice(bundle.sql.indexOf('CREATE FUNCTION orgmaster_contract.read_principal_employee_relationships_v1'))
  await db.query(`
    RESET ROLE;
    CREATE SCHEMA projed_contract AUTHORIZATION jenfu_orgmaster_migrator;
    SET LOCAL ROLE jenfu_orgmaster_migrator;
    CREATE TABLE orgmaster_core.projed_principal_admissions(google_subject text PRIMARY KEY,principal_id text,status text);
    CREATE TABLE orgmaster_core.mapping(pid text PRIMARY KEY,eid text);
    CREATE TABLE orgmaster_core.revoked(subject text);
    CREATE FUNCTION projed_contract.invalidate_google_sessions_v1(text) RETURNS void LANGUAGE sql AS
      'INSERT INTO orgmaster_core.revoked VALUES($1)';
    CREATE FUNCTION orgmaster_core.read_employee_mapping_candidates_batch_v1(text[],timestamptz,boolean)
      RETURNS TABLE(principal_id text,employee_id text,mapping_version bigint,relationship_source text)
      LANGUAGE sql STABLE AS $$SELECT pid,eid,1::bigint,'CENTRAL' FROM orgmaster_core.mapping WHERE pid=ANY($1)$$;
    ${original.slice(original.indexOf('CREATE FUNCTION orgmaster_core.fence_projed_employee_relationships_v1()'),original.indexOf('DO $triggers$'))}
    ${nested.slice(nested.indexOf('DO $fence$'),nested.indexOf('COMMIT;'))}
    ${ddl}
    CREATE TRIGGER check_before BEFORE INSERT OR UPDATE OR DELETE ON orgmaster_core.mapping
      FOR EACH STATEMENT EXECUTE FUNCTION orgmaster_core.fence_projed_employee_relationships_v1();
    CREATE TRIGGER check_after AFTER INSERT OR UPDATE OR DELETE ON orgmaster_core.mapping
      FOR EACH STATEMENT EXECUTE FUNCTION orgmaster_core.fence_projed_employee_relationships_v1();
    INSERT INTO orgmaster_core.mapping SELECT 'p'||i,'e'||i FROM generate_series(1,8)i;
    INSERT INTO orgmaster_core.projed_principal_admissions SELECT 'g'||i,'p'||i,CASE WHEN i=8 THEN 'inactive' ELSE 'active' END FROM generate_series(1,8)i;
    UPDATE orgmaster_core.mapping SET eid=eid;
    DELETE FROM orgmaster_core.mapping WHERE pid IN ('p5','p8');
  `)
  const revoked=async()=> (await db.query('SELECT subject FROM orgmaster_core.revoked')).rows.map(x=>x.subject)
  assert.deepEqual(await revoked(),['g5'])
  await db.query("INSERT INTO orgmaster_core.mapping VALUES('p2','different') ON CONFLICT(pid) DO UPDATE SET eid=excluded.eid")
  assert.deepEqual(await revoked(),['g5','g2','g2'])
  await db.query('SAVEPOINT guarded')
  await db.query('DROP FUNCTION projed_contract.invalidate_google_sessions_v1(text)')
  await assert.rejects(db.query("DELETE FROM orgmaster_core.mapping WHERE pid='p1'"),/PROJED_REVOCATION_CONTRACT_UNAVAILABLE/)
  await db.query('ROLLBACK TO guarded')
  await db.query("UPDATE orgmaster_core.projed_principal_admissions SET principal_id='' WHERE google_subject='g3'")
  await assert.rejects(db.query('UPDATE orgmaster_core.mapping SET eid=eid'),/PROJED_EMPLOYEE_RELATIONSHIP_BATCH_INCOMPLETE/)
  await db.query('ROLLBACK TO guarded')
  await assert.rejects(db.query(ddl.slice(ddl.indexOf('DO $fence$'))),/PREDECESSOR_DRIFT/)
  await db.query('ROLLBACK TO guarded')
  console.log('PASS batch fence, upsert, inactive exclusion, missing contract, incomplete proof and predecessor drift')
  await db.query('SAVEPOINT original')
  await db.query("UPDATE orgmaster_core.persistence_artifacts SET payload=jsonb_set(payload,'{publishedVersions,1,policy,identityLinks,0,status}','\"disabled\"')")
  assert.deepEqual(await accounts(),[])
  await db.query('ROLLBACK TO original')
  assert.equal((await accounts()).length,1)
  await db.query('UPDATE orgmaster_core.persistence_artifacts SET payload=$1',[{...source,publishedVersions:[active,active]}])
  assert.equal((await one('SELECT document FROM orgmaster_core.read_current_governance_document_v1()')).document,null)
  await assert.rejects(db.query('SELECT orgmaster_core.read_administration_publication_v1()'),/ADMINISTRATION_DEPENDENCY_UNAVAILABLE/)
  console.log('PASS active, compact, private fields omitted, immediate withdrawal, rollback, duplicate publication rejected')
}finally{await db.query('ROLLBACK').catch(()=>{});await handle.cleanup()}
