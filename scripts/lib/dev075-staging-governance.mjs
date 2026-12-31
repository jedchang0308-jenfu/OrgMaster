import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'

const root=new URL('../../db/migrations/',import.meta.url)
const read=path=>readFileSync(new URL(path+'.sql',root),'utf8').replaceAll('\r\n','\n')
function section(source,first,last) {
  const start=source.indexOf(first),end=source.indexOf(last,start+first.length)
  if(start<0||end<0||source.lastIndexOf(first)!==start) throw Error('Governance migration drift: '+first)
  return source.slice(start,end+last.length)
}

// Keep the source DDL in the owner migrations. Never replay unrelated
// directory, ERP, finance, visibility or assignment policy changes in STG.
export function stagingGovernance() {
  const name='019_dev075_staging_current_governance'
  const guard=read('staging/'+name)
  const inputs=read('115_dev057_current_governance_inputs')
  const compact=read('117_dev057_current_governance_read')
  const login=read('121_dev057_login_publication_inputs')
  const ddl=[
    section(inputs,'LOCK TABLE orgmaster_core.persistence_authority','$full$;'),
    section(compact,'ALTER TABLE orgmaster_core.current_governance_input_v1','GRANT EXECUTE ON FUNCTION orgmaster_core.read_current_governance_document_v1() TO jenfu_orgmaster_runtime;'),
    section(login,'DO $metadata$','REVOKE ALL ON FUNCTION orgmaster_core.login_publication_v1() FROM PUBLIC;'),
    section(inputs,'CREATE OR REPLACE FUNCTION orgmaster_core.evaluate_pdm_accounts_v1','$function$;')
  ].join('\n')
  const marker="DO $$ BEGIN RAISE EXCEPTION 'STAGING_GOVERNANCE_REQUIRES_OWNER_BUNDLE'; END $$;"
  if(guard.split(marker).length!==2)throw Error('Invalid STG governance guard')
  const sql=guard.replace(marker,()=>ddl)
  return {sql,checksum:createHash('sha256').update(sql).digest('hex'),name:name+'.sql',version:'dev075-staging-governance-019'}
}

// Called by the existing scoped STG job. Compare multisets inside PostgreSQL.
// The job receives only digests and reports no identity, document or grant.
export async function applyStagingGovernance(client,bundle,revision,action='rehearse') {
  const {sql,checksum,name,version}=bundle
  if(!['apply','rehearse'].includes(action)||!/^[0-9a-f]{40}$/.test(revision)
    ||(await import('node:crypto')).createHash('sha256').update(sql).digest('hex')!==checksum)throw Error('INPUT')
  const fingerprint=async()=> (await client.query(`
    SELECT encode(sha256(convert_to(jsonb_build_array(
      orgmaster_core.read_administration_publication_v1(),
      (SELECT jsonb_agg(to_jsonb(a) ORDER BY to_jsonb(a)) FROM orgmaster_contract.v_active_principal_accounts_v1 a),
      (SELECT jsonb_agg(to_jsonb(g) ORDER BY to_jsonb(g)) FROM orgmaster_contract.read_ai_pdm_principal_effective_grants_v6() g)
    )::text,'UTF8')),'hex') AS value`)).rows[0].value
  await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE')
  try {
    const cut=sql.indexOf('-- Ledger extension')
    if(cut<0)throw Error('LEDGER')
    await client.query(sql.slice(0,cut))
    const before=await fingerprint()
    await client.query(sql.slice(cut))
    if(!before||before!==await fingerprint())throw Error('AUTHORITY_DRIFT')
    const result=await client.query(`SELECT document IS NOT NULL AND revision ~ '^[0-9a-f]{64}$' AS compact
      FROM orgmaster_core.read_current_governance_document_v1()`)
    if(result.rowCount!==1||!result.rows[0].compact)throw Error('MISSING_PROJECTION')
    await client.query('INSERT INTO orgmaster_core.staging_schema_migrations(version,name,source_sha256,source_revision) VALUES($1,$2,$3,$4)',[version,name,checksum,revision])
    await client.query(action==='apply'?'COMMIT':'ROLLBACK')
    return {action,compact:true,sameAuthority:true}
  } catch(error) {
    await client.query('ROLLBACK').catch(()=>{})
    throw error
  }
}

