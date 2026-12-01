-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: orgmaster.read_grease_trap_grant.v1 and existing Portal visibility v1
-- compatibility: additive
-- governance-review: Grease-Trap DEV-038
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

CREATE TABLE orgmaster_core.grease_trap_qualifications_v1 (
 principal_id text PRIMARY KEY, employee_id text NOT NULL,
 status text NOT NULL CHECK(status IN('active','retired')),
 assignment_version bigint NOT NULL CHECK(assignment_version>0),
 valid_from timestamptz NOT NULL, valid_until timestamptz,
 updated_by text NOT NULL, reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 240),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(valid_until IS NULL OR valid_from<valid_until)
);
CREATE TABLE orgmaster_core.grease_trap_commands_v1 (
 command_id uuid PRIMARY KEY, actor_id text NOT NULL, request jsonb NOT NULL,
 result jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE orgmaster_core.grease_trap_effective_fences_v1 (
 principal_id text PRIMARY KEY, snapshot jsonb
);

-- A qualification is an explicit exact-Principal appointment. Neither employee
-- membership nor OrgMaster administration confers application access.
CREATE VIEW orgmaster_core.v_grease_trap_effective_grants_v1 WITH(security_barrier=true) AS
WITH publication AS (
 SELECT orgmaster_core.read_administration_publication_v1() AS payload
), link_limits AS (
 SELECT link->>'principalId' AS principal_id,min((link->>'validTo')::timestamptz) AS valid_until
 FROM publication CROSS JOIN LATERAL jsonb_array_elements(COALESCE(payload#>'{policy,identityLinks}','[]')) link
 WHERE link->>'status'='active' AND (link->>'validFrom')::timestamptz<=CURRENT_TIMESTAMP
 AND (link->>'validTo' IS NULL OR (link->>'validTo')::timestamptz>CURRENT_TIMESTAMP)
 GROUP BY link->>'principalId'
), accounts AS (
 SELECT principal_id,min(employee_id) AS employee_id,
 jsonb_agg(jsonb_build_array(principal_issuer,principal_subject,account_type) ORDER BY principal_issuer,principal_subject) AS identities
 FROM orgmaster_contract.v_active_principal_accounts_v1
 WHERE account_type IN('human_personal','human_privileged') AND employee_status='active'
 GROUP BY principal_id HAVING count(DISTINCT employee_id)=1
)
SELECT qualification.principal_id,qualification.employee_id,qualification.assignment_version,
 LEAST(qualification.valid_until,limits.valid_until) AS valid_until,account.identities
FROM orgmaster_core.grease_trap_qualifications_v1 qualification
JOIN accounts account USING(principal_id,employee_id)
LEFT JOIN link_limits limits USING(principal_id)
WHERE qualification.status='active' AND qualification.valid_from<=CURRENT_TIMESTAMP
 AND (qualification.valid_until IS NULL OR qualification.valid_until>CURRENT_TIMESTAMP);

CREATE FUNCTION orgmaster_contract.read_grease_trap_grant_v1(p_principal_id text,p_employee_id text)
RETURNS TABLE(principal_id text,employee_id text,assignment_version bigint,valid_until timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT grant_row.principal_id,grant_row.employee_id,grant_row.assignment_version,grant_row.valid_until
 FROM orgmaster_core.v_grease_trap_effective_grants_v1 grant_row
 WHERE grant_row.principal_id=p_principal_id AND grant_row.employee_id=p_employee_id;
$$;

-- One private marker per original transaction, regardless of statement/row count.
-- The marker is deleted by its deferred callback and never persists after COMMIT.
CREATE TABLE orgmaster_core.grease_trap_reconcile_queue_v1 (
 transaction_id xid8 PRIMARY KEY
);
CREATE FUNCTION orgmaster_core.refresh_grease_trap_fences_v1() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE target record; next_snapshot jsonb; previous_snapshot jsonb;
BEGIN
 FOR target IN SELECT principal_id FROM orgmaster_core.grease_trap_qualifications_v1 UNION SELECT principal_id FROM orgmaster_core.grease_trap_effective_fences_v1 ORDER BY principal_id LOOP
  SELECT jsonb_build_object('employeeId',grant_row.employee_id,'validUntil',grant_row.valid_until,'identities',grant_row.identities)
   INTO next_snapshot FROM orgmaster_core.v_grease_trap_effective_grants_v1 grant_row WHERE grant_row.principal_id=target.principal_id;
  SELECT snapshot INTO previous_snapshot FROM orgmaster_core.grease_trap_effective_fences_v1 WHERE principal_id=target.principal_id;
  -- Unchanged people incur no row lock and no fence write.
  IF next_snapshot IS NOT DISTINCT FROM previous_snapshot THEN CONTINUE; END IF;
  -- Same versioned consumer fence as invalidate_principal_sessions_v1. Recheck
  -- after waiting: another committed publisher may already have reconciled it.
  PERFORM pg_advisory_xact_lock(hashtextextended('grease-trap:principal:'||target.principal_id,0));
  SELECT jsonb_build_object('employeeId',grant_row.employee_id,'validUntil',grant_row.valid_until,'identities',grant_row.identities)
   INTO next_snapshot FROM orgmaster_core.v_grease_trap_effective_grants_v1 grant_row WHERE grant_row.principal_id=target.principal_id;
  SELECT snapshot INTO previous_snapshot FROM orgmaster_core.grease_trap_effective_fences_v1 WHERE principal_id=target.principal_id FOR UPDATE;
  IF next_snapshot IS NOT DISTINCT FROM previous_snapshot THEN CONTINUE; END IF;
  IF to_regprocedure('grease_trap_contract.invalidate_principal_sessions_v1(text)') IS NULL THEN
   RAISE EXCEPTION 'GREASE_TRAP_REVOCATION_UNAVAILABLE';
  END IF;
  PERFORM grease_trap_contract.invalidate_principal_sessions_v1(target.principal_id);
  INSERT INTO orgmaster_core.grease_trap_effective_fences_v1(principal_id,snapshot) VALUES(target.principal_id,next_snapshot)
   ON CONFLICT(principal_id) DO UPDATE SET snapshot=EXCLUDED.snapshot;
 END LOOP;
END; $$;
CREATE FUNCTION orgmaster_core.sync_grease_trap_fences_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 INSERT INTO orgmaster_core.grease_trap_reconcile_queue_v1(transaction_id) VALUES(pg_current_xact_id()) ON CONFLICT DO NOTHING;
 RETURN NULL;
END; $$;
CREATE FUNCTION orgmaster_core.reconcile_queued_grease_trap_fences_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM orgmaster_core.refresh_grease_trap_fences_v1();
 DELETE FROM orgmaster_core.grease_trap_reconcile_queue_v1 WHERE transaction_id=NEW.transaction_id;
 RETURN NULL;
END; $$;
CREATE CONSTRAINT TRIGGER grease_trap_final_transaction_fence AFTER INSERT ON orgmaster_core.grease_trap_reconcile_queue_v1
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION orgmaster_core.reconcile_queued_grease_trap_fences_v1();
CREATE TRIGGER grease_trap_qualification_fence AFTER INSERT OR UPDATE OR DELETE ON orgmaster_core.grease_trap_qualifications_v1
 FOR EACH STATEMENT EXECUTE FUNCTION orgmaster_core.sync_grease_trap_fences_v1();
-- Source publication remains owned by the verified identity-fenced v3 writer.
-- A batch of N source rows enqueues one final-state reconciliation, not N*M
-- writes across M employees. Explicit SET CONSTRAINTS may flush an intermediate
-- boundary; later source statements enqueue a new check for their final state.
DO $hooks$ DECLARE relation text;
BEGIN
 FOREACH relation IN ARRAY ARRAY['persistence_authority','persistence_batches','persistence_artifacts','managed_daily_identities','managed_identity_observations','managed_identity_admission_authority','managed_identity_lifecycle_outbox','principal_lifecycle_events_v2','principal_lifecycle_delivery_v2'] LOOP
  IF to_regclass('orgmaster_core.'||relation) IS NOT NULL THEN
   EXECUTE format('CREATE TRIGGER grease_trap_identity_fence AFTER INSERT OR UPDATE OR DELETE ON orgmaster_core.%I FOR EACH STATEMENT EXECUTE FUNCTION orgmaster_core.sync_grease_trap_fences_v1()',relation);
  END IF;
 END LOOP;
END; $hooks$;

CREATE FUNCTION orgmaster_core.grease_trap_qualification_directory_v1() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH accounts AS (
  SELECT principal_id,min(employee_id) AS employee_id FROM orgmaster_contract.v_active_principal_accounts_v1
  WHERE account_type IN('human_personal','human_privileged') AND employee_status='active'
  GROUP BY principal_id HAVING count(DISTINCT employee_id)=1
 ), targets AS (
  SELECT principal_id,employee_id FROM accounts
  UNION SELECT principal_id,employee_id FROM orgmaster_core.grease_trap_qualifications_v1
 ) SELECT jsonb_build_object('contractVersion','orgmaster.grease-trap-qualifications.v1','users',COALESCE(jsonb_agg(jsonb_build_object(
  'principalId',target.principal_id,'employeeId',target.employee_id,'displayName',COALESCE(display.employee_name,target.employee_id),
  'identityActive',account.principal_id IS NOT NULL,'eligible',effective.principal_id IS NOT NULL,
  'status',COALESCE(qualification.status,'unassigned'),'revision',COALESCE(qualification.assignment_version,0)::text,
  'validFrom',qualification.valid_from,'validUntil',qualification.valid_until
 ) ORDER BY COALESCE(display.employee_name,target.employee_id),target.principal_id),'[]'::jsonb))
 FROM targets target LEFT JOIN accounts account USING(principal_id,employee_id)
 LEFT JOIN orgmaster_core.grease_trap_qualifications_v1 qualification USING(principal_id,employee_id)
 LEFT JOIN orgmaster_core.v_grease_trap_effective_grants_v1 effective USING(principal_id,employee_id)
 LEFT JOIN LATERAL(SELECT employee_name FROM orgmaster_contract.v_principal_display_profiles_v1 profile WHERE profile.principal_id=target.principal_id LIMIT 1) display ON true;
$$;

CREATE FUNCTION orgmaster_core.manage_grease_trap_qualification_v1(p_actor jsonb,p_command jsonb DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor_id text:=p_actor->>'principalId'; prior orgmaster_core.grease_trap_commands_v1%ROWTYPE;
 current_row orgmaster_core.grease_trap_qualifications_v1%ROWTYPE; target_id text:=p_command->>'principalId';
 next_status text:=p_command->>'status'; next_from timestamptz; next_until timestamptz; result jsonb;
BEGIN
 PERFORM 1 FROM orgmaster_core.persistence_authority WHERE singleton FOR SHARE;
 IF actor_id IS NULL OR actor_id='' THEN RAISE EXCEPTION 'IDENTITY_CONTEXT_REQUIRED'; END IF;
 BEGIN PERFORM orgmaster_core.assert_administration_session_v1(p_actor,actor_id,false);
 EXCEPTION WHEN NO_DATA_FOUND THEN RAISE EXCEPTION 'IDENTITY_CONTEXT_REQUIRED'; END;
 IF NOT EXISTS(SELECT 1 FROM orgmaster_contract.v_application_administrator_grants_v1 admin WHERE admin.principal_id=actor_id AND admin.application_id='orgmaster') THEN RAISE EXCEPTION 'GREASE_TRAP_ADMIN_REQUIRED'; END IF;
 IF p_command IS NULL THEN RETURN orgmaster_core.grease_trap_qualification_directory_v1(); END IF;
 IF jsonb_typeof(p_command)<>'object' OR (SELECT count(*) FROM jsonb_object_keys(p_command))<>9
 OR NOT p_command ?& ARRAY['commandId','principalId','employeeId','expectedRevision','status','validFrom','validUntil','reason','contractVersion']
 OR p_command->>'contractVersion' IS DISTINCT FROM 'orgmaster.grease-trap-command.v1'
 OR COALESCE(p_command->>'commandId','')!~'^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$'
 OR target_id IS NULL OR target_id<>btrim(target_id) OR length(target_id) NOT BETWEEN 1 AND 255 OR target_id~'[[:cntrl:]]'
 OR COALESCE(p_command->>'employeeId','')='' OR COALESCE(p_command->>'expectedRevision','')!~'^[0-9]{1,18}$'
 OR next_status IS NULL OR next_status NOT IN('active','retired') OR length(btrim(COALESCE(p_command->>'reason',''))) NOT BETWEEN 1 AND 240
 THEN RAISE EXCEPTION 'GREASE_TRAP_REQUEST_INVALID'; END IF;
 BEGIN next_from:=(p_command->>'validFrom')::timestamptz; next_until:=(p_command->>'validUntil')::timestamptz;
 EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'GREASE_TRAP_REQUEST_INVALID'; END;
 IF next_from IS NULL OR NOT isfinite(next_from) OR next_until IS NOT NULL AND (NOT isfinite(next_until) OR next_until<=next_from) THEN RAISE EXCEPTION 'GREASE_TRAP_REQUEST_INVALID'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('grease-trap-command:'||(p_command->>'commandId'),0));
 SELECT * INTO prior FROM orgmaster_core.grease_trap_commands_v1 WHERE command_id=(p_command->>'commandId')::uuid;
 IF FOUND THEN
  IF prior.actor_id IS DISTINCT FROM actor_id OR prior.request IS DISTINCT FROM p_command THEN RAISE EXCEPTION 'GREASE_TRAP_CONFLICT'; END IF;
  RETURN orgmaster_core.grease_trap_qualification_directory_v1();
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('grease-trap-qualification:'||target_id,0));
 SELECT * INTO current_row FROM orgmaster_core.grease_trap_qualifications_v1 WHERE principal_id=target_id FOR UPDATE;
 IF COALESCE(current_row.assignment_version,0)<>(p_command->>'expectedRevision')::bigint THEN RAISE EXCEPTION 'GREASE_TRAP_CONFLICT'; END IF;
 IF current_row.principal_id IS NOT NULL AND current_row.employee_id IS DISTINCT FROM p_command->>'employeeId' THEN RAISE EXCEPTION 'GREASE_TRAP_CONFLICT'; END IF;
 IF next_status='active' AND NOT EXISTS(SELECT 1 FROM orgmaster_contract.v_active_principal_accounts_v1 account
 WHERE account.principal_id=target_id AND account.employee_id=p_command->>'employeeId' AND account.account_type IN('human_personal','human_privileged') AND account.employee_status='active') THEN RAISE EXCEPTION 'GREASE_TRAP_TARGET_INACTIVE'; END IF;
 IF (current_row.status,current_row.valid_from,current_row.valid_until) IS DISTINCT FROM (next_status,next_from,next_until) THEN
  INSERT INTO orgmaster_core.grease_trap_qualifications_v1(principal_id,employee_id,status,assignment_version,valid_from,valid_until,updated_by,reason)
  VALUES(target_id,p_command->>'employeeId',next_status,COALESCE(current_row.assignment_version,0)+1,next_from,next_until,actor_id,btrim(p_command->>'reason'))
  ON CONFLICT(principal_id) DO UPDATE SET status=EXCLUDED.status,assignment_version=EXCLUDED.assignment_version,valid_from=EXCLUDED.valid_from,valid_until=EXCLUDED.valid_until,updated_by=EXCLUDED.updated_by,reason=EXCLUDED.reason,updated_at=clock_timestamp();
 END IF;
 result:=orgmaster_core.grease_trap_qualification_directory_v1();
 INSERT INTO orgmaster_core.grease_trap_commands_v1(command_id,actor_id,request,result) VALUES((p_command->>'commandId')::uuid,actor_id,p_command,result);
 RETURN result;
END; $$;
CREATE TRIGGER immutable_grease_trap_command BEFORE UPDATE OR DELETE ON orgmaster_core.grease_trap_commands_v1
 FOR EACH ROW EXECUTE FUNCTION orgmaster_core.reject_administration_receipt_mutation_v1();

-- Preserve every previous application row and its reader/ACL. Only the new
-- application receives rows from explicit live qualifications.
ALTER FUNCTION orgmaster_contract.read_portal_app_visibility_administration_v1() RENAME TO read_portal_app_visibility_before_grease_trap_v1;
CREATE FUNCTION orgmaster_contract.read_portal_app_visibility_administration_v1()
RETURNS TABLE(application_id text,principal_issuer text,principal_subject text,assignment_version bigint,visibility_state text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT * FROM orgmaster_contract.read_portal_app_visibility_before_grease_trap_v1()
 UNION ALL
 SELECT 'grease-trap',account.principal_issuer,account.principal_subject,grant_row.assignment_version,'visible'
 FROM orgmaster_core.v_grease_trap_effective_grants_v1 grant_row
 JOIN orgmaster_contract.v_active_principal_accounts_v1 account USING(principal_id,employee_id);
$$;
CREATE OR REPLACE VIEW orgmaster_contract.v_portal_app_visibility_v1 WITH(security_barrier=true) AS
 SELECT * FROM orgmaster_contract.read_portal_app_visibility_administration_v1();

REVOKE ALL ON orgmaster_core.grease_trap_qualifications_v1,orgmaster_core.grease_trap_commands_v1,orgmaster_core.grease_trap_effective_fences_v1,orgmaster_core.grease_trap_reconcile_queue_v1,orgmaster_core.v_grease_trap_effective_grants_v1 FROM PUBLIC,jenfu_orgmaster_runtime,jenfu_platform_runtime;
REVOKE ALL ON FUNCTION orgmaster_core.refresh_grease_trap_fences_v1(),orgmaster_core.sync_grease_trap_fences_v1(),orgmaster_core.reconcile_queued_grease_trap_fences_v1(),orgmaster_core.grease_trap_qualification_directory_v1(),orgmaster_core.manage_grease_trap_qualification_v1(jsonb,jsonb),orgmaster_contract.read_grease_trap_grant_v1(text,text),orgmaster_contract.read_portal_app_visibility_before_grease_trap_v1(),orgmaster_contract.read_portal_app_visibility_administration_v1() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_core.manage_grease_trap_qualification_v1(jsonb,jsonb) TO jenfu_orgmaster_runtime;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_portal_app_visibility_administration_v1() TO jenfu_platform_runtime;
GRANT USAGE ON SCHEMA orgmaster_contract TO jenfu_grease_trap_runtime;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_grease_trap_grant_v1(text,text) TO jenfu_grease_trap_runtime;
COMMIT;
