-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: orgmaster.projed-external-notification-readback.v1
-- compatibility: additive
-- governance-review: ORGMASTER/DEV-074, JENFU/DEV-023
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- Preserve the deployed Google workload predicate. The local branch admits
-- only the existing typed owner login in this explicitly disposable fixture.
CREATE FUNCTION orgmaster_core.is_projed_external_executor_provider_v2(p_issuer text,p_subject text,p_login text,p_version bigint)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $fn$
 SELECT (p_issuer='https://accounts.google.com' AND length(p_subject)>0)
 OR (current_database()='jenfu_local_dev023' AND host(inet_server_addr())='127.0.0.1'
   AND EXISTS(SELECT 1 FROM pg_database WHERE datname=current_database()
     AND shobj_description(oid,'pg_database')='jenfu.local-principal-bootstrap.v1:dev023')
   AND p_issuer='urn:jenfu:local-principal-sandbox' AND p_subject='local-orgmaster-lifecycle-relay'
   AND p_login='dev023_orgmaster' AND p_version=2);
$fn$;
REVOKE ALL ON FUNCTION orgmaster_core.is_projed_external_executor_provider_v2(text,text,text,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_core.is_projed_external_executor_provider_v2(text,text,text,bigint) TO jenfu_orgmaster_runtime;

DO $forward$
DECLARE definition text; predecessor text:='AND binding.provider_issuer=''https://accounts.google.com'' AND length(binding.provider_subject)>0';
BEGIN
 definition:=pg_get_functiondef('orgmaster_core.notify_projed_external_request_v1(jsonb)'::regprocedure);
 IF strpos(definition,predecessor)=0 THEN RAISE EXCEPTION 'PROJED_NOTIFICATION_EXECUTOR_PREDECESSOR_DRIFT'; END IF;
 EXECUTE replace(definition,predecessor,'AND orgmaster_core.is_projed_external_executor_provider_v2(binding.provider_issuer,binding.provider_subject,binding.db_session_user,binding.binding_version)');
END $forward$;

CREATE FUNCTION orgmaster_contract.read_projed_external_notification_v1(p_request jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE source orgmaster_core.projed_external_requests_v1%ROWTYPE; action text:=p_request->>'action';
 notification_id text:=p_request->>'requestId'; evidence_kind text; notification_hash text; expected_keys text[];
BEGIN
 IF NOT EXISTS(SELECT 1 FROM orgmaster_core.workload_principal_bindings binding
  JOIN orgmaster_core.principal_publication_permissions permission ON permission.principal_id=binding.principal_id
  WHERE binding.db_session_user=SESSION_USER::text AND binding.owner='orgmaster' AND binding.enabled
  AND orgmaster_core.is_projed_external_executor_provider_v2(binding.provider_issuer,binding.provider_subject,binding.db_session_user,binding.binding_version)
  AND permission.enabled AND permission.purpose='projed-principal-publication')
 THEN RAISE EXCEPTION 'EXTERNAL_EXECUTOR_INVALID'; END IF;
 IF p_request->>'contractVersion' IS DISTINCT FROM 'orgmaster.projed-external-qualification.v1'
  OR action IS NULL OR action NOT IN('submit','bind','withdraw')
  OR notification_id IS NULL OR notification_id !~* '^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$'
 THEN RAISE EXCEPTION 'EXTERNAL_REQUEST_INVALID'; END IF;
 expected_keys:=ARRAY['contractVersion','action','requestId']||CASE action
  WHEN 'submit' THEN ARRAY['invitationId','inviterPrincipalId','boardId','role','expiresAt','contactEmail','company','note']
  WHEN 'bind' THEN ARRAY['principalId','googleSubject'] ELSE ARRAY[]::text[] END;
 IF jsonb_typeof(p_request)<>'object' OR NOT(p_request ?& expected_keys)
  OR (SELECT count(*) FROM jsonb_object_keys(p_request))<>cardinality(expected_keys)
  OR EXISTS(SELECT 1 FROM jsonb_each(p_request) field WHERE jsonb_typeof(field.value)<>'string')
 THEN RAISE EXCEPTION 'EXTERNAL_REQUEST_INVALID'; END IF;
 SELECT * INTO source FROM orgmaster_core.projed_external_requests_v1 r WHERE r.request_id=notification_id::uuid;
 IF FOUND THEN
  IF action='submit' AND source.original_request=p_request THEN evidence_kind:='immutable_original_request';
  ELSIF action='bind' AND source.principal_id IS NOT NULL AND source.principal_id=p_request->>'principalId'
    AND source.google_subject=p_request->>'googleSubject' THEN evidence_kind:='once_bound_identity';
  ELSIF action='withdraw' AND source.status='WITHDRAWN' THEN evidence_kind:='irreversible_withdrawal'; END IF;
 END IF;
 IF evidence_kind IS NULL THEN
  RETURN jsonb_build_object('contractVersion','orgmaster.projed-external-qualification.v1','requestId',notification_id,'action',action,'state','unknown');
 END IF;
 notification_hash:=orgmaster_core.administration_sha256_v1(p_request);
 RETURN jsonb_build_object('contractVersion','orgmaster.projed-external-qualification.v1','requestId',notification_id,'action',action,'state','received',
  'evidenceId','orgmaster.projed-external-notification:'||notification_id||':'||action||':'||notification_hash,
  'notificationSha256',notification_hash,'evidenceKind',evidence_kind);
END $fn$;
REVOKE ALL ON FUNCTION orgmaster_contract.read_projed_external_notification_v1(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_projed_external_notification_v1(jsonb) TO jenfu_orgmaster_runtime;
COMMIT;
