-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core
-- contract-impact: fence current platform administrators before activation
-- compatibility: backward-compatible
-- governance-review: ORGMASTER/DEV-070, JENFU/DEV-022
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
SELECT pg_advisory_xact_lock(hashtext('dev070-administration'),hashtext(current_database()));
DO $activation$
DECLARE roots jsonb; ids jsonb;
BEGIN
 SELECT jsonb_agg(grant_payload ORDER BY grant_payload->>'id'),
        jsonb_agg(grant_payload->'id' ORDER BY grant_payload->>'id')
 INTO roots,ids FROM orgmaster_core.v_effective_administrative_grants_v1
 WHERE grant_payload->>'roleCode'='platform_super_admin';
 IF roots IS NOT NULL THEN
  PERFORM orgmaster_core.enqueue_administration_invalidation_v1(
   gen_random_uuid(),gen_random_uuid(),encode(public.digest(roots::text,'sha256'),'hex'),
   'orgmaster-definition-migration-141','workload',roots,ids,
   orgmaster_core.read_principal_lifecycle_facts_v2());
 END IF;
END $activation$;
COMMIT;
