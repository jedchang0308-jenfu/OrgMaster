-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: equivalent bulk PDM mapping cardinality for governance directories
-- compatibility: backward-compatible
-- governance-review: DEV-057
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- 090 unified live and temporal qualification, but replaced the bulk mapping
-- count introduced by 073 with a correlated mapping evaluation per Principal.
-- Restore that optimization on the unified evaluator's exact time/publication
-- source. The scalar login path and every qualification predicate stay intact.
DO $bulk$
DECLARE body text:=replace(pg_get_functiondef(
  'orgmaster_core.evaluate_pdm_grants_v1(text,text,boolean,timestamptz,boolean)'::regprocedure),E'\r\n',E'\n');
  prior_input constant text:=E'), active_principals AS (\n    SELECT typed.principal_id';
  bulk_input constant text:=E'), mapping_counts AS MATERIALIZED (\n    SELECT mapping.principal_id,count(*) AS pair_count\n    FROM orgmaster_core.read_employee_mappings_at_v1(NULL,p_at,p_publication) mapping\n    WHERE p_all\n    GROUP BY mapping.principal_id\n), active_principals AS (\n    SELECT typed.principal_id';
  prior_check constant text:='AND count(*)=(SELECT count(*) FROM orgmaster_core.read_employee_mappings_at_v1(typed.principal_id,p_at,p_publication))';
  bulk_check constant text:='AND count(*)=CASE WHEN p_all THEN COALESCE(
        (SELECT pair_count FROM mapping_counts WHERE principal_id=typed.principal_id),0
      ) ELSE (SELECT count(*) FROM orgmaster_core.read_employee_mappings_at_v1(typed.principal_id,p_at,p_publication)) END';
BEGIN
  IF cardinality(string_to_array(body,prior_input))<>2
    OR cardinality(string_to_array(body,prior_check))<>2 THEN
    RAISE EXCEPTION 'DEV057_BULK_PDM_CARDINALITY_PREDECESSOR_DRIFT';
  END IF;
  EXECUTE replace(replace(body,prior_input,bulk_input),prior_check,bulk_check);
END;
$bulk$;
COMMIT;
