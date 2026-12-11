-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: additive point readers for Platform launch and ProJED administration
-- compatibility: backward-compatible
-- governance-review: DEV-057, DEV-070
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- Preserve publication validation and the direct, current administrative grant
-- contract. Select the target before resolving accounts, catalog or lifecycle.
CREATE FUNCTION orgmaster_core.read_target_app_administration_v1(p_principal text,p_employee text,p_app text)
RETURNS TABLE(grant_payload jsonb,definition jsonb,administration_version bigint,published_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $reader$
 WITH publication AS MATERIALIZED (SELECT orgmaster_core.read_administration_publication_v1() AS payload),
 candidates AS MATERIALIZED (
   SELECT item AS grant_payload,(payload#>>'{policy,administration,version}')::bigint AS administration_version,
     (payload->>'publishedAt')::timestamptz AS published_at
   FROM publication CROSS JOIN LATERAL jsonb_path_query(payload#>'{policy,administration,grants}',
     '$[*] ? (@.principalId == $principal && @.applicationId == $app)',
     jsonb_build_object('principal',p_principal,'app',p_app)) item
   WHERE item->>'roleCode'='application_system_admin' AND item->>'status'='active'
     AND item->>'subjectKind'='principal' AND item->>'basis'='manual' AND item#>>'{scope,kind}'='global'
     AND (p_employee IS NULL OR item->>'employeeId'=p_employee)
     AND (item->>'validFrom')::timestamptz<=CURRENT_TIMESTAMP
     AND (item->>'validTo' IS NULL OR (item->>'validTo')::timestamptz>CURRENT_TIMESTAMP)
 )
 SELECT c.grant_payload,d.binding,c.administration_version,c.published_at
 FROM candidates c
 CROSS JOIN LATERAL (SELECT orgmaster_core.effective_app_admin_definition_v1(p_app,c.grant_payload->'catalogBinding') AS binding) d
 WHERE p_app IN ('projed','grease-trap','financial-management-system') AND d.binding IS NOT NULL
   AND orgmaster_core.administrative_catalog_current_v1(p_app,c.grant_payload->'catalogBinding')
   AND EXISTS (SELECT 1 FROM orgmaster_core.read_ai_pdm_principal_accounts_v1(p_principal,NULL,NULL,false) account
     WHERE account.employee_status='active' AND account.account_type IN ('human_personal','human_privileged')
     HAVING count(DISTINCT account.employee_id)=1 AND count(DISTINCT account.account_type)=1
       AND min(account.employee_id)=c.grant_payload->>'employeeId')
   AND EXISTS (SELECT FROM orgmaster_core.v_current_workspace_employees_v1 staff
     WHERE staff.employee_status='active' AND staff.employee_id=c.grant_payload->>'employeeId')
   AND NOT EXISTS (SELECT FROM orgmaster_core.fms_lifecycle_targets target
     JOIN orgmaster_core.principal_lifecycle_delivery_v2 delivery ON delivery.event_id=target.event_id
     WHERE target.principal_id=p_principal AND delivery.status<>'completed'
       AND orgmaster_core.lifecycle_blocks_application_v1(delivery.event_id,p_principal,p_app));
$reader$;
REVOKE ALL ON FUNCTION orgmaster_core.read_target_app_administration_v1(text,text,text) FROM PUBLIC;

CREATE FUNCTION orgmaster_contract.read_projed_application_administrators_v1(p_principal text,p_employee text)
RETURNS SETOF orgmaster_contract.v_projed_application_administrators_v1
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $reader$
 SELECT 'orgmaster.projed-application-administrators.v1'::text,administration_version,
   (grant_payload->>'id')::uuid,'projed'::text,p_principal,grant_payload->>'employeeId',
   grant_payload->>'roleCode',grant_payload->>'subjectKind',grant_payload->>'basis',
   grant_payload#>>'{scope,kind}',grant_payload->>'status',(grant_payload->>'validFrom')::timestamptz,
   (grant_payload->>'validTo')::timestamptz,definition->>'catalogVersion',definition->>'contentSha256',
   definition->>'stableRoleId',definition->>'roleDefinitionHash',published_at
 FROM orgmaster_core.read_target_app_administration_v1(p_principal,p_employee,'projed');
$reader$;
REVOKE ALL ON FUNCTION orgmaster_contract.read_projed_application_administrators_v1(text,text) FROM PUBLIC;
DO $acl$
DECLARE grantee name;
BEGIN
 FOR grantee IN SELECT rolname FROM pg_roles WHERE rolname IN ('projed_runtime','jenfu_projed_runtime','projed_runtime_disposable')
 LOOP
   EXECUTE format('GRANT EXECUTE ON FUNCTION orgmaster_contract.read_projed_application_administrators_v1(text,text) TO %I',grantee);
 END LOOP;
END $acl$;

-- Hash only target authorization inputs. Publication-wide counters and
-- observation timestamps are intentionally excluded. Each branch runs only
-- for its registered target. No target reader returns another person's rows.
CREATE FUNCTION orgmaster_contract.read_portal_target_visibility_v1(p_principal text,p_app text)
RETURNS TABLE(application_id text,assignment_version bigint,authorization_version text,visibility_state text)
LANGUAGE plpgsql STABLE STRICT SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $reader$
DECLARE employee text; accounts jsonb; effect jsonb; wire_version bigint;
BEGIN
 IF p_app NOT IN ('ai-pdm','financial-management-system','grease-trap') OR btrim(p_principal)='' THEN RETURN; END IF;
 SELECT min(a.employee_id),jsonb_agg(jsonb_build_array(a.principal_issuer,a.principal_subject,a.account_type)
     ORDER BY a.principal_issuer COLLATE "C",a.principal_subject COLLATE "C")
   INTO employee,accounts FROM orgmaster_core.read_ai_pdm_principal_accounts_v1(p_principal,NULL,NULL,false) a
   WHERE a.principal_id=p_principal AND a.employee_status='active'
   HAVING count(DISTINCT a.employee_id)=1 AND count(DISTINCT a.account_type)=1
     AND count(*)=count(DISTINCT (a.principal_issuer,a.principal_subject));
 IF employee IS NULL THEN RETURN; END IF;
 IF EXISTS (SELECT FROM orgmaster_core.fms_lifecycle_targets target
   LEFT JOIN orgmaster_core.principal_lifecycle_delivery_v2 delivery ON delivery.event_id=target.event_id
   WHERE target.principal_id=p_principal AND delivery.status IS DISTINCT FROM 'completed'
   AND orgmaster_core.lifecycle_blocks_application_v1(target.event_id,p_principal,p_app)) THEN RETURN; END IF;

 CASE p_app
 WHEN 'ai-pdm' THEN
   SELECT jsonb_agg(fact ORDER BY fact),max(version) INTO effect,wire_version FROM (
     SELECT to_jsonb(g)-ARRAY['assignment_version_id','assignment_version','published_at'] AS fact,g.assignment_version AS version
     FROM orgmaster_contract.read_ai_pdm_principal_effective_grants_v6(p_principal,employee) g
     WHERE g.application_id=p_app AND g.principal_id=p_principal AND g.employee_id=employee
   ) rights;
 WHEN 'financial-management-system' THEN
   WITH authority AS MATERIALIZED (
     SELECT a.* FROM orgmaster_contract.read_fms_authority_for_principal_v5(p_principal,p_app) a
     WHERE a.principal_id=p_principal AND a.employee_id=employee AND a.application_id=p_app
   ), administration AS MATERIALIZED (
     SELECT jsonb_build_array(g.grant_payload->>'id',g.grant_payload->>'validFrom',
       g.grant_payload->>'validTo',g.definition) AS fact
     FROM orgmaster_core.read_target_app_administration_v1(p_principal,employee,p_app) g
   )
   SELECT jsonb_build_array(
     (SELECT jsonb_build_array(a.catalog_version,a.catalog_content_sha256,a.catalog_artifact_sha256,
       (SELECT jsonb_agg(item-'assignmentVersion' ORDER BY item-'assignmentVersion') FROM jsonb_array_elements(a.assignments) item),
       (SELECT jsonb_agg(item-'revision' ORDER BY item-'revision') FROM jsonb_array_elements(a.protected_grants) item),
       a.full_access_grant) FROM authority a),
     (SELECT jsonb_agg(fact ORDER BY fact) FROM administration)),
     (orgmaster_core.read_administration_publication_v1()->>'versionNumber')::bigint
   INTO effect,wire_version
   WHERE EXISTS (SELECT FROM authority a WHERE jsonb_array_length(a.assignments)>0 OR a.full_access_grant IS NOT NULL)
      OR EXISTS (SELECT FROM administration);
 WHEN 'grease-trap' THEN
   SELECT jsonb_agg(fact ORDER BY fact),max(version) INTO effect,wire_version FROM (
     SELECT jsonb_build_array('qualification',q.assignment_role,q.assignment_version,q.valid_from,q.valid_until) AS fact,q.assignment_version AS version
     FROM orgmaster_core.grease_trap_qualifications_v1 q
     WHERE q.principal_id=p_principal AND q.employee_id=employee AND q.status='active'
       AND q.valid_from<=CURRENT_TIMESTAMP AND (q.valid_until IS NULL OR q.valid_until>CURRENT_TIMESTAMP)
       AND EXISTS (SELECT FROM jsonb_array_elements(accounts) a WHERE a->>2 IN ('human_personal','human_privileged'))
     UNION ALL
     SELECT jsonb_build_array('administration',g.grant_payload->>'id',g.grant_payload->>'validFrom',
       g.grant_payload->>'validTo',g.definition),(orgmaster_core.read_administration_publication_v1()->>'versionNumber')::bigint
     FROM orgmaster_core.read_target_app_administration_v1(p_principal,employee,p_app) g
   ) rights;
 END CASE;
 IF effect IS NOT NULL THEN
   IF wire_version IS NULL OR wire_version NOT BETWEEN 1 AND 9007199254740991 THEN RAISE EXCEPTION 'PORTAL_TARGET_VERSION_INVALID'; END IF;
   RETURN QUERY SELECT p_app,wire_version,encode(sha256(convert_to(jsonb_build_array(p_principal,employee,p_app,accounts,effect)::text,'UTF8')),'hex'),'visible'::text;
 END IF;
END;
$reader$;
REVOKE ALL ON FUNCTION orgmaster_contract.read_portal_target_visibility_v1(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_portal_target_visibility_v1(text,text) TO jenfu_platform_runtime;
COMMIT;
