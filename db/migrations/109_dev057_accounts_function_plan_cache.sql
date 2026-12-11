-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: preserve complete account tuples after mixed point and bulk reads
-- compatibility: backward-compatible
-- governance-review: DEV-057
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- A backend warmed by Principal-scoped calls can select a generic internal
-- plan unsuitable for the same evaluator's all-Principal branch. Limit custom
-- planning to this evidenced evaluator; do not change callers, rows or global
-- connection settings. ALTER preserves its body, owner, ACL and other settings.
DO $accounts_plan$
DECLARE target regprocedure:='orgmaster_core.evaluate_pdm_accounts_v1(text,text,text,boolean,timestamptz,boolean)'::regprocedure;
BEGIN
 IF NOT EXISTS(SELECT FROM pg_proc p JOIN pg_language l ON l.oid=p.prolang
   WHERE p.oid=target AND pg_get_userbyid(p.proowner)='jenfu_orgmaster_migrator'
     AND l.lanname='sql' AND p.prosecdef AND p.provolatile='s'
     AND 'search_path=pg_catalog'=ANY(p.proconfig)
     AND NOT EXISTS(SELECT FROM unnest(p.proconfig) setting WHERE setting LIKE 'plan_cache_mode=%'))
 THEN RAISE EXCEPTION 'DEV057_ACCOUNTS_PLAN_PREDECESSOR_DRIFT'; END IF;
 ALTER FUNCTION orgmaster_core.evaluate_pdm_accounts_v1(text,text,text,boolean,timestamptz,boolean)
   SET plan_cache_mode=force_custom_plan;
END;
$accounts_plan$;
COMMIT;
