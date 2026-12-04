-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core
-- contract-impact: local workload registry owner bootstrap
-- compatibility: additive local-only
-- governance-review: ORGMASTER/DEV-060, ORGMASTER/DEV-070
BEGIN;
DO $target$
BEGIN
 IF current_database() !~ '^jenfu_local_[a-z0-9_]+$' OR host(inet_server_addr()) IS DISTINCT FROM '127.0.0.1'
 OR NOT EXISTS(SELECT 1 FROM pg_database WHERE datname=current_database() AND shobj_description(oid,'pg_database') LIKE 'jenfu.local-principal-bootstrap.v1:%')
 THEN RAISE EXCEPTION 'LOCAL_SANDBOX_TARGET_REQUIRED'; END IF;
END $target$;
SET LOCAL ROLE jenfu_orgmaster_migrator;
ALTER TABLE orgmaster_core.workload_principal_bindings DROP CONSTRAINT IF EXISTS workload_principal_bindings_provider_issuer_check;
ALTER TABLE orgmaster_core.workload_principal_bindings DROP CONSTRAINT IF EXISTS workload_principal_bindings_provider_subject_check;
ALTER TABLE orgmaster_core.workload_principal_bindings DROP CONSTRAINT IF EXISTS workload_local_daily_provider_v1;
ALTER TABLE orgmaster_core.workload_principal_bindings ADD CONSTRAINT workload_local_host_provider_v1 CHECK(
 (provider_issuer='https://accounts.google.com' AND provider_subject~'^[0-9]{18,24}$')
 OR (current_database()~'^jenfu_local_[a-z0-9_]+$' AND provider_issuer='urn:jenfu:local-principal-sandbox'
   AND ((owner='orgmaster' AND purpose='managed-identity-lifecycle' AND provider_subject='local-orgmaster-lifecycle-relay')
     OR(owner='platform' AND purpose='principal-lifecycle-invalidation' AND provider_subject='local-platform-lifecycle-invalidation'))));
CREATE TABLE orgmaster_core.local_lifecycle_workload_receipts(
 command_id uuid PRIMARY KEY, request jsonb NOT NULL, before_bindings jsonb NOT NULL, after_bindings jsonb NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TRIGGER local_workload_receipt_immutable BEFORE UPDATE OR DELETE ON orgmaster_core.local_lifecycle_workload_receipts
 FOR EACH ROW EXECUTE FUNCTION orgmaster_core.reject_lifecycle_payload_mutation_v2();
REVOKE ALL ON orgmaster_core.local_lifecycle_workload_receipts FROM PUBLIC;
CREATE FUNCTION orgmaster_core.configure_local_lifecycle_workloads_v1(p_command uuid,p_orgmaster_role text,p_platform_role text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE request jsonb; prior record; before_rows jsonb; after_rows jsonb;
BEGIN
 IF current_database() !~ '^jenfu_local_[a-z0-9_]+$' OR host(inet_server_addr()) IS DISTINCT FROM '127.0.0.1'
 OR NOT EXISTS(SELECT 1 FROM pg_database WHERE datname=current_database() AND shobj_description(oid,'pg_database') LIKE 'jenfu.local-principal-bootstrap.v1:%')
 OR NOT pg_has_role(SESSION_USER,'jenfu_orgmaster_migrator','MEMBER') OR pg_has_role(SESSION_USER,'jenfu_orgmaster_runtime','MEMBER')
 OR p_orgmaster_role=p_platform_role THEN RAISE EXCEPTION 'LOCAL_WORKLOAD_TARGET_INVALID'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=p_orgmaster_role AND rolcanlogin AND NOT(rolsuper OR rolcreaterole OR rolcreatedb OR rolbypassrls OR rolreplication)
   AND pg_has_role(rolname,'jenfu_orgmaster_runtime','MEMBER') AND NOT pg_has_role(rolname,'jenfu_orgmaster_migrator','MEMBER'))
 OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=p_platform_role AND rolcanlogin AND NOT(rolsuper OR rolcreaterole OR rolcreatedb OR rolbypassrls OR rolreplication)
   AND pg_has_role(rolname,'jenfu_platform_runtime','MEMBER') AND NOT pg_has_role(rolname,'jenfu_platform_migrator','MEMBER'))
 THEN RAISE EXCEPTION 'LOCAL_WORKLOAD_RUNTIME_INVALID'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('orgmaster-local-workload-bootstrap',0));
 request:=jsonb_build_object('database',current_database(),'orgmasterRole',p_orgmaster_role,'platformRole',p_platform_role);
 SELECT * INTO prior FROM orgmaster_core.local_lifecycle_workload_receipts WHERE command_id=p_command;
 IF FOUND THEN
  IF prior.request<>request THEN RAISE EXCEPTION 'LOCAL_WORKLOAD_COMMAND_CONFLICT'; END IF;
  RETURN prior.after_bindings;
 END IF;
 SELECT jsonb_agg(to_jsonb(b) ORDER BY b.principal_id) INTO before_rows FROM orgmaster_core.workload_principal_bindings b
 WHERE (owner='orgmaster' AND purpose='managed-identity-lifecycle') OR(owner='platform' AND purpose='principal-lifecycle-invalidation');
 IF jsonb_array_length(before_rows)<>2 OR EXISTS(SELECT 1 FROM jsonb_array_elements(before_rows) b
   WHERE b->>'provider_issuer'='https://accounts.google.com' AND (b->>'enabled')::boolean)
 THEN RAISE EXCEPTION 'LOCAL_WORKLOAD_PREDECESSOR_INVALID'; END IF;
 UPDATE orgmaster_core.workload_principal_bindings SET provider_issuer='urn:jenfu:local-principal-sandbox',
   provider_subject=CASE owner WHEN 'orgmaster' THEN 'local-orgmaster-lifecycle-relay' ELSE 'local-platform-lifecycle-invalidation' END,
   db_session_user=CASE owner WHEN 'orgmaster' THEN p_orgmaster_role ELSE p_platform_role END,
   binding_version=binding_version+1,enabled=true
 WHERE (owner='orgmaster' AND purpose='managed-identity-lifecycle') OR(owner='platform' AND purpose='principal-lifecycle-invalidation');
 SELECT jsonb_agg(to_jsonb(b) ORDER BY b.principal_id) INTO after_rows FROM orgmaster_core.workload_principal_bindings b
 WHERE (owner='orgmaster' AND purpose='managed-identity-lifecycle') OR(owner='platform' AND purpose='principal-lifecycle-invalidation');
 INSERT INTO orgmaster_core.local_lifecycle_workload_receipts VALUES(p_command,request,before_rows,after_rows,clock_timestamp());
 RETURN after_rows;
END $fn$;
REVOKE ALL ON FUNCTION orgmaster_core.configure_local_lifecycle_workloads_v1(uuid,text,text) FROM PUBLIC,jenfu_orgmaster_runtime,jenfu_platform_runtime;
COMMIT;
