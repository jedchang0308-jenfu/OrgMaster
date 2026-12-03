-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core
-- contract-impact: preserve unrelated FMS admission during five-App scoped administration changes
-- compatibility: backward-compatible
-- governance-review: ORGMASTER/DEV-070, JENFU/DEV-015
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- Use the same validated frozen scope for the indexed FMS projection. Historical
-- global events and malformed scopes still fence every affected Principal.
CREATE OR REPLACE FUNCTION orgmaster_core.project_fms_lifecycle_targets_v1(p_event_id uuid,p_snapshot text)
RETURNS void LANGUAGE sql SET search_path=pg_catalog AS $project$
 INSERT INTO orgmaster_core.fms_lifecycle_targets(principal_id,event_id)
 SELECT DISTINCT principal->>'principalId',p_event_id
 FROM jsonb_array_elements(p_snapshot::jsonb->'principals') principal
 WHERE principal->>'principalId' IS NOT NULL AND jsonb_array_length(principal->'pairs')>0
  AND orgmaster_core.lifecycle_blocks_application_v1(p_event_id,principal->>'principalId','financial-management-system')
 ON CONFLICT DO NOTHING;
$project$;

-- Previously materialized targets remain immutable provenance. A stale App-only
-- target does not acquire a global meaning when this reader is upgraded.
DO $reader$
DECLARE body text:=pg_get_functiondef('orgmaster_core.read_fms_fact_accounts_at_v1(text,text,text,timestamptz)'::regprocedure);
 marker text:='delivery.status<>''completed''';
BEGIN
 IF strpos(body,marker)=0 THEN RAISE EXCEPTION 'FMS_SCOPED_TARGET_PREDECESSOR_DRIFT'; END IF;
 EXECUTE replace(body,marker,marker||' AND orgmaster_core.lifecycle_blocks_application_v1(delivery.event_id,target.principal_id,''financial-management-system'')');
END $reader$;
COMMIT;
