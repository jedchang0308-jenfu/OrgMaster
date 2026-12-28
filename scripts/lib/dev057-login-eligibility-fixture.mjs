import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import pg from 'pg'

const migration = name => readFile(new URL('../../db/migrations/' + name + '.sql',import.meta.url),'utf8')
function fragment(source,start,end) {
  const first=source.indexOf(start),last=source.indexOf(end,first+start.length)
  assert(first>=0 && last>first,'Login eligibility fixture source drift: '+start)
  return source.slice(first,last+end.length)
}

// Restricted to the existing local or CI disposable cluster. Tables model
// inputs. The actual employee, confirmed-link, private admission, lifecycle,
// identity and deadline readers below are taken from owner migrations.
export async function installLoginEligibilityFixture(admin) {
  const {rows:[target]}=await admin.query('SELECT current_database() db,host(inet_server_addr()) address')
  assert.equal(target.address,'127.0.0.1')
  assert.match(target.db,/^(dev014_[a-f0-9]{20}|jenfu_local_dev070_ci_[0-9_]+_143)$/)
  const principal=await migration('065_dev057_projed_principal_publication')
  const privateAccess=await migration('092_dev057_projet_scoped_principal_admission')
  const governance=await migration('115_dev057_current_governance_inputs')
  const identity=await migration('119_dev057_identity_scoped_mappings')
  const current=await migration('090_dev057_unified_pdm_qualification')
  const lifecycle=await migration('083_dev070_scoped_administration_admission')
  await admin.query(`
    CREATE SCHEMA orgmaster_core AUTHORIZATION jenfu_orgmaster_migrator;
    CREATE SCHEMA orgmaster_contract AUTHORIZATION jenfu_orgmaster_migrator;
    SET ROLE jenfu_orgmaster_migrator;
    GRANT USAGE ON SCHEMA orgmaster_contract TO jenfu_platform_runtime,jenfu_orgmaster_runtime;
    ${fragment(principal,'CREATE TABLE orgmaster_core.principal_owners_v2','ON orgmaster_core.principal_subjects_v2(principal_id);')}
    ${fragment(principal,'CREATE SEQUENCE orgmaster_core.projed_principal_revision_seq;','EXECUTE FUNCTION orgmaster_core.guard_projed_admission_v1();')}
    CREATE TABLE orgmaster_core.projed_principal_publication_receipts(principal_id text,request_fingerprint jsonb);
    CREATE TABLE orgmaster_core.current_employee_status_v1(employee_id text,employee_status text);
    CREATE VIEW orgmaster_core.v_current_workspace_employees_v1 AS SELECT * FROM orgmaster_core.current_employee_status_v1;
    CREATE TABLE orgmaster_core.managed_daily_identities(identity_record_id uuid,auth_issuer text,auth_subject text,
      principal_id text,employee_id text,directory_user_id text,link_state text,admission_revision bigint,admission_changed_at timestamptz);
    CREATE TABLE orgmaster_core.managed_identity_observations(identity_record_id uuid,directory_state text);
    CREATE TABLE orgmaster_core.managed_identity_lifecycle_outbox(employee_id text,status text);
    CREATE TABLE orgmaster_core.managed_identity_admission_authority(singleton boolean,admission_enabled boolean);
    CREATE TABLE orgmaster_core.projed_employee_links_v1(principal_id text,employee_id text,identity_record_id uuid,
      google_subject text,status text,revision bigint,updated_at timestamptz);
    CREATE TABLE orgmaster_core.principal_lifecycle_events_v2(event_id uuid,reason_code text,snapshot_text text);
    CREATE TABLE orgmaster_contract.v_principal_lifecycle_targets_v2(principal_id text,event_id text);
    CREATE TABLE orgmaster_core.principal_lifecycle_delivery_v2(event_id uuid,status text);
    CREATE TABLE orgmaster_core.persistence_authority(singleton boolean,active_batch_id integer);
    CREATE TABLE orgmaster_core.v_current_identity_links_v1(principal_id text,employee_id text,version_number text,
      published_at text,link jsonb);
    CREATE VIEW orgmaster_core.current_governance_input_v1 AS
      SELECT 1 batch_id,'orgmaster-governance.v3.json'::text artifact_key,
        jsonb_build_object('activePolicyVersionId','current','publishedVersions',jsonb_build_array(
          jsonb_build_object('id','current','policy',jsonb_build_object('identityLinks',jsonb_agg(link))))) payload
      FROM orgmaster_core.v_current_identity_links_v1;
    CREATE VIEW orgmaster_contract.v_active_principal_mappings_v1 AS SELECT NULL::text contract_version,
      NULL::text principal_issuer,NULL::text principal_subject,NULL::text principal_id,NULL::text employee_id,
      NULL::text employee_status,NULL::bigint mapping_version,NULL::timestamptz published_at WHERE false;
    ${fragment(lifecycle,'CREATE FUNCTION orgmaster_core.lifecycle_blocks_application_v1','$scope$;')}
    ${fragment(privateAccess,'CREATE FUNCTION orgmaster_core.governance_versions_for_id_v1','$versions$;')}
    ${fragment(governance,'CREATE OR REPLACE FUNCTION orgmaster_core.read_native_employee_mappings_batch_v1','$point$;')}
    RESET ROLE;`)
  await admin.query(await migration('100_dev057_confirmed_employee_point_lookup'))
  await admin.query(`
    SET ROLE jenfu_orgmaster_migrator;
    ${fragment(current,'CREATE FUNCTION orgmaster_core.read_employee_mappings_at_v1','SELECT * FROM orgmaster_contract.read_active_principal_mappings_v2();')}
    ${fragment(governance,'CREATE OR REPLACE FUNCTION orgmaster_contract.read_principal_employee_relationship_v1','$function$;')}
    REVOKE ALL ON FUNCTION orgmaster_contract.read_principal_employee_relationship_v1(text) FROM PUBLIC;
    ${fragment(privateAccess,'CREATE FUNCTION orgmaster_contract.has_projed_active_employee_mapping_v1','$mapping$;')}
    ${fragment(privateAccess,'CREATE OR REPLACE VIEW orgmaster_contract.v_projed_principal_admissions_v1','END;')}
    REVOKE ALL ON FUNCTION orgmaster_contract.has_projed_active_employee_mapping_v1(text,text,text,text),
      orgmaster_contract.read_active_principal_mappings_v2() FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION orgmaster_contract.has_projed_active_employee_mapping_v1(text,text,text,text),
      orgmaster_contract.read_active_principal_mappings_v2() TO jenfu_platform_runtime;
    GRANT SELECT ON orgmaster_contract.v_active_principal_mappings_v1,orgmaster_contract.v_projed_principal_admissions_v1 TO jenfu_platform_runtime;
    ${fragment(identity,'CREATE FUNCTION orgmaster_core.mapping_principals_for_identity_v1','GRANT EXECUTE ON FUNCTION orgmaster_contract.read_active_principal_mappings_for_identity_v1(text,text) TO jenfu_platform_runtime;')}
    INSERT INTO orgmaster_core.principal_owners_v2 VALUES
      ('principal-a','employee','employee-a','human_personal',now(),'fixture'),
      ('principal-b','personal',NULL,'human_personal',now(),'fixture');
    INSERT INTO orgmaster_core.principal_subjects_v2 VALUES
      ('https://accounts.google.com','employee-a','principal-a','employee','employee-a',now(),'fixture'),
      ('https://accounts.google.com','personal-b','principal-b','personal',NULL,now(),'fixture');
    INSERT INTO orgmaster_core.projed_principal_admissions VALUES ('principal-b','personal-b','active',11,now());
    INSERT INTO orgmaster_core.current_employee_status_v1 VALUES ('employee-a','active'),('employee-b','active');
    INSERT INTO orgmaster_core.persistence_authority VALUES (true,1);
    INSERT INTO orgmaster_core.v_current_identity_links_v1 VALUES ('principal-a','employee-a','7',now()::text,
      jsonb_build_object('principalId','principal-a','issuer','https://accounts.google.com','subject','employee-a',
        'status','active','validFrom',now()-interval '1 hour','validTo',now()+interval '1 hour'));
    RESET ROLE;`)
  await admin.query(await migration('143_dev057_principal_login_eligibility'))
  const scoped=(await migration('145_dev075_scoped_login_eligibility')).replaceAll('\r\n','\n')
  const staging=(await migration('staging/017_dev023_staging_scoped_login')).replaceAll('\r\n','\n')
  const previous=await migration('staging/016_dev023_staging_release_jfs9001')
  const reader='CREATE FUNCTION orgmaster_contract.read_principal_login_eligibility_v2'
  assert.equal(staging.slice(staging.indexOf(reader)).trim(),scoped.slice(scoped.indexOf(reader),scoped.indexOf('COMMIT;')).trim())
  // Exercise the exact ledger extension on our disposable database. Leave
  // the actual staging target guard intact for the deployment runner.
  const plans=(await migration('staging/018_dev075_staging_login_plans')).replaceAll('\r\n','\n')
  for (const [file,start,end] of [
    ['109_dev057_accounts_function_plan_cache','DO $accounts_plan$','$accounts_plan$;'],
    ['121_dev057_login_publication_inputs','ALTER FUNCTION orgmaster_core.read_employee_mapping_candidates_v1',';'],
    ['142_release_notice_v1','CREATE TABLE orgmaster_core.release_notice_v1','TO jenfu_orgmaster_runtime;'],
  ]) {
    assert.ok(plans.includes(fragment((await migration(file)).replaceAll('\r\n','\n'),start,end)),file)
  }
  const exercise=plans.slice(plans.indexOf('-- Ledger extension'))
  // The account evaluator is a stub; the mapping reader is real. Verify
  // rollback on drift before applying the same ledger and owner DDL.
  const constraint=previous.match(/ALTER TABLE orgmaster_core\.staging_schema_migrations ADD CONSTRAINT staging_migration_name_pair_v16 CHECK [^;]+;/)[0]
  await admin.query(`BEGIN;
    CREATE TABLE orgmaster_core.staging_schema_migrations(version text,name text);
    ${constraint}
    INSERT INTO orgmaster_core.staging_schema_migrations VALUES ('dev023-staging-release-016','016_dev023_staging_release_jfs9001.sql');
    ${staging.slice(staging.indexOf('-- Ledger extension'),staging.indexOf(reader))}
    INSERT INTO orgmaster_core.staging_schema_migrations VALUES ('dev023-staging-scoped-login-017','017_dev023_staging_scoped_login.sql');
    SET LOCAL ROLE jenfu_orgmaster_migrator;
    CREATE FUNCTION orgmaster_core.evaluate_pdm_accounts_v1(text,text,text,boolean,timestamptz,boolean)
      RETURNS int LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS 'SELECT 1';
    RESET ROLE;
    SAVEPOINT before_plans;
    ALTER FUNCTION orgmaster_core.read_employee_mapping_candidates_v1(text,timestamptz,boolean)
      SET join_collapse_limit=5;`)
  await assert.rejects(admin.query(exercise),/STAGING_MAPPING_PLAN_PREDECESSOR_DRIFT/)
  await admin.query(`ROLLBACK TO before_plans;
    ALTER TABLE orgmaster_core.staging_schema_migrations OWNER TO jenfu_orgmaster_migrator;
    SET LOCAL ROLE jenfu_orgmaster_migrator;
    ${exercise}
    INSERT INTO orgmaster_core.staging_schema_migrations VALUES
      ('dev075-staging-login-plans-018','018_dev075_staging_login_plans.sql');`)
  const {rows}=await admin.query(`SELECT generation::int, event_id IS NULL AS inactive,
    has_column_privilege('jenfu_orgmaster_runtime','orgmaster_core.release_notice_v1','scope','SELECT') AS readable,
    has_table_privilege('jenfu_orgmaster_runtime','orgmaster_core.release_notice_v1','UPDATE') AS writable,
    (SELECT 'plan_cache_mode=force_custom_plan'=ANY(proconfig) FROM pg_proc WHERE oid=
      'orgmaster_core.evaluate_pdm_accounts_v1(text,text,text,boolean,timestamptz,boolean)'::regprocedure) AS custom,
    (SELECT 'join_collapse_limit=4'=ANY(proconfig) FROM pg_proc WHERE oid=
      'orgmaster_core.read_employee_mapping_candidates_v1(text,timestamptz,boolean)'::regprocedure) AS bounded
    FROM orgmaster_core.release_notice_v1`)
  assert.deepEqual(rows,[{generation:0,inactive:true,readable:true,writable:false,custom:true,bounded:true}])
  await admin.query('ROLLBACK')
  await admin.query(scoped)
}

export async function withLoginEligibilityFixture(callback) {
  const {startDisposablePostgres}=await import('./dev014-disposable-postgres.mjs')
  const handle=await startDisposablePostgres({purpose:'DEV-057 exact identity login eligibility'})
  const admin=handle.client
  const platform=new pg.Client({host:handle.host,port:handle.port,user:'platform_login_fixture',database:handle.databaseName,ssl:false})
  try {
    await admin.query(`CREATE ROLE jenfu_orgmaster_migrator; CREATE ROLE jenfu_platform_runtime;
      CREATE ROLE jenfu_orgmaster_runtime; CREATE ROLE platform_login_fixture LOGIN IN ROLE jenfu_platform_runtime;`)
    await installLoginEligibilityFixture(admin)
    await platform.connect()
    return await callback({admin,platform,handle})
  } finally {
    try { await platform.end() } finally { await handle.cleanup() }
  }
}
