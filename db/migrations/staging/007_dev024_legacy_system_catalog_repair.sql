-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core
-- contract-impact: staging-only owner repair of three legacy permission kinds
-- compatibility: backward-compatible
-- Preserves permission codes, grants, administration and immutable history.
-- governance-review: Platform DEV-024 / OrgMaster DEV-057 and DEV-070
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
DO $target$
BEGIN
 IF current_database()<>'jenfu_stg'
  OR SESSION_USER::text<>'dev010-stg-orgmaster-migrator@jenfu-platform-nonprod.iam'
  OR current_setting('server_version_num')::integer<>170010
  OR shobj_description((SELECT oid FROM pg_database WHERE datname=current_database()),'pg_database')
     IS DISTINCT FROM 'JENFU_ENVIRONMENT=staging;DEV=DEV-010;SLICE=N1C'
 THEN RAISE EXCEPTION 'STAGING_CATALOG_TARGET_INVALID'; END IF;
END $target$;
ALTER TABLE orgmaster_core.staging_schema_migrations DROP CONSTRAINT staging_migration_name_pair_v6;
ALTER TABLE orgmaster_core.staging_schema_migrations ADD CONSTRAINT staging_migration_name_pair_v7 CHECK (
 (version='dev024-staging-orgmaster-001' AND name='001_dev024_first_admin_employee.sql') OR
 (version='dev024-staging-erp-admin-002' AND name='002_dev024_erp_administration_catalog.sql') OR
 (version='dev024-staging-lifecycle-003' AND name='003_dev024_staging_lifecycle_workloads.sql') OR
 (version='dev024-staging-relationship-fence-004' AND name='004_dev024_projed_relationship_statement_fence.sql') OR
 (version='dev024-staging-managed-readiness-005' AND name='005_dev024_staging_managed_readiness.sql') OR
 (version='dev024-staging-mainline-006' AND name='006_dev024_mainline_20261210.sql') OR
 (version='dev024-staging-catalog-007' AND name='007_dev024_legacy_system_catalog_repair.sql'));