// Production SQL only. 009 already installed the private administration reader.
// 113's session and PDM rewrites are independent of the two portal readers.
export function stagingPortal() {
  const name='020_dev075_staging_portal_readers'
  const guard=read('staging/'+name)
  const scope=read('092_dev057_projet_scoped_principal_admission')
  const reuse=read('113_dev057_login_statement_reuse')
  // Adapt 092 on the private copy only. The STG administration view and
  // existing publication/account evaluators must not be replaced.
  const native=section(scope,'scoped_native text := $native$','$native$;')
  const adapt=section(scope,'prior := grants;',"RAISE EXCEPTION 'PROJET_ADMIN_GRANTS_PREDECESSOR_DRIFT';")
  const portal=section(read('104_dev057_principal_portal_visibility'),'DO $ordinary$','TO jenfu_platform_runtime;')
  const anchor='original_name text; reader text;'
  if(portal.split(anchor).length!==2)throw Error('Unexpected admin source')
  const session="    'orgmaster_core.read_session_principals_for_principal_v1(text)'::regprocedure,\n"
  const shared=section(reuse,'DO $shared$','$shared$;')
  if(shared.split(session).length!==2)throw Error('Unexpected session dependency')
  const ddl=[
    section(scope,'DO $scope$','$mapping$;'),
    section(read('096_dev057_target_login_readers'),'CREATE FUNCTION orgmaster_contract.read_portal_target_visibility_v1','TO jenfu_platform_runtime;'),
    section(read('097_dev057_scoped_user_directory'),'DO $batch$','orgmaster_core.read_user_directory_profiles_batch_v1(text[]) FROM PUBLIC;'),
    portal.replace(anchor,()=>anchor+' prior text; grants text:=body; '+native)
      .replace('BEGIN\n  IF strpos(body,source)=0',()=>`BEGIN
  ${adapt}
  END IF;
  body:=replace(grants,'JOIN native ON',scoped_native);
  IF strpos(body,source)=0`),
    // The private 092 fragment hasn't been round-tripped through pg_get_viewdef.
    section(reuse,'DO $admin$','$admin$;').replace(
      "grants.grant_payload ->> 'principalId'::text, NULL::text, NULL::text, false",
      "grants.grant_payload->>'principalId',NULL,NULL,false"),
    shared.replace(session,''),
    section(reuse,'DO $target$','$target$;')
  ].join('\n')
  const marker="DO $$ BEGIN RAISE EXCEPTION 'STAGING_PORTAL_REQUIRES_OWNER_BUNDLE'; END $$;"
  if(guard.split(marker).length!==2)throw Error('Invalid STG portal guard')
  const sql=guard.replace(marker,()=>ddl)
  return {sql,checksum:createHash('sha256').update(sql).digest('hex'),name:name+'.sql',version:'dev075-staging-portal-020'}
}

