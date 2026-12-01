-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core
-- contract-impact: orgmaster.local-synthetic-lifecycle-relay.v1
-- compatibility: additive local-only provider binding; excluded from production
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
DO $guard$
BEGIN
 IF current_database()<>'jenfu_local_shared_daily' OR host(inet_server_addr())<>'127.0.0.1' OR inet_server_port()<>51870
 OR SESSION_USER<>'postgres' OR current_user<>'postgres' THEN RAISE EXCEPTION 'LOCAL_DAILY_RELAY_TARGET_INVALID'; END IF;
 IF (SELECT count(*) FROM orgmaster_core.workload_principal_bindings)<>2 OR EXISTS(
  SELECT 1 FROM orgmaster_core.workload_principal_bindings WHERE enabled OR binding_version<>1 OR provider_issuer<>'https://accounts.google.com'
  OR NOT ((principal_id='principal-workload:orgmaster-managed-identity-lifecycle' AND owner='orgmaster' AND purpose='managed-identity-lifecycle' AND provider_subject='109928765105400231333' AND db_session_user='orgmaster-prod-runtime@jenfu-platform-prod.iam')
   OR (principal_id='principal-workload:platform-principal-lifecycle-invalidation' AND owner='platform' AND purpose='principal-lifecycle-invalidation' AND provider_subject='101029748006912113815' AND db_session_user='platform-prod-runtime@jenfu-platform-prod.iam')))
 THEN RAISE EXCEPTION 'LOCAL_DAILY_RELAY_BINDING_DRIFT'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='local_orgmaster_runtime_d060_20261029' AND rolcanlogin AND NOT(rolsuper OR rolcreaterole OR rolcreatedb OR rolbypassrls) AND pg_has_role(rolname,'jenfu_orgmaster_runtime','MEMBER'))
 OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='local_platform_runtime_d021_20261029' AND rolcanlogin AND NOT(rolsuper OR rolcreaterole OR rolcreatedb OR rolbypassrls) AND pg_has_role(rolname,'jenfu_platform_runtime','MEMBER'))
 THEN RAISE EXCEPTION 'LOCAL_DAILY_RELAY_RUNTIME_INVALID'; END IF;
END;
$guard$;
SET LOCAL ROLE jenfu_orgmaster_migrator;
ALTER TABLE orgmaster_core.workload_principal_bindings DROP CONSTRAINT workload_principal_bindings_provider_issuer_check;
ALTER TABLE orgmaster_core.workload_principal_bindings DROP CONSTRAINT workload_principal_bindings_provider_subject_check;
ALTER TABLE orgmaster_core.workload_principal_bindings ADD CONSTRAINT workload_local_daily_provider_v1 CHECK (
 (provider_issuer='https://accounts.google.com' AND provider_subject~'^[0-9]{18,24}$')
 OR (current_database()='jenfu_local_shared_daily' AND provider_issuer='urn:jenfu:local-principal-sandbox' AND (
  (principal_id='principal-workload:orgmaster-managed-identity-lifecycle' AND owner='orgmaster' AND purpose='managed-identity-lifecycle' AND provider_subject='local-orgmaster-lifecycle-relay' AND db_session_user='local_orgmaster_runtime_d060_20261029')
  OR (principal_id='principal-workload:platform-principal-lifecycle-invalidation' AND owner='platform' AND purpose='principal-lifecycle-invalidation' AND provider_subject='local-platform-lifecycle-invalidation' AND db_session_user='local_platform_runtime_d021_20261029'))));
UPDATE orgmaster_core.workload_principal_bindings SET provider_issuer='urn:jenfu:local-principal-sandbox',
 provider_subject=CASE owner WHEN 'orgmaster' THEN 'local-orgmaster-lifecycle-relay' ELSE 'local-platform-lifecycle-invalidation' END,
 db_session_user=CASE owner WHEN 'orgmaster' THEN 'local_orgmaster_runtime_d060_20261029' ELSE 'local_platform_runtime_d021_20261029' END,
 enabled=true,binding_version=binding_version+1;
COMMIT;
