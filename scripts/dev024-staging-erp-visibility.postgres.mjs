import assert from 'node:assert/strict'

export async function runErpVisibilityCases({admin,connect,sourceRoot,apply,oldSql,newSql}){
 const checks=[];const check=name=>checks.push({name,status:'PASS'})
 await admin.query(`
 CREATE ROLE jenfu_orgmaster_migrator NOLOGIN; CREATE ROLE jenfu_orgmaster_runtime NOLOGIN; CREATE ROLE jenfu_platform_runtime NOLOGIN;
 CREATE ROLE "dev010-stg-orgmaster-migrator@jenfu-platform-nonprod.iam" LOGIN IN ROLE jenfu_orgmaster_migrator;
 CREATE SCHEMA orgmaster_core AUTHORIZATION jenfu_orgmaster_migrator;
 CREATE SCHEMA orgmaster_contract AUTHORIZATION jenfu_orgmaster_migrator;
 COMMENT ON DATABASE jenfu_stg IS 'JENFU_ENVIRONMENT=staging;DEV=DEV-010;SLICE=N1C';
 SET ROLE jenfu_orgmaster_migrator;
 CREATE TABLE orgmaster_core.staging_schema_migrations(version text PRIMARY KEY,name text,source_sha256 text,source_revision text,
 CONSTRAINT staging_migration_name_pair_v7 CHECK(version='dev024-staging-catalog-007' AND name='007_dev024_legacy_system_catalog_repair.sql'));
 INSERT INTO orgmaster_core.staging_schema_migrations VALUES('dev024-staging-catalog-007','007_dev024_legacy_system_catalog_repair.sql',repeat('a',64),repeat('b',40));
 CREATE TABLE orgmaster_core.schema_migrations(version text,name text,checksum_sha256 text,source_revision text);
 INSERT INTO orgmaster_core.schema_migrations VALUES('090','immutable-090',repeat('c',64),repeat('b',40));
 CREATE TABLE orgmaster_core.persistence_authority(singleton boolean,active_batch_id integer);
 CREATE TABLE orgmaster_core.persistence_artifacts(batch_id integer,artifact_key text,canonical_sha256 text);
 INSERT INTO orgmaster_core.persistence_authority VALUES(true,1);
 INSERT INTO orgmaster_core.persistence_artifacts VALUES(1,'orgmaster-governance.v3.json',repeat('d',64));
 CREATE TABLE orgmaster_core.visibility_fixture(application_id text,principal_issuer text,principal_subject text,assignment_version bigint,visibility_state text);
 INSERT INTO orgmaster_core.visibility_fixture VALUES('orgmaster','issuer','admin',5,'visible'),('ai-pdm','issuer','admin',5,'visible'),('erp-hcm','issuer','admin',5,'visible');
 CREATE TABLE orgmaster_core.erp_fixture(principal_issuer text,principal_subject text,assignment_version bigint);
 INSERT INTO orgmaster_core.erp_fixture VALUES('issuer','admin',5),('issuer','applicant',6);
 CREATE FUNCTION orgmaster_contract.read_portal_app_visibility_before_erp_v1() RETURNS SETOF orgmaster_core.visibility_fixture LANGUAGE sql STABLE AS 'SELECT * FROM orgmaster_core.visibility_fixture';
 CREATE FUNCTION orgmaster_core.erp_visible_grants_v1() RETURNS SETOF orgmaster_core.erp_fixture LANGUAGE sql STABLE AS 'SELECT * FROM orgmaster_core.erp_fixture';
 `)
 const oldBody=oldSql.match(/AS \$visibility\$([\s\S]*?)\$visibility\$/)[1]
 const definition=newSql.replace(/^BEGIN;\s*/m,'').replace(/\s*COMMIT;\s*$/,'').replace(/AS \$visibility\$[\s\S]*?\$visibility\$/,()=>`AS $visibility$${oldBody}$visibility$`)
 await admin.query(definition)
 await admin.query('CREATE VIEW orgmaster_contract.v_portal_app_visibility_v1 AS SELECT * FROM orgmaster_contract.read_portal_app_visibility_administration_v1(); RESET ROLE')
 const owner=await connect('dev010-stg-orgmaster-migrator@jenfu-platform-nonprod.iam')
 const args={client:owner,projectId:'jenfu-platform-nonprod',sourceRevision:'a'.repeat(40),sourceRoot}
 const rows=async()=>(await admin.query('SELECT * FROM orgmaster_contract.v_portal_app_visibility_v1 ORDER BY application_id,principal_subject')).rows
 const before=await rows()
 assert.equal(before.filter(row=>row.application_id==='erp-hcm'&&row.principal_subject==='admin').length,2);check('reproduced_duplicate_erp_administrator')
 const plan=await apply({...args,action:'plan'});assert.equal(plan.status,'PENDING');assert.equal(plan.duplicateIdentities,1);assert.deepEqual(await rows(),before);check('readonly_plan_preserves_contract')
 await assert.rejects(apply({...args,client:admin,action:'plan'}),/STAGING_ERP_VISIBILITY_TARGET_INVALID/);check('wrong_actual_login_rejected')
 const result=await apply({...args,action:'apply'});assert.equal(result.status,'APPLIED');assert.equal(result.duplicateIdentities,0);check('owner_forward_migration_removes_duplicates')
 const after=await rows();assert.equal(after.filter(row=>row.application_id==='erp-hcm'&&row.principal_subject==='admin').length,1);assert.equal(after.filter(row=>row.application_id==='erp-hcm'&&row.principal_subject==='applicant').length,1);check('administrator_and_business_role_remain_visible')
 assert.deepEqual(after.filter(row=>row.application_id!=='erp-hcm'),before.filter(row=>row.application_id!=='erp-hcm'));check('all_other_application_rows_preserved')
 assert.equal((await apply({...args,action:'apply'})).status,'PRESENT');assert.deepEqual(await rows(),after);check('independent_readback_and_replay_are_noop')
 await admin.query("DELETE FROM orgmaster_core.erp_fixture WHERE principal_subject='admin'");assert.equal((await rows()).filter(row=>row.application_id==='erp-hcm'&&row.principal_subject==='admin').length,0);check('withdrawn_erp_authority_is_not_resurrected_by_predecessor')
 await admin.query('SET ROLE jenfu_platform_runtime');try{await assert.rejects(admin.query(newSql.replace(/^BEGIN;\s*/m,'').replace(/\s*COMMIT;\s*$/,'')),/permission denied|must be owner/)}finally{await admin.query('RESET ROLE')};check('runtime_has_no_ddl_authority')
 return {status:'PASS',checks,persistentDatabaseWrites:0,humanLoginProven:false}
}
