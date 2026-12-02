-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: administrator appointment authentication follows the verified session lifetime
-- compatibility: backward-compatible
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

CREATE OR REPLACE FUNCTION orgmaster_core.assert_administration_session_v1(p_actor jsonb,p_principal text,p_recent boolean) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE session_row orgmaster_core.app_sessions%ROWTYPE; epoch record;
BEGIN
 IF p_actor->>'kind'<>'principal' THEN RAISE EXCEPTION 'IDENTITY_CONTEXT_REQUIRED'; END IF;
 SELECT * INTO STRICT session_row FROM orgmaster_core.app_sessions WHERE id=(p_actor->>'sessionId')::uuid AND app_id='orgmaster' FOR SHARE;
 IF session_row.revoked_at IS NOT NULL OR session_row.expires_at<=clock_timestamp() OR session_row.principal_id IS DISTINCT FROM p_principal
 OR session_row.session_schema_version<>2 OR session_row.epoch_kind<>'principal'
 OR session_row.principal_auth_epoch IS DISTINCT FROM (p_actor->>'principalAuthEpoch')::bigint
 OR session_row.authenticated_at IS DISTINCT FROM (p_actor->>'authenticatedAt')::timestamptz
 OR session_row.assurance_level IS DISTINCT FROM p_actor->>'assuranceLevel'
 OR NOT EXISTS(SELECT 1 FROM orgmaster_contract.v_active_principal_accounts_v1 account WHERE account.principal_id=session_row.principal_id AND account.employee_id=session_row.employee_id AND account.principal_issuer=session_row.identity_issuer AND account.principal_subject=session_row.identity_subject)
 THEN RAISE EXCEPTION 'IDENTITY_CONTEXT_REQUIRED'; END IF;
 SELECT * INTO STRICT epoch FROM platform_contract.read_principal_auth_state_v3(p_principal);
 IF epoch.principal_id IS DISTINCT FROM p_principal OR epoch.auth_epoch IS DISTINCT FROM session_row.principal_auth_epoch OR(epoch.revoked_before IS NOT NULL AND session_row.authenticated_at<=epoch.revoked_before) THEN RAISE EXCEPTION 'IDENTITY_CONTEXT_REQUIRED'; END IF;
 -- p_recent remains in the ABI for existing callers. Management operations
 -- require authenticated assurance throughout the live session lifetime.
 IF p_recent AND session_row.assurance_level NOT IN('aal1','aal2') THEN RAISE EXCEPTION 'IDENTITY_CONTEXT_REQUIRED'; END IF;
END; $fn$;
COMMIT;