// No application can see these names before a coordinated cutover.
// Compare both directions including duplicates, returning no identity or grants.
export async function applyStagingPortal(client,bundle,revision,action='rehearse') {
  if(!['rehearse','apply'].includes(action)||!/^[0-9a-f]{40}$/.test(revision))throw Error('INPUT')
  const {sql,checksum}=bundle
  if((await import('node:crypto')).createHash('sha256').update(sql).digest('hex')!==checksum)throw Error('INPUT')
  const snapshot=async()=> (await client.query(`
    SELECT encode(sha256(convert_to(jsonb_build_array(
      (SELECT jsonb_agg(to_jsonb(m) ORDER BY to_jsonb(m)) FROM orgmaster_contract.v_active_principal_mappings_v1 m),
      (SELECT jsonb_agg(to_jsonb(v) ORDER BY to_jsonb(v)) FROM orgmaster_contract.v_portal_app_visibility_v1 v),
      (SELECT jsonb_agg(to_jsonb(g) ORDER BY to_jsonb(g)) FROM orgmaster_contract.read_ai_pdm_principal_effective_grants_v6() g)
    )::text,'UTF8')),'hex') AS value`)).rows[0].value
  await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE')
  try {
    const cut=sql.indexOf('-- Ledger extension')
    if(cut<0)throw Error('LEDGER')
    await client.query(sql.slice(0,cut))
    const before=await snapshot()
    await client.query(sql.slice(cut))
    if(!before||before!==await snapshot())throw Error('AUTHORITY_DRIFT')
    const result=await client.query(`
      WITH ids AS MATERIALIZED (
        SELECT DISTINCT principal_id,principal_issuer,principal_subject
        FROM orgmaster_contract.v_active_principal_mappings_v1
      ), old AS MATERIALIZED (
        SELECT i.principal_id,v.application_id,v.principal_issuer,v.principal_subject,v.assignment_version,v.visibility_state
        FROM ids i JOIN orgmaster_contract.v_portal_app_visibility_v1 v USING(principal_issuer,principal_subject)
      ), scoped AS MATERIALIZED (
        SELECT i.principal_id,v.* FROM ids i CROSS JOIN LATERAL
          orgmaster_contract.read_portal_principal_visibility_v1(i.principal_id,i.principal_issuer,i.principal_subject) v
      )
      SELECT EXISTS(SELECT FROM old) AND NOT EXISTS(
        (TABLE old EXCEPT ALL TABLE scoped) UNION ALL (TABLE scoped EXCEPT ALL TABLE old)
      ) AS equivalent,
      NOT EXISTS(SELECT FROM (SELECT DISTINCT principal_id FROM ids) i
        CROSS JOIN (VALUES ('ai-pdm'),('financial-management-system'),('grease-trap')) app(id)
        CROSS JOIN LATERAL orgmaster_contract.read_portal_target_visibility_v1(i.principal_id,app.id) t
        WHERE t.application_id IS DISTINCT FROM app.id OR t.authorization_version IS NULL
          OR t.authorization_version !~ '^[0-9a-f]{64}$' OR t.visibility_state IS DISTINCT FROM 'visible') AS valid`)
    if(!result.rows[0].equivalent||!result.rows[0].valid)throw Error('AUTHORITY_DRIFT')
    await client.query('INSERT INTO orgmaster_core.staging_schema_migrations(version,name,source_sha256,source_revision) VALUES($1,$2,$3,$4)',[bundle.version,bundle.name,checksum,revision])
    await client.query(action==='apply'?'COMMIT':'ROLLBACK')
    return {action,...result.rows[0],sameAuthority:true}
  } catch(error) {
    await client.query('ROLLBACK').catch(()=>{})
    throw error
  }
}

// Keep STG's lifecycle and special-grant policy. Reuse only the owner
// employee projection, statement-local native checks and compact input.
export function stagingPdmReaders() {
  const name='021_dev075_staging_pdm_readers'
  const guard=read('staging/'+name)
  const inputs=read('115_dev057_current_governance_inputs')
  const reuse=read('113_dev057_login_statement_reuse')
  const login=read('121_dev057_login_publication_inputs')
  const readers=section(login,'DO $readers$','END LOOP;')
  const prefix=readers.indexOf('  FOREACH reader')
  const suffix=readers.indexOf('    body:=pg_get_functiondef(reader);')
  if(prefix<0||suffix<=prefix)throw Error('PDM reader source drift')
  const ddl=[
    section(inputs,'LOCK TABLE orgmaster_core.persistence_authority','LOCK TABLE orgmaster_core.persistence_artifacts IN SHARE ROW EXCLUSIVE MODE;'),
    section(inputs,'CREATE TABLE orgmaster_core.current_employee_status_v1','$point$;'),
    section(reuse,'DO $pdm$','$pdm$;'),
    readers.slice(0,prefix)+"  reader:='orgmaster_core.evaluate_pdm_grants_v1(text,text,boolean,timestamptz,boolean)'::regprocedure;\n"+
      readers.slice(suffix,readers.indexOf('END LOOP;'))+'END;\n$readers$;'
  ].join('\n')
  const marker="DO $$ BEGIN RAISE EXCEPTION 'STAGING_PDM_REQUIRES_OWNER_BUNDLE'; END $$;"
  if(guard.split(marker).length!==2)throw Error('Invalid STG PDM guard')
  const sql=guard.replace(marker,()=>ddl)
  return {sql,checksum:createHash('sha256').update(sql).digest('hex'),name:name+'.sql',version:'dev075-staging-pdm-021'}
}

