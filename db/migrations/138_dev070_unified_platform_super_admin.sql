-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: additive exact root reader, unified login and effective permission projections
-- compatibility: backward-compatible
-- governance-review: ORGMASTER/DEV-070, JENFU/DEV-022, 2026-12-21
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
SELECT pg_advisory_xact_lock(hashtext('dev070-administration'),hashtext(current_database()));

-- A platform appointment intentionally emits an unscoped lifecycle event.
-- Fence OrgMaster locally in the same transaction, including that case.
DO $fence$
DECLARE body text:=pg_get_functiondef('orgmaster_core.enqueue_administration_invalidation_v1(uuid,uuid,text,text,text,jsonb,jsonb,jsonb)'::regprocedure);
 needle constant text:='WHERE (target->''affectedApplicationIds'') ? ''orgmaster'' ORDER BY 1';
BEGIN
 IF strpos(body,needle)=0 THEN RAISE EXCEPTION 'ADMIN_LOCAL_FENCE_DRIFT'; END IF;
 EXECUTE replace(body,needle,
  'WHERE NOT (target ? ''affectedApplicationIds'') OR (target->''affectedApplicationIds'') ? ''orgmaster'' ORDER BY 1');
END $fence$;

-- Existing publication, account, employee, administrative and lifecycle filters
-- remain authoritative. Never join via display name, email or employee alone.
CREATE FUNCTION orgmaster_core.super_admin_apps_v1()
RETURNS TABLE(app text, binding jsonb, reader name)
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT a, jsonb_build_object('catalogVersion',v,'contentSha256',h,
     'roleDefinitionHash',h,'stableRoleId',r), login::name
 FROM (VALUES
 ('orgmaster','orgmaster.administration.2026-12-01.v2','7f0b21f1b38013c2464e0ce9979f5132169f4a27bd4658262c079508cbb64b29','role-orgmaster-admin','jenfu_orgmaster_runtime'),
 ('ai-pdm','ai-pdm.administration.2026-12-01.v2','cb5faa69f9adf0055f0ee9fb2dd72840a94823d18a802ff8f6b8654355e630e4','role-application-system-admin','jenfu_ai_pdm_runtime'),
 ('financial-management-system','financial-management-system.administration.2026-12-01.v2','698500503ea4ae83c8e4faad3822af38335f926c1d1b24bf537d655e064dbb07','fms-full-catalog-administration','fms_runtime'),
 ('projed','projed.administration.2026-12-03.v1','220d80443398909c4250e4d02e1b19ba7b4c6e03d06d11dd7daba6435a97f35c','projed-full-application-administration','jenfu_projed_runtime'),
 ('grease-trap','grease-trap.administration.2026-12-03.v1','e3794ad997e3aef8497f9ae77c3f1d48d389dc4bd25ec54e8f054e44b736d785','grease-trap-full-application-administration','jenfu_grease_trap_runtime'),
 ('erp-hcm','erp-hcm.expenses.v1','8c64585572da7c57a55d52afd94714a1a43f2549a5c8bf18fa35f6128e64c723','role-erp-administrator','jenfu_erp_runtime')
 ) x(a,v,h,r,login);
$$;
REVOKE ALL ON FUNCTION orgmaster_core.super_admin_apps_v1() FROM PUBLIC;

