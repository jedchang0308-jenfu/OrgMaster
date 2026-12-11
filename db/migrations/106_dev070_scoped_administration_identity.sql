-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: scope existing administration identity and target-facts reads
-- compatibility: backward-compatible
-- governance-review: DEV-057 / DEV-070
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- This existing versioned reader now shares the canonical typed-account
-- evaluator. OrgMaster already reads its complete tuple through the full view.
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_ai_pdm_active_principal_accounts_v1(text)
  TO jenfu_orgmaster_runtime;

DO $identity$
DECLARE signature regprocedure; body text; prior text;
BEGIN
  signature:='orgmaster_core.assert_administration_session_v1(jsonb,text,boolean)'::regprocedure;
  body:=pg_get_functiondef(signature);
  prior:='FROM orgmaster_contract.v_active_principal_accounts_v1 account';
  IF (length(body)-length(replace(body,prior,'')))/length(prior)<>1 THEN
    RAISE EXCEPTION 'ADMINISTRATION_SESSION_ACCOUNT_PREDECESSOR_DRIFT';
  END IF;
  EXECUTE replace(body,prior,
    'FROM orgmaster_core.read_ai_pdm_principal_accounts_v1(p_principal,NULL,NULL,false) account');

  signature:='orgmaster_core.submit_administration_command_private_v1(jsonb,text,text,jsonb)'::regprocedure;
  body:=pg_get_functiondef(signature);
  prior:='FROM orgmaster_contract.v_active_principal_accounts_v1 account WHERE account.principal_id=target->>''principalId''';
  IF (length(body)-length(replace(body,prior,'')))/length(prior)<>1 THEN
    RAISE EXCEPTION 'ADMINISTRATION_TARGET_ACCOUNT_PREDECESSOR_DRIFT';
  END IF;
  EXECUTE replace(body,prior,
    'FROM orgmaster_core.read_ai_pdm_principal_accounts_v1(target->>''principalId'',NULL,NULL,false) account WHERE account.principal_id=target->>''principalId''');
END;
$identity$;
COMMIT;