// STG has the batch candidates but lacked the versioned relationship reader.
// Keep this dependency private to the owner's trigger. No new runtime grants.
export function stagingRelationshipFence() {
  const name='022_dev075_staging_relationship_fence'
  const guard=read('staging/'+name)
  const marker="DO $$ BEGIN RAISE EXCEPTION 'STAGING_RELATIONSHIP_REQUIRES_OWNER_BUNDLE'; END $$;"
  if(guard.split(marker).length!==2)throw Error('Invalid STG relationship guard')
  const reader=section(read('115_dev057_current_governance_inputs'),
    'CREATE OR REPLACE FUNCTION orgmaster_contract.read_principal_employee_relationships_v1(', '$function$;')
  const fence=section(read('146_dev075_batch_relationship_fence'),'DO $fence$', '$fence$;')
  const sql=guard.replace(marker,()=>[
    reader.replace('CREATE OR REPLACE FUNCTION','CREATE FUNCTION'),
    'REVOKE ALL ON FUNCTION orgmaster_contract.read_principal_employee_relationships_v1(text[]) FROM PUBLIC,jenfu_orgmaster_runtime;',
    fence,
  ].join('\n'))
  return {sql,checksum:createHash('sha256').update(sql).digest('hex'),name:name+'.sql',version:'dev075-staging-relationship-022'}
}

// Assemble only missing directory readers. Do not change assignments or replace
// STG's existing account, session, projection and revocation functions.
export function stagingDirectory() {
  const name='023_dev075_staging_user_directory'
  const guard=read('staging/'+name)
  const inputs=read('115_dev057_current_governance_inputs')
  const reuse=read('120_dev057_directory_relationship_reuse')
  const migration=read('097_dev057_scoped_user_directory')
  function privateReader(source,signature,end) {
    const fn='orgmaster_core.'+signature.split('(')[0]
    const start=source.includes('CREATE FUNCTION '+fn+'(')?'CREATE FUNCTION ':'CREATE OR REPLACE FUNCTION '
    const body=section(source,start+fn+'(',end).replace(start,'CREATE FUNCTION ')
    return body+'\nREVOKE ALL ON FUNCTION orgmaster_core.'+signature+' FROM PUBLIC,jenfu_orgmaster_runtime;'
  }
  const ddl=[
    privateReader(read('110_dev057_directory_display_metadata'),'read_user_directory_metadata_batch_v1(text[])','$metadata$;'),
    privateReader(inputs,'current_session_admin_v1(text)','$function$;')
      .replace('orgmaster_core.v_current_workspace_employees_v1 employee','orgmaster_core.current_employee_status_v1 employee'),
    privateReader(inputs,'current_session_employees_v1(text[])','$employees$;'),
    privateReader(inputs,'read_user_directory_orgmaster_principals_v1()','$all$;'),
    privateReader(inputs,'current_fms_authority_v2(text,boolean)','$function$;'),
    privateReader(inputs,'current_directory_fms_v4()','$directory_fms$;'),
    privateReader(reuse,'directory_active_profiles_v1()','$profiles$;'),
    privateReader(reuse,'directory_pdm_eligibility_v1(jsonb)','$function$;')
      .replace('orgmaster_core.read_administration_publication_v1()','orgmaster_core.login_publication_v1()'),
    privateReader(reuse,'read_directory_pdm_principals_v1()','$pdm$;'),
    privateReader(reuse,'read_user_directory_v2(jsonb,text)','$function$;'),
    ...['orgmaster_core.read_user_directory_v2(jsonb,text)','orgmaster_contract.read_principal_employee_relationships_v1(text[])']
      .map(fn=>section(migration,'GRANT EXECUTE ON FUNCTION '+fn,' TO jenfu_orgmaster_runtime;'))
  ].join('\n')
  const marker="DO $$ BEGIN RAISE EXCEPTION 'STAGING_DIRECTORY_REQUIRES_OWNER_BUNDLE'; END $$;"
  if(guard.split(marker).length!==2)throw Error('Invalid STG directory guard')
  const sql=guard.replace(marker,()=>ddl)
  return {sql,checksum:createHash('sha256').update(sql).digest('hex'),name:name+'.sql',version:'dev075-staging-directory-023'}
}

export function stagingPortalAdmin(){
  const name='024_dev075_staging_portal_admin'
  const guard=read('staging/'+name)
  const marker="DO $$ BEGIN RAISE EXCEPTION 'STAGING_PORTAL_ADMIN_REQUIRES_OWNER_BUNDLE'; END $$;"
  const portal=section(read('138_dev070_unified_platform_super_admin'),'DO $portal$','END $portal$;')
  const anchor="  body:=rtrim(old_sql,"
  if(guard.split(marker).length!==2||portal.split(anchor).length!==2)throw Error('Unexpected portal source')
  const rejectRepeat="  IF strpos(old_sql,'super_admin_for_app_v1')>0 THEN RAISE EXCEPTION 'STAGING_PORTAL_ADMIN_ALREADY_PRESENT'; END IF;"
  const sql=guard.replace(marker,()=>portal.replace(anchor,()=>rejectRepeat+'\n'+anchor))
  return {sql,checksum:createHash('sha256').update(sql).digest('hex'),name:name+'.sql',version:'dev075-staging-portal-admin-024'}
}

