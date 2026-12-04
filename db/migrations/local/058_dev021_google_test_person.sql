-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: local-only owner preauthorization of one real nonproduction Google provider pair
-- compatibility: additive
-- governance-review: DEV-060, DEV-070
BEGIN;
SET LOCAL lock_timeout='5s';
DO $target$ BEGIN
 IF current_database() !~ '^jenfu_local_[a-z0-9_]+$' OR host(inet_server_addr()) IS DISTINCT FROM '127.0.0.1'
 OR NOT EXISTS(SELECT FROM pg_database WHERE datname=current_database()
 AND shobj_description(oid,'pg_database') LIKE 'jenfu.local-principal-bootstrap.v1:%')
 THEN RAISE EXCEPTION 'LOCAL_SANDBOX_TARGET_REQUIRED'; END IF;
END $target$;
SET LOCAL ROLE jenfu_orgmaster_migrator;
CREATE TABLE orgmaster_core.local_google_person_receipts_v1(
 command_id uuid PRIMARY KEY, provider_fingerprint text NOT NULL CHECK(provider_fingerprint~'^[0-9a-f]{64}$'),
 provider_metadata jsonb NOT NULL,result jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON orgmaster_core.local_google_person_receipts_v1 FROM PUBLIC;
CREATE TRIGGER local_google_person_receipt_immutable BEFORE UPDATE OR DELETE
 ON orgmaster_core.local_google_person_receipts_v1 FOR EACH ROW EXECUTE FUNCTION orgmaster_core.reject_lifecycle_payload_mutation_v2();

-- This admits a locally authorized provider pair. Metadata is not a Google
-- login proof. Portal still verifies the genuine Google ID token at login.
-- Only the owner CLI with Platform's verified provider readback calls this function;
-- it is never reachable through a runtime, HTTP request or synthetic-URN seed.
CREATE FUNCTION orgmaster_core.initialize_local_google_person_v1(p_command_id uuid,p_provider jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE doc jsonb; manifest jsonb; workspace jsonb; pub jsonb; policy jsonb; draft jsonb;
 gov_revision text; workspace_revision text; workspace_key text; source text; fingerprint text; prior record;
 person text:='local-dev021-google-suite'; employee text:='employee-local-dev021-google-suite';
 actor text:='owner-workload:orgmaster-local-google-preauthorization'; issuer text:='https://securetoken.google.com/jenfu-platform-nonprod';
 subject text:=p_provider->>'subject'; stamp text:=p_provider->>'readbackRecordedAt'; verified_at timestamptz;
 response jsonb; snapshot jsonb; version_payload jsonb; version_id text; next_version jsonb;
 change jsonb:='[]'::jsonb; item jsonb; payload jsonb; field text; result record;
BEGIN
 IF current_database() !~ '^jenfu_local_[a-z0-9_]+$' OR host(inet_server_addr()) IS DISTINCT FROM '127.0.0.1'
 OR NOT EXISTS(SELECT FROM pg_database WHERE datname=current_database()
 AND shobj_description(oid,'pg_database') LIKE 'jenfu.local-principal-bootstrap.v1:%')
 OR NOT pg_has_role(SESSION_USER,'jenfu_orgmaster_migrator','MEMBER')
 OR pg_has_role(SESSION_USER,'jenfu_orgmaster_runtime','MEMBER') OR p_command_id IS NULL
 THEN RAISE EXCEPTION 'LOCAL_GOOGLE_INITIALIZATION_FORBIDDEN'; END IF;
 IF jsonb_typeof(p_provider) IS DISTINCT FROM 'object' OR (SELECT count(*) FROM jsonb_object_keys(p_provider))<>10
 OR NOT p_provider ?& ARRAY['contractVersion','projectId','issuer','subject','googleSubject','providerId','emailVerified','disabled','readbackRecordedAt','sourceRefSha256']
 OR p_provider->>'contractVersion' IS DISTINCT FROM 'orgmaster.local-google-preauthorization.v1'
 OR p_provider->>'projectId' IS DISTINCT FROM 'jenfu-platform-nonprod' OR p_provider->>'issuer' IS DISTINCT FROM issuer
 OR p_provider->>'providerId' IS DISTINCT FROM 'google.com' OR p_provider->'emailVerified' IS DISTINCT FROM 'true'::jsonb
 OR p_provider->'disabled' IS DISTINCT FROM 'false'::jsonb OR COALESCE(p_provider->>'sourceRefSha256','')!~'^[0-9a-f]{64}$'
 OR subject IS NULL OR subject<>btrim(subject) OR length(subject) NOT BETWEEN 1 AND 128 OR subject~'[[:cntrl:]]'
 OR encode(public.digest(convert_to(subject,'UTF8'),'sha256'),'hex') IS DISTINCT FROM 'f61e7899fd7bb912192ff283a51a7d87f17d0ff733669b3fbb082c718c0196d3'
 OR COALESCE(p_provider->>'googleSubject','')='' OR length(p_provider->>'googleSubject')>255 OR p_provider->>'googleSubject'~'[[:cntrl:][:space:]]'
 THEN RAISE EXCEPTION 'LOCAL_GOOGLE_PROVIDER_INVALID'; END IF;
 fingerprint:=orgmaster_core.administration_sha256_v1(p_provider-'readbackRecordedAt');
 PERFORM 1 FROM orgmaster_core.managed_identity_admission_authority WHERE singleton FOR UPDATE;
 PERFORM 1 FROM orgmaster_core.persistence_authority WHERE singleton FOR UPDATE;
 SELECT * INTO prior FROM orgmaster_core.local_google_person_receipts_v1 WHERE command_id=p_command_id;
 IF FOUND THEN
  IF prior.provider_fingerprint IS DISTINCT FROM fingerprint THEN RAISE EXCEPTION 'LOCAL_GOOGLE_COMMAND_CONFLICT'; END IF;
  RETURN prior.result;
 END IF;
 BEGIN verified_at:=stamp::timestamptz; EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'LOCAL_GOOGLE_PROVIDER_INVALID'; END;
 -- This is durable owner preauthorization, not a recent-authentication proof.
 -- Reuse the original provider readback; real login/session freshness remains
 -- enforced by Portal and the native session/epoch guards.
 IF verified_at IS NULL OR NOT isfinite(verified_at) OR verified_at>clock_timestamp()+interval '30 seconds'
 THEN RAISE EXCEPTION 'LOCAL_GOOGLE_PROVIDER_TIME_INVALID'; END IF;
 IF EXISTS(SELECT FROM orgmaster_core.principal_ownership_reservations WHERE principal_id=person OR employee_id=employee)
 OR EXISTS(SELECT FROM orgmaster_core.principal_identity_reservations WHERE principal_issuer=issuer AND principal_subject=subject)
 THEN RAISE EXCEPTION 'LOCAL_GOOGLE_PERSON_ALREADY_EXISTS'; END IF;
 source:=orgmaster_core.administration_sha256_v1(jsonb_build_object('contract','orgmaster.local-google-preauthorization.v1','commandId',p_command_id,'providerFingerprint',fingerprint));
 SELECT a.payload,btrim(a.canonical_sha256) INTO STRICT doc,gov_revision FROM orgmaster_core.persistence_authority p
 JOIN orgmaster_core.persistence_artifacts a ON a.batch_id=p.active_batch_id AND a.artifact_key='orgmaster-governance.v3.json' WHERE p.singleton;
 SELECT a.payload INTO STRICT manifest FROM orgmaster_core.persistence_authority p
 JOIN orgmaster_core.persistence_artifacts a ON a.batch_id=p.active_batch_id AND a.artifact_key='orgmaster-workspace.v1.json' WHERE p.singleton;
 SELECT a.payload,btrim(a.canonical_sha256),a.artifact_key INTO STRICT workspace,workspace_revision,workspace_key
 FROM orgmaster_core.persistence_authority p JOIN orgmaster_core.persistence_artifacts a ON a.batch_id=p.active_batch_id
 WHERE p.singleton AND a.artifact_key='orgmaster-versions/'||(manifest->>'currentVersionId')||'.json';
 IF EXISTS(SELECT FROM jsonb_array_elements(workspace#>'{state,employees}') e WHERE e->>'id'=employee)
 THEN RAISE EXCEPTION 'LOCAL_GOOGLE_PERSON_ALREADY_EXISTS'; END IF;
 pub:=orgmaster_core.read_administration_publication_v1();policy:=pub->'policy';
 workspace:=jsonb_set(workspace,'{state,employees}',(workspace#>'{state,employees}')||jsonb_build_array(jsonb_build_object(
 'id',employee,'name','DEV021 Google 測試人員','status','active','departmentIds','[]'::jsonb,'primaryAssignmentId',NULL,'administrativeApproverOverrideEmployeeId',NULL)));
 policy:=jsonb_set(policy,'{identityLinks}',(policy->'identityLinks')||jsonb_build_array(jsonb_build_object(
 'id','local-google-identity-'||person,'principalId',person,'issuer',issuer,'subject',subject,'employeeId',employee,'status','active','validFrom',stamp,'validTo',NULL)));
 policy:=jsonb_set(policy,'{principalAdmissions}',(policy->'principalAdmissions')||jsonb_build_array(jsonb_build_object(
 'id','local-google-admission-'||person,'principalFingerprintSha256',encode(public.digest(convert_to('jenfu.identity-admission.principal.v1','UTF8')||decode('00','hex')||convert_to(issuer,'UTF8')||decode('00','hex')||convert_to(subject,'UTF8'),'sha256'),'hex'),
 'issuerFingerprintSha256',encode(public.digest(convert_to('jenfu.identity-admission.issuer.v1','UTF8')||decode('00','hex')||convert_to(issuer,'UTF8'),'sha256'),'hex'),
 'accountType','human_personal','identityLinkId','local-google-identity-'||person,'sharedRetirementState','not_applicable','status','active','recordedAt',stamp,'evidenceRefSha256',source)));
 PERFORM orgmaster_core.reserve_principal_ownership_v1(person,employee,'human_personal',verified_at,source);
 INSERT INTO orgmaster_core.principal_identity_reservations(principal_issuer,principal_subject,employee_id,first_seen_at,source_kind,source_revision,principal_id)
 VALUES(issuer,subject,employee,verified_at,'legacy',source,person);
 workspace:=jsonb_set(workspace,'{savedAt}',to_jsonb(stamp));
 snapshot:=(pub->'organizationSnapshot')||jsonb_build_object('employees',workspace#>'{state,employees}',
 'workspaceRevision',orgmaster_core.administration_sha256_v1(workspace),'capturedAt',stamp);
 version_id:='assignment-policy-'||p_command_id::text;
 version_payload:=jsonb_build_object('kind','assignment-governance-v3','policy',policy,'externalRoleCatalogs',pub->'externalRoleCatalogs','organizationSnapshot',snapshot,'effectState','not-synchronized');
 next_version:=version_payload||jsonb_build_object('id',version_id,'versionNumber',jsonb_array_length(doc->'publishedVersions')+1,
 'publishedAt',stamp,'publishedByPrincipalId',NULL,'publishedBy',jsonb_build_object('kind','owner_workload','id',actor),
 'publishReason','DEV021 local Google pair preauthorization; interactive login remains unverified','hashFormat','orgmaster.sorted-json.v1','snapshotHash',orgmaster_core.administration_sha256_v1(version_payload));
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
  payload:=item->'payload';change:=change||jsonb_build_array(jsonb_build_object('artifactKey',item->>'key','artifactKind',item->>'kind','payload',payload,
  'expectedCanonicalSha256',item->>'expected','nextCanonicalSha256',orgmaster_core.administration_sha256_v1(payload),
  'sourceSha256',orgmaster_core.administration_sha256_v1(payload),'sourceBytes',octet_length(orgmaster_core.administration_canonical_json_v1(payload))));
 END LOOP;
 SELECT * INTO STRICT result FROM orgmaster_core.write_active_persistence_artifacts_with_administration_fence_v1(change,source,actor,'dev021-local-google-preauthorization',p_command_id::text,'[]'::jsonb);
 response:=jsonb_build_object('status','preauthorized','commandId',p_command_id,'principalId',person,'employeeId',employee,
 'providerFingerprint',fingerprint,'policyId',version_id,'sourceRevision',source,'authorityVersion',result.authority_version,'interactiveGoogleLogin','NOT_VERIFIED');
 INSERT INTO orgmaster_core.local_google_person_receipts_v1(command_id,provider_fingerprint,provider_metadata,result) VALUES(p_command_id,fingerprint,p_provider,response);
 RETURN response;
END $fn$;
REVOKE ALL ON FUNCTION orgmaster_core.initialize_local_google_person_v1(uuid,jsonb) FROM PUBLIC,jenfu_orgmaster_runtime,jenfu_platform_runtime,jenfu_ai_pdm_runtime;
COMMIT;