-- A single immutable receipt authorizes exactly one document in its own
-- transaction. It cannot authorize a future runtime write or a second repair.
CREATE TABLE orgmaster_core.staging_system_catalog_repair_receipt_v1 (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 command_id uuid NOT NULL UNIQUE,
 request_sha256 char(64) NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
 before_sha256 char(64) NOT NULL CHECK(before_sha256 ~ '^[a-f0-9]{64}$'),
 after_sha256 char(64) NOT NULL CHECK(after_sha256 ~ '^[a-f0-9]{64}$'),
 transaction_id xid8 NOT NULL,
 result jsonb NOT NULL CHECK(jsonb_typeof(result)='object'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE orgmaster_core.staging_system_catalog_repair_receipt_v1 OWNER TO jenfu_orgmaster_migrator;
REVOKE ALL ON orgmaster_core.staging_system_catalog_repair_receipt_v1 FROM PUBLIC,jenfu_orgmaster_runtime,jenfu_platform_runtime,jenfu_ai_pdm_runtime;
CREATE TRIGGER staging_catalog_receipt_immutable BEFORE UPDATE OR DELETE ON orgmaster_core.staging_system_catalog_repair_receipt_v1
 FOR EACH ROW EXECUTE FUNCTION orgmaster_core.reject_administration_receipt_mutation_v1();

CREATE FUNCTION orgmaster_core.staging_repaired_system_policy_v1(p_policy jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE STRICT SET search_path=pg_catalog AS $fn$
DECLARE expected jsonb; current_permission jsonb; corrected jsonb; matches integer;
 codes constant text[]:=ARRAY['orgmaster.governance.manage','orgmaster.governance.publish','orgmaster.governance.simulate'];
BEGIN
 IF (SELECT count(*) FROM jsonb_array_elements(p_policy->'applicationRoles') r WHERE r->>'id'='role-orgmaster-admin')<>1
  OR (SELECT count(*) FROM jsonb_array_elements(p_policy->'applicationRoles') r WHERE r->>'applicationId'='orgmaster' AND r->>'code'='orgmaster_admin')<>1
  OR (SELECT count(*) FROM jsonb_array_elements(p_policy->'applicationRoles') r WHERE r->>'id'='role-orgmaster-admin'
   AND r->>'applicationId'='orgmaster' AND r->>'code'='orgmaster_admin' AND r->>'status'='active')<>1
 THEN RAISE EXCEPTION 'STAGING_CATALOG_SHAPE_INVALID'; END IF;
 FOR expected IN SELECT value FROM jsonb_array_elements(orgmaster_core.administration_bootstrap_seed_v1()->'permissions') LOOP
  SELECT count(*) INTO matches FROM jsonb_array_elements(p_policy->'permissions') p
   WHERE p->>'id'=expected->>'id' OR (p->>'applicationId'='orgmaster' AND p->>'code'=expected->>'code');
  IF matches<>1 THEN RAISE EXCEPTION 'STAGING_CATALOG_SHAPE_INVALID'; END IF;
  SELECT p INTO current_permission FROM jsonb_array_elements(p_policy->'permissions') p WHERE p->>'id'=expected->>'id';
  IF current_permission IS NULL OR current_permission->>'applicationId' IS DISTINCT FROM expected->>'applicationId'
   OR current_permission->>'code' IS DISTINCT FROM expected->>'code' OR current_permission->>'risk' IS DISTINCT FROM expected->>'risk'
   OR current_permission->>'status' IS DISTINCT FROM expected->>'status'
   OR current_permission->>'kind' IS DISTINCT FROM (CASE WHEN expected->>'code'=ANY(codes) THEN 'action' ELSE expected->>'kind' END)
   OR (SELECT count(*) FROM jsonb_array_elements(p_policy->'rolePermissionGrants') g
     WHERE g->>'roleId'='role-orgmaster-admin' AND g->>'permissionId'=expected->>'id')<>1
   OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p_policy->'rolePermissionGrants') g
     WHERE g->>'roleId'='role-orgmaster-admin' AND g->>'permissionId'=expected->>'id' AND g->>'effect'='allow')
  THEN RAISE EXCEPTION 'STAGING_CATALOG_SHAPE_INVALID'; END IF;
 END LOOP;
 SELECT jsonb_agg(CASE WHEN p->>'applicationId'='orgmaster' AND p->>'code'=ANY(codes)
   THEN jsonb_set(p,'{kind}','"system"') ELSE p END ORDER BY ordinal)
 INTO corrected FROM jsonb_array_elements(p_policy->'permissions') WITH ORDINALITY a(p,ordinal);
 RETURN jsonb_set(p_policy,'{permissions}',corrected,false);
END $fn$;
ALTER FUNCTION orgmaster_core.staging_repaired_system_policy_v1(jsonb) OWNER TO jenfu_orgmaster_migrator;
REVOKE ALL ON FUNCTION orgmaster_core.staging_repaired_system_policy_v1(jsonb) FROM PUBLIC,jenfu_orgmaster_runtime,jenfu_platform_runtime,jenfu_ai_pdm_runtime;

CREATE FUNCTION orgmaster_core.is_staging_system_catalog_repair_v1(p_next jsonb) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE before_hash text;
BEGIN
 IF current_database()<>'jenfu_stg' OR SESSION_USER::text<>'dev010-stg-orgmaster-migrator@jenfu-platform-nonprod.iam'
  OR current_setting('server_version_num')::integer<>170010
  OR shobj_description((SELECT oid FROM pg_database WHERE datname=current_database()),'pg_database')
     IS DISTINCT FROM 'JENFU_ENVIRONMENT=staging;DEV=DEV-010;SLICE=N1C'
 THEN RETURN false; END IF;
 SELECT trim(a.canonical_sha256) INTO before_hash FROM orgmaster_core.persistence_authority p
 JOIN orgmaster_core.persistence_artifacts a ON a.batch_id=p.active_batch_id
 WHERE p.singleton AND a.artifact_key='orgmaster-governance.v3.json';
 RETURN EXISTS(SELECT 1 FROM orgmaster_core.staging_system_catalog_repair_receipt_v1 r
  WHERE r.singleton AND r.transaction_id=pg_current_xact_id()
   AND r.before_sha256=before_hash AND r.after_sha256=orgmaster_core.administration_sha256_v1(p_next));
END $fn$;
ALTER FUNCTION orgmaster_core.is_staging_system_catalog_repair_v1(jsonb) OWNER TO jenfu_orgmaster_migrator;
REVOKE ALL ON FUNCTION orgmaster_core.is_staging_system_catalog_repair_v1(jsonb) FROM PUBLIC,jenfu_orgmaster_runtime,jenfu_platform_runtime,jenfu_ai_pdm_runtime;

DO $guard$
DECLARE body text:=pg_get_functiondef('orgmaster_core.guard_administration_artifact_v1()'::regprocedure);
 needle constant text:='OR orgmaster_core.administrative_protected_definition_v1(NEW.payload->''draft'') IS DISTINCT FROM orgmaster_core.administrative_protected_definition_v1(old_publication->''policy'') THEN RAISE EXCEPTION ''ADMINISTRATION_CONFLICT''; END IF;';
 replacement constant text:='OR orgmaster_core.administrative_protected_definition_v1(NEW.payload->''draft'') IS DISTINCT FROM orgmaster_core.administrative_protected_definition_v1(old_publication->''policy'') THEN
 IF NOT orgmaster_core.is_staging_system_catalog_repair_v1(NEW.payload) THEN RAISE EXCEPTION ''ADMINISTRATION_CONFLICT''; END IF; END IF;';
BEGIN
 IF length(body)-length(replace(body,needle,''))<>length(needle) THEN RAISE EXCEPTION 'STAGING_CATALOG_GUARD_SOURCE_DRIFT'; END IF;
 EXECUTE replace(body,needle,replacement);
END $guard$;

CREATE FUNCTION orgmaster_core.repair_staging_system_catalog_v1(p_command uuid,p_expected_revision text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $fn$
DECLARE document jsonb; revision text; publication jsonb; policy jsonb; draft jsonb; next_version jsonb; next_document jsonb;
 event jsonb; previous_hash text; next_hash text; canonical_bytes text; changes jsonb; request_hash text; result jsonb;
 now_value text:=to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
 version_id constant text:='assignment-policy-dev024-staging-catalog-007';
 actor_id constant text:='principal-workload:orgmaster-staging-catalog-repair';
 reason constant text:='DEV-024 staging legacy system catalog kind correction';
 existing orgmaster_core.staging_system_catalog_repair_receipt_v1%ROWTYPE;
BEGIN
 IF current_database()<>'jenfu_stg' OR SESSION_USER::text<>'dev010-stg-orgmaster-migrator@jenfu-platform-nonprod.iam'
  OR NOT pg_has_role(SESSION_USER,'jenfu_orgmaster_migrator','MEMBER') OR pg_has_role(SESSION_USER,'jenfu_orgmaster_runtime','MEMBER')
  OR current_setting('server_version_num')::integer<>170010
  OR shobj_description((SELECT oid FROM pg_database WHERE datname=current_database()),'pg_database')
     IS DISTINCT FROM 'JENFU_ENVIRONMENT=staging;DEV=DEV-010;SLICE=N1C'
 THEN RAISE EXCEPTION 'STAGING_CATALOG_TARGET_INVALID'; END IF;
 IF p_command IS NULL OR p_expected_revision IS NULL OR p_expected_revision!~'^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'STAGING_CATALOG_REQUEST_INVALID'; END IF;
 request_hash:=orgmaster_core.administration_sha256_v1(jsonb_build_object('commandId',p_command,'expectedRevision',p_expected_revision,'operation','dev024-staging-system-catalog-007'));
 PERFORM 1 FROM orgmaster_core.managed_identity_admission_authority WHERE singleton FOR UPDATE;
 PERFORM 1 FROM orgmaster_core.persistence_authority WHERE singleton FOR UPDATE;
 SELECT * INTO existing FROM orgmaster_core.staging_system_catalog_repair_receipt_v1 WHERE singleton;
 IF FOUND THEN
  IF existing.command_id IS DISTINCT FROM p_command OR existing.request_sha256<>request_hash THEN RAISE EXCEPTION 'STAGING_CATALOG_COMMAND_CONFLICT'; END IF;
  RETURN existing.result||jsonb_build_object('replayed',true);
 END IF;
 SELECT a.payload,trim(a.canonical_sha256) INTO STRICT document,revision FROM orgmaster_core.persistence_authority p
 JOIN orgmaster_core.persistence_artifacts a ON a.batch_id=p.active_batch_id WHERE p.singleton AND a.artifact_key='orgmaster-governance.v3.json';
 IF revision<>p_expected_revision OR orgmaster_core.administration_sha256_v1(document)<>revision THEN RAISE EXCEPTION 'STAGING_CATALOG_REVISION_CONFLICT'; END IF;
 publication:=orgmaster_core.read_administration_publication_v1();
 IF publication IS NULL OR publication#>>'{policy,administration,initializedByCommandId}' IS NULL
  OR document#>'{draft,administration}' IS DISTINCT FROM publication#>'{policy,administration}'
  OR EXISTS(SELECT 1 FROM jsonb_array_elements(document->'publishedVersions') v WHERE v->>'id'=version_id)
 THEN RAISE EXCEPTION 'STAGING_CATALOG_SHAPE_INVALID'; END IF;
 policy:=orgmaster_core.staging_repaired_system_policy_v1(publication->'policy');
 draft:=orgmaster_core.staging_repaired_system_policy_v1(document->'draft');
 -- Publish the corrected active policy only. Unpublished business draft fields
 -- remain in draft; every historical version stays byte-equivalent as jsonb.
 next_version:=jsonb_build_object('kind','assignment-governance-v3','policy',policy,
  'externalRoleCatalogs',publication->'externalRoleCatalogs','organizationSnapshot',publication->'organizationSnapshot','effectState',publication->'effectState');
 next_version:=next_version||jsonb_build_object('id',version_id,'versionNumber',jsonb_array_length(document->'publishedVersions')+1,
  'publishedAt',now_value,'publishedByPrincipalId',NULL,'publishedBy',jsonb_build_object('kind','owner_workload','id',actor_id),
  'publishReason',reason,'hashFormat','orgmaster.sorted-json.v1','snapshotHash',orgmaster_core.administration_sha256_v1(next_version));
 next_document:=document||jsonb_build_object('activePolicyVersionId',version_id,
  'publishedVersions',(document->'publishedVersions')||jsonb_build_array(next_version),
  'draft',draft||jsonb_build_object('basePolicyVersionId',version_id,'updatedAt',now_value));
 previous_hash:=document#>>ARRAY['auditEvents',(jsonb_array_length(document->'auditEvents')-1)::text,'eventHash'];
 event:=jsonb_build_object('id','audit-dev024-staging-catalog-007','commandId',p_command,'commandHash',request_hash,'occurredAt',now_value,
  'actorPrincipalId',NULL,'actor',jsonb_build_object('kind','owner_workload','id',actor_id),
  'action','STAGING_SYSTEM_CATALOG_REPAIRED','entityType','permissionCatalog','entityId','orgmaster.system-permissions','reason',reason,
  'beforeHash',orgmaster_core.administration_sha256_v1(publication->'policy'),'afterHash',orgmaster_core.administration_sha256_v1(policy),
  'previousEventHash',previous_hash,'hashFormat','orgmaster.sorted-json.v1');
 event:=event||jsonb_build_object('eventHash',orgmaster_core.administration_sha256_v1(event));
 next_document:=jsonb_set(next_document,'{auditEvents}',(document->'auditEvents')||jsonb_build_array(event));
 canonical_bytes:=orgmaster_core.administration_canonical_json_v1(next_document);
 next_hash:=encode(public.digest(convert_to(canonical_bytes,'UTF8'),'sha256'),'hex');
 result:=jsonb_build_object('operation','DEV024_STAGING_SYSTEM_CATALOG_REPAIR','commandId',p_command,
  'beforeSha256',revision,'afterSha256',next_hash,'publishedPolicyId',version_id,'permissionKindsChanged',3,
  'administrationPreserved',true,'historyPreserved',true,'replayed',false,'humanLoginProven',false);
 INSERT INTO orgmaster_core.staging_system_catalog_repair_receipt_v1(singleton,command_id,request_sha256,before_sha256,after_sha256,transaction_id,result)
 VALUES(true,p_command,request_hash,revision,next_hash,pg_current_xact_id(),result);
 changes:=jsonb_build_array(jsonb_build_object('artifactKey','orgmaster-governance.v3.json','artifactKind','governance','payload',next_document,
  'expectedCanonicalSha256',revision,'nextCanonicalSha256',next_hash,'sourceSha256',next_hash,'sourceBytes',octet_length(canonical_bytes)));
 PERFORM * FROM orgmaster_core.write_active_persistence_artifacts_v1(changes,next_hash,actor_id,'staging_system_catalog_repair');
 IF orgmaster_core.read_administration_publication_v1()#>'{policy,administration}' IS DISTINCT FROM publication#>'{policy,administration}'
  OR (SELECT (a.payload->'publishedVersions') - jsonb_array_length(document->'publishedVersions') FROM orgmaster_core.persistence_authority p
   JOIN orgmaster_core.persistence_artifacts a ON a.batch_id=p.active_batch_id WHERE p.singleton AND a.artifact_key='orgmaster-governance.v3.json')
   IS DISTINCT FROM document->'publishedVersions'
 THEN RAISE EXCEPTION 'STAGING_CATALOG_READBACK_FAILED'; END IF;
 RETURN result;
END $fn$;
ALTER FUNCTION orgmaster_core.repair_staging_system_catalog_v1(uuid,text) OWNER TO jenfu_orgmaster_migrator;
REVOKE ALL ON FUNCTION orgmaster_core.repair_staging_system_catalog_v1(uuid,text) FROM PUBLIC,jenfu_orgmaster_runtime,jenfu_platform_runtime,jenfu_ai_pdm_runtime;