export function stagingAdminReader(){
  const name='025_dev075_staging_admin_reader'
  const guard=read('staging/'+name)
  const marker="DO $$ BEGIN RAISE EXCEPTION 'STAGING_ADMIN_READER_REQUIRES_OWNER_BUNDLE'; END $$;"
  const grant=section(read('106_dev070_scoped_administration_identity'),
    'GRANT EXECUTE ON FUNCTION orgmaster_contract.read_ai_pdm_active_principal_accounts_v1(text)','TO jenfu_orgmaster_runtime;')
  if(guard.split(marker).length!==2)throw Error('Unexpected administration reader guard')
  const sql=guard.replace(marker,()=>grant)
  return {sql,checksum:createHash('sha256').update(sql).digest('hex'),name:name+'.sql',version:'dev075-staging-admin-reader-025'}
}

// Additive pilot preparation. Leave v1 ACLs and role publication unchanged
// until the old writer is drained. Never replay 126, 127 or 134 here.
export function stagingErpReaders(){
  const name='026_dev075_staging_erp_readers'
  const guard=read('staging/'+name)
  const marker="DO $$ BEGIN RAISE EXCEPTION 'STAGING_ERP_READERS_REQUIRES_OWNER_BUNDLE'; END $$;"
  if(guard.split(marker).length!==2)throw Error('Unexpected ERP reader guard')
  const body=path=>{
    const parts=read(path).split("SET LOCAL statement_timeout='30s';")
    if(parts.length!==2||!parts[1].trimEnd().endsWith('COMMIT;'))throw Error('ERP transaction drift: '+path)
    return parts[1].trimEnd().slice(0,-7)
  }
  const acl=body('136_dev057_erp_r32_reader')
  const boundary=acl.split('$guard$;')
  if(boundary.length!==2)throw Error('ERP role guard drift')
  const bundle=[
    boundary[0]+'$guard$;',
    `-- USAGE must not unlock inherited or PUBLIC access to unrelated contracts.
DO $isolation$
DECLARE reader constant name := 'jenfu_erp_authority_reader';
BEGIN
  IF has_schema_privilege(reader,'orgmaster_core','USAGE')
    OR has_schema_privilege(reader,'orgmaster_contract','CREATE')
    OR EXISTS (SELECT FROM pg_proc p WHERE p.pronamespace='orgmaster_contract'::regnamespace
               AND has_function_privilege(reader,p.oid,'EXECUTE'))
    OR EXISTS (SELECT FROM pg_class c WHERE c.relnamespace='orgmaster_contract'::regnamespace
               AND c.relkind IN ('r','p','v','m','f')
               AND (has_table_privilege(reader,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
                    OR has_any_column_privilege(reader,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')))
    OR EXISTS (SELECT FROM pg_class c WHERE c.relnamespace='orgmaster_contract'::regnamespace
               AND CASE WHEN c.relkind='S' THEN has_sequence_privilege(reader,c.oid,'USAGE,SELECT,UPDATE') ELSE false END)
  THEN RAISE EXCEPTION 'STAGING_ERP_READERS_UNEXPECTED_ACCESS'; END IF;
END $isolation$;`,
    'GRANT USAGE ON SCHEMA orgmaster_contract TO jenfu_erp_authority_reader;',
    body('128_dev057_erp_admin_authority'),
    body('130_dev057_erp_sensitive_definition'),
    body('131_dev057_erp_ratification_immutable'),
    body('133_dev057_erp_appointment_binding'),
    section(read('138_dev070_unified_platform_super_admin'),'DO $erp$','END $erp$;'),
    // ERP authoritySql checks an existing platform grant even for ordinary logins.
    'GRANT EXECUTE ON FUNCTION orgmaster_contract.read_platform_super_admin_v1(text,text,text) TO jenfu_erp_authority_reader;',
    boundary[1],
  ].join('\n')
  const sql=guard.replace(marker,()=>bundle)
  return {sql,checksum:createHash('sha256').update(sql).digest('hex'),name:name+'.sql',version:'dev075-staging-erp-readers-026'}
}
