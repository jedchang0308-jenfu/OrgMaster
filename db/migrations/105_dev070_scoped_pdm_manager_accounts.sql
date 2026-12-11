-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: existing PDM manager predicate scopes its outer typed account lookup
-- compatibility: backward-compatible
-- governance-review: DEV-057 / DEV-070 / AI-PDM DEV-121
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

DO $manager$
DECLARE body text:=pg_get_functiondef('orgmaster_contract.ai_pdm_role_policy_manager_eligible_v2(text,text,text,text)'::regprocedure);
  prior text:='FROM orgmaster_contract.v_active_principal_accounts_v1 typed';
  scoped text:='FROM orgmaster_core.read_ai_pdm_principal_accounts_v1(p_principal,p_issuer,p_subject,false) typed';
BEGIN
  IF (length(body)-length(replace(body,prior,'')))/length(prior)<>1
    OR strpos(body,'read_ai_pdm_principal_effective_grants_v5(p_principal,p_employee)')=0 THEN
    RAISE EXCEPTION 'PDM_MANAGER_ACCOUNT_PREDECESSOR_DRIFT';
  END IF;
  -- The same evaluator supplies the exact Principal's aliases. Preserve the
  -- original provider-pair, Employee, direct/global grant and catalog checks.
  EXECUTE replace(body,prior,scoped);
END;
$manager$;
COMMIT;
