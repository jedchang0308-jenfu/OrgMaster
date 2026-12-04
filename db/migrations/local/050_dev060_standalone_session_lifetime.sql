-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: local standalone admission after native migration 080
-- compatibility: additive
-- governance-review: ORGMASTER/DEV-060
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
DO $target$
BEGIN
 IF current_database() !~ '^jenfu_local_[a-z0-9_]+$' OR host(inet_server_addr()) IS DISTINCT FROM '127.0.0.1'
 OR NOT EXISTS(SELECT 1 FROM pg_database WHERE datname=current_database() AND shobj_description(oid,'pg_database') LIKE 'jenfu.local-principal-bootstrap.v1:%')
 THEN RAISE EXCEPTION 'LOCAL_SANDBOX_TARGET_REQUIRED'; END IF;
END $target$;
DO $fence$
DECLARE
 original text := pg_get_functiondef('orgmaster_core.assert_administration_session_v1(jsonb,text,boolean)'::regprocedure);
 patch text;
BEGIN
 patch := replace(original, 'OR NOT EXISTS(SELECT 1 FROM orgmaster_contract.v_active_principal_accounts_v1',
  'OR (session_row.identity_issuer <> ''urn:orgmaster:standalone'' AND NOT EXISTS(SELECT 1 FROM orgmaster_contract.v_active_principal_accounts_v1');
 IF patch=original THEN RAISE EXCEPTION 'LOCAL_WRITER_SOURCE_MISMATCH'; END IF;
 original := patch;
 patch := replace(original,'account.principal_subject=session_row.identity_subject)',
   'account.principal_subject=session_row.identity_subject))');
 IF patch=original THEN RAISE EXCEPTION 'LOCAL_WRITER_SOURCE_MISMATCH'; END IF;
 original := patch;
 patch := replace(original,'SELECT * INTO STRICT epoch FROM platform_contract.read_principal_auth_state_v3(p_principal);',
  'IF session_row.identity_issuer = ''urn:orgmaster:standalone'' THEN
     SELECT a.principal_id, a.epoch AS auth_epoch, NULL::timestamptz AS revoked_before INTO STRICT epoch
     FROM orgmaster_core.local_standalone_appointments a
     WHERE a.principal_id=p_principal AND a.employee_id=session_row.employee_id AND a.profile_id=session_row.identity_subject
       AND a.company_id=''company-jenfu'' AND a.enabled AND a.role_id=''role-orgmaster-admin'' FOR SHARE;
   ELSE SELECT * INTO STRICT epoch FROM platform_contract.read_principal_auth_state_v3(p_principal); END IF;');
 IF patch=original THEN RAISE EXCEPTION 'LOCAL_WRITER_SOURCE_MISMATCH'; END IF;
 EXECUTE patch;
END $fence$;
COMMIT;
