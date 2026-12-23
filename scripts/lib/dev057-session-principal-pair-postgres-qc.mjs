import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { captureSessionPrincipalBaseline, verifySessionPrincipalPairState,
  verifySessionPrincipalMigrationBoundary, verifySessionAdministrationProjection, verifySessionPrincipalPairOutcomes } from './dev057-session-principal-pair-cases.mjs'

const section = (source, begin, end) => {
  const start = source.indexOf(begin), stop = source.indexOf(end, start + begin.length)
  assert(start >= 0 && stop > start, `source fragment drift: ${begin}`)
  return source.slice(start, stop)
}
const block = (source, tag) => section(source, `DO $${tag}$`, `$${tag}$;`) + `$${tag}$;`
const fn = (source, name, tag = 'fn') => {
  const begin = source.indexOf(`CREATE FUNCTION ${name}`), end = source.indexOf(`$${tag}$;`, begin)
  assert(begin >= 0 && end > begin, `source function drift: ${name}`)
  return source.slice(begin, end + tag.length + 3)
}

// Future forward migrations touching canonical definitions must enter this
// fixture's actual-source composition. Calls/ordinary private clones do not
// require a new entry. This lives with the fixture, not a parallel registry.
export function assertSessionCanonicalSourceCoverageEntries(entries) {
  const covered = new Set(['022','026','044','073','075','077','082','083','092','095','104','114','115','120'])
  const canonical = String.raw`orgmaster_(?:core|contract)\.(?:v_orgmaster_session_principals_v2|read_orgmaster_session_principals_administration_v1|read_application_administrator_grants_v1|read_platform_administrator_grants_v1|v_effective_administrative_grants_v1)\b`
  const definition = new RegExp(String.raw`(?:CREATE(?: OR REPLACE)?|ALTER)\s+(?:VIEW|FUNCTION)\s+${canonical}`, 'iu')
  const deparse = new RegExp(String.raw`pg_get_(?:functiondef|viewdef)\s*\(\s*'${canonical}`, 'iu')
  for (const {file,source} of entries) {
    // Recognize the repository's conventional literal deparse→EXECUTE rewrite.
    // This does not claim to analyze arbitrary computed SQL or variable aliases.
    const changesDefinition = definition.test(source) || (deparse.test(source) && /\bEXECUTE\b/iu.test(source))
    if (changesDefinition) assert(covered.has(file.slice(0, 3)), `SESSION_CANONICAL_FIXTURE_SOURCE_UNCOVERED:${file}: update the native canonical fixture before accepting a new producer definition`)
  }
}

export async function assertSessionCanonicalSourceCoverage(root) {
  const entries = []
  for (const file of (await readdir(path.join(root, 'db/migrations'))).filter(file => /^\d{3}_.+\.sql$/u.test(file))) {
    entries.push({file,source:await readFile(path.join(root, 'db/migrations', file), 'utf8')})
  }
  assertSessionCanonicalSourceCoverageEntries(entries)
}

/** Actual canonical SQL and 111; only mapping/typed-account/epoch inputs are
 * explicit ABI fixtures. No sibling owner or provider equivalence is claimed.
 * Invoked only inside the existing verified disposable CI database boundary. */
