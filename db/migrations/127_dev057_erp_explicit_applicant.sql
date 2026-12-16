-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: explicit employee applicant eligibility in both ERP v1 readers
-- compatibility: backward-compatible
-- governance-review: DEV-057 / DEV-015
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
-- Keep the published catalog, employee, scope, manual source and time guards.
-- Privileged accounts never inherit reviewer or finance from employee roles.
DO $change$
DECLARE
  reader regprocedure;
  body text;
  prior constant text := 'AND account.account_type = ''human_personal''';
  updated constant text := $predicate$AND (account.account_type = 'human_personal'
       OR (account.account_type = 'human_privileged'
           AND role.stable_role_id = 'role-erp-applicant'
           AND role.role_code = 'ERP_APPLICANT'))$predicate$;
BEGIN
  FOREACH reader IN ARRAY ARRAY[
    'orgmaster_contract.read_erp_session_authority_v1(text,text,text,text)'::regprocedure,
    'orgmaster_core.read_portal_erp_authority_for_principal_v1(text,text,text,text)'::regprocedure
  ] LOOP
    body := pg_get_functiondef(reader);
    IF length(body)-length(replace(body,prior,'')) <> length(prior)
       OR strpos(body,'direct_grants AS MATERIALIZED')=0
       OR strpos(body,'AND a.row->>''basis'' = ''manual''')=0
       OR strpos(body,'AND a.row->>''subjectKind'' = ''employee''')=0 THEN
      RAISE EXCEPTION 'ERP_APPLICANT_PREDECESSOR_DRIFT';
    END IF;
    EXECUTE replace(body,prior,updated);
  END LOOP;
END;
$change$;
COMMIT;
