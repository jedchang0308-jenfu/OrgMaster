-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: recognize exact effective grease App administrators in the existing user qualification manager
-- compatibility: backward-compatible
-- governance-review: DEV-070
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- Preserve the verified-session, exact Principal, authority lock, CAS, replay,
-- audit and same-transaction invalidation. Central administrator appointments
-- retain their existing platform-root boundary; this changes no other App role.
DO $qualification_manager$
DECLARE signature regprocedure; body text;
 needle text:='orgmaster_core.v_grease_trap_effective_roles_v1';
BEGIN
 FOR signature IN SELECT unnest(ARRAY[
  'orgmaster_core.manage_grease_trap_qualification_v1(jsonb,jsonb)'::regprocedure,
  'orgmaster_core.grease_trap_role_directory_v1(text)'::regprocedure])
 LOOP
  body:=pg_get_functiondef(signature);
  IF (length(body)-length(replace(body,needle,'')))/length(needle)<>1
  THEN RAISE EXCEPTION 'GREASE_ADMIN_MANAGER_PREDECESSOR_DRIFT'; END IF;
  EXECUTE replace(body,needle,'orgmaster_core.v_grease_trap_effective_roles_v2');
 END LOOP;
END $qualification_manager$;
COMMIT;
