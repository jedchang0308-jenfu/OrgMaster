-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: App-scoped admission and immutable definition-transition lifecycle eligibility
-- compatibility: backward-compatible
-- governance-review: ORGMASTER/DEV-070, JENFU/DEV-015
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

CREATE TRIGGER application_admin_definition_transition_immutable
 BEFORE UPDATE OR DELETE ON orgmaster_core.application_admin_definition_transitions_v1
 FOR EACH ROW EXECUTE FUNCTION orgmaster_core.reject_lifecycle_payload_mutation_v2();

-- Definition migrations have an owner-frozen source record, not a human command
-- receipt. Validate that distinct source exactly before admitting the existing lane.
CREATE FUNCTION orgmaster_core.administration_definition_transition_eligible_v1(p_event uuid,p_hash text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $proof$
 WITH transition AS (
  SELECT source.*,event.snapshot_text::jsonb snapshot,event.snapshot_hash,event.operation_id,
   event.source_revision event_source,event.reason_code,event.originating_principal_id,event.initiating_principal_id
  FROM orgmaster_core.application_admin_definition_transitions_v1 source
  JOIN orgmaster_core.principal_lifecycle_events_v2 event ON event.event_id=source.event_id
  WHERE source.event_id=p_event AND trim(event.snapshot_hash)=p_hash
 ), expected AS (
  SELECT transition.*,targets.value targets FROM transition
  CROSS JOIN LATERAL (
   SELECT jsonb_agg(jsonb_build_object('principalId',scope.principal,'employeeId',scope.employee,
     'accountType',fact->>'accountType','pairs',fact->'pairs','affectedApplicationIds',scope.apps)
     ORDER BY scope.principal) value
   FROM (SELECT grant_row->>'principalId' principal,grant_row->>'employeeId' employee,
     jsonb_agg(DISTINCT grant_row->>'applicationId' ORDER BY grant_row->>'applicationId') apps
    FROM jsonb_array_elements(transition.source_grants) grant_row
    GROUP BY grant_row->>'principalId',grant_row->>'employeeId') scope
   JOIN jsonb_array_elements(transition.intrinsic_facts) fact
    ON fact->>'principalId'=scope.principal AND fact->>'employeeId'=scope.employee
  ) targets
 ) SELECT EXISTS(SELECT FROM expected
 WHERE target_contract='orgmaster.administration-manifest.v4'
  AND source_revision=orgmaster_core.administration_sha256_v1(source_grants)
  AND event_source=source_revision AND operation_id=transition_id::text||':administration'
  AND reason_code='administration_changed' AND originating_principal_id='orgmaster-definition-migration-082'
  AND initiating_principal_id IS NULL
  AND trim(snapshot_hash)=encode(public.digest(snapshot::text,'sha256'),'hex')
  AND jsonb_array_length(source_grants)>0 AND targets IS NOT NULL
  AND NOT EXISTS(SELECT FROM jsonb_array_elements(source_grants) grant_row
    WHERE grant_row->>'roleCode' IS DISTINCT FROM 'application_system_admin'
     OR grant_row->>'applicationId' NOT IN('orgmaster','ai-pdm','financial-management-system')
     OR grant_row#>>'{catalogBinding,catalogVersion}' NOT IN('orgmaster.administration.2026-11-08.v1',
       'ai-pdm.administration.2026-11-08.v1','financial-management-system.administration.2026-11-08.v1')
     OR orgmaster_core.effective_app_admin_definition_v1(grant_row->>'applicationId',grant_row->'catalogBinding') IS NULL
     OR NOT EXISTS(SELECT FROM jsonb_array_elements(targets) target
       WHERE target->>'principalId'=grant_row->>'principalId' AND target->>'employeeId'=grant_row->>'employeeId'))
  AND snapshot=jsonb_build_object('contractVersion','orgmaster.principal-lifecycle.v2',
   'eventId',event_id::text,'operationId',operation_id,'sourceRevision',source_revision,
   'reasonCode','administration_changed','originatingPrincipalId','orgmaster-definition-migration-082',
   'initiatingPrincipalId',NULL,'principals',targets));
