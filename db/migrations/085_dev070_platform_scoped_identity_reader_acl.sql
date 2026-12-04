-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core
-- contract-impact: exact nested Platform identity reader execution
-- compatibility: additive
-- governance-review: ORGMASTER/DEV-070, JENFU/DEV-015
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
-- Platform's native identity initializer is SECURITY DEFINER. Its owner reads
-- the existing OrgMaster contract view and must execute the view's predicate.
-- This grants neither schema USAGE nor relation access, ownership or DDL.
GRANT EXECUTE ON FUNCTION orgmaster_core.lifecycle_blocks_application_v1(uuid,text,text)
 TO jenfu_platform_migrator;
COMMIT;
