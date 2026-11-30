-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: scoped administration events and current OrgMaster administrative entry visibility
-- compatibility: backward-compatible
-- governance-review: DEV-059
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout = '5s';

-- A batch receipt can also list grants that already covered the request. Only
-- grants changed by this transaction belong to the invalidation event.
DO $writer$
DECLARE
  definition text := pg_get_functiondef('orgmaster_core.submit_administration_command_private_v1(jsonb,text,text,jsonb)'::regprocedure);
  predecessor text := 'next_hash,p_actor_id,p_actor_kind,grants,grant_ids,intrinsic_facts);';
BEGIN
  IF strpos(definition,predecessor)=0 THEN RAISE EXCEPTION 'ADMINISTRATION_SCOPE_PREDECESSOR_DRIFT'; END IF;
  EXECUTE replace(definition,predecessor,$scope$
    next_hash,p_actor_id,p_actor_kind,grants,(
      SELECT jsonb_agg(changed->'id') FROM jsonb_array_elements(grants) changed
      WHERE NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(publication#>'{policy,administration,grants}') prior
        WHERE prior=changed
      )
    ),intrinsic_facts);$scope$);
END;
$writer$;

-- Serialize issuance and administrative publication for the same local
-- Principal. Existing sessions are fenced by their native revoked_at field,
-- including when the previous runtime revision is serving traffic.
CREATE TABLE orgmaster_core.administration_session_fences_v1 (
  principal_id text PRIMARY KEY,
  last_event_id uuid REFERENCES orgmaster_core.principal_lifecycle_events_v2(event_id)
);
REVOKE ALL ON orgmaster_core.administration_session_fences_v1 FROM PUBLIC;

CREATE FUNCTION orgmaster_core.admit_session_after_administration_v1() RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $admit$
DECLARE last_event uuid;
BEGIN
  -- Both sides write this row. A concurrent repeatable-read issuer or
  -- publisher must observe the other transaction or fail serialization.
  INSERT INTO orgmaster_core.administration_session_fences_v1(principal_id) VALUES(NEW.principal_id)
  ON CONFLICT(principal_id) DO UPDATE SET principal_id=EXCLUDED.principal_id
  RETURNING last_event_id INTO last_event;
  IF last_event IS NOT NULL AND (
    NOT EXISTS (SELECT 1 FROM orgmaster_core.principal_lifecycle_events_v2 e
      JOIN orgmaster_core.principal_lifecycle_delivery_v2 d USING(event_id)
      WHERE e.event_id=last_event AND d.status='completed' AND NEW.issued_at>e.created_at)
    OR NOT EXISTS (SELECT 1 FROM orgmaster_contract.v_orgmaster_session_principals_v2 account
      WHERE account.principal_id=NEW.principal_id AND account.employee_id=NEW.employee_id
        AND account.principal_issuer=NEW.identity_issuer AND account.principal_subject=NEW.identity_subject)
  ) THEN RAISE EXCEPTION 'IDENTITY_CONTEXT_REQUIRED'; END IF;
  RETURN NEW;
END;
$admit$;
REVOKE ALL ON FUNCTION orgmaster_core.admit_session_after_administration_v1() FROM PUBLIC;
CREATE TRIGGER admit_session_after_administration BEFORE INSERT ON orgmaster_core.app_sessions
FOR EACH ROW EXECUTE FUNCTION orgmaster_core.admit_session_after_administration_v1();

