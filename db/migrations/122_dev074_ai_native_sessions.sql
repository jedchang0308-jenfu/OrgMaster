-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: jenfu.ai-app.v1
-- compatibility: new-version
-- Matched AI runtime required: begin_ai_connection_guard_v1 must run before native SQL.
-- Old AI artifacts fail closed; native non-AI session verification remains compatible.
-- governance-review: ORGMASTER/DEV-074, JENFU/DEV-023
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

CREATE TABLE orgmaster_core.ai_connection_barriers_v1 (
 connection_id uuid NOT NULL, generation bigint NOT NULL CHECK(generation>=0),
 revoked_at timestamptz NOT NULL DEFAULT clock_timestamp(), receipt_id uuid NOT NULL,
 PRIMARY KEY(connection_id,generation)
);
CREATE TABLE orgmaster_core.ai_app_sessions_v1 (
 token_hash text PRIMARY KEY CHECK(length(token_hash)=64),
 native_session_id uuid NOT NULL REFERENCES orgmaster_core.app_sessions(id),
 connection_id uuid NOT NULL, generation bigint NOT NULL CHECK(generation>=0),
 environment text NOT NULL, authorization_version text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX ai_app_sessions_connection_v1 ON orgmaster_core.ai_app_sessions_v1(connection_id,generation);
CREATE TABLE orgmaster_core.ai_operation_results_v1 (
 principal_id text NOT NULL, operation_id uuid NOT NULL,
 operation text NOT NULL, intent_hash text NOT NULL CHECK(length(intent_hash)=64),
 result jsonb NOT NULL, committed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(principal_id,operation_id)
);
REVOKE ALL ON orgmaster_core.ai_connection_barriers_v1,orgmaster_core.ai_app_sessions_v1,orgmaster_core.ai_operation_results_v1 FROM PUBLIC;
GRANT SELECT,INSERT ON orgmaster_core.ai_connection_barriers_v1,orgmaster_core.ai_app_sessions_v1,orgmaster_core.ai_operation_results_v1 TO jenfu_orgmaster_runtime;
-- A backend's pg_locks row alone cannot distinguish a retained session lock
-- from an xact lock. Only the lock-acquiring guard may stamp the current xid.
ALTER TABLE orgmaster_core.ai_app_sessions_v1 ADD COLUMN guard_transaction_id xid8;
REVOKE INSERT ON orgmaster_core.ai_app_sessions_v1 FROM jenfu_orgmaster_runtime;
GRANT INSERT(token_hash,native_session_id,connection_id,generation,environment,authorization_version,created_at)
 ON orgmaster_core.ai_app_sessions_v1 TO jenfu_orgmaster_runtime;
CREATE FUNCTION orgmaster_core.begin_ai_connection_guard_v1(p_token_hash text,p_connection uuid,p_generation bigint,p_environment text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $guard$
BEGIN
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('orgmaster-ai-connection'),pg_catalog.hashtext(p_connection::text||':'||p_generation::text));
 IF EXISTS(SELECT 1 FROM orgmaster_core.ai_connection_barriers_v1 WHERE connection_id=p_connection AND generation=p_generation)
 THEN RAISE EXCEPTION 'AI_CONNECTION_REVOKED'; END IF;
 UPDATE orgmaster_core.ai_app_sessions_v1 ai SET guard_transaction_id=pg_catalog.pg_current_xact_id()
 FROM orgmaster_core.app_sessions native
 WHERE ai.token_hash=p_token_hash AND ai.connection_id=p_connection AND ai.generation=p_generation AND ai.environment=p_environment
 AND native.id=ai.native_session_id AND native.session_id_hash=ai.token_hash AND native.app_id='orgmaster';
 IF NOT FOUND THEN RAISE EXCEPTION 'IDENTITY_CONTEXT_REQUIRED'; END IF;
END; $guard$;
REVOKE ALL ON FUNCTION orgmaster_core.begin_ai_connection_guard_v1(text,uuid,bigint,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_core.begin_ai_connection_guard_v1(text,uuid,bigint,text) TO jenfu_orgmaster_runtime;

CREATE OR REPLACE FUNCTION orgmaster_core.assert_administration_session_v1(p_actor jsonb,p_principal text,p_recent boolean) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE session_row orgmaster_core.app_sessions%ROWTYPE; epoch record; ai_session orgmaster_core.ai_app_sessions_v1%ROWTYPE;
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

 SELECT * INTO ai_session FROM orgmaster_core.ai_app_sessions_v1 WHERE native_session_id=session_row.id;
 IF FOUND THEN
  -- Durable binding, never an issuer, actor label or caller-controlled setting.
  IF ai_session.token_hash IS DISTINCT FROM session_row.session_id_hash
    OR ai_session.guard_transaction_id IS DISTINCT FROM pg_catalog.pg_current_xact_id()
    OR (SELECT count(*) FROM orgmaster_core.ai_app_sessions_v1 WHERE native_session_id=session_row.id)<>1
  THEN RAISE EXCEPTION 'IDENTITY_CONTEXT_REQUIRED'; END IF;
  -- store.guard takes this two-key transaction lock BEFORE native authority and
  -- session locks. Here we only prove ownership; taking a lock here inverts that
  -- order. objsubid=2 distinguishes the two-int advisory-lock namespace.
  IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_locks held
    WHERE held.locktype='advisory' AND held.pid=pg_catalog.pg_backend_pid()
    AND held.database=(SELECT oid FROM pg_catalog.pg_database WHERE datname=pg_catalog.current_database())
    AND held.classid::bigint=(pg_catalog.hashtext('orgmaster-ai-connection')::bigint & 4294967295::bigint)
    AND held.objid::bigint=(pg_catalog.hashtext(ai_session.connection_id::text||':'||ai_session.generation::text)::bigint & 4294967295::bigint)
    AND held.objsubid=2 AND held.mode='ExclusiveLock' AND held.granted
    AND held.virtualtransaction=(SELECT own.virtualtransaction FROM pg_catalog.pg_locks own
      WHERE own.locktype='virtualxid' AND own.pid=pg_catalog.pg_backend_pid() AND own.mode='ExclusiveLock' AND own.granted LIMIT 1))
   OR EXISTS(SELECT 1 FROM orgmaster_core.ai_connection_barriers_v1 barrier
      WHERE barrier.connection_id=ai_session.connection_id AND barrier.generation=ai_session.generation)
  THEN RAISE EXCEPTION 'IDENTITY_CONTEXT_REQUIRED'; END IF;
 ELSE
  SELECT * INTO STRICT epoch FROM platform_contract.read_principal_auth_state_v3(p_principal);
  IF epoch.principal_id IS DISTINCT FROM p_principal OR epoch.auth_epoch IS DISTINCT FROM session_row.principal_auth_epoch OR(epoch.revoked_before IS NOT NULL AND session_row.authenticated_at<=epoch.revoked_before) THEN RAISE EXCEPTION 'IDENTITY_CONTEXT_REQUIRED'; END IF;
 END IF;
 IF p_recent AND session_row.assurance_level NOT IN('aal1','aal2') THEN RAISE EXCEPTION 'IDENTITY_CONTEXT_REQUIRED'; END IF;
END; $fn$;

COMMIT;
