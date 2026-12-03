-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core
-- contract-impact: local shared writer continuity checks follow authorization impact
-- compatibility: additive
-- governance-review: ORGMASTER/DEV-060, ORGMASTER/DEV-070
BEGIN;
SET LOCAL lock_timeout='5s';
DO $target$
BEGIN
 IF current_database() !~ '^jenfu_local_[a-z0-9_]+$' OR host(inet_server_addr()) IS DISTINCT FROM '127.0.0.1'
 OR NOT EXISTS(SELECT 1 FROM pg_database WHERE datname=current_database()
   AND shobj_description(oid,'pg_database') LIKE 'jenfu.local-principal-bootstrap.v1:%')
 THEN RAISE EXCEPTION 'LOCAL_SANDBOX_TARGET_REQUIRED'; END IF;
END $target$;
SET LOCAL ROLE jenfu_orgmaster_migrator;
DO $writer$
DECLARE
 definition text:=pg_get_functiondef('orgmaster_core.write_active_persistence_artifacts_with_administration_fence_v1(jsonb,text,text,text,text,jsonb)'::regprocedure);
 needle text:='PERFORM orgmaster_core.assert_administration_continuity_v1();';
 replacement text:=$scope$
 IF before_facts IS DISTINCT FROM after_facts
 OR before_employees IS DISTINCT FROM (
   SELECT COALESCE(jsonb_object_agg(employee_id,employee_status),'{}'::jsonb)
   FROM orgmaster_core.v_current_workspace_employees_v1)
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_changes) change
   WHERE change->>'artifactKey'='orgmaster-governance.v3.json')
 THEN
   PERFORM orgmaster_core.assert_administration_continuity_v1();
 END IF;
 $scope$;
BEGIN
 IF (length(definition)-length(replace(definition,needle,'')))/length(needle)<>1
 OR position('before_facts:=orgmaster_core.read_principal_lifecycle_facts_v2();' IN definition)=0
 OR position('after_facts:=orgmaster_core.read_principal_lifecycle_facts_v2();' IN definition)=0
 THEN RAISE EXCEPTION 'WORKSPACE_CONTINUITY_PREDECESSOR_DRIFT'; END IF;
 EXECUTE replace(definition,needle,replacement);
END $writer$;
COMMIT;