export async function verifySessionPrincipalPairContract({ admin, root }) {
  await assertSessionCanonicalSourceCoverage(root)
  const source = {}
  for (const [version, file] of Object.entries({
    '026':'026_dev057_session_principal_policy_path.sql', '044':'044_dev070_administration_projection_v1.sql',
    '050':'050_dev070_administrative_definitions_v2.sql', '075':'075_dev059_administration_lifecycle_application_scope.sql',
    '077':'077_dev070_full_application_admin.sql', '082':'082_dev070_application_admin_full_compatibility.sql',
    '083':'083_dev070_scoped_administration_admission.sql', '092':'092_dev057_projet_scoped_principal_admission.sql',
    '095':'095_dev057_erp_administration_catalog.sql', '101':'101_dev057_session_admission_snapshot.sql',
    '104':'104_dev057_principal_portal_visibility.sql', '111':'111_dev057_scoped_session_principal.sql',
    '114':'114_dev057_directory_login_inputs.sql',
    '115':'115_dev057_current_governance_inputs.sql',
    '120':'120_dev057_directory_relationship_reuse.sql',
    '121':'121_dev057_login_publication_inputs.sql',
  })) source[version] = (await readFile(path.join(root, 'db/migrations', file), 'utf8')).replaceAll('\r\n','\n')
  await admin.query(`CREATE SCHEMA orgmaster_core AUTHORIZATION jenfu_orgmaster_migrator;
    CREATE SCHEMA orgmaster_contract AUTHORIZATION jenfu_orgmaster_migrator;
    CREATE SCHEMA platform_contract; GRANT USAGE ON SCHEMA platform_contract TO jenfu_orgmaster_migrator;
    CREATE SCHEMA ai_pdm_contract; GRANT USAGE ON SCHEMA ai_pdm_contract TO jenfu_orgmaster_migrator;
    CREATE TABLE ai_pdm_contract.v_application_role_catalog_v3(stable_role_id text,role_code text,role_definition_hash text,role_status text,subject_kind text,assignable boolean);
    CREATE TABLE ai_pdm_contract.v_role_policy_publications_v1(catalog_version text,catalog_sha256 text,stable_role_id text,role_definition_hash text);
    GRANT SELECT ON ALL TABLES IN SCHEMA ai_pdm_contract TO jenfu_orgmaster_migrator;
    SET ROLE jenfu_orgmaster_migrator;
    GRANT USAGE ON SCHEMA orgmaster_contract TO jenfu_orgmaster_runtime;
    CREATE TABLE orgmaster_core.persistence_batches(id uuid PRIMARY KEY,status text);
    CREATE TABLE orgmaster_core.persistence_authority(singleton boolean PRIMARY KEY,active_batch_id uuid);
    CREATE TABLE orgmaster_core.persistence_artifacts(batch_id uuid,artifact_key text,artifact_kind text,payload jsonb,canonical_sha256 text);
    CREATE TABLE orgmaster_core.pair_fixture_mappings(contract_version text,principal_issuer text,principal_subject text,
      principal_id text,employee_id text,employee_status text,mapping_version bigint,published_at timestamptz);
    CREATE VIEW orgmaster_contract.v_active_principal_mappings_v1 AS SELECT * FROM orgmaster_core.pair_fixture_mappings;
    CREATE VIEW orgmaster_contract.v_active_principal_accounts_v1 AS SELECT mapping.*,'human_personal'::text account_type
      FROM orgmaster_core.pair_fixture_mappings mapping;
    CREATE FUNCTION orgmaster_core.read_employee_mappings_at_v1(p text,at timestamptz,publication boolean)
      RETURNS SETOF orgmaster_contract.v_active_principal_mappings_v1 LANGUAGE sql STABLE SET search_path=pg_catalog
      AS $$ SELECT * FROM orgmaster_core.pair_fixture_mappings WHERE p IS NULL OR principal_id=p $$;
    CREATE FUNCTION orgmaster_core.read_ai_pdm_principal_accounts_v1(p text,i text,s text,unmapped boolean)
      RETURNS SETOF orgmaster_contract.v_active_principal_accounts_v1 LANGUAGE sql STABLE SET search_path=pg_catalog
      AS $$ SELECT * FROM orgmaster_contract.v_active_principal_accounts_v1 WHERE p IS NULL OR principal_id=p $$;
    CREATE FUNCTION orgmaster_contract.read_active_principal_mappings_v2() RETURNS SETOF orgmaster_contract.v_active_principal_mappings_v1
      LANGUAGE sql STABLE SET search_path=pg_catalog AS $$ SELECT * FROM orgmaster_core.read_employee_mappings_at_v1(NULL,CURRENT_TIMESTAMP,false) $$;
    CREATE OR REPLACE VIEW orgmaster_contract.v_active_principal_mappings_v1 AS SELECT * FROM orgmaster_contract.read_active_principal_mappings_v2();
    CREATE VIEW orgmaster_core.v_current_workspace_employees_v1 AS SELECT DISTINCT employee_id,employee_status
      FROM orgmaster_core.pair_fixture_mappings;
    CREATE TABLE orgmaster_core.principal_subjects_v2(principal_issuer text,principal_subject text,principal_id text);
    CREATE TABLE orgmaster_core.managed_daily_identities(principal_id text,auth_issuer text,auth_subject text);
    CREATE TABLE orgmaster_core.principal_lifecycle_events_v2(event_id uuid,created_at timestamptz);
    CREATE TABLE orgmaster_core.principal_lifecycle_delivery_v2(event_id uuid,status text);
    CREATE VIEW orgmaster_contract.v_principal_lifecycle_targets_v2 AS SELECT NULL::text event_id,NULL::text principal_id WHERE false;
    CREATE FUNCTION orgmaster_core.lifecycle_blocks_application_v1(uuid,text,text) RETURNS boolean LANGUAGE sql AS 'SELECT true';
    CREATE TABLE orgmaster_core.app_sessions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),app_id text DEFAULT 'orgmaster',
      principal_id text,employee_id text,identity_issuer text,identity_subject text,issued_at timestamptz DEFAULT clock_timestamp(),
      expires_at timestamptz DEFAULT clock_timestamp()+interval '1 hour',revoked_at timestamptz,session_schema_version integer DEFAULT 2,
      epoch_kind text DEFAULT 'principal');
    CREATE TABLE orgmaster_core.administration_session_fences_v1(principal_id text PRIMARY KEY,last_event_id uuid);
    RESET ROLE;
    CREATE FUNCTION platform_contract.read_principal_auth_state_v3(p text) RETURNS TABLE(principal_id text,auth_epoch bigint,revoked_before timestamptz)
      LANGUAGE sql AS $$ SELECT p,0::bigint,NULL::timestamptz $$;
    GRANT EXECUTE ON FUNCTION platform_contract.read_principal_auth_state_v3(text) TO jenfu_orgmaster_migrator;
    SET ROLE jenfu_orgmaster_migrator;`)
  for (const table of ['principal_owners_v2','principal_ownership_reservations','principal_identity_reservations',
    'managed_identity_observations','managed_identity_admission_authority','managed_identity_lifecycle_outbox',
    'projed_employee_links_v1','projed_principal_admissions','application_admin_definition_transitions_v1','administrative_command_receipts_v1']) {
    await admin.query(`CREATE TABLE orgmaster_core.${table}(fixture text)`)
  }
  await admin.query(fn(source['092'], 'orgmaster_core.governance_versions_for_id_v1(p_versions jsonb,p_policy_id text)', 'versions'))
  await admin.query(fn(source['044'], 'orgmaster_core.read_administration_publication_v1()'))
  await admin.query(fn(source['044'], 'orgmaster_core.administrative_catalog_current_v1(p_application text,p_binding jsonb)'))
  await admin.query(section(source['050'], 'CREATE FUNCTION orgmaster_core.administrative_definition_current_v2', 'DO $writer_definition$'))
  await admin.query(fn(source['077'], 'orgmaster_core.full_access_definition_v1(app text, binding jsonb)', 'full'))
  await admin.query(section(source['026'], 'CREATE OR REPLACE VIEW orgmaster_contract.v_orgmaster_session_principals_v2', 'ALTER VIEW'))
  await admin.query(section(source['077'], 'CREATE OR REPLACE VIEW orgmaster_core.v_effective_administrative_grants_v1', '-- v4 consumers'))
  await admin.query(section(source['044'], 'CREATE VIEW orgmaster_contract.v_platform_administrator_grants_v1', 'CREATE FUNCTION orgmaster_contract.read_administration_state_v1'))
  await admin.query(block(source['044'], 'session_projection'))
  const narrow = section(source['044'], ' definition:=pg_get_viewdef', ' END LOOP;')
  await admin.query(`DO $narrow$ DECLARE item record;definition text;columns text;BEGIN
    FOR item IN SELECT * FROM (VALUES
      ('v_application_administrator_grants_v1','read_application_administrator_grants_v1','jenfu_orgmaster_runtime'),
      ('v_platform_administrator_grants_v1','read_platform_administrator_grants_v1','jenfu_orgmaster_runtime'),
      ('v_orgmaster_session_principals_v2','read_orgmaster_session_principals_administration_v1','jenfu_orgmaster_runtime'))
      readers(view_name,function_name,readers) LOOP ${narrow} END LOOP;END;$narrow$`)
  const rootSuffix = section(source['077'], '$session$', '$session$)').slice('$session$'.length)
  await admin.query(`DO $root$ DECLARE body text;BEGIN SELECT prosrc INTO STRICT body FROM pg_proc
    WHERE oid='orgmaster_contract.read_orgmaster_session_principals_administration_v1()'::regprocedure;
    EXECUTE replace(pg_get_functiondef('orgmaster_contract.read_orgmaster_session_principals_administration_v1()'::regprocedure),body,
      '('||regexp_replace(body,';\\s*$','')||') UNION '||${"'"} ${rootSuffix.replaceAll("'", "''")} ${"'"}); END;$root$`)
  // Install each later actual effective-grants transformation, omitting only
  // unrelated command/Portal/cross-owner objects from their enclosing blocks.
  await installSessionAdminReaders(admin,source)
  await admin.query(fn(source['075'], 'orgmaster_core.admit_session_after_administration_v1()', 'admit'))
  await admin.query('CREATE TRIGGER admit_session_after_administration BEFORE INSERT ON orgmaster_core.app_sessions FOR EACH ROW EXECUTE FUNCTION orgmaster_core.admit_session_after_administration_v1(); RESET ROLE')
  await admin.query(source['101'])
  await admin.query('RESET ROLE')

  const batch = randomUUID(), issuer = 'https://session-pair.fixture.invalid', stamp = '2020-01-01T00:00:00.000Z'
  const principals = ['local','legacy','org','root','external','denied'].map(name => 'pair-'+name)
  for (const principal of principals) {
    await admin.query(`INSERT INTO orgmaster_core.pair_fixture_mappings VALUES('organization.active-principal.v1',$1,$2,$2,$3,'active',1,$4)`, [issuer,principal,'employee-'+principal,stamp])
    if (principal !== 'pair-legacy') await admin.query('INSERT INTO orgmaster_core.principal_subjects_v2 VALUES($1,$2,$2)',[issuer,principal])
  }
  const bindings = JSON.parse(await readFile(path.join(root,'contracts/orgmaster-administration/v2/administrative-definitions.json'),'utf8')).definitions
  const binding = app => { const d=bindings.find(d=>d.applicationId===app); assert(d);return {catalogVersion:d.definitionVersion,stableRoleId:d.profileId,contentSha256:d.definitionSha256,roleDefinitionHash:d.definitionSha256} }
  const grant = (principal,app) => ({id:randomUUID(),principalId:principal,employeeId:'employee-'+principal,status:'active',subjectKind:'principal',basis:'manual',
    roleCode:app?'application_system_admin':'platform_super_admin',applicationId:app,scope:{kind:app?'global':'platform'},validFrom:stamp,validTo:null,catalogBinding:app?binding(app):null})
  const publication = {id:'pair-publication',kind:'assignment-governance-v3',versionNumber:1,publishedAt:stamp,policy:{
    applications:[{id:'orgmaster',status:'active'},{id:'ai-pdm',status:'active'}],applicationRoles:[{id:'pair-org-role',applicationId:'orgmaster',status:'active'}],
    roleAssignments:['pair-local','pair-legacy'].map(principal=>({employeeId:'employee-'+principal,applicationId:'orgmaster',roleId:'pair-org-role',status:'active',validFrom:stamp,validTo:null})),
    identityLinks:[{principalId:'pair-legacy',issuer,subject:'pair-legacy'}],administration:{contractVersion:'orgmaster.administration-policy.v1',version:1,
      grants:[grant('pair-org','orgmaster'),grant('pair-root',null),grant('pair-external','ai-pdm')]}},externalRoleCatalogs:[]}
  const document = {schemaVersion:3,activePolicyVersionId:publication.id,publishedVersions:[publication]}
  await admin.query("INSERT INTO orgmaster_core.persistence_batches VALUES($1,'active')",[batch])
  await admin.query('INSERT INTO orgmaster_core.persistence_authority VALUES(true,$1)',[batch])
  await admin.query(`INSERT INTO orgmaster_core.persistence_artifacts VALUES($1,'orgmaster-governance.v3.json','governance',$2,repeat('a',64))`,[batch,JSON.stringify(document)])
  const externalBinding=binding('ai-pdm')
  await admin.query("INSERT INTO ai_pdm_contract.v_application_role_catalog_v3 VALUES($1,'application_system_admin',$2,'active','principal',false)",[externalBinding.stableRoleId,externalBinding.roleDefinitionHash])
  await admin.query('INSERT INTO ai_pdm_contract.v_role_policy_publications_v1 VALUES($1,$2,$3,$4)',[externalBinding.catalogVersion,externalBinding.contentSha256,externalBinding.stableRoleId,externalBinding.roleDefinitionHash])
  const baseline = await captureSessionPrincipalBaseline(admin)
  assert.equal(baseline.tuples.length,5,'fixture must exercise ordinary, policy-only legacy, Org admin, root and external AI-only paths')
  await admin.query(source['111']);await admin.query('RESET ROLE')
  await verifySessionPrincipalMigrationBoundary(admin,baseline)
  await verifySessionAdministrationProjection(admin,principals)
  const result = await verifySessionPrincipalPairState(admin,{deniedPairs:[{issuer,subject:'pair-denied'},{issuer,subject:'unknown'}]})
  const { prepareDirectoryQualificationContract } = await import('./dev057-directory-qualification-postgres-qc.mjs')
  const directory = await prepareDirectoryQualificationContract({admin,root})
  // This isolated ABI fixture supplies mapping/account rows. Apply the real
  // admin and version-selection blocks to the 111/112 session and directory
  // readers before running the ambiguity, revocation and denial scenarios.
  await admin.query('SET ROLE jenfu_orgmaster_migrator')
  try {
    await admin.query(block(source['114'],'grant_accounts'))
    await admin.query(block(source['114'],'selected_version'))
  } finally { await admin.query('RESET ROLE') }
  // The component owns only the identity ABI. Full native mapping, admission,
  // directory and Portal definitions are tested against the restored cluster.
  const current = section(source['115'],'BEGIN;',
    'CREATE OR REPLACE FUNCTION orgmaster_core.read_native_employee_mappings_batch_v1(')
  await admin.query(current+'COMMIT;')
  const beforeReuse = await captureSessionPrincipalBaseline(admin)
  assert.deepEqual(beforeReuse.tuples.map(row=>JSON.stringify(row)).sort(),baseline.tuples.map(row=>JSON.stringify(row)).sort())
  // Keep the real status table, refresh triggers, session reader rewrite and
  // canonical grant view. Only the two native mapping providers are outside
  // this ABI fixture. Their full definitions run on the restored PG18 data.
  const employee = block(source['120'],'employee')
  const providers = [
    'read_employee_mapping_candidates_v1(text,timestamptz,boolean)',
    'read_employee_mapping_candidates_batch_v1(text[],timestamptz,boolean)',
  ].map(name=>",\n    'orgmaster_core."+name+"'::regprocedure").join('')
  assert.ok(employee.includes(providers) && employee.includes("'orgmaster_core.current_session_admin_v1(text)'::regprocedure"))
  const canonical = section(source['120'],'CREATE OR REPLACE VIEW orgmaster_core.v_effective_administrative_grants_v1',
    'CREATE FUNCTION orgmaster_core.directory_active_profiles_v1()')
  await admin.query('BEGIN; SET LOCAL ROLE jenfu_orgmaster_migrator;\n' +
    employee.replace(providers,'') + '\n' + canonical + '\nCOMMIT;')
  // Exercise 121's actual rebuild and trigger on top of canonical 120. The
  // Portal and mapping providers outside this ABI run on the native restore.
  const readers=block(source['121'],'readers')
  const catalog=readers.replace(section(readers,'  FOREACH reader','  -- The OrgMaster catalog'),'')
  await admin.query(section(source['121'],'BEGIN;','ALTER FUNCTION orgmaster_core.read_employee_mapping_candidates_v1')+catalog+'COMMIT;')
  const checkLogin = async expected => {
    const input = (await admin.query('SELECT orgmaster_core.login_publication_v1() active')).rows[0].active
    const {id,kind,versionNumber,publishedAt,policy} = structuredClone(expected)
    delete policy.identityLinks
    delete policy.principalAdmissions
    assert.deepEqual(input,{id,kind,versionNumber,publishedAt,policy})
  }
  await checkLogin(publication)
  const after = await captureSessionPrincipalBaseline(admin)
  assert.deepEqual(after.tuples.map(row=>JSON.stringify(row)).sort(),baseline.tuples.map(row=>JSON.stringify(row)).sort())
  const cases = []
  const outcomePairs = [{issuer,subject:'pair-local'},{issuer,subject:'pair-legacy'},{issuer,subject:'unknown'},
    {issuer:'',subject:''},{issuer:null,subject:null}]
  const verify = async label => {
    await verifySessionPrincipalPairState(admin)
    await verifySessionAdministrationProjection(admin,principals)
    await verifySessionPrincipalPairOutcomes(admin,outcomePairs)
    await directory.verifyCurrent(label)
    cases.push(label)
    console.log(JSON.stringify({check:'DEV057-session-pair-differential',label,result:'PASS'}))
  }
  const publish = async () => admin.query(`UPDATE orgmaster_core.persistence_artifacts SET payload=$1
    WHERE batch_id=$2 AND artifact_key='orgmaster-governance.v3.json'`,[JSON.stringify(document),batch])
  await verify('ordinary, policy-only legacy, v1 Org admin, root and external AI-only')
  // In this fixture the employee view reads the ABI rows. Refresh it via
  // the actual 115 authority trigger, never by editing the derived table.
  for (const status of ['inactive','active']) {
    await admin.query("UPDATE orgmaster_core.pair_fixture_mappings SET employee_status=$1 WHERE principal_id='pair-org'",[status])
    await admin.query('UPDATE orgmaster_core.persistence_authority SET active_batch_id=active_batch_id WHERE singleton')
    const app = await admin.query("SELECT FROM orgmaster_contract.v_application_administrator_grants_v1 WHERE principal_id='pair-org'")
    assert.equal(app.rowCount,status==='active'?1:0)
    await verify('120 current employee '+status+' in canonical and scoped administration')
  }
  assert.equal((await admin.query("SELECT count(*)::int count FROM orgmaster_core.principal_subjects_v2 WHERE principal_id='pair-legacy'")).rows[0].count,0)
  const openSession = async principal => (await admin.query(`INSERT INTO orgmaster_core.app_sessions
    (principal_id,employee_id,identity_issuer,identity_subject) VALUES($1,$2,$3,$1) RETURNING id`,[principal,'employee-'+principal,issuer])).rows[0].id
  const admission = async id => (await admin.query('SELECT * FROM orgmaster_core.read_session_admission_snapshot_v1($1)',[id])).rows[0].admission_valid
  await admin.query('BEGIN')
  try {
    const history = structuredClone(publication)
    history.id='ignored-history'
    history.versionNumber=2
    history.publishedAt='2021-01-01T00:00:00.000Z'
    history.policy.roleAssignments=[]
    await admin.query("UPDATE orgmaster_core.persistence_artifacts SET payload=jsonb_set(payload,'{publishedVersions}',payload->'publishedVersions'||$1::jsonb)",[JSON.stringify([history])])
    assert.deepEqual((await admin.query('SELECT orgmaster_core.read_administration_publication_v1() active')).rows[0].active,publication)
    await admin.query("UPDATE orgmaster_core.persistence_artifacts SET payload=jsonb_set(payload,'{activePolicyVersionId}',to_jsonb('ignored-history'::text))")
    assert.equal((await admin.query("SELECT orgmaster_core.read_administration_publication_v1()->>'id' id")).rows[0].id,'ignored-history')
    await checkLogin(history)
  } finally { await admin.query('ROLLBACK') }
  assert.deepEqual((await admin.query('SELECT orgmaster_core.read_administration_publication_v1() active')).rows[0].active,publication)
  assert.equal((await admin.query("SELECT has_table_privilege('jenfu_orgmaster_runtime','orgmaster_core.current_governance_input_v1','UPDATE') writable")).rows[0].writable,false)
  // Feed the original trigger, including an ambiguous version and an invalid
  // administration policy. Both sizes must reject with the same native error.
  for (const [label,invalid] of [
    ['duplicate active version',{...document,publishedVersions:[publication,publication]}],
    ['invalid administration', {...document,publishedVersions:[{...publication,policy:{...publication.policy,
      administration:{...publication.policy.administration,version:0}}}]}],
    ['missing active version',{...document,activePolicyVersionId:'missing'}],
  ]) {
    await admin.query('BEGIN')
    try {
      await admin.query('UPDATE orgmaster_core.persistence_artifacts SET payload=$1',[JSON.stringify(invalid)])
      for(const reader of ['read_administration_publication_v1','login_publication_v1']){
        await admin.query('SAVEPOINT rejected')
        await assert.rejects(admin.query('SELECT orgmaster_core.'+reader+'()'),
          {code:'P0001',message:'ADMINISTRATION_DEPENDENCY_UNAVAILABLE'})
        await admin.query('ROLLBACK TO rejected')
      }
      cases.push(label+' rejected by full and login inputs')
    } finally {await admin.query('ROLLBACK')}
  }
  await checkLogin(publication)
  const localSession = await openSession('pair-local')
  assert.equal(await admission(localSession),true)
  assert.equal(await admission(localSession),true)
  assert.equal((await admin.query('SELECT count(*)::int count FROM orgmaster_core.session_admission_snapshots_v1 WHERE session_id=$1',[localSession])).rows[0].count,1)
  const externalSession = await openSession('pair-external')
  assert.equal(await admission(externalSession),true)
  assert.equal(await admission(externalSession),true)
  assert.equal((await admin.query('SELECT count(*)::int count FROM orgmaster_core.session_admission_snapshots_v1 WHERE session_id=$1',[externalSession])).rows[0].count,0,
    'external AI-only admission must remain canonical on every read')
  cases.push('local cache established; external AI-only remains uncached')
  await admin.query("UPDATE ai_pdm_contract.v_application_role_catalog_v3 SET role_status='revoked'")
  assert.equal(await admission(externalSession),false,'external catalog revocation must be observed without a local generation trigger')
  await verify('external AI-only native catalog revocation without local source generation')
  await admin.query("UPDATE ai_pdm_contract.v_application_role_catalog_v3 SET role_status='active'")
  const assignments = publication.policy.roleAssignments
  publication.policy.roleAssignments=assignments.filter(row=>row.employeeId!=='employee-pair-local')
  await publish()
  assert.equal(await admission(localSession),false,'source revocation must invalidate an already established 101 proof')
  await verify('ordinary role revocation invalidates cached admission')
  publication.policy.roleAssignments=assignments
  await publish()
  assert.equal(await admission(localSession),true)
  await admin.query(`INSERT INTO orgmaster_core.pair_fixture_mappings VALUES('organization.active-principal.v1',$1,'pair-local','pair-twin','employee-pair-local','active',1,$2)`,[issuer,stamp])
  publication.policy.identityLinks.push({principalId:'pair-twin',issuer,subject:'pair-local'})
  await publish()
  const ambiguous=(await admin.query('SELECT * FROM orgmaster_contract.read_orgmaster_session_principals_for_identity_v1($1,$2)',[issuer,'pair-local'])).rows
  assert.equal(ambiguous.length,2,'do not prefilter by a broker claimed Principal')
  assert.equal(await admission(localSession),false,'same-pair conflict must invalidate cached admission')
  await verify('cross-Principal same pair remains ambiguous')
  await admin.query("DELETE FROM orgmaster_core.pair_fixture_mappings WHERE principal_id='pair-twin'")
  publication.policy.identityLinks.pop();await publish()
  const org = publication.policy.administration.grants.find(row=>row.principalId==='pair-org')
  org.validTo='2001-01-01T00:00:00.000Z';await publish();await verify('expired direct Org administrator denied')
  org.validTo=null;org.validFrom='2999-01-01T00:00:00.000Z';await publish();await verify('future direct Org administrator denied')
  org.validFrom=stamp;org.status='revoked';await publish();await verify('revoked direct Org administrator denied')
  org.status='active';await publish()
  // Last-event NULL and a completed nonNULL event take the original distinct
  // 075 branches; pending delivery and issued-before-event remain denied.
  const event=randomUUID()
  await admin.query('INSERT INTO orgmaster_core.principal_lifecycle_events_v2 VALUES($1,$2)',[event,stamp])
  await admin.query("INSERT INTO orgmaster_core.principal_lifecycle_delivery_v2 VALUES($1,'completed')",[event])
  await admin.query("UPDATE orgmaster_core.administration_session_fences_v1 SET last_event_id=$1 WHERE principal_id='pair-local'",[event])
  await openSession('pair-local')
  await admin.query("UPDATE orgmaster_core.principal_lifecycle_delivery_v2 SET status='processing' WHERE event_id=$1",[event])
  await assert.rejects(openSession('pair-local'),/IDENTITY_CONTEXT_REQUIRED/u)
  await admin.query("UPDATE orgmaster_core.principal_lifecycle_delivery_v2 SET status='completed' WHERE event_id=$1",[event])
  await assert.rejects(admin.query(`INSERT INTO orgmaster_core.app_sessions(principal_id,employee_id,identity_issuer,identity_subject,issued_at)
    VALUES('pair-local','employee-pair-local',$1,'pair-local','1999-01-01')`,[issuer]),/IDENTITY_CONTEXT_REQUIRED/u)
  await verify('075 completed-event and issued-at fences retained')
  // Dependency failures compare fixed SQLSTATE/message, including unknown,
  // null and empty pairs. No caught error is relabelled as an empty result.
  document.schemaVersion=0;await publish()
  await verifySessionPrincipalPairOutcomes(admin,outcomePairs)
  await directory.verifyCurrent('malformed active governance source')
  cases.push('malformed source rows/error differential')
  document.schemaVersion=3;await publish()
  for(const view of ['v_active_principal_mappings_v1','v_application_administrator_grants_v1','v_platform_administrator_grants_v1']) {
    for(const mutation of ['missing','acl']) {
      await admin.query('BEGIN')
      try {
        if(mutation==='missing') await admin.query(`ALTER VIEW orgmaster_contract.${view} RENAME TO ${view}_missing`)
        else await admin.query(`ALTER VIEW orgmaster_contract.${view} OWNER TO postgres; REVOKE ALL ON orgmaster_contract.${view} FROM PUBLIC,jenfu_orgmaster_migrator`)
        console.log(JSON.stringify({check:'DEV057-session-pair-dependency',view,mutation,phase:'differential'}))
        await verifySessionPrincipalPairOutcomes(admin,[...outcomePairs,{issuer,subject:'pair-org'},{issuer,subject:'pair-root'}],{inTransaction:true})
      } finally { await admin.query('ROLLBACK') }
      cases.push(view+' '+mutation+' rows/error differential')
    }
  }
  await admin.query('ALTER TABLE orgmaster_core.pair_fixture_mappings RENAME TO pair_fixture_mappings_missing')
  await verifySessionPrincipalPairOutcomes(admin,outcomePairs)
  await directory.verifyCurrent('missing required mapping source')
  await admin.query('ALTER TABLE orgmaster_core.pair_fixture_mappings_missing RENAME TO pair_fixture_mappings')
  cases.push('missing mapping source rows/error differential')
  await verify('source restored without changing canonical definitions')
  return {scope:'DEV057_SESSION_PAIR_COMPONENT_ACTUAL_SQL_ABI_INPUTS',status:'PASS',...result,
    cases:cases.length,labels:cases,claimsOfFullFoundationOrRealSibling:false}
}

export async function installSessionAdminReaders(admin, source) {
  const apps = section(source['082'], " body:=pg_get_viewdef('orgmaster_core.v_effective_administrative_grants_v1'", 'END $apps$;')
  await admin.query(`DO $apps$ DECLARE body text;BEGIN ${apps} END;$apps$`)
  const lifecycle = section(source['083'], " body:=regexp_replace(pg_get_viewdef('orgmaster_core.v_effective_administrative_grants_v1'", " body:=pg_get_functiondef('orgmaster_contract.read_portal_orgmaster_visibility_v1")
  await admin.query(`DO $lifecycle$ DECLARE body text;BEGIN ${lifecycle} END;$lifecycle$`)
  const scopedNative = section(source['092'], '$native$', '$native$;').slice('$native$'.length)
  await admin.query(`DO $point$ DECLARE grants text:=pg_get_viewdef('orgmaster_core.v_effective_administrative_grants_v1'::regclass,true);prior text;
    scoped_native text:=${"'"}${scopedNative.replaceAll("'", "''")}${"'"};BEGIN
    ${section(source['092'], '  prior := grants;', 'END;\n$administration$;')} END;$point$`)
  await admin.query(block(source['095'], 'projection'))
  await admin.query(block(source['104'], 'administration'))
}