CREATE OR REPLACE FUNCTION orgmaster_core.enqueue_administration_invalidation_v1(
  p_event_id uuid,p_command_id uuid,p_source_revision text,p_actor_id text,p_actor_kind text,
  p_grants jsonb,p_grant_ids jsonb,p_intrinsic_facts jsonb
) RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $enqueue$
DECLARE targets jsonb; payload text; local_principal text;
BEGIN
  WITH changes AS (
    SELECT grant_row->>'principalId' AS principal_id,grant_row->>'employeeId' AS employee_id,
      grant_row->>'roleCode' AS role_code,grant_row->>'applicationId' AS application_id
    FROM jsonb_array_elements(p_grants) grant_row
    WHERE p_grant_ids ? (grant_row->>'id')
  ), scopes AS (
    SELECT principal_id,employee_id,
      CASE WHEN bool_and((role_code='application_system_admin' AND CASE application_id
        WHEN 'ai-pdm' THEN orgmaster_core.pdm_session_publication_enabled_v1()
        WHEN 'financial-management-system' THEN orgmaster_core.fms_session_publication_enabled_v1()
        WHEN 'orgmaster' THEN true ELSE false END) IS TRUE)
        THEN jsonb_build_object('affectedApplicationIds',jsonb_agg(DISTINCT application_id ORDER BY application_id))
        ELSE '{}'::jsonb END AS scope
    FROM changes GROUP BY principal_id,employee_id
  )
  SELECT jsonb_agg(jsonb_build_object('principalId',s.principal_id,'employeeId',s.employee_id,
      'accountType',fact->>'accountType','pairs',fact->'pairs') || s.scope ORDER BY s.principal_id)
    INTO targets FROM scopes s LEFT JOIN jsonb_array_elements(p_intrinsic_facts) fact
      ON fact->>'principalId'=s.principal_id AND fact->>'employeeId'=s.employee_id;
  IF targets IS NULL OR EXISTS (SELECT 1 FROM jsonb_array_elements(targets) target
    WHERE (target->>'accountType' IN ('human_personal','human_privileged')) IS NOT TRUE
      OR jsonb_typeof(target->'pairs') IS DISTINCT FROM 'array' OR jsonb_array_length(target->'pairs')=0)
    THEN RAISE EXCEPTION 'ADMIN_TARGET_INVALID'; END IF;
  payload:=jsonb_build_object('contractVersion','orgmaster.principal-lifecycle.v2','eventId',p_event_id::text,
    'operationId',p_command_id::text||':administration','sourceRevision',p_source_revision,'reasonCode','administration_changed',
    'originatingPrincipalId',p_actor_id,'initiatingPrincipalId',CASE WHEN p_actor_kind='principal' THEN p_actor_id END,
    'principals',targets)::text;
  INSERT INTO orgmaster_core.principal_lifecycle_events_v2(event_id,operation_id,source_revision,
    originating_principal_id,initiating_principal_id,reason_code,snapshot_text,snapshot_hash)
  VALUES(p_event_id,p_command_id::text||':administration',p_source_revision,p_actor_id,
    CASE WHEN p_actor_kind='principal' THEN p_actor_id END,'administration_changed',payload,encode(public.digest(payload,'sha256'),'hex'));
  INSERT INTO orgmaster_core.principal_lifecycle_delivery_v2(event_id) VALUES(p_event_id);
  FOR local_principal IN SELECT DISTINCT target->>'principalId' FROM jsonb_array_elements(targets) target
    WHERE (target->'affectedApplicationIds') ? 'orgmaster' ORDER BY 1
  LOOP
    INSERT INTO orgmaster_core.administration_session_fences_v1(principal_id,last_event_id)
    VALUES(local_principal,p_event_id)
    ON CONFLICT(principal_id) DO UPDATE SET last_event_id=EXCLUDED.last_event_id;
    UPDATE orgmaster_core.app_sessions SET revoked_at=clock_timestamp(),
      revoke_reason='administration_changed',updated_at=clock_timestamp()
      WHERE app_id='orgmaster' AND principal_id=local_principal AND revoked_at IS NULL AND expires_at>clock_timestamp();
  END LOOP;
END;
$enqueue$;

-- The FMS admission reader uses this projection while delivery is pending.
-- Preserve its prior behavior for identity, platform-wide, and historical events.
CREATE OR REPLACE FUNCTION orgmaster_core.project_fms_lifecycle_targets_v1(p_event_id uuid,p_snapshot text)
RETURNS void LANGUAGE sql SET search_path=pg_catalog AS $project$
  INSERT INTO orgmaster_core.fms_lifecycle_targets(principal_id,event_id)
  SELECT DISTINCT principal->>'principalId',p_event_id
  FROM jsonb_array_elements(p_snapshot::jsonb->'principals') principal
  WHERE principal->>'principalId' IS NOT NULL AND jsonb_array_length(principal->'pairs')>0
    AND (p_snapshot::jsonb->>'reasonCode'='administration_changed'
      AND principal->'affectedApplicationIds' IN ('["ai-pdm"]'::jsonb,'["orgmaster"]'::jsonb,'["ai-pdm","orgmaster"]'::jsonb)) IS NOT TRUE
  ON CONFLICT DO NOTHING
$project$;

-- Both Portal projections must accept the same approved OrgMaster role binding
-- as the writer. Keep the Principal, Employee, validity and manual grant fences.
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
  ELSE orgmaster_core.administrative_catalog_current_legacy_v1(grant_payload->>'applicationId',grant_payload->'catalogBinding') END));

DO $portal$
DECLARE
  definition text := pg_get_functiondef('orgmaster_contract.read_portal_orgmaster_visibility_v1(text,text)'::regprocedure);
  old_predicate text := 'orgmaster_core.administrative_catalog_current_legacy_v1(''orgmaster'', grant_row.value->''catalogBinding'')';
BEGIN
  IF strpos(definition,old_predicate)=0 THEN RAISE EXCEPTION 'ADMINISTRATION_PORTAL_PREDECESSOR_DRIFT'; END IF;
  EXECUTE replace(definition,old_predicate,'orgmaster_core.administrative_catalog_current_v1(''orgmaster'', grant_row.value->''catalogBinding'')');
END;
$portal$;
COMMIT;
