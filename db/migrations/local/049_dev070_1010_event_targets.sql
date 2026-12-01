-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_contract
-- contract-impact: synthetic administration event point lookup
-- compatibility: additive
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
DO $target$ BEGIN
 IF SESSION_USER<>'postgres' OR current_database()<>'jenfu_local_shared_daily'
   OR host(inet_server_addr()) IS DISTINCT FROM '127.0.0.1' OR inet_server_port() IS DISTINCT FROM 51870
 THEN RAISE EXCEPTION 'LOCAL_1010_OWNER_TARGET_INVALID'; END IF;
END; $target$;
CREATE FUNCTION orgmaster_contract.read_local_1010_administration_event_v1(p_event uuid,p_hash text)
RETURNS TABLE(payload jsonb) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $read$
 SELECT jsonb_build_object('reasonCode',s->>'reasonCode','operationId',e.operation_id,'sourceRevision',e.source_revision,
   'principals',(SELECT jsonb_agg(jsonb_build_object('principalId',p->>'principalId','employeeId',p->>'employeeId'))
     FROM jsonb_array_elements(s->'principals') p))
 FROM orgmaster_core.principal_lifecycle_events_v2 e CROSS JOIN LATERAL (SELECT e.snapshot_text::jsonb AS s) source
 WHERE e.event_id=p_event AND orgmaster_core.administration_lifecycle_event_eligible_v1(p_event,p_hash)
 AND e.snapshot_hash=p_hash AND e.operation_id=s->>'operationId' AND e.source_revision=s->>'sourceRevision'
 AND EXISTS (SELECT 1 FROM orgmaster_core.workload_principal_bindings b WHERE b.enabled AND b.owner='platform'
   AND b.purpose='principal-lifecycle-invalidation' AND b.provider_issuer='urn:jenfu:local-principal-sandbox'
   AND b.provider_subject='local-platform-lifecycle-invalidation' AND b.db_session_user=SESSION_USER)
 AND NOT EXISTS (SELECT FROM jsonb_array_elements(s->'principals') p WHERE
   (p->>'principalId',p->>'employeeId') NOT IN (('local-active','employee-local-active'),
    ('local-catalog-system-admin','employee-local-catalog-system-admin'),('local-catalog-pdm-admin','employee-local-catalog-pdm-admin')));
$read$;
REVOKE ALL ON FUNCTION orgmaster_contract.read_local_1010_administration_event_v1(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_local_1010_administration_event_v1(uuid,text) TO jenfu_platform_runtime;
COMMIT;