$proof$;
REVOKE ALL ON FUNCTION orgmaster_core.administration_definition_transition_eligible_v1(uuid,text) FROM PUBLIC;
CREATE OR REPLACE FUNCTION orgmaster_core.administration_lifecycle_event_eligible_v1(p_event_id uuid,p_snapshot_hash text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $eligible$
 SELECT EXISTS(SELECT FROM orgmaster_core.principal_lifecycle_events_v2 event
  JOIN orgmaster_core.administrative_command_receipts_v1 receipt ON receipt.result->'outboxIds' ? event.event_id::text
  WHERE event.event_id=p_event_id AND trim(event.snapshot_hash)=p_snapshot_hash AND event.reason_code='administration_changed')
 OR orgmaster_core.administration_definition_transition_eligible_v1(p_event_id,p_snapshot_hash);
$eligible$;

-- Canonical identity is independent of a pending App-only authority change.
-- The same predicate with an explicit App retains that App's admission barrier.
CREATE FUNCTION orgmaster_core.lifecycle_blocks_application_v1(p_event uuid,p_principal text,p_application text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $scope$
DECLARE reason text; target jsonb; apps text[];
BEGIN
 SELECT event.reason_code,item.value INTO reason,target
 FROM orgmaster_core.principal_lifecycle_events_v2 event
 CROSS JOIN LATERAL jsonb_array_elements(event.snapshot_text::jsonb->'principals') item(value)
 WHERE event.event_id=p_event AND item.value->>'principalId'=p_principal;
 IF NOT FOUND OR reason IS DISTINCT FROM 'administration_changed'
  OR jsonb_typeof(target->'affectedApplicationIds') IS DISTINCT FROM 'array' THEN RETURN true; END IF;
 SELECT array_agg(DISTINCT app ORDER BY app) INTO apps
 FROM jsonb_array_elements_text(target->'affectedApplicationIds') app;
 IF apps IS NULL OR array_position(apps,NULL) IS NOT NULL
  OR NOT apps <@ ARRAY['ai-pdm','financial-management-system','orgmaster','projed','grease-trap']::text[]
  OR cardinality(apps)<>jsonb_array_length(target->'affectedApplicationIds') THEN RETURN true; END IF;
 RETURN p_application IS NOT NULL AND p_application=ANY(apps);
END;
$scope$;
REVOKE ALL ON FUNCTION orgmaster_core.lifecycle_blocks_application_v1(uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_core.lifecycle_blocks_application_v1(uuid,text,text)
 TO jenfu_orgmaster_runtime,jenfu_platform_runtime,jenfu_ai_pdm_runtime,jenfu_grease_trap_runtime;
DO $acl$ DECLARE reader text;
BEGIN
 FOR reader IN SELECT rolname FROM pg_roles WHERE rolname IN('fms_runtime','projed_runtime','jenfu_projed_runtime','projed_runtime_disposable') LOOP
  EXECUTE format('GRANT EXECUTE ON FUNCTION orgmaster_core.lifecycle_blocks_application_v1(uuid,text,text) TO %I',reader);
 END LOOP;
END $acl$;

DO $canonical$
DECLARE relation text; body text; signature regprocedure;
 pattern text:='delivery.status[[:space:]]*<>[[:space:]]*''completed''(::text)?';
 replacement text:='delivery.status<>''completed'' AND orgmaster_core.lifecycle_blocks_application_v1(delivery.event_id,target.principal_id,NULL)';
BEGIN
 FOREACH relation IN ARRAY ARRAY['orgmaster_contract.v_active_principal_mappings_v1',
  'orgmaster_contract.v_active_principal_accounts_v1'] LOOP
  body:=pg_get_viewdef(relation::regclass,true);
  IF body!~pattern THEN RAISE EXCEPTION 'SCOPED_CANONICAL_PREDECESSOR_DRIFT'; END IF;
  EXECUTE 'CREATE OR REPLACE VIEW '||relation||' WITH(security_barrier=true) AS '||regexp_replace(body,pattern,replacement,'g');
 END LOOP;
 signature:='orgmaster_core.read_ai_pdm_principal_accounts_v1(text,text,text,boolean)'::regprocedure;
 body:=pg_get_functiondef(signature);
 IF body!~pattern THEN RAISE EXCEPTION 'SCOPED_ACCOUNT_PREDECESSOR_DRIFT'; END IF;
 EXECUTE regexp_replace(body,pattern,replacement,'g');
END $canonical$;

DO $application$
DECLARE body text; signature regprocedure;
 gate text:=' NOT EXISTS(SELECT FROM orgmaster_contract.v_principal_lifecycle_targets_v2 target JOIN orgmaster_core.principal_lifecycle_delivery_v2 delivery ON delivery.event_id=target.event_id::uuid WHERE target.principal_id=source.principal_id AND delivery.status<>''completed'' AND orgmaster_core.lifecycle_blocks_application_v1(delivery.event_id,target.principal_id,''ai-pdm''))';
BEGIN
 FOREACH signature IN ARRAY ARRAY[
  'orgmaster_contract.read_ai_pdm_principal_effective_grants_v6(text,text)'::regprocedure,
  'orgmaster_contract.read_ai_pdm_principal_effective_grants_v6()'::regprocedure] LOOP
  body:=pg_get_functiondef(signature);
  IF strpos(body,' normalized;')=0 THEN RAISE EXCEPTION 'SCOPED_PDM_PREDECESSOR_DRIFT'; END IF;
  EXECUTE replace(body,' normalized;',' normalized WHERE'||gate||';');
 END LOOP;
 body:=regexp_replace(pg_get_viewdef('orgmaster_core.v_effective_administrative_grants_v1'::regclass,true),';[[:space:]]*$','');
 EXECUTE 'CREATE OR REPLACE VIEW orgmaster_core.v_effective_administrative_grants_v1 WITH(security_barrier=true) AS '||body||
  ' AND NOT EXISTS(SELECT FROM orgmaster_contract.v_principal_lifecycle_targets_v2 target JOIN orgmaster_core.principal_lifecycle_delivery_v2 delivery ON delivery.event_id=target.event_id::uuid WHERE target.principal_id=grants.grant_payload->>''principalId'' AND delivery.status<>''completed'' AND orgmaster_core.lifecycle_blocks_application_v1(delivery.event_id,target.principal_id,grants.grant_payload->>''applicationId''))';
 body:=pg_get_functiondef('orgmaster_contract.read_portal_orgmaster_visibility_v1(text,text)'::regprocedure);
 IF strpos(body,'p_subject) account')=0 THEN RAISE EXCEPTION 'SCOPED_ORGMASTER_PORTAL_PREDECESSOR_DRIFT'; END IF;
 EXECUTE replace(body,'p_subject) account','p_subject) account WHERE NOT EXISTS(SELECT FROM orgmaster_contract.v_principal_lifecycle_targets_v2 target JOIN orgmaster_core.principal_lifecycle_delivery_v2 delivery ON delivery.event_id=target.event_id::uuid WHERE target.principal_id=account.principal_id AND delivery.status<>''completed'' AND orgmaster_core.lifecycle_blocks_application_v1(delivery.event_id,target.principal_id,''orgmaster''))');
END $application$;

-- Both additional Apps use same-transaction SQL session fences. Their scoped
-- events do not change global identity or invalidate unrelated application codes.
DO $scope_apps$
DECLARE body text:=pg_get_functiondef('orgmaster_core.enqueue_administration_invalidation_v1(uuid,uuid,text,text,text,jsonb,jsonb,jsonb)'::regprocedure);
 marker text:='WHEN ''orgmaster'' THEN true ELSE false END';
BEGIN
 IF strpos(body,marker)=0 THEN RAISE EXCEPTION 'SCOPED_ADMIN_APPS_PREDECESSOR_DRIFT'; END IF;
 EXECUTE replace(body,marker,'WHEN ''orgmaster'' THEN true WHEN ''projed'' THEN true WHEN ''grease-trap'' THEN true ELSE false END');
END $scope_apps$;

CREATE TABLE orgmaster_core.projed_administrator_fences_v1(principal_id text PRIMARY KEY,snapshot jsonb);
CREATE TABLE orgmaster_core.projed_administrator_reconcile_queue_v1(transaction_id xid8 PRIMARY KEY);
REVOKE ALL ON orgmaster_core.projed_administrator_fences_v1,orgmaster_core.projed_administrator_reconcile_queue_v1 FROM PUBLIC;
CREATE FUNCTION orgmaster_core.refresh_projed_administrator_fences_v1() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $projed_fence$
DECLARE target record; next_snapshot jsonb; prior_snapshot jsonb;
BEGIN
 FOR target IN SELECT principal_id FROM orgmaster_contract.v_projed_application_administrators_v1
  UNION SELECT principal_id FROM orgmaster_core.projed_administrator_fences_v1 ORDER BY principal_id LOOP
  SELECT jsonb_agg(jsonb_build_object('grantId',grant_id,'employeeId',employee_id,
    'validFrom',valid_from,'validUntil',valid_until,'definitionVersion',catalog_version,
    'definitionSha256',catalog_content_sha256,'profileId',stable_role_id) ORDER BY grant_id)
   INTO next_snapshot FROM orgmaster_contract.v_projed_application_administrators_v1
   WHERE principal_id=target.principal_id;
  SELECT snapshot INTO prior_snapshot FROM orgmaster_core.projed_administrator_fences_v1
   WHERE principal_id=target.principal_id FOR UPDATE;
  IF next_snapshot IS NOT DISTINCT FROM prior_snapshot THEN CONTINUE; END IF;
  IF to_regprocedure('projed_contract.invalidate_principal_sessions_v1(text)') IS NULL THEN
   RAISE EXCEPTION 'PROJED_ADMIN_REVOCATION_CONTRACT_UNAVAILABLE'; END IF;
  EXECUTE 'SELECT projed_contract.invalidate_principal_sessions_v1($1)' USING target.principal_id;
  INSERT INTO orgmaster_core.projed_administrator_fences_v1(principal_id,snapshot)
   VALUES(target.principal_id,next_snapshot) ON CONFLICT(principal_id) DO UPDATE SET snapshot=EXCLUDED.snapshot;
 END LOOP;
END;
$projed_fence$;
CREATE FUNCTION orgmaster_core.queue_projed_administrator_fences_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $queue$
BEGIN
 INSERT INTO orgmaster_core.projed_administrator_reconcile_queue_v1 VALUES(pg_current_xact_id()) ON CONFLICT DO NOTHING;
 RETURN NULL;
END;
$queue$;
CREATE FUNCTION orgmaster_core.reconcile_projed_administrator_fences_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $reconcile$
BEGIN
 PERFORM orgmaster_core.refresh_projed_administrator_fences_v1();
 DELETE FROM orgmaster_core.projed_administrator_reconcile_queue_v1 WHERE transaction_id=NEW.transaction_id;
 RETURN NULL;
END;
$reconcile$;
REVOKE ALL ON FUNCTION orgmaster_core.refresh_projed_administrator_fences_v1(),
 orgmaster_core.queue_projed_administrator_fences_v1(),orgmaster_core.reconcile_projed_administrator_fences_v1() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER projed_administrator_final_fence
 AFTER INSERT ON orgmaster_core.projed_administrator_reconcile_queue_v1 DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION orgmaster_core.reconcile_projed_administrator_fences_v1();
DO $projed_hooks$ DECLARE relation text;
BEGIN
 FOREACH relation IN ARRAY ARRAY['persistence_authority','persistence_batches','persistence_artifacts',
  'managed_daily_identities','managed_identity_observations','managed_identity_admission_authority',
  'managed_identity_lifecycle_outbox','principal_lifecycle_events_v2','principal_lifecycle_delivery_v2'] LOOP
  EXECUTE format('CREATE TRIGGER projed_administrator_source_fence AFTER INSERT OR UPDATE OR DELETE ON orgmaster_core.%I FOR EACH STATEMENT EXECUTE FUNCTION orgmaster_core.queue_projed_administrator_fences_v1()',relation);
 END LOOP;
END $projed_hooks$;
SELECT orgmaster_core.refresh_projed_administrator_fences_v1();
COMMIT;
