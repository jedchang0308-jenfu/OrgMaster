-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: local-only admission of the already preauthorized DEV021 Google pair
-- compatibility: additive
-- governance-review: DEV-060, DEV-070
BEGIN;
SET LOCAL lock_timeout='5s';
DO $target$ BEGIN
 IF host(inet_server_addr()) IS DISTINCT FROM '127.0.0.1' OR inet_server_port()<>53461
 OR (current_database()<>'jenfu_local_shared_daily' AND current_database()!~'^jenfu_local_dev021_google_projed_[a-f0-9]{12}$')
 OR NOT EXISTS(SELECT FROM pg_database WHERE datname=current_database()
   AND shobj_description(oid,'pg_database') LIKE 'jenfu.local-principal-bootstrap.v1:%')
 THEN RAISE EXCEPTION 'LOCAL_SANDBOX_TARGET_REQUIRED'; END IF;
END $target$;
SET LOCAL ROLE jenfu_orgmaster_migrator;
CREATE TABLE orgmaster_core.local_google_projed_receipts_v1(
 command_id uuid PRIMARY KEY,
 person_command_id uuid NOT NULL REFERENCES orgmaster_core.local_google_person_receipts_v1(command_id),
 request_fingerprint text NOT NULL CHECK(request_fingerprint~'^[a-f0-9]{64}$'),
 result jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON orgmaster_core.local_google_projed_receipts_v1 FROM PUBLIC;
CREATE TRIGGER local_google_projed_receipt_immutable BEFORE UPDATE OR DELETE
 ON orgmaster_core.local_google_projed_receipts_v1 FOR EACH ROW EXECUTE FUNCTION orgmaster_core.reject_lifecycle_payload_mutation_v2();

-- This owner setup consumes the immutable local058 provider record. It is not
-- a Google authentication proof and never changes a workload's provider kind.
-- Portal v4 continues to verify the real Google identity and revocation state.
CREATE FUNCTION orgmaster_core.initialize_local_google_projed_v1(
 p_command_id uuid,p_person_command_id uuid,p_source_ref_sha256 text
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE person text:='local-dev021-google-suite'; employee text:='employee-local-dev021-google-suite';
 issuer text:='https://securetoken.google.com/jenfu-platform-nonprod';
 original record; prior record; admission record; pair record; publication record;
 metadata jsonb; fingerprint text; subject text; google_subject text; revoked integer; response jsonb;
BEGIN
 IF host(inet_server_addr()) IS DISTINCT FROM '127.0.0.1' OR inet_server_port()<>53461
 OR (current_database()<>'jenfu_local_shared_daily' AND current_database()!~'^jenfu_local_dev021_google_projed_[a-f0-9]{12}$')
 OR NOT EXISTS(SELECT FROM pg_database WHERE datname=current_database()
   AND shobj_description(oid,'pg_database') LIKE 'jenfu.local-principal-bootstrap.v1:%')
 OR NOT pg_has_role(SESSION_USER,'jenfu_orgmaster_migrator','MEMBER')
 OR pg_has_role(SESSION_USER,'jenfu_orgmaster_runtime','MEMBER')
 OR p_command_id IS NULL OR p_person_command_id IS NULL
 THEN RAISE EXCEPTION 'LOCAL_GOOGLE_PROJED_FORBIDDEN'; END IF;
 SELECT * INTO original FROM orgmaster_core.local_google_person_receipts_v1 WHERE command_id=p_person_command_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'LOCAL_GOOGLE_PROJED_PERSON_RECEIPT_REQUIRED'; END IF;
 metadata:=original.provider_metadata;subject:=metadata->>'subject';google_subject:=metadata->>'googleSubject';
 IF p_source_ref_sha256 IS NULL OR p_source_ref_sha256!~'^[a-f0-9]{64}$'
 OR metadata->>'sourceRefSha256' IS DISTINCT FROM p_source_ref_sha256
 OR original.provider_fingerprint IS DISTINCT FROM orgmaster_core.administration_sha256_v1(metadata-'readbackRecordedAt')
 OR metadata->>'contractVersion' IS DISTINCT FROM 'orgmaster.local-google-preauthorization.v1'
 OR metadata->>'projectId' IS DISTINCT FROM 'jenfu-platform-nonprod' OR metadata->>'issuer' IS DISTINCT FROM issuer
 OR metadata->>'providerId' IS DISTINCT FROM 'google.com' OR metadata->'emailVerified' IS DISTINCT FROM 'true'::jsonb
 OR metadata->'disabled' IS DISTINCT FROM 'false'::jsonb
 OR encode(public.digest(convert_to(subject,'UTF8'),'sha256'),'hex') IS DISTINCT FROM 'f61e7899fd7bb912192ff283a51a7d87f17d0ff733669b3fbb082c718c0196d3'
 OR COALESCE(google_subject,'')='' OR length(google_subject)>255 OR google_subject~'[[:cntrl:][:space:]]'
 OR original.result->>'principalId' IS DISTINCT FROM person OR original.result->>'employeeId' IS DISTINCT FROM employee
 OR original.result->>'status' IS DISTINCT FROM 'preauthorized'
 THEN RAISE EXCEPTION 'LOCAL_GOOGLE_PROJED_SOURCE_MISMATCH'; END IF;
 IF (SELECT count(*) FROM orgmaster_core.principal_owners_v2 WHERE principal_id=person
     AND principal_kind='employee' AND employee_id=employee AND account_type='human_personal')<>1
 OR (SELECT count(*) FROM orgmaster_core.principal_subjects_v2 WHERE principal_issuer=issuer AND principal_subject=subject
     AND principal_id=person AND principal_kind='employee' AND employee_id=employee)<>1
 OR (SELECT count(*) FROM orgmaster_contract.v_active_principal_accounts_v1 WHERE principal_id=person
     AND employee_id=employee AND principal_issuer=issuer AND principal_subject=subject AND employee_status='active')<>1
 OR NOT COALESCE((SELECT ready FROM orgmaster_contract.read_projed_authority_admission_v1(person)),false)
 THEN RAISE EXCEPTION 'LOCAL_GOOGLE_PROJED_TARGET_NOT_READY'; END IF;
 fingerprint:=orgmaster_core.administration_sha256_v1(jsonb_build_object('personCommandId',p_person_command_id,
   'sourceRefSha256',p_source_ref_sha256,'principalId',person,'employeeId',employee));
 PERFORM pg_advisory_xact_lock(hashtextextended('projed-publication-request:'||p_command_id::text,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('projed-google-subject:'||google_subject,0));
 SELECT * INTO prior FROM orgmaster_core.local_google_projed_receipts_v1 WHERE command_id=p_command_id;
 SELECT * INTO admission FROM orgmaster_core.projed_principal_admissions WHERE principal_id=person FOR UPDATE;
 IF prior.command_id IS NOT NULL THEN
  IF prior.request_fingerprint IS DISTINCT FROM fingerprint THEN RAISE EXCEPTION 'LOCAL_GOOGLE_PROJED_COMMAND_CONFLICT'; END IF;
  IF admission.status IS DISTINCT FROM 'active' OR admission.google_subject IS DISTINCT FROM google_subject
   OR admission.mapping_revision::text IS DISTINCT FROM prior.result->>'mappingRevision'
   THEN RAISE EXCEPTION 'LOCAL_GOOGLE_PROJED_REPLAY_STALE'; END IF;
  RETURN prior.result;
 END IF;
 IF admission.principal_id IS NOT NULL THEN RAISE EXCEPTION 'LOCAL_GOOGLE_PROJED_ALREADY_EXISTS'; END IF;
 SELECT * INTO pair FROM orgmaster_core.principal_subjects_v2
 WHERE principal_issuer='https://accounts.google.com' AND principal_subject=google_subject FOR UPDATE;
 IF pair.principal_subject IS NOT NULL AND (pair.principal_id IS DISTINCT FROM person
    OR pair.employee_id IS DISTINCT FROM employee OR pair.principal_kind IS DISTINCT FROM 'employee')
 THEN RAISE EXCEPTION 'LOCAL_GOOGLE_PROJED_IDENTITY_CONFLICT'; END IF;
 IF to_regprocedure('projed_contract.invalidate_principal_sessions_v1(text)') IS NULL
 THEN RAISE EXCEPTION 'LOCAL_GOOGLE_PROJED_REVOKE_CONTRACT_REQUIRED'; END IF;
 SELECT projed_contract.invalidate_principal_sessions_v1(person) INTO revoked;
 IF revoked IS NULL OR revoked<0 THEN RAISE EXCEPTION 'LOCAL_GOOGLE_PROJED_REVOKE_FAILED'; END IF;
 INSERT INTO orgmaster_core.principal_subjects_v2
  (principal_issuer,principal_subject,principal_id,principal_kind,employee_id,first_seen_at,source_revision)
 VALUES('https://accounts.google.com',google_subject,person,'employee',employee,clock_timestamp(),'dev021-local-projed:'||p_command_id::text)
 ON CONFLICT(principal_issuer,principal_subject) DO NOTHING;
 -- Native sequence/defaults own mapping_revision and published_at. No global
 -- epoch, governance publication, administrator or business grant is changed.
 INSERT INTO orgmaster_core.projed_principal_admissions(principal_id,google_subject,status) VALUES(person,google_subject,'active');
 SELECT * INTO STRICT publication FROM orgmaster_contract.v_projed_principal_admissions_v1
 WHERE principal_id=person AND principal_issuer=issuer AND principal_subject=subject;
 response:=jsonb_build_object('contractVersion','orgmaster.local-google-projed-preauthorization.v1',
  'status','preauthorized','commandId',p_command_id,'personCommandId',p_person_command_id,
  'principalId',person,'employeeId',employee,'nativeContractVersion',publication.contract_version,
  'mappingRevision',publication.mapping_revision::text,
  'publishedAt',to_char(publication.published_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  'uidSha256',encode(public.digest(convert_to(subject,'UTF8'),'sha256'),'hex'),
  'googleSubjectSha256',encode(public.digest(convert_to(google_subject,'UTF8'),'sha256'),'hex'),
  'sourceRefSha256',p_source_ref_sha256,'revokedSessionCount',revoked,
  'grantChanges',0,'interactiveGoogleLogin','NOT_VERIFIED');
 INSERT INTO orgmaster_core.local_google_projed_receipts_v1(command_id,person_command_id,request_fingerprint,result)
 VALUES(p_command_id,p_person_command_id,fingerprint,response);
 RETURN response;
END $fn$;
REVOKE ALL ON FUNCTION orgmaster_core.initialize_local_google_projed_v1(uuid,uuid,text)
 FROM PUBLIC,jenfu_orgmaster_runtime,jenfu_platform_runtime,jenfu_ai_pdm_runtime;
COMMIT;
