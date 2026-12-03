-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: local-only additive synthetic operator admission
-- compatibility: additive; no production entrypoint
-- governance-review: ORGMASTER/DEV-060, ORGMASTER/DEV-070, JENFU/DEV-021
BEGIN;
SET LOCAL lock_timeout='5s';
DO $target$ BEGIN
 IF current_database() !~ '^jenfu_local_[a-z0-9_]+$' OR host(inet_server_addr()) IS DISTINCT FROM '127.0.0.1'
 OR NOT EXISTS(SELECT 1 FROM pg_database WHERE datname=current_database()
 AND shobj_description(oid,'pg_database') LIKE 'jenfu.local-principal-bootstrap.v1:%')
 THEN RAISE EXCEPTION 'LOCAL_SANDBOX_TARGET_REQUIRED'; END IF;
END $target$;
SET LOCAL ROLE jenfu_orgmaster_migrator;

CREATE TABLE orgmaster_core.local_test_operator_receipts_v1(
 command_id uuid PRIMARY KEY, result jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON orgmaster_core.local_test_operator_receipts_v1 FROM PUBLIC;
CREATE TRIGGER local_test_operator_receipt_immutable BEFORE UPDATE OR DELETE
 ON orgmaster_core.local_test_operator_receipts_v1 FOR EACH ROW
 EXECUTE FUNCTION orgmaster_core.reject_lifecycle_payload_mutation_v2();

-- Fixed, additive owner initialization; never a human/Google authentication proof.
-- The native artifact writer retains identity facts, CAS, audit and lifecycle fences.
CREATE FUNCTION orgmaster_core.initialize_local_test_operators_v1(p_command_id uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE doc jsonb; workspace jsonb; manifest jsonb; pub jsonb; policy jsonb; snapshot jsonb;
 gov_revision text; workspace_revision text; manifest_revision text; workspace_key text;
 person text; employee text; link_id text; stamp text; source text; change jsonb:='[]'::jsonb;
 payload jsonb; version_id text; version_payload jsonb; next_version jsonb; row_value jsonb; result record; response jsonb;
 actor text:='owner-workload:orgmaster-local-test-operators';
BEGIN
 IF current_database() !~ '^jenfu_local_[a-z0-9_]+$' OR host(inet_server_addr()) IS DISTINCT FROM '127.0.0.1'
 OR NOT EXISTS(SELECT 1 FROM pg_database WHERE datname=current_database()
 AND shobj_description(oid,'pg_database') LIKE 'jenfu.local-principal-bootstrap.v1:%')
 OR NOT pg_has_role(SESSION_USER,'jenfu_orgmaster_migrator','MEMBER')
 OR pg_has_role(SESSION_USER,'jenfu_orgmaster_runtime','MEMBER') OR p_command_id IS NULL
 THEN RAISE EXCEPTION 'LOCAL_TEST_INITIALIZATION_FORBIDDEN'; END IF;
 PERFORM 1 FROM orgmaster_core.managed_identity_admission_authority WHERE singleton FOR UPDATE;
 PERFORM 1 FROM orgmaster_core.persistence_authority WHERE singleton FOR UPDATE;
 source:=orgmaster_core.administration_sha256_v1(jsonb_build_object('contract','orgmaster.local-test-operators.v1','commandId',p_command_id));
 SELECT receipt.result INTO response FROM orgmaster_core.local_test_operator_receipts_v1 receipt WHERE command_id=p_command_id;
 IF FOUND THEN RETURN response; END IF;
 IF EXISTS(SELECT 1 FROM orgmaster_core.principal_ownership_reservations
 WHERE principal_id IN('local-dev021-finance-operator','local-dev021-super-only')
 OR employee_id IN('employee-local-dev021-finance-operator','employee-local-dev021-super-only'))
 THEN RAISE EXCEPTION 'LOCAL_TEST_OPERATOR_ALREADY_EXISTS'; END IF;
 SELECT a.payload,btrim(a.canonical_sha256) INTO STRICT doc,gov_revision
 FROM orgmaster_core.persistence_authority p JOIN orgmaster_core.persistence_artifacts a
 ON a.batch_id=p.active_batch_id AND a.artifact_key='orgmaster-governance.v3.json' WHERE p.singleton;
 SELECT a.payload,btrim(a.canonical_sha256) INTO STRICT manifest,manifest_revision
 FROM orgmaster_core.persistence_authority p JOIN orgmaster_core.persistence_artifacts a
 ON a.batch_id=p.active_batch_id AND a.artifact_key='orgmaster-workspace.v1.json' WHERE p.singleton;
 SELECT a.payload,btrim(a.canonical_sha256),a.artifact_key INTO STRICT workspace,workspace_revision,workspace_key
 FROM orgmaster_core.persistence_authority p JOIN orgmaster_core.persistence_artifacts a ON a.batch_id=p.active_batch_id
 WHERE p.singleton AND a.artifact_kind='workspace-version' AND a.artifact_key='orgmaster-versions/'||(manifest->>'currentVersionId')||'.json';
 pub:=orgmaster_core.read_administration_publication_v1(); policy:=pub->'policy';
 -- Frozen fixture effective time keeps savepoint rehearsal and publication identical.
 stamp:='2026-12-03T00:00:00.000Z';
 FOREACH person IN ARRAY ARRAY['local-dev021-finance-operator','local-dev021-super-only'] LOOP
  employee:='employee-'||person; link_id:='local-identity-'||person;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(workspace#>'{state,employees}') e WHERE e->>'id'=employee)
  OR EXISTS(SELECT 1 FROM orgmaster_core.principal_identity_reservations WHERE principal_issuer='urn:jenfu:local-principal-sandbox' AND principal_subject=person)
  THEN RAISE EXCEPTION 'LOCAL_TEST_OPERATOR_ALREADY_EXISTS'; END IF;
  workspace:=jsonb_set(workspace,'{state,employees}',(workspace#>'{state,employees}')||jsonb_build_array(jsonb_build_object(
   'id',employee,'name',person,'status','active','departmentIds','[]'::jsonb,'primaryAssignmentId',NULL,'administrativeApproverOverrideEmployeeId',NULL)));
  policy:=jsonb_set(policy,'{identityLinks}',(policy->'identityLinks')||jsonb_build_array(jsonb_build_object(
   'id',link_id,'principalId',person,'issuer','urn:jenfu:local-principal-sandbox','subject',person,'employeeId',employee,'status','active','validFrom',stamp,'validTo',NULL)));
  policy:=jsonb_set(policy,'{principalAdmissions}',(policy->'principalAdmissions')||jsonb_build_array(jsonb_build_object(
   'id','local-admission-'||person,'principalFingerprintSha256',source,
   'issuerFingerprintSha256',source,'accountType','human_personal','identityLinkId',link_id,'sharedRetirementState','not_applicable','status','active','recordedAt',stamp,'evidenceRefSha256',source)));
  -- PostgreSQL text cannot contain NUL. Hash the exact domain-separated UTF8 bytes.
  policy:=jsonb_set(policy,ARRAY['principalAdmissions',(jsonb_array_length(policy->'principalAdmissions')-1)::text,'principalFingerprintSha256'],
   to_jsonb(encode(public.digest(convert_to('jenfu.identity-admission.principal.v1','UTF8')||decode('00','hex')||convert_to('urn:jenfu:local-principal-sandbox','UTF8')||decode('00','hex')||convert_to(person,'UTF8'),'sha256'),'hex')));
  policy:=jsonb_set(policy,ARRAY['principalAdmissions',(jsonb_array_length(policy->'principalAdmissions')-1)::text,'issuerFingerprintSha256'],
   to_jsonb(encode(public.digest(convert_to('jenfu.identity-admission.issuer.v1','UTF8')||decode('00','hex')||convert_to('urn:jenfu:local-principal-sandbox','UTF8'),'sha256'),'hex')));
  PERFORM orgmaster_core.reserve_principal_ownership_v1(person,employee,'human_personal',stamp::timestamptz,source);
  INSERT INTO orgmaster_core.principal_identity_reservations(principal_issuer,principal_subject,employee_id,first_seen_at,source_kind,source_revision,principal_id)
  VALUES('urn:jenfu:local-principal-sandbox',person,employee,stamp::timestamptz,'legacy',source,person);
 END LOOP;
 -- Minimal existing management shape: explicit owner appointment and only the
 -- two financial appointment commands. OrgMaster's existing business role opens
 -- its governance workspace; it does not confer platform/App administration.
 FOR row_value IN SELECT value FROM jsonb_array_elements(pub#>'{policy,roleAssignments}')
 WHERE (value->>'applicationId'='financial-management-system' AND value->>'roleId'='role-owner' AND value#>>'{scope,kind}'='workspace' AND value#>>'{scope,value}'='company-jenfu')
 OR (value->>'applicationId'='orgmaster' AND value->>'roleId'='role-orgmaster-admin')
 LOOP
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(policy->'roleAssignments') a
   WHERE a->>'employeeId'='employee-local-dev021-finance-operator' AND a->>'applicationId'=row_value->>'applicationId') THEN
   policy:=jsonb_set(policy,'{roleAssignments}',(policy->'roleAssignments')||jsonb_build_array(row_value||jsonb_build_object(
    'id','local-assignment-dev021-finance-operator-'||(row_value->>'applicationId'),'employeeId','employee-local-dev021-finance-operator',
    'status','active','validFrom',stamp,'validTo',NULL,'createdByPrincipalId',actor,'createdReason','DEV-021 isolated operator initialization')));
  END IF;
 END LOOP;
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(policy->'roleAssignments') a WHERE a->>'employeeId'='employee-local-dev021-finance-operator' AND a->>'applicationId'='financial-management-system')
 THEN RAISE EXCEPTION 'LOCAL_TEST_FINANCIAL_OWNER_BASELINE_REQUIRED'; END IF;
 FOREACH person IN ARRAY ARRAY['financial-management-system.role_assignment.manage','financial-management-system.role_assignment.publish'] LOOP
  policy:=jsonb_set(policy,'{managementGrants}',(policy->'managementGrants')||jsonb_build_array(jsonb_build_object(
   'id','local-dev021-'||person,'principalId','local-dev021-finance-operator','employeeId','employee-local-dev021-finance-operator',
   'applicationId','financial-management-system','capability',person,'status','active','validFrom',stamp,'validTo',NULL,
   'grantedByPrincipalId',actor,'reason','DEV-021 isolated operator initialization')));
 END LOOP;
 workspace:=jsonb_set(workspace,'{savedAt}',to_jsonb(stamp));
 version_id:='assignment-policy-'||p_command_id::text;
 snapshot:=pub->'organizationSnapshot';
 snapshot:=snapshot||jsonb_build_object('employees',workspace#>'{state,employees}','workspaceRevision',orgmaster_core.administration_sha256_v1(workspace),'capturedAt',stamp);
 version_payload:=jsonb_build_object('kind','assignment-governance-v3','policy',policy,'externalRoleCatalogs',pub->'externalRoleCatalogs','organizationSnapshot',snapshot,'effectState','not-synchronized');
 next_version:=version_payload||jsonb_build_object('id',version_id,'versionNumber',jsonb_array_length(doc->'publishedVersions')+1,
 'publishedAt',stamp,'publishedByPrincipalId',NULL,'publishedBy',jsonb_build_object('kind','owner_workload','id',actor),
 'publishReason','DEV-021 isolated operator initialization','hashFormat','orgmaster.sorted-json.v1','snapshotHash',orgmaster_core.administration_sha256_v1(version_payload));
 -- Append only this setup's additions to the draft, retaining unrelated edits.
 payload:=doc->'draft';
 FOREACH person IN ARRAY ARRAY['identityLinks','principalAdmissions','roleAssignments','managementGrants'] LOOP
  payload:=jsonb_set(payload,ARRAY[person],COALESCE(payload->person,'[]'::jsonb)||COALESCE((SELECT jsonb_agg(value)
   FROM jsonb_array_elements(policy->person) WITH ORDINALITY additions(value,n)
   WHERE n>jsonb_array_length(pub#>ARRAY['policy',person])),'[]'::jsonb));
 END LOOP;
 doc:=doc||jsonb_build_object('activePolicyVersionId',version_id,'publishedVersions',(doc->'publishedVersions')||jsonb_build_array(next_version),
 'draft',payload||jsonb_build_object('basePolicyVersionId',version_id,'updatedAt',stamp));
 FOR row_value IN SELECT jsonb_build_object('key','orgmaster-governance.v3.json','kind','governance','payload',doc,'expected',gov_revision)
 UNION ALL SELECT jsonb_build_object('key',workspace_key,'kind','workspace-version','payload',workspace,'expected',workspace_revision)
 LOOP
  payload:=row_value->'payload';
  change:=change||jsonb_build_array(jsonb_build_object('artifactKey',row_value->>'key','artifactKind',row_value->>'kind','payload',payload,
  'expectedCanonicalSha256',row_value->>'expected','nextCanonicalSha256',orgmaster_core.administration_sha256_v1(payload),
  'sourceSha256',orgmaster_core.administration_sha256_v1(payload),'sourceBytes',octet_length(orgmaster_core.administration_canonical_json_v1(payload))));
 END LOOP;
 SELECT * INTO STRICT result FROM orgmaster_core.write_active_persistence_artifacts_with_administration_fence_v1(change,source,actor,'dev021-local-test-operators',p_command_id::text,'[]'::jsonb);
 response:=jsonb_build_object('status','initialized','commandId',p_command_id,'sourceRevision',source,'policyId',version_id,'authorityVersion',result.authority_version,
 'principals',jsonb_build_array('local-dev021-finance-operator','local-dev021-super-only'));
 INSERT INTO orgmaster_core.local_test_operator_receipts_v1(command_id,result) VALUES(p_command_id,response);
 RETURN response;
END $fn$;
REVOKE ALL ON FUNCTION orgmaster_core.initialize_local_test_operators_v1(uuid) FROM PUBLIC,jenfu_orgmaster_runtime,jenfu_platform_runtime,jenfu_ai_pdm_runtime;

-- The second phase uses the native administration command and its typed outbox.
-- It admits only this fixture's super-only Principal, after identity ACK.
CREATE FUNCTION orgmaster_core.grant_local_test_super_only_v1(p_command jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE facts jsonb; command jsonb; request_hash text; actor text:='owner-workload:orgmaster-local-test-operators';
BEGIN
 IF current_database() !~ '^jenfu_local_[a-z0-9_]+$' OR host(inet_server_addr()) IS DISTINCT FROM '127.0.0.1'
 OR NOT EXISTS(SELECT 1 FROM pg_database WHERE datname=current_database() AND shobj_description(oid,'pg_database') LIKE 'jenfu.local-principal-bootstrap.v1:%')
 OR NOT pg_has_role(SESSION_USER,'jenfu_orgmaster_migrator','MEMBER') OR pg_has_role(SESSION_USER,'jenfu_orgmaster_runtime','MEMBER')
 OR p_command->>'operation' IS DISTINCT FROM 'grant_platform_administrator'
 OR p_command->>'environmentKey' IS DISTINCT FROM current_database()
 OR p_command#>>'{target,principalId}' IS DISTINCT FROM 'local-dev021-super-only'
 OR p_command#>>'{target,employeeId}' IS DISTINCT FROM 'employee-local-dev021-super-only'
 OR p_command#>'{target,directoryKey}' IS DISTINCT FROM '{"source":"central-test","issuer":"urn:jenfu:local-principal-sandbox"}'::jsonb
 OR NOT EXISTS(SELECT 1 FROM orgmaster_core.local_test_operator_receipts_v1)
 THEN RAISE EXCEPTION 'LOCAL_TEST_INITIALIZATION_FORBIDDEN'; END IF;
 PERFORM 1 FROM orgmaster_core.managed_identity_admission_authority WHERE singleton FOR UPDATE;
 PERFORM 1 FROM orgmaster_core.persistence_authority WHERE singleton FOR UPDATE;
 SELECT jsonb_build_object('principalId',principal_id,'employeeId',min(employee_id),'accountType',min(account_type),'mappingVersion',min(mapping_version)::text)
 INTO facts FROM orgmaster_contract.v_active_principal_accounts_v1
 WHERE principal_id='local-dev021-super-only' AND employee_id='employee-local-dev021-super-only'
 AND principal_issuer='urn:jenfu:local-principal-sandbox' AND employee_status='active'
 GROUP BY principal_id HAVING count(DISTINCT employee_id)=1 AND count(DISTINCT account_type)=1;
 IF facts IS NULL THEN RAISE EXCEPTION 'LOCAL_TEST_IDENTITY_ACK_REQUIRED'; END IF;
 command:=jsonb_set(p_command-'environmentKey','{target}',(p_command->'target')-'directoryKey');
 request_hash:=orgmaster_core.administration_sha256_v1(jsonb_build_object('actorId',actor,'environmentKey',current_database(),'payload',command-'previewHash'));
 command:=jsonb_set(command,'{previewHash}',to_jsonb(orgmaster_core.administration_sha256_v1(jsonb_build_object(
 'requestHash',request_hash,'expected',command->'expected','catalogBindings',command->'catalogBindings','targetFacts',facts,'authentication',NULL))));
 RETURN orgmaster_core.submit_administration_command_private_v1(command,'owner_workload',actor);
END $fn$;
REVOKE ALL ON FUNCTION orgmaster_core.grant_local_test_super_only_v1(jsonb) FROM PUBLIC,jenfu_orgmaster_runtime,jenfu_platform_runtime,jenfu_ai_pdm_runtime;
COMMIT;