CREATE FUNCTION orgmaster_core.super_admin_for_app_v1(p_principal text,p_app text)
RETURNS TABLE(publication jsonb,grant_payload jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH roots AS MATERIALIZED (
   SELECT g.*,count(*) OVER (PARTITION BY g.grant_payload->>'principalId') AS n
   FROM orgmaster_core.v_effective_administrative_grants_v1 g
   WHERE g.grant_payload->>'roleCode'='platform_super_admin'
     AND (p_principal IS NULL OR g.grant_payload->>'principalId'=p_principal)
 )
 SELECT r.publication, r.grant_payload || jsonb_build_object(
   'roleCode','application_system_admin','applicationId',a.app,
   'scope',jsonb_build_object('kind','global'),'catalogBinding',a.binding)
 FROM roots r CROSS JOIN orgmaster_core.super_admin_apps_v1() a
 WHERE r.n=1 AND (p_app IS NULL OR a.app=p_app)
   AND NOT EXISTS (
     SELECT FROM orgmaster_contract.v_principal_lifecycle_targets_v2 t
     JOIN orgmaster_core.principal_lifecycle_delivery_v2 d ON d.event_id=t.event_id::uuid
     WHERE t.principal_id=r.grant_payload->>'principalId' AND d.status<>'completed'
       AND orgmaster_core.lifecycle_blocks_application_v1(d.event_id,t.principal_id,a.app));
$$;
REVOKE ALL ON FUNCTION orgmaster_core.super_admin_for_app_v1(text,text) FROM PUBLIC;

CREATE FUNCTION orgmaster_contract.read_platform_super_admin_v1(p_principal text,p_employee text,p_application text)
RETURNS TABLE(contract_version text,principal_id text,employee_id text,application_id text,
 grant_id uuid,administration_version bigint,role_code text,valid_from timestamptz,valid_until timestamptz)
LANGUAGE sql STABLE STRICT SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT 'orgmaster.platform-super-admin.v1'::text,p_principal,p_employee,p_application,
   (g.grant_payload->>'id')::uuid,(g.publication#>>'{policy,administration,version}')::bigint,
   'platform_super_admin'::text,(g.grant_payload->>'validFrom')::timestamptz,
   (g.grant_payload->>'validTo')::timestamptz
 FROM orgmaster_core.super_admin_for_app_v1(p_principal,p_application) g
 JOIN orgmaster_core.super_admin_apps_v1() a ON a.app=p_application
 WHERE g.grant_payload->>'employeeId'=p_employee
   AND EXISTS (
     SELECT FROM pg_roles role WHERE pg_has_role(session_user,role.oid,'MEMBER')
       AND (role.rolname=a.reader OR role.rolname='jenfu_platform_runtime'
       OR (a.app='projed' AND role.rolname IN('projed_runtime','projed_runtime_disposable'))
       OR (a.app='erp-hcm' AND role.rolname='jenfu_erp_authority_reader')));
$$;
REVOKE ALL ON FUNCTION orgmaster_contract.read_platform_super_admin_v1(text,text,text) FROM PUBLIC;
DO $acl$
DECLARE grantee name;
BEGIN
 FOR grantee IN SELECT rolname FROM pg_roles WHERE rolname IN (SELECT reader FROM orgmaster_core.super_admin_apps_v1())
  OR rolname IN ('jenfu_platform_runtime','projed_runtime','projed_runtime_disposable','jenfu_erp_authority_reader')
 LOOP
   EXECUTE format('GRANT EXECUTE ON FUNCTION orgmaster_contract.read_platform_super_admin_v1(text,text,text) TO %I',grantee);
 END LOOP;
END $acl$;

-- Grant substitution is confined to read paths. Direct appointment lists, command
-- CAS and their stored publications always operate on the original grant array.
CREATE FUNCTION orgmaster_core.app_login_publication_v1(payload jsonb,p_principal text,p_app text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH inherited AS MATERIALIZED (
  SELECT grant_payload AS g FROM orgmaster_core.super_admin_for_app_v1(p_principal,p_app)
 ), merged AS (
  SELECT item FROM jsonb_array_elements(payload#>'{policy,administration,grants}') item
  WHERE NOT EXISTS (SELECT FROM inherited
   WHERE item->>'principalId'=g->>'principalId' AND item->>'applicationId'=g->>'applicationId')
  UNION ALL SELECT g FROM inherited
 )
 SELECT CASE WHEN EXISTS(SELECT FROM inherited)
   THEN jsonb_set(payload,'{policy,administration,grants}',(SELECT jsonb_agg(item) FROM merged),false)
   ELSE payload END;
$$;
REVOKE ALL ON FUNCTION orgmaster_core.app_login_publication_v1(jsonb,text,text) FROM PUBLIC;

-- Effective readers only. Keep the original source view for administration
-- and governance commands. The same root grant id is used by every reader.
CREATE FUNCTION orgmaster_core.login_admin_grants_v1(p_principal text)
RETURNS SETOF orgmaster_contract.v_application_administrator_grants_v1
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH inherited AS MATERIALIZED (
   SELECT * FROM orgmaster_core.super_admin_for_app_v1(p_principal,NULL)
 )
 SELECT d.* FROM orgmaster_contract.v_application_administrator_grants_v1 d
 WHERE (p_principal IS NULL OR d.principal_id=p_principal)
 AND NOT EXISTS (SELECT FROM inherited g WHERE g.grant_payload->>'principalId'=d.principal_id
   AND g.grant_payload->>'applicationId'=d.application_id)
 UNION ALL
 SELECT 'orgmaster.application-administrator-grants.v1'::text,
 (publication#>>'{policy,administration,version}')::bigint,
 (grant_payload->>'id')::uuid,grant_payload->>'applicationId',
 grant_payload->>'principalId',grant_payload->>'employeeId',
 grant_payload->>'roleCode',grant_payload->>'subjectKind',grant_payload->>'principalId',
 grant_payload->>'basis',grant_payload#>>'{scope,kind}',NULL::text,grant_payload->>'status',
 (grant_payload->>'validFrom')::timestamptz,(grant_payload->>'validTo')::timestamptz,
 grant_payload#>>'{createdBy,kind}',grant_payload#>>'{createdBy,id}',grant_payload->>'reason',
 grant_payload#>>'{catalogBinding,catalogVersion}',grant_payload#>>'{catalogBinding,contentSha256}',
 grant_payload#>>'{catalogBinding,stableRoleId}',grant_payload#>>'{catalogBinding,roleDefinitionHash}',
 (publication->>'publishedAt')::timestamptz
 FROM inherited;
$$;
REVOKE ALL ON FUNCTION orgmaster_core.login_admin_grants_v1(text) FROM PUBLIC;
-- The existing SELECT grantee for both administration views also needs
-- EXECUTE because PostgreSQL checks view functions as the calling role.
GRANT EXECUTE ON FUNCTION orgmaster_core.login_admin_grants_v1(text) TO jenfu_orgmaster_runtime;

DO $effective$
DECLARE body text; reader regprocedure; field text;
BEGIN
 body:=pg_get_viewdef('orgmaster_contract.v_application_administrator_effective_grants_v2'::regclass,true);
 IF strpos(body,'orgmaster_contract.v_application_administrator_grants_v1')=0
 THEN RAISE EXCEPTION 'ADMIN_EFFECTIVE_PREDECESSOR_DRIFT'; END IF;
 EXECUTE 'CREATE OR REPLACE VIEW orgmaster_contract.v_application_administrator_effective_grants_v2 WITH(security_barrier=true) AS '||
 replace(body,'orgmaster_contract.v_application_administrator_grants_v1','orgmaster_core.login_admin_grants_v1(NULL)');
 FOR reader,field IN SELECT * FROM (VALUES
   ('orgmaster_core.read_target_app_administration_v1(text,text,text)'::regprocedure,'p_principal,p_app'),
   ('orgmaster_core.read_login_app_admin_v1(text,text,text,orgmaster_contract.v_active_principal_accounts_v1[])'::regprocedure,'p_principal,p_app'),
   ('orgmaster_core.evaluate_pdm_grants_v1(text,text,boolean,timestamptz,boolean)'::regprocedure,'p_principal_id,''ai-pdm'''),
   ('orgmaster_core.read_portal_effective_admin_for_principal_v1(text)'::regprocedure,'p_principal,NULL'),
   ('orgmaster_core.read_erp_effective_admin_for_principal_v1(text)'::regprocedure,'p_principal,''erp-hcm''')
 ) readers(f,args)
 LOOP
   body:=pg_get_functiondef(reader);
   IF strpos(body,'orgmaster_core.read_administration_publication_v1()')>0 THEN
      body:=replace(body,'orgmaster_core.read_administration_publication_v1()',
        'orgmaster_core.app_login_publication_v1(orgmaster_core.read_administration_publication_v1(),'||field||')');
   ELSIF strpos(body,'orgmaster_core.login_publication_v1()')>0 THEN
      body:=replace(body,'orgmaster_core.login_publication_v1()',
        'orgmaster_core.app_login_publication_v1(orgmaster_core.login_publication_v1(),'||field||')');
   ELSE RAISE EXCEPTION 'ADMIN_LOGIN_READER_DRIFT %',reader;
   END IF;
   EXECUTE body;
 END LOOP;
END $effective$;

-- Both Portal paths preserve native account binding; add inherited rights
-- after the ordinary-visibility joins (which may require a business role).
DO $portal$
DECLARE reader regprocedure; body text; old_sql text; scoped boolean; overlay text;
BEGIN
 FOREACH reader IN ARRAY ARRAY[
   'orgmaster_core.read_portal_list_for_principal_v1(text)'::regprocedure,
   'orgmaster_contract.read_portal_app_visibility_before_erp_v1()'::regprocedure]
 LOOP
  scoped:=reader='orgmaster_core.read_portal_list_for_principal_v1(text)'::regprocedure;
  SELECT prosrc INTO STRICT old_sql FROM pg_proc WHERE oid=reader AND prosecdef AND provolatile='s';
  body:=rtrim(old_sql,E' \t\r\n;');
  overlay:=format($sql$
   WITH original AS (%s), inherited AS (
    SELECT g.grant_payload->>'applicationId' application_id,a.principal_issuer,a.principal_subject,
      (g.publication->>'versionNumber')::bigint assignment_version,'visible'::text visibility_state
    FROM orgmaster_core.super_admin_for_app_v1(%s,NULL) g
    CROSS JOIN LATERAL orgmaster_core.read_ai_pdm_principal_accounts_v1(g.grant_payload->>'principalId',NULL,NULL,false) a
    WHERE a.employee_id=g.grant_payload->>'employeeId' AND a.employee_status='active'
      AND g.grant_payload->>'applicationId'<>'erp-hcm'
   )
   SELECT application_id,principal_issuer,principal_subject,max(assignment_version),visibility_state
    FROM (SELECT * FROM original UNION ALL SELECT * FROM inherited) rights
    GROUP BY application_id,principal_issuer,principal_subject,visibility_state
   $sql$,body,CASE WHEN scoped THEN 'p_principal' ELSE 'NULL' END);
  EXECUTE replace(pg_get_functiondef(reader),old_sql,overlay);
 END LOOP;
END $portal$;

-- The deferred ProJet / grease-trap fences must observe a root even if
-- that Principal never had a direct grant in either product. Include
-- inactive candidates too; only the native evaluator decides eligibility.
CREATE OR REPLACE FUNCTION orgmaster_core.read_administration_fence_candidates_v1(p_app text)
RETURNS TABLE(principal_id text)
LANGUAGE sql STABLE STRICT SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT DISTINCT grant_row->>'principalId'
 FROM (SELECT orgmaster_core.read_administration_publication_v1() payload) publication
 CROSS JOIN LATERAL jsonb_array_elements(COALESCE(publication.payload#>'{policy,administration,grants}','[]'::jsonb)) grant_row
 WHERE p_app IN ('projed','grease-trap') AND btrim(grant_row->>'principalId')<>''
   AND (grant_row->>'applicationId'=p_app OR grant_row->>'roleCode'='platform_super_admin');
$$;

-- v5 FMS proofs require matching protected catalog operations. Index rows
-- contain direct grants only. Overlay the inherited grant on the read path,
-- keeping the artifact, existing employee checks and catalog predicates intact.
CREATE FUNCTION orgmaster_core.fms_login_admin_v1(p_principal text,p_at timestamptz)
RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT grant_payload FROM orgmaster_core.super_admin_for_app_v1(p_principal,'financial-management-system')
 WHERE (grant_payload->>'validFrom')::timestamptz<=p_at;
$$;
REVOKE ALL ON FUNCTION orgmaster_core.fms_login_admin_v1(text,timestamptz) FROM PUBLIC;
DO $fms$
DECLARE body text; reader regprocedure;
 needle constant text:='AND kind=''admin_grant'' AND lookup_key=p_principal_id';
 proof constant text:='JOIN orgmaster_core.fms_artifact_facts g USING(batch_id)';
BEGIN
 FOREACH reader IN ARRAY ARRAY[
   'orgmaster_core.read_fms_authority_at_v1(text,text,timestamptz)'::regprocedure,
   'orgmaster_core.read_fms_planned_authority_at_v1(text,text,timestamptz)'::regprocedure]
 LOOP
  body:=pg_get_functiondef(reader);
  IF strpos(body,needle)=0 THEN RAISE EXCEPTION 'ADMIN_FMS_AUTHORITY_DRIFT'; END IF;
  EXECUTE replace(body,needle,needle||$overlay$
     AND NOT EXISTS(SELECT FROM orgmaster_core.fms_login_admin_v1(p_principal_id,p_at))
     UNION ALL SELECT * FROM orgmaster_core.fms_login_admin_v1(p_principal_id,p_at)
  $overlay$);
 END LOOP;
 body:=pg_get_functiondef('orgmaster_core.fms_full_access_proof_v1(text,text,timestamptz,jsonb)'::regprocedure);
 IF strpos(body,proof)=0 THEN RAISE EXCEPTION 'ADMIN_FMS_PROOF_DRIFT'; END IF;
 EXECUTE replace(body,proof,$overlay$
 CROSS JOIN LATERAL (
   SELECT f.artifact_key,f.kind,f.lookup_key,f.fact FROM orgmaster_core.fms_artifact_facts f
   WHERE f.batch_id=source.batch_id AND f.lookup_key=p_principal AND f.kind='admin_grant'
    AND NOT EXISTS(SELECT FROM orgmaster_core.fms_login_admin_v1(p_principal,p_at))
   UNION ALL SELECT 'orgmaster-governance.v3.json','admin_grant',p_principal,g
   FROM orgmaster_core.fms_login_admin_v1(p_principal,p_at) g
 ) g $overlay$);
END $fms$;

-- Ratification still applies to a direct ERP grant. An inherited grant carries
-- its own separately verifiable proof and never fabricates a ratification.
DO $erp$
DECLARE body text:=pg_get_functiondef('orgmaster_contract.read_erp_session_authority_v2(text,text,text,text)'::regprocedure);
 needle constant text:='WHERE NOT c.admin OR r.decision_id IS NOT NULL';
BEGIN
 IF strpos(body,needle)=0 THEN RAISE EXCEPTION 'ADMIN_ERP_READER_DRIFT'; END IF;
 body:=replace(body,needle,needle||$root$ OR EXISTS (SELECT FROM
  orgmaster_core.super_admin_for_app_v1(c.principal_id,'erp-hcm') g
  WHERE g.grant_payload->>'employeeId'=c.employee_id)$root$);
 EXECUTE replace(body,'CASE WHEN c.admin THEN jsonb_build_object(',
  'CASE WHEN c.admin AND r.decision_id IS NOT NULL THEN jsonb_build_object(');
END $erp$;
COMMIT;
