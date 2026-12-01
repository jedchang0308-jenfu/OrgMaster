-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: versioned full application administrator definitions and FMS authority v5
-- compatibility: additive
-- governance-review: DEV-070
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

CREATE FUNCTION orgmaster_core.full_access_definition_v1(app text, binding jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE STRICT SET search_path=pg_catalog AS $full$
 SELECT EXISTS (
   SELECT 1 FROM (VALUES
     ('orgmaster','orgmaster.administration.2026-12-01.v2','7f0b21f1b38013c2464e0ce9979f5132169f4a27bd4658262c079508cbb64b29','role-orgmaster-admin'),
     ('ai-pdm','ai-pdm.administration.2026-12-01.v2','cb5faa69f9adf0055f0ee9fb2dd72840a94823d18a802ff8f6b8654355e630e4','role-application-system-admin'),
     ('financial-management-system','financial-management-system.administration.2026-12-01.v2','698500503ea4ae83c8e4faad3822af38335f926c1d1b24bf537d655e064dbb07','fms-full-catalog-administration')
   ) AS approved(id,version,sha,profile)
   WHERE approved.id=app AND binding=jsonb_build_object('catalogVersion',version,'contentSha256',sha,
     'stableRoleId',profile,'roleDefinitionHash',sha)
 );
$full$;
REVOKE ALL ON FUNCTION orgmaster_core.full_access_definition_v1(text,jsonb) FROM PUBLIC;

-- Keep v1 grants on their original definition. A change in rights requires a
-- separately previewed replacement of the exact grant.
DO $writer$
DECLARE
  body text := pg_get_functiondef('orgmaster_core.administrative_definition_current_v2(text,jsonb)'::regprocedure);
  needle text := 'SELECT CASE p_application';
BEGIN
  IF strpos(body,needle)=0 THEN RAISE EXCEPTION 'ADMIN_DEFINITION_PREDECESSOR_DRIFT'; END IF;
  EXECUTE replace(body,needle,'SELECT orgmaster_core.full_access_definition_v1(p_application,p_binding) OR CASE p_application');
  body:=pg_get_functiondef('orgmaster_core.submit_administration_command_private_v1(jsonb,text,text,jsonb)'::regprocedure);
  needle:='no_change:=true;grant_ids:=grant_ids||jsonb_build_array(iter->>''id'');';
  IF strpos(body,needle)=0 THEN RAISE EXCEPTION 'ADMIN_WRITER_PREDECESSOR_DRIFT'; END IF;
  EXECUTE replace(body,needle,'IF NOT root AND iter->''catalogBinding'' IS DISTINCT FROM binding THEN RAISE EXCEPTION ''CATALOG_BINDING_CONFLICT''; END IF; '||needle);
END;
$writer$;

CREATE OR REPLACE VIEW orgmaster_core.v_effective_administrative_grants_v1 WITH(security_barrier=true) AS
WITH publication AS (SELECT orgmaster_core.read_administration_publication_v1() AS payload),
native AS (
 SELECT principal_id,min(employee_id) employee_id FROM orgmaster_contract.v_active_principal_accounts_v1
 WHERE employee_status='active' AND account_type IN ('human_personal','human_privileged')
 GROUP BY principal_id HAVING count(DISTINCT employee_id)=1 AND count(DISTINCT account_type)=1
), grants AS (
 SELECT publication.payload,grant_row.value AS grant_payload FROM publication
 CROSS JOIN LATERAL jsonb_array_elements(COALESCE(publication.payload#>'{policy,administration,grants}','[]'::jsonb)) grant_row(value)
)
SELECT grants.payload AS publication,grants.grant_payload
FROM grants JOIN native ON native.principal_id=grants.grant_payload->>'principalId' AND native.employee_id=grants.grant_payload->>'employeeId'
JOIN orgmaster_core.v_current_workspace_employees_v1 employee ON employee.employee_id=native.employee_id AND employee.employee_status='active'
WHERE grant_payload->>'status'='active' AND grant_payload->>'subjectKind'='principal' AND grant_payload->>'basis'='manual'
 AND (grant_payload->>'validFrom')::timestamptz<=CURRENT_TIMESTAMP
 AND ((grant_payload->>'validTo') IS NULL OR (grant_payload->>'validTo')::timestamptz>CURRENT_TIMESTAMP)
 AND ((grant_payload->>'roleCode'='platform_super_admin' AND grant_payload->>'applicationId' IS NULL AND grant_payload#>>'{scope,kind}'='platform' AND grant_payload->>'validTo' IS NULL AND grant_payload->>'catalogBinding' IS NULL)
 OR (grant_payload->>'roleCode'='application_system_admin' AND grant_payload#>>'{scope,kind}'='global' AND grant_payload->>'applicationId' IN ('orgmaster','ai-pdm','financial-management-system')
 AND CASE WHEN grant_payload->>'applicationId' IN ('orgmaster','financial-management-system')
  THEN orgmaster_core.administrative_catalog_current_v1(grant_payload->>'applicationId',grant_payload->'catalogBinding')
  ELSE orgmaster_core.full_access_definition_v1('ai-pdm',grant_payload->'catalogBinding')
    OR orgmaster_core.administrative_catalog_current_legacy_v1(grant_payload->>'applicationId',grant_payload->'catalogBinding') END));

-- v4 consumers keep the catalog-management projection, including when a new
-- grant is their only assignment. The point reader also feeds epoch/expiry
-- tracking. Keep its indexed, time-specific identity and publication checks.
DO $point$
DECLARE
  reader regprocedure;
  body text;
  first_predicate text := 'AND grant_row.value#>>''{catalogBinding,catalogVersion}''=''financial-management-system.administration.2026-11-08.v1''';
  last_predicate text := 'AND grant_row.value#>>''{catalogBinding,roleDefinitionHash}''=''c7c3f66834213b986dd02b9eb6c785c1c4a9d27f7df1d41c8481bcfd116a392d''';
BEGIN
  FOREACH reader IN ARRAY ARRAY['orgmaster_core.read_fms_authority_at_v1(text,text,timestamptz)'::regprocedure,
        'orgmaster_core.read_fms_planned_authority_at_v1(text,text,timestamptz)'::regprocedure] LOOP
  body:=pg_get_functiondef(reader);
  IF strpos(body,first_predicate)=0 OR strpos(body,last_predicate)=0 THEN RAISE EXCEPTION 'FMS_AUTHORITY_PREDECESSOR_DRIFT'; END IF;
  body:=replace(body,first_predicate,'AND ('||substr(first_predicate,5));
  EXECUTE replace(body,last_predicate,last_predicate||$new$
    OR (grant_row.value->>'subjectKind'='principal' AND grant_row.value->>'basis'='manual'
        AND grant_row.value#>>'{scope,kind}'='global'
        AND orgmaster_core.full_access_definition_v1('financial-management-system',grant_row.value->'catalogBinding')))
$new$);
  END LOOP;
END;
$point$;

CREATE OR REPLACE VIEW orgmaster_contract.v_fms_authority_v4 WITH(security_barrier=true) AS
WITH governance AS(
 SELECT artifact.payload AS document,artifact.canonical_sha256 AS governance_revision
 FROM orgmaster_core.persistence_authority authority
 JOIN orgmaster_core.persistence_artifacts artifact
  ON artifact.batch_id=authority.active_batch_id AND artifact.artifact_key='orgmaster-governance.v3.json'
 WHERE authority.singleton
),
publication AS(
 SELECT version.value,governance.governance_revision
 FROM governance CROSS JOIN LATERAL jsonb_array_elements(governance.document->'publishedVersions') version(value)
 WHERE version.value->>'id'=governance.document->>'activePolicyVersionId'
),
catalog AS(
 SELECT entry.value AS payload FROM publication
 CROSS JOIN LATERAL jsonb_array_elements(publication.value->'externalRoleCatalogs') entry(value)
 WHERE entry.value->>'applicationId'='financial-management-system' AND entry.value->>'validationState'='valid'
),
base AS(SELECT * FROM orgmaster_contract.v_fms_authority_v2),
administrators AS(
 SELECT (grant_row.value->>'id')::uuid AS grant_id,grant_row.value->>'principalId' AS principal_id,
  grant_row.value->>'employeeId' AS employee_id,(grant_row.value->>'validFrom')::timestamptz AS valid_from,
  NULLIF(grant_row.value->>'validTo','')::timestamptz AS valid_until,
  (publication.value#>>'{policy,administration,version}')::bigint AS administration_version,
  grant_row.value#>>'{catalogBinding,catalogVersion}' AS catalog_version,
  grant_row.value#>>'{catalogBinding,contentSha256}' AS catalog_content_sha256,
  grant_row.value#>>'{catalogBinding,stableRoleId}' AS stable_role_id,
  grant_row.value#>>'{catalogBinding,roleDefinitionHash}' AS role_definition_hash,
  typed.mapping_version::text AS principal_binding_version,publication.value AS publication,catalog.payload AS catalog,
  employee.workspace_revision,employee.workspace_version_id,publication.governance_revision
 FROM publication
 CROSS JOIN LATERAL jsonb_array_elements(publication.value#>'{policy,administration,grants}') grant_row(value)
 JOIN LATERAL(
  SELECT min(mapping_version) mapping_version FROM orgmaster_contract.v_active_principal_accounts_v1 typed
  WHERE typed.principal_id=grant_row.value->>'principalId' AND typed.employee_id=grant_row.value->>'employeeId'
  HAVING count(DISTINCT employee_id)=1 AND count(DISTINCT account_type)=1
 ) typed ON true
 JOIN orgmaster_core.v_current_workspace_employees_v1 employee
  ON employee.employee_id=grant_row.value->>'employeeId' AND employee.employee_status='active'
 CROSS JOIN catalog
 WHERE grant_row.value->>'roleCode'='application_system_admin'
  AND grant_row.value->>'applicationId'='financial-management-system'
  AND grant_row.value->>'status'='active'
  AND (grant_row.value->>'validFrom')::timestamptz<=CURRENT_TIMESTAMP
  AND (grant_row.value->>'validTo' IS NULL OR (grant_row.value->>'validTo')::timestamptz>CURRENT_TIMESTAMP)
  AND (grant_row.value#>>'{catalogBinding,catalogVersion}'='financial-management-system.administration.2026-11-08.v1'
  AND grant_row.value#>>'{catalogBinding,contentSha256}'='c7c3f66834213b986dd02b9eb6c785c1c4a9d27f7df1d41c8481bcfd116a392d'
  AND grant_row.value#>>'{catalogBinding,stableRoleId}'='fms-full-catalog-administration'
  AND grant_row.value#>>'{catalogBinding,roleDefinitionHash}'='c7c3f66834213b986dd02b9eb6c785c1c4a9d27f7df1d41c8481bcfd116a392d'
    OR (grant_row.value->'catalogBinding'='{"catalogVersion":"financial-management-system.administration.2026-12-01.v2","contentSha256":"698500503ea4ae83c8e4faad3822af38335f926c1d1b24bf537d655e064dbb07","roleDefinitionHash":"698500503ea4ae83c8e4faad3822af38335f926c1d1b24bf537d655e064dbb07","stableRoleId":"fms-full-catalog-administration"}'::jsonb
      AND grant_row.value->>'subjectKind'='principal' AND grant_row.value->>'basis'='manual'
      AND grant_row.value#>>'{scope,kind}'='global'))
),
principals AS(SELECT principal_id,employee_id FROM base UNION SELECT principal_id,employee_id FROM administrators)
SELECT 'jenfu.orgmaster.fms-authority.v4'::text AS contract_version,
 'c992970e8efab4b901d13a37bc151fe15adc198436087ab6bcde24acf649ee82'::text AS manifest_hash,
 'financial-management-system'::text AS application_id,principal.principal_id,principal.employee_id,
 COALESCE(base.principal_binding_version,admin.principal_binding_version) AS principal_binding_version,
 CURRENT_TIMESTAMP AS read_at,COALESCE(base.governance_revision,trim(admin.governance_revision)) AS governance_revision,
 COALESCE(base.assignment_version,admin.publication->>'id') AS assignment_version,
 COALESCE(base.workspace_version_id,admin.workspace_version_id) AS workspace_version_id,
 COALESCE(base.workspace_revision,admin.workspace_revision) AS workspace_revision,
 COALESCE(base.catalog_version,admin.catalog->>'catalogVersion') AS catalog_version,
 COALESCE(base.catalog_content_sha256,admin.catalog->>'contentSha256') AS catalog_content_sha256,
 COALESCE(base.catalog_artifact_sha256,admin.catalog->>'artifactSha256') AS catalog_artifact_sha256,
 COALESCE(base.assignments,'[]'::jsonb) AS assignments,
 COALESCE((
  SELECT jsonb_agg(value) FROM jsonb_array_elements(COALESCE(base.protected_grants,'[]'::jsonb)) grant_row(value)
  WHERE admin.grant_id IS NULL OR value->>'operation' NOT IN('catalog.read','catalog.edit','catalog.publish','catalog.import','catalog.activate')
 ),'[]'::jsonb)
 ||CASE WHEN admin.grant_id IS NULL THEN '[]'::jsonb ELSE (
  SELECT jsonb_agg(jsonb_build_object(
   'grantId',admin.grant_id::text||':'||operation,
   'applicationId','financial-management-system','principalId',admin.principal_id,
   'operation',operation,'revision',admin.administration_version::text,
   'validFrom',to_char(admin.valid_from AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   'validUntil',CASE WHEN admin.valid_until IS NULL THEN NULL ELSE to_char(admin.valid_until AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END))
  FROM unnest(ARRAY['catalog.read','catalog.edit','catalog.publish','catalog.import','catalog.activate']) operation
 ) END AS protected_grants
FROM principals principal
LEFT JOIN base USING(principal_id,employee_id)
LEFT JOIN administrators admin USING(principal_id,employee_id);

CREATE FUNCTION orgmaster_core.fms_full_access_proof_v1(p_principal text,p_employee text,p_at timestamptz,p_grants jsonb)
RETURNS jsonb LANGUAGE sql STABLE STRICT SET search_path=pg_catalog AS $proof$
   SELECT jsonb_build_object('grantId',g.fact->>'id','principalId',p_principal,'employeeId',p_employee,
     'applicationId','financial-management-system','roleCode',g.fact->>'roleCode','subjectKind',g.fact->>'subjectKind',
     'basis',g.fact->>'basis','scopeKind',g.fact#>>'{scope,kind}','status',g.fact->>'status',
     'validFrom',g.fact->>'validFrom','validUntil',g.fact->>'validTo','definitionVersion',g.fact#>>'{catalogBinding,catalogVersion}',
     'definitionSha256',g.fact#>>'{catalogBinding,contentSha256}','profileId',g.fact#>>'{catalogBinding,stableRoleId}') AS proof
   FROM orgmaster_core.v_fms_fact_source_v1 source JOIN orgmaster_core.fms_artifact_facts g USING(batch_id)
   WHERE g.artifact_key='orgmaster-governance.v3.json' AND g.kind='admin_grant' AND g.lookup_key=p_principal
     AND g.fact->>'principalId'=p_principal AND g.fact->>'employeeId'=p_employee
     AND g.fact->>'applicationId'='financial-management-system' AND g.fact->>'roleCode'='application_system_admin'
     AND g.fact->>'subjectKind'='principal' AND g.fact->>'basis'='manual' AND g.fact#>>'{scope,kind}'='global'
     AND g.fact->>'status'='active' AND (g.fact->>'validFrom')::timestamptz<=p_at
     AND (g.fact->>'validTo' IS NULL OR (g.fact->>'validTo')::timestamptz>p_at)
     AND orgmaster_core.full_access_definition_v1('financial-management-system',g.fact->'catalogBinding')
     AND EXISTS (SELECT 1 FROM jsonb_array_elements(p_grants) evidence
       WHERE evidence->>'grantId'=(g.fact->>'id')||':catalog.read');
$proof$;
REVOKE ALL ON FUNCTION orgmaster_core.fms_full_access_proof_v1(text,text,timestamptz,jsonb) FROM PUBLIC;

-- A v1-to-v2 replacement keeps the five legacy operation names. Include
-- the change in full rights when comparing the before/after session timeline.
DO $timeline$
DECLARE
 body text := pg_get_functiondef('orgmaster_core.read_fms_authority_timeline_v1(text,timestamptz)'::regprocedure);
 anchor text := 'FROM jsonb_array_elements(row.protected_grants) grant_row(row_value))) AS value';
BEGIN
 IF strpos(body,anchor)=0 THEN RAISE EXCEPTION 'FMS_TIMELINE_PREDECESSOR_DRIFT'; END IF;
 EXECUTE replace(body,anchor,$replacement$FROM jsonb_array_elements(row.protected_grants) grant_row(row_value)))
   || jsonb_build_array(orgmaster_core.fms_full_access_proof_v1(row.principal_id,row.employee_id,points.instant,row.protected_grants)) AS value$replacement$);
END;
$timeline$;

CREATE FUNCTION orgmaster_contract.read_fms_authority_for_principal_v5(p_principal_id text,p_application_id text)
RETURNS TABLE(contract_version text, manifest_hash text, application_id text, principal_id text, employee_id text,
  principal_binding_version text, read_at timestamptz, governance_revision text, assignment_version text,
  workspace_version_id text, workspace_revision text, catalog_version text, catalog_content_sha256 text,
  catalog_artifact_sha256 text, assignments jsonb, protected_grants jsonb, full_access_grant jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $reader$
 SELECT 'jenfu.orgmaster.fms-authority.v5'::text,
   '807d64262521ae2275008f39940c8d12e4e48d798fd68041bddedca6add34aca'::text,
   authority.application_id,authority.principal_id,authority.employee_id,authority.principal_binding_version,
   authority.read_at,authority.governance_revision,authority.assignment_version,authority.workspace_version_id,
   authority.workspace_revision,authority.catalog_version,authority.catalog_content_sha256,
   authority.catalog_artifact_sha256,authority.assignments,authority.protected_grants,orgmaster_core.fms_full_access_proof_v1(authority.principal_id,authority.employee_id,authority.read_at,authority.protected_grants)
 FROM orgmaster_contract.read_fms_authority_for_principal_v4(p_principal_id,p_application_id) authority;
$reader$;

CREATE FUNCTION orgmaster_contract.read_fms_candidate_authorities_v5(p_application_id text)
RETURNS TABLE(contract_version text, manifest_hash text, application_id text, principal_id text, employee_id text,
  principal_binding_version text, read_at timestamptz, governance_revision text, assignment_version text,
  workspace_version_id text, workspace_revision text, catalog_version text, catalog_content_sha256 text,
  catalog_artifact_sha256 text, assignments jsonb, protected_grants jsonb, full_access_grant jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $reader$
 SELECT current_authority.*
 FROM (
   SELECT DISTINCT candidate.principal_id FROM orgmaster_contract.v_fms_authority_v4 candidate
   WHERE candidate.application_id=p_application_id AND p_application_id='financial-management-system'
 ) admitted
 CROSS JOIN LATERAL orgmaster_contract.read_fms_authority_for_principal_v5(admitted.principal_id,p_application_id) current_authority;
$reader$;
REVOKE ALL ON FUNCTION orgmaster_contract.read_fms_authority_for_principal_v5(text,text), orgmaster_contract.read_fms_candidate_authorities_v5(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_fms_authority_for_principal_v5(text,text), orgmaster_contract.read_fms_candidate_authorities_v5(text) TO jenfu_orgmaster_runtime;
DO $acl$ BEGIN
 IF EXISTS (SELECT FROM pg_roles WHERE rolname='fms_runtime') THEN
   GRANT EXECUTE ON FUNCTION orgmaster_contract.read_fms_authority_for_principal_v5(text,text), orgmaster_contract.read_fms_candidate_authorities_v5(text) TO fms_runtime;
 END IF;
END; $acl$;
-- The scheduler's existing baseline and terminal readers retain the same
-- generation and publication fences. Only v2 exposes full administrator proof.
DO $reviewers$
DECLARE
 body text;
 anchor text := '''assignments'',effect.value->5)';
BEGIN
 body:=pg_get_functiondef('orgmaster_core.fms_publication_reviewer_timeline_v1(timestamptz,jsonb)'::regprocedure);
 IF strpos(body,anchor)=0 THEN RAISE EXCEPTION 'FMS_REVIEWER_TIMELINE_PREDECESSOR_DRIFT'; END IF;
 EXECUTE replace(replace(body,'fms_publication_reviewer_timeline_v1','fms_publication_reviewer_timeline_v2'),
   anchor,'''assignments'',effect.value->5,''full_access_grant'',effect.value->7)');
 body:=pg_get_functiondef('orgmaster_contract.read_fms_reviewer_snapshot_v1()'::regprocedure);
 IF strpos(body,'fms_publication_reviewer_timeline_v1')=0 THEN RAISE EXCEPTION 'FMS_REVIEWER_SNAPSHOT_PREDECESSOR_DRIFT'; END IF;
 EXECUTE replace(replace(replace(body,'read_fms_reviewer_snapshot_v1','read_fms_reviewer_snapshot_v2'),
   'jenfu.orgmaster.fms-reviewer-snapshot.v1','jenfu.orgmaster.fms-reviewer-snapshot.v2'),
   'fms_publication_reviewer_timeline_v1','fms_publication_reviewer_timeline_v2');
 body:=pg_get_functiondef('orgmaster_contract.read_fms_session_publication_v1(uuid,uuid)'::regprocedure);
 IF strpos(body,'fms_publication_reviewer_timeline_v1')=0 THEN RAISE EXCEPTION 'FMS_REVIEWER_TERMINAL_PREDECESSOR_DRIFT'; END IF;
 EXECUTE replace(replace(replace(body,'read_fms_session_publication_v1','read_fms_session_publication_v2'),
   'jenfu.orgmaster.fms-session-publication.v1','jenfu.orgmaster.fms-session-publication.v2'),
   'fms_publication_reviewer_timeline_v1','fms_publication_reviewer_timeline_v2');
END;
$reviewers$;
REVOKE ALL ON FUNCTION orgmaster_core.fms_publication_reviewer_timeline_v2(timestamptz,jsonb),
 orgmaster_contract.read_fms_reviewer_snapshot_v2(),orgmaster_contract.read_fms_session_publication_v2(uuid,uuid) FROM PUBLIC;
DO $reviewer_acl$
BEGIN
 IF EXISTS (SELECT FROM pg_roles WHERE rolname='fms_runtime') THEN
   GRANT EXECUTE ON FUNCTION orgmaster_contract.read_fms_reviewer_snapshot_v2(),
     orgmaster_contract.read_fms_session_publication_v2(uuid,uuid) TO fms_runtime;
 END IF;
END;
$reviewer_acl$;

-- Platform appointments authorize only the administrator appointment surface.
-- Keep the verified session, recent authentication, native identity and last
-- platform administrator checks when all three application seats are vacant.
DO $platform_entry$
DECLARE
 body text;
 old_join constant text := ' JOIN orgmaster_contract.v_application_administrator_grants_v1 entry ON entry.principal_id=root.principal_id AND entry.employee_id=root.employee_id AND entry.application_id=''orgmaster''';
 count_filter constant text := $old$WHERE EXISTS(SELECT 1 FROM orgmaster_contract.v_application_administrator_grants_v1 entry
   WHERE entry.application_id='orgmaster' AND entry.principal_id=root.principal_id AND entry.employee_id=root.employee_id)$old$;
 start_pos integer;
 end_pos integer;
BEGIN
 body:=pg_get_functiondef('orgmaster_core.apply_administration_command_v1(jsonb,jsonb)'::regprocedure);
 IF strpos(body,old_join)=0 THEN RAISE EXCEPTION 'PLATFORM_APPOINTMENT_WRITER_PREDECESSOR_DRIFT'; END IF;
 EXECUTE replace(body,old_join,'');
 body:=replace(pg_get_functiondef('orgmaster_contract.read_administration_state_v1()'::regprocedure),chr(13),'');
 IF strpos(body,count_filter)=0 THEN RAISE EXCEPTION 'PLATFORM_APPOINTMENT_COUNT_PREDECESSOR_DRIFT'; END IF;
 body:=replace(body,count_filter,'');
 start_pos:=strpos(body,' AND EXISTS(SELECT 1 FROM jsonb_array_elements(publication#>''{policy,administration,grants}'') entry WHERE');
 end_pos:=strpos(body,' AND EXISTS(SELECT 1 FROM orgmaster_contract.v_principal_lifecycle_targets_v2 target');
 IF start_pos=0 OR end_pos<=start_pos THEN RAISE EXCEPTION 'PLATFORM_APPOINTMENT_RECOVERY_PREDECESSOR_DRIFT'; END IF;
 EXECUTE substr(body,1,start_pos-1)||substr(body,end_pos);
END;
$platform_entry$;

CREATE OR REPLACE FUNCTION orgmaster_core.assert_administration_continuity_v1() RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $continuity$
DECLARE state record;
BEGIN
 SELECT * INTO STRICT state FROM orgmaster_contract.read_administration_state_v1();
 IF state.initialized_by_command_id IS NOT NULL AND state.effective_root_count=0 THEN
   RAISE EXCEPTION 'LAST_PLATFORM_ADMIN';
 END IF;
END;
$continuity$;

-- Preserve each existing reader, its caller ACL and other applications.
DO $entry_readers$
DECLARE
 reader regprocedure;
 original text;
 extension text;
 body text;
 first_condition constant text := 'WHERE grant_row.value->>''applicationId'' = ''orgmaster''';
 last_condition constant text := 'AND orgmaster_core.administrative_catalog_current_v1(''orgmaster'', grant_row.value->''catalogBinding'')';
BEGIN
 FOR reader,extension IN SELECT * FROM (VALUES
   ('orgmaster_contract.read_portal_app_visibility_administration_v1()'::regprocedure,
    $portal$SELECT 'orgmaster'::text, mapping.principal_issuer,mapping.principal_subject,
      (orgmaster_core.read_administration_publication_v1()->>'versionNumber')::bigint,'visible'::text
      FROM orgmaster_contract.v_platform_administrator_grants_v1 root
      JOIN orgmaster_contract.v_active_principal_mappings_v1 mapping USING(principal_id,employee_id)
      WHERE mapping.employee_status='active'$portal$),
   ('orgmaster_contract.read_orgmaster_session_principals_administration_v1()'::regprocedure,
    $session$SELECT 'orgmaster.session-principal.v2'::text,mapping.principal_issuer,mapping.principal_subject,
      mapping.principal_id,mapping.employee_id,mapping.employee_status,mapping.mapping_version,mapping.published_at
      FROM orgmaster_contract.v_platform_administrator_grants_v1 root
      JOIN orgmaster_contract.v_active_principal_mappings_v1 mapping USING(principal_id,employee_id)
      WHERE mapping.employee_status='active'$session$)
 ) AS readers(signature,suffix) LOOP
   SELECT prosrc INTO STRICT original FROM pg_proc WHERE oid=reader AND prolang=(SELECT oid FROM pg_language WHERE lanname='sql');
   body:=pg_get_functiondef(reader);
   IF strpos(body,original)=0 THEN RAISE EXCEPTION 'PLATFORM_APPOINTMENT_ENTRY_PREDECESSOR_DRIFT'; END IF;
   EXECUTE replace(body,original,'('||regexp_replace(original,';\s*$','')||') UNION '||extension);
 END LOOP;
 body:=pg_get_functiondef('orgmaster_contract.read_portal_orgmaster_visibility_v1(text,text)'::regprocedure);
 IF strpos(body,first_condition)=0 OR strpos(body,last_condition)=0 THEN RAISE EXCEPTION 'PLATFORM_APPOINTMENT_POINT_PREDECESSOR_DRIFT'; END IF;
 body:=replace(body,first_condition,'WHERE ('||substr(first_condition,7));
 EXECUTE replace(body,last_condition,last_condition||$root$
      OR (grant_row.value->>'roleCode'='platform_super_admin' AND grant_row.value->>'applicationId' IS NULL
        AND grant_row.value->>'status'='active' AND grant_row.value->>'subjectKind'='principal'
        AND grant_row.value->>'basis'='manual' AND grant_row.value#>>'{scope,kind}'='platform'
        AND grant_row.value->>'catalogBinding' IS NULL AND grant_row.value->>'validTo' IS NULL
        AND (grant_row.value->>'validFrom')::timestamptz<=CURRENT_TIMESTAMP))$root$);
END;
$entry_readers$;
COMMIT;
