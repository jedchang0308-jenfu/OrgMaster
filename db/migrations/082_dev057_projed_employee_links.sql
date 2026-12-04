-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: orgmaster.projed-employee-link.v1
-- compatibility: additive
-- governance-review: DEV-057
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- Employment is a verified relationship, not a rewrite of an immutable person.
-- No profile, provider reservation, membership or business content is moved.
CREATE TABLE orgmaster_core.projed_employee_links_v1 (
 principal_id text PRIMARY KEY REFERENCES orgmaster_core.principal_owners_v2(principal_id),
 google_subject text NOT NULL UNIQUE,
 employee_id text NOT NULL UNIQUE,
 identity_record_id uuid NOT NULL UNIQUE,
 status text NOT NULL CHECK(status IN('active','inactive')),
 revision bigint NOT NULL CHECK(revision>0),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE orgmaster_core.projed_employee_link_commands_v1 (
 command_id uuid PRIMARY KEY, actor_id text NOT NULL, request jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE orgmaster_core.projed_employee_link_events_v1 (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 principal_id text NOT NULL, employee_id text NOT NULL, status text NOT NULL,
 revision bigint NOT NULL, reason text NOT NULL, db_session_user text NOT NULL,
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE FUNCTION orgmaster_contract.read_projed_employee_link_v1(p_principal text,p_google_subject text)
RETURNS TABLE(contract_version text,principal_id text,google_subject text,employee_id text,status text,revision bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT 'orgmaster.projed-employee-link.v1',link.principal_id,link.google_subject,link.employee_id,
  CASE WHEN link.status='active' AND admission.status='active' AND employee.employee_status='active'
   AND identity.directory_user_id=link.google_subject AND identity.employee_id=link.employee_id
   AND identity.link_state IN('directory_linked_pending_auth','active')
   AND observation.directory_state='present'
   AND NOT EXISTS(SELECT 1 FROM orgmaster_core.managed_identity_lifecycle_outbox pending
     WHERE pending.employee_id=link.employee_id AND pending.status<>'completed')
   THEN 'ACTIVE' ELSE 'INACTIVE' END,link.revision
 FROM orgmaster_core.projed_employee_links_v1 link
 JOIN orgmaster_core.projed_principal_admissions admission ON admission.principal_id=link.principal_id
  AND admission.google_subject=link.google_subject
 LEFT JOIN orgmaster_core.v_current_workspace_employees_v1 employee ON employee.employee_id=link.employee_id
 LEFT JOIN orgmaster_core.managed_daily_identities identity ON identity.identity_record_id=link.identity_record_id
 LEFT JOIN orgmaster_core.managed_identity_observations observation ON observation.identity_record_id=link.identity_record_id
 WHERE link.principal_id=p_principal AND link.google_subject=p_google_subject;
$$;

CREATE FUNCTION orgmaster_core.projed_employee_link_guard_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP='UPDATE' AND (NEW.principal_id<>OLD.principal_id OR NEW.google_subject<>OLD.google_subject
  OR NEW.employee_id<>OLD.employee_id OR NEW.identity_record_id<>OLD.identity_record_id
  OR NEW.revision<>OLD.revision+1) THEN RAISE EXCEPTION 'PROJED_EMPLOYEE_LINK_CONFLICT'; END IF;
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'PROJED_EMPLOYEE_LINK_IMMUTABLE'; END IF;
 -- Same mutex/guard as login completion and all ProJED transactions. Failure
 -- rolls back the relationship; no successful publication with stale sessions.
 IF to_regprocedure('projed_contract.invalidate_google_sessions_v1(text)') IS NULL THEN
  RAISE EXCEPTION 'PROJED_REVOCATION_CONTRACT_UNAVAILABLE'; END IF;
 PERFORM projed_contract.invalidate_google_sessions_v1(NEW.google_subject);
 INSERT INTO orgmaster_core.projed_employee_link_events_v1(principal_id,employee_id,status,revision,reason,db_session_user)
 VALUES(NEW.principal_id,NEW.employee_id,NEW.status,NEW.revision,
  COALESCE(nullif(current_setting('orgmaster.projed_employee_link_reason',true),''),'eligibility_changed'),SESSION_USER);
 RETURN NEW;
END; $$;
CREATE TRIGGER projed_employee_link_guard_v1 BEFORE INSERT OR UPDATE OR DELETE
 ON orgmaster_core.projed_employee_links_v1 FOR EACH ROW EXECUTE FUNCTION orgmaster_core.projed_employee_link_guard_v1();

CREATE FUNCTION orgmaster_core.prepare_projed_employee_link_v1(p_actor jsonb,p_command jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor_id text:=p_actor->>'principalId'; prior orgmaster_core.projed_employee_link_commands_v1%ROWTYPE;
 target record; current_link orgmaster_core.projed_employee_links_v1%ROWTYPE;
BEGIN
 PERFORM orgmaster_core.assert_administration_session_v1(p_actor,actor_id,true);
 IF NOT EXISTS(SELECT 1 FROM orgmaster_contract.v_application_administrator_grants_v1 grant_row
   WHERE grant_row.principal_id=actor_id AND grant_row.application_id='orgmaster') THEN
  RAISE EXCEPTION 'PROJED_USER_ADMIN_REQUIRED'; END IF;
 IF jsonb_typeof(p_command)<>'object' OR (SELECT array_agg(key ORDER BY key) FROM jsonb_object_keys(p_command) key)
   IS DISTINCT FROM ARRAY['action','commandId','employeeId','expectedRevision','googleSubject','linkRevision']::text[]
  OR p_command->>'action' NOT IN('link-employee','unlink-employee')
  OR COALESCE(p_command->>'commandId','')!~'^[a-f0-9-]{36}$'
  OR COALESCE(p_command->>'linkRevision','')!~'^(0|[1-9][0-9]{0,18})$'
  OR COALESCE(p_command->>'expectedRevision','')!~'^[0-9]{1,19}:[0-9]{1,19}$'
  OR COALESCE(p_command->>'employeeId','')='' OR COALESCE(p_command->>'googleSubject','')=''
 THEN RAISE EXCEPTION 'PROJED_USER_REQUEST_INVALID'; END IF;
 SELECT * INTO prior FROM orgmaster_core.projed_employee_link_commands_v1 WHERE command_id=(p_command->>'commandId')::uuid;
 IF FOUND THEN
  IF prior.actor_id<>actor_id OR prior.request<>p_command THEN RAISE EXCEPTION 'PROJED_USER_CONFLICT'; END IF;
  RETURN jsonb_build_object('replay',true);
 END IF;
 SELECT * INTO current_link FROM orgmaster_core.projed_employee_links_v1 WHERE google_subject=p_command->>'googleSubject';
 IF COALESCE(current_link.revision,0)::text<>p_command->>'linkRevision'
  OR (current_link.employee_id IS NOT NULL AND current_link.employee_id<>p_command->>'employeeId') THEN
  RAISE EXCEPTION 'PROJED_USER_CONFLICT'; END IF;
 SELECT account.value AS account,identity.identity_record_id,identity.directory_customer_id,identity.directory_user_id
 INTO target FROM jsonb_array_elements(orgmaster_core.projed_user_directory_v1()->'users') account(value)
 JOIN orgmaster_core.projed_principal_admissions admission ON admission.google_subject=account.value->>'googleSubject'
 JOIN orgmaster_core.principal_owners_v2 owner ON owner.principal_id=admission.principal_id AND owner.principal_kind='personal'
 JOIN orgmaster_core.managed_daily_identities identity ON identity.directory_user_id=admission.google_subject
  AND identity.employee_id=p_command->>'employeeId'
 JOIN orgmaster_core.v_current_workspace_employees_v1 employee ON employee.employee_id=identity.employee_id
 WHERE account.value->>'googleSubject'=p_command->>'googleSubject';
 IF NOT FOUND THEN RAISE EXCEPTION 'PROJED_EMPLOYEE_LINK_TARGET_INVALID'; END IF;
 IF target.account->>'revision'<>p_command->>'expectedRevision' THEN RAISE EXCEPTION 'PROJED_USER_CONFLICT'; END IF;
 IF current_link.identity_record_id IS NOT NULL AND current_link.identity_record_id<>target.identity_record_id THEN RAISE EXCEPTION 'PROJED_USER_CONFLICT'; END IF;
 IF p_command->>'action'='link-employee' AND (target.account->>'accountId' IS NULL OR NOT (target.account->>'enabled')::boolean
  OR target.account->>'identityStatus'<>'ACTIVE'
  OR NOT EXISTS(SELECT 1 FROM orgmaster_core.v_current_workspace_employees_v1 employee
     WHERE employee.employee_id=p_command->>'employeeId' AND employee.employee_status='active')
  OR NOT EXISTS(SELECT 1 FROM orgmaster_core.managed_daily_identities identity
     WHERE identity.identity_record_id=target.identity_record_id AND identity.link_state IN('directory_linked_pending_auth','active'))
  OR NOT EXISTS(SELECT 1 FROM orgmaster_core.managed_identity_observations observation
     WHERE observation.identity_record_id=target.identity_record_id AND observation.directory_state='present')
  OR EXISTS(SELECT 1 FROM orgmaster_core.managed_identity_lifecycle_outbox pending
     WHERE pending.employee_id=p_command->>'employeeId' AND pending.status<>'completed')) THEN
  RAISE EXCEPTION 'PROJED_EMPLOYEE_LINK_TARGET_INVALID'; END IF;
 IF p_command->>'action'='unlink-employee' AND current_link.principal_id IS NULL THEN
  RAISE EXCEPTION 'PROJED_EMPLOYEE_LINK_TARGET_INVALID'; END IF;
 RETURN jsonb_build_object('principalId',target.account->>'principalId','identityRecordId',target.identity_record_id,
  'directoryCustomerId',target.directory_customer_id,'directoryUserId',target.directory_user_id,'replay',false);
END; $$;

CREATE FUNCTION orgmaster_core.manage_projed_employee_link_v1(p_actor jsonb,p_command jsonb,p_observation jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE target jsonb; link orgmaster_core.projed_employee_links_v1%ROWTYPE; actor_id text:=p_actor->>'principalId';
BEGIN
 -- Serialize with employee publication, Directory refresh, enrollment and
 -- duplicate command IDs. All checks are repeated after the lock.
 PERFORM 1 FROM orgmaster_core.persistence_authority WHERE singleton FOR UPDATE;
 PERFORM pg_advisory_xact_lock(hashtextextended('projed-google-subject:'||(p_command->>'googleSubject'),0));
 PERFORM pg_advisory_xact_lock(hashtextextended('projed-employee-command:'||(p_command->>'commandId'),0));
 target:=orgmaster_core.prepare_projed_employee_link_v1(p_actor,p_command);
 IF (target->>'replay')::boolean THEN RETURN orgmaster_core.projed_user_directory_v1(); END IF;
 IF p_command->>'action'='link-employee' AND (p_observation IS NULL
  OR p_observation->>'customerId' IS DISTINCT FROM target->>'directoryCustomerId'
  OR p_observation->>'userId' IS DISTINCT FROM target->>'directoryUserId'
  OR p_observation->>'directoryState' IS DISTINCT FROM 'present'
  OR NOT COALESCE((p_observation->>'observedAt')::timestamptz BETWEEN clock_timestamp()-interval '30 seconds' AND clock_timestamp()+interval '1 second',false))
 THEN RAISE EXCEPTION 'PROJED_EMPLOYEE_LINK_PROOF_INVALID'; END IF;
 PERFORM set_config('orgmaster.projed_employee_link_reason','administrator:'||actor_id,true);
 INSERT INTO orgmaster_core.projed_employee_links_v1(principal_id,google_subject,employee_id,identity_record_id,status,revision)
 VALUES(target->>'principalId',p_command->>'googleSubject',p_command->>'employeeId',(target->>'identityRecordId')::uuid,
  CASE WHEN p_command->>'action'='link-employee' THEN 'active' ELSE 'inactive' END,1)
 ON CONFLICT(principal_id) DO UPDATE SET status=excluded.status,
  revision=orgmaster_core.projed_employee_links_v1.revision+1,updated_at=clock_timestamp();
 INSERT INTO orgmaster_core.projed_employee_link_commands_v1(command_id,actor_id,request)
 VALUES((p_command->>'commandId')::uuid,actor_id,p_command);
 RETURN orgmaster_core.projed_user_directory_v1();
END; $$;

-- Invalidation follows actual eligibility loss. Restoration requires another
-- explicit, freshly verified link command; polling never reactivates a link.
CREATE FUNCTION orgmaster_core.invalidate_ineligible_projed_employee_links_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 UPDATE orgmaster_core.projed_employee_links_v1 link SET status='inactive',revision=link.revision+1,updated_at=clock_timestamp()
 WHERE link.status='active' AND NOT EXISTS(
  SELECT 1 FROM orgmaster_contract.read_projed_employee_link_v1(link.principal_id,link.google_subject) state WHERE state.status='ACTIVE');
 RETURN NULL;
END; $$;
CREATE TRIGGER projed_employee_admission_loss_v1 AFTER UPDATE ON orgmaster_core.projed_principal_admissions
 FOR EACH STATEMENT EXECUTE FUNCTION orgmaster_core.invalidate_ineligible_projed_employee_links_v1();
CREATE TRIGGER projed_employee_directory_loss_v1 AFTER UPDATE OR DELETE ON orgmaster_core.managed_daily_identities
 FOR EACH STATEMENT EXECUTE FUNCTION orgmaster_core.invalidate_ineligible_projed_employee_links_v1();
CREATE TRIGGER projed_employee_observation_loss_v1 AFTER UPDATE OR DELETE ON orgmaster_core.managed_identity_observations
 FOR EACH STATEMENT EXECUTE FUNCTION orgmaster_core.invalidate_ineligible_projed_employee_links_v1();
CREATE TRIGGER projed_employee_lifecycle_loss_v1 AFTER INSERT OR UPDATE ON orgmaster_core.managed_identity_lifecycle_outbox
 FOR EACH STATEMENT EXECUTE FUNCTION orgmaster_core.invalidate_ineligible_projed_employee_links_v1();
CREATE TRIGGER projed_employee_workspace_loss_v1 AFTER INSERT OR UPDATE OR DELETE ON orgmaster_core.persistence_artifacts
 FOR EACH STATEMENT EXECUTE FUNCTION orgmaster_core.invalidate_ineligible_projed_employee_links_v1();
CREATE TRIGGER projed_employee_publication_loss_v1 AFTER UPDATE ON orgmaster_core.persistence_authority
 FOR EACH STATEMENT EXECUTE FUNCTION orgmaster_core.invalidate_ineligible_projed_employee_links_v1();

-- Additive administrator metadata; retain the existing directory ABI and all
-- subsystem eligibility decisions. The relation grants no other app access.
DO $patch$
DECLARE definition text:=pg_get_functiondef('orgmaster_core.projed_user_directory_v1()'::regprocedure);
 anchor text:='''externalStatus'',external_status';
BEGIN
 IF strpos(definition,anchor)=0 THEN RAISE EXCEPTION 'PROJED_DIRECTORY_PREDECESSOR_DRIFT'; END IF;
 definition:=replace(definition,anchor,$replacement$'externalStatus',external_status,
 'employeeLink',(SELECT jsonb_build_object('employeeId',identity.employee_id,'employeeName',COALESCE((SELECT person.value->>'name' FROM orgmaster_core.persistence_artifacts artifact JOIN orgmaster_core.persistence_authority authority ON authority.active_batch_id=artifact.batch_id AND authority.singleton CROSS JOIN LATERAL jsonb_array_elements(artifact.payload#>'{state,employees}') person(value) WHERE artifact.artifact_key='orgmaster-versions/'||employee.workspace_version_id||'.json' AND person.value->>'id'=identity.employee_id),identity.employee_id),
  'employeeNumber',number.employee_number,'revision',COALESCE(link.revision,0)::text,
  'status',COALESCE((SELECT state.status FROM orgmaster_contract.read_projed_employee_link_v1(users.principal_id,users.subject) state),'AVAILABLE'))
  FROM orgmaster_core.managed_daily_identities identity
  JOIN orgmaster_core.v_current_workspace_employees_v1 employee ON employee.employee_id=identity.employee_id
  LEFT JOIN orgmaster_core.employee_number_assignments number ON number.employee_id=identity.employee_id
  LEFT JOIN orgmaster_core.projed_employee_links_v1 link ON link.google_subject=users.subject
  WHERE identity.directory_user_id=users.subject AND employee.employee_status='active')$replacement$);
 EXECUTE definition;
END; $patch$;

REVOKE ALL ON orgmaster_core.projed_employee_links_v1,orgmaster_core.projed_employee_link_commands_v1,
 orgmaster_core.projed_employee_link_events_v1 FROM PUBLIC;
REVOKE ALL ON FUNCTION orgmaster_contract.read_projed_employee_link_v1(text,text),
 orgmaster_core.projed_employee_link_guard_v1(),orgmaster_core.prepare_projed_employee_link_v1(jsonb,jsonb),
 orgmaster_core.manage_projed_employee_link_v1(jsonb,jsonb,jsonb),orgmaster_core.invalidate_ineligible_projed_employee_links_v1() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_core.prepare_projed_employee_link_v1(jsonb,jsonb),
 orgmaster_core.manage_projed_employee_link_v1(jsonb,jsonb,jsonb) TO jenfu_orgmaster_runtime;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_projed_employee_link_v1(text,text) TO jenfu_orgmaster_runtime;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='projed_runtime_disposable') THEN
  GRANT USAGE ON SCHEMA orgmaster_contract TO projed_runtime_disposable;
  GRANT EXECUTE ON FUNCTION orgmaster_contract.read_projed_employee_link_v1(text,text) TO projed_runtime_disposable;
 END IF;
END; $$;
COMMIT;
