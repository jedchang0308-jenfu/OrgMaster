-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: local-only admission of fixed ProJED and full-suite test identities
-- compatibility: additive
-- governance-review: DEV-070
BEGIN;
SET LOCAL lock_timeout='5s';
DO $target$ BEGIN
 IF current_database() !~ '^jenfu_local_[a-z0-9_]+$' OR host(inet_server_addr()) IS DISTINCT FROM '127.0.0.1'
 OR NOT EXISTS(SELECT FROM pg_database WHERE datname=current_database()
 AND shobj_description(oid,'pg_database') LIKE 'jenfu.local-principal-bootstrap.v1:%')
 THEN RAISE EXCEPTION 'LOCAL_SANDBOX_TARGET_REQUIRED'; END IF;
END $target$;
SET LOCAL ROLE jenfu_orgmaster_migrator;
CREATE TABLE orgmaster_core.local_test_projed_people_receipts_v1(
 command_id uuid PRIMARY KEY, fixture_key text NOT NULL CHECK(fixture_key IN('projed','full-suite')),
 result jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON orgmaster_core.local_test_projed_people_receipts_v1 FROM PUBLIC;
CREATE TRIGGER local_test_projed_people_receipt_immutable BEFORE UPDATE OR DELETE
 ON orgmaster_core.local_test_projed_people_receipts_v1 FOR EACH ROW
 EXECUTE FUNCTION orgmaster_core.reject_lifecycle_payload_mutation_v2();

-- This fixture admits no application role. ProJED alone owns its UUID/member
-- mappings. All three Principals must complete the existing identity ACK lane
-- before a verified human can appoint an App administrator through the normal API.
CREATE FUNCTION orgmaster_core.initialize_local_test_people_private_v1(p_command_id uuid,p_fixture_key text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE doc jsonb; manifest jsonb; workspace jsonb; pub jsonb; policy jsonb; draft jsonb;
 gov_revision text; workspace_revision text; workspace_key text; source text; person text; employee text;
 actor text; people text[]; receipt_fixture text; stamp text:='2026-12-03T00:00:00.000Z';
 response jsonb; snapshot jsonb; version_payload jsonb; version_id text; next_version jsonb;
 change jsonb:='[]'::jsonb; item jsonb; payload jsonb; field text; result record;
BEGIN
 IF current_database() !~ '^jenfu_local_[a-z0-9_]+$' OR host(inet_server_addr()) IS DISTINCT FROM '127.0.0.1'
 OR NOT EXISTS(SELECT FROM pg_database WHERE datname=current_database()
 AND shobj_description(oid,'pg_database') LIKE 'jenfu.local-principal-bootstrap.v1:%')
 OR NOT pg_has_role(SESSION_USER,'jenfu_orgmaster_migrator','MEMBER')
 OR pg_has_role(SESSION_USER,'jenfu_orgmaster_runtime','MEMBER') OR p_command_id IS NULL
 OR p_fixture_key IS NULL OR p_fixture_key NOT IN('projed','full-suite')
 THEN RAISE EXCEPTION 'LOCAL_TEST_INITIALIZATION_FORBIDDEN'; END IF;
 IF p_fixture_key='projed' THEN
  people:=ARRAY['dev021-projed-admin','dev021-projed-viewer','dev021-projed-outsider'];
  actor:='owner-workload:orgmaster-local-test-projed-people';
 ELSE
  people:=ARRAY['local-dev021-full-suite'];actor:='owner-workload:orgmaster-local-test-full-suite-person';
 END IF;
 PERFORM 1 FROM orgmaster_core.managed_identity_admission_authority WHERE singleton FOR UPDATE;
 PERFORM 1 FROM orgmaster_core.persistence_authority WHERE singleton FOR UPDATE;
 SELECT receipt.result,receipt.fixture_key INTO response,receipt_fixture FROM orgmaster_core.local_test_projed_people_receipts_v1 receipt WHERE command_id=p_command_id;
 IF FOUND THEN
  IF receipt_fixture IS DISTINCT FROM p_fixture_key THEN RAISE EXCEPTION 'LOCAL_TEST_PEOPLE_COMMAND_CONFLICT'; END IF;
  RETURN response;
 END IF;
 source:=orgmaster_core.administration_sha256_v1(jsonb_build_object('contract','orgmaster.local-test-people.v1','fixtureKey',p_fixture_key,'commandId',p_command_id));
 IF EXISTS(SELECT FROM orgmaster_core.principal_ownership_reservations
 WHERE principal_id=ANY(people) OR employee_id IN(SELECT 'employee-'||value FROM unnest(people) value))
 THEN RAISE EXCEPTION 'LOCAL_TEST_PROJED_PERSON_ALREADY_EXISTS'; END IF;
 SELECT a.payload,btrim(a.canonical_sha256) INTO STRICT doc,gov_revision
 FROM orgmaster_core.persistence_authority p JOIN orgmaster_core.persistence_artifacts a
 ON a.batch_id=p.active_batch_id AND a.artifact_key='orgmaster-governance.v3.json' WHERE p.singleton;
 SELECT a.payload INTO STRICT manifest FROM orgmaster_core.persistence_authority p
 JOIN orgmaster_core.persistence_artifacts a ON a.batch_id=p.active_batch_id AND a.artifact_key='orgmaster-workspace.v1.json' WHERE p.singleton;
 SELECT a.payload,btrim(a.canonical_sha256),a.artifact_key INTO STRICT workspace,workspace_revision,workspace_key
 FROM orgmaster_core.persistence_authority p JOIN orgmaster_core.persistence_artifacts a ON a.batch_id=p.active_batch_id
 WHERE p.singleton AND a.artifact_kind='workspace-version' AND a.artifact_key='orgmaster-versions/'||(manifest->>'currentVersionId')||'.json';
 pub:=orgmaster_core.read_administration_publication_v1(); policy:=pub->'policy';
 FOREACH person IN ARRAY people LOOP
  employee:='employee-'||person;
  IF EXISTS(SELECT FROM jsonb_array_elements(workspace#>'{state,employees}') e WHERE e->>'id'=employee)
  OR EXISTS(SELECT FROM orgmaster_core.principal_identity_reservations WHERE principal_issuer='urn:jenfu:local-principal-sandbox' AND principal_subject=person)
  THEN RAISE EXCEPTION 'LOCAL_TEST_PROJED_PERSON_ALREADY_EXISTS'; END IF;
  workspace:=jsonb_set(workspace,'{state,employees}',(workspace#>'{state,employees}')||jsonb_build_array(jsonb_build_object(
   'id',employee,'name',person,'status','active','departmentIds','[]'::jsonb,'primaryAssignmentId',NULL,'administrativeApproverOverrideEmployeeId',NULL)));
  policy:=jsonb_set(policy,'{identityLinks}',(policy->'identityLinks')||jsonb_build_array(jsonb_build_object(
   'id','local-identity-'||person,'principalId',person,'issuer','urn:jenfu:local-principal-sandbox','subject',person,
   'employeeId',employee,'status','active','validFrom',stamp,'validTo',NULL)));
  policy:=jsonb_set(policy,'{principalAdmissions}',(policy->'principalAdmissions')||jsonb_build_array(jsonb_build_object(
   'id','local-admission-'||person,'principalFingerprintSha256',encode(public.digest(convert_to('jenfu.identity-admission.principal.v1','UTF8')||decode('00','hex')||convert_to('urn:jenfu:local-principal-sandbox','UTF8')||decode('00','hex')||convert_to(person,'UTF8'),'sha256'),'hex'),
   'issuerFingerprintSha256',encode(public.digest(convert_to('jenfu.identity-admission.issuer.v1','UTF8')||decode('00','hex')||convert_to('urn:jenfu:local-principal-sandbox','UTF8'),'sha256'),'hex'),
   'accountType','human_personal','identityLinkId','local-identity-'||person,'sharedRetirementState','not_applicable','status','active','recordedAt',stamp,'evidenceRefSha256',source)));
  PERFORM orgmaster_core.reserve_principal_ownership_v1(person,employee,'human_personal',stamp::timestamptz,source);
  INSERT INTO orgmaster_core.principal_identity_reservations(principal_issuer,principal_subject,employee_id,first_seen_at,source_kind,source_revision,principal_id)
  VALUES('urn:jenfu:local-principal-sandbox',person,employee,stamp::timestamptz,'legacy',source,person);
 END LOOP;
 workspace:=jsonb_set(workspace,'{savedAt}',to_jsonb(stamp));
 snapshot:=(pub->'organizationSnapshot')||jsonb_build_object('employees',workspace#>'{state,employees}',
 'workspaceRevision',orgmaster_core.administration_sha256_v1(workspace),'capturedAt',stamp);
 version_id:='assignment-policy-'||p_command_id::text;
 version_payload:=jsonb_build_object('kind','assignment-governance-v3','policy',policy,'externalRoleCatalogs',pub->'externalRoleCatalogs','organizationSnapshot',snapshot,'effectState','not-synchronized');
 next_version:=version_payload||jsonb_build_object('id',version_id,'versionNumber',jsonb_array_length(doc->'publishedVersions')+1,
 'publishedAt',stamp,'publishedByPrincipalId',NULL,'publishedBy',jsonb_build_object('kind','owner_workload','id',actor),
 'publishReason','DEV-021 exact owner synthetic identities: '||p_fixture_key,'hashFormat','orgmaster.sorted-json.v1','snapshotHash',orgmaster_core.administration_sha256_v1(version_payload));
 draft:=doc->'draft';
 FOREACH field IN ARRAY ARRAY['identityLinks','principalAdmissions'] LOOP
  draft:=jsonb_set(draft,ARRAY[field],COALESCE(draft->field,'[]'::jsonb)||COALESCE((SELECT jsonb_agg(value)
   FROM jsonb_array_elements(policy->field) WITH ORDINALITY additions(value,n)
   WHERE n>jsonb_array_length(pub#>ARRAY['policy',field])),'[]'::jsonb));
 END LOOP;
 doc:=doc||jsonb_build_object('activePolicyVersionId',version_id,'publishedVersions',(doc->'publishedVersions')||jsonb_build_array(next_version),
 'draft',draft||jsonb_build_object('basePolicyVersionId',version_id,'updatedAt',stamp));
 FOR item IN SELECT jsonb_build_object('key','orgmaster-governance.v3.json','kind','governance','payload',doc,'expected',gov_revision)
 UNION ALL SELECT jsonb_build_object('key',workspace_key,'kind','workspace-version','payload',workspace,'expected',workspace_revision) LOOP
  payload:=item->'payload';
  change:=change||jsonb_build_array(jsonb_build_object('artifactKey',item->>'key','artifactKind',item->>'kind','payload',payload,
   'expectedCanonicalSha256',item->>'expected','nextCanonicalSha256',orgmaster_core.administration_sha256_v1(payload),
   'sourceSha256',orgmaster_core.administration_sha256_v1(payload),'sourceBytes',octet_length(orgmaster_core.administration_canonical_json_v1(payload))));
 END LOOP;
 SELECT * INTO STRICT result FROM orgmaster_core.write_active_persistence_artifacts_with_administration_fence_v1(change,source,actor,'dev021-local-test-people:'||p_fixture_key,p_command_id::text,'[]'::jsonb);
 response:=jsonb_build_object('status','initialized','commandId',p_command_id,'sourceRevision',source,'policyId',version_id,'authorityVersion',result.authority_version,
 'fixtureKey',p_fixture_key,'principals',to_jsonb(people));
 INSERT INTO orgmaster_core.local_test_projed_people_receipts_v1(command_id,fixture_key,result) VALUES(p_command_id,p_fixture_key,response);
 RETURN response;
END $fn$;
CREATE FUNCTION orgmaster_core.initialize_local_test_projed_people_v1(p_command_id uuid) RETURNS jsonb
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
 SELECT orgmaster_core.initialize_local_test_people_private_v1(p_command_id,'projed');
$fn$;
CREATE FUNCTION orgmaster_core.initialize_local_test_full_suite_person_v1(p_command_id uuid) RETURNS jsonb
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
 SELECT orgmaster_core.initialize_local_test_people_private_v1(p_command_id,'full-suite');
$fn$;
REVOKE ALL ON FUNCTION orgmaster_core.initialize_local_test_people_private_v1(uuid,text),
 orgmaster_core.initialize_local_test_projed_people_v1(uuid),orgmaster_core.initialize_local_test_full_suite_person_v1(uuid)
 FROM PUBLIC,jenfu_orgmaster_runtime,jenfu_platform_runtime,jenfu_ai_pdm_runtime;
COMMIT;
