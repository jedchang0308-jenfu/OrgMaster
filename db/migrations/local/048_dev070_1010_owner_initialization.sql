-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core
-- contract-impact: local 1010 one-time administration owner
-- compatibility: additive
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
DO $target$
DECLARE previous_rule text;
BEGIN
 IF SESSION_USER <> 'postgres' OR current_database() <> 'jenfu_local_shared_daily'
    OR host(inet_server_addr()) IS DISTINCT FROM '127.0.0.1' OR inet_server_port() IS DISTINCT FROM 51870
    OR NOT EXISTS (SELECT 1 FROM pg_database WHERE datname=current_database()
      AND shobj_description(oid,'pg_database') LIKE 'jenfu.local-principal-bootstrap.v1:shared-daily:%')
 THEN RAISE EXCEPTION 'LOCAL_1010_OWNER_TARGET_INVALID'; END IF;
 SELECT pg_get_expr(conbin,conrelid) INTO STRICT previous_rule FROM pg_constraint
 WHERE conrelid='orgmaster_core.workload_principal_bindings'::regclass AND conname='workload_local_daily_provider_v1';
 EXECUTE format('ALTER TABLE orgmaster_core.workload_principal_bindings ADD CONSTRAINT workload_local_daily_provider_v2 CHECK ((%s) OR
   (current_database()=''jenfu_local_shared_daily'' AND owner=''orgmaster'' AND purpose=''administration-initialize''
    AND provider_issuer=''urn:jenfu:local-postgres-owner'' AND provider_subject=''postgres'' AND db_session_user=''postgres''
    AND principal_id=''principal-workload:orgmaster-1010-initialize'' AND bound_target_principal_id=''local-active''
    AND bound_target_employee_id=''employee-local-active'' AND bound_environment_key=''jenfu_local_shared_daily''))',previous_rule);
 ALTER TABLE orgmaster_core.workload_principal_bindings DROP CONSTRAINT workload_local_daily_provider_v1;
END; $target$;
COMMIT;
