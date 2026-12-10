-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: additive staging ERP application administrator definition
-- compatibility: backward-compatible
-- Existing source bindings remain unchanged.
-- governance-review: ORGMASTER/DEV-057, ERP/HCM staging integration
-- Applied only by the exact staging owner; excluded from the production manifest.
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
  OR to_regprocedure('orgmaster_contract.read_erp_session_authority_v1(text,text,text,text)') IS NULL
 THEN RAISE EXCEPTION 'STAGING_ERP_ADMIN_TARGET_INVALID'; END IF;
END $target$;
SELECT pg_advisory_xact_lock(hashtext('dev070-administration'),hashtext(current_database()));

-- Keep staging receipts separate from the immutable main migration manifest.
DO $ledger$
DECLARE item record; removed integer:=0;
BEGIN
 FOR item IN SELECT conname FROM pg_constraint
  WHERE conrelid='orgmaster_core.staging_schema_migrations'::regclass AND contype='c'
   AND pg_get_constraintdef(oid) IN (
    'CHECK ((version = ''dev024-staging-orgmaster-001''::text))',
    'CHECK ((name = ''001_dev024_first_admin_employee.sql''::text))')
 LOOP
  EXECUTE format('ALTER TABLE orgmaster_core.staging_schema_migrations DROP CONSTRAINT %I',item.conname);
  removed:=removed+1;
 END LOOP;
 IF removed<>2 THEN RAISE EXCEPTION 'STAGING_ERP_ADMIN_LEDGER_PREDECESSOR_DRIFT'; END IF;
END $ledger$;
ALTER TABLE orgmaster_core.staging_schema_migrations ADD CONSTRAINT staging_migration_name_pair_v2 CHECK (
 (version='dev024-staging-orgmaster-001' AND name='001_dev024_first_admin_employee.sql') OR
 (version='dev024-staging-erp-admin-002' AND name='002_dev024_erp_administration_catalog.sql'));

-- Extend the existing normal catalog function in place, preserving its OID and
-- every predecessor definition/hash. Its callers retain their native fences.
DO $definition$
DECLARE body text:=pg_get_functiondef('orgmaster_core.effective_app_admin_definition_v1(text,jsonb)'::regprocedure);
 needle constant text:=') accepted(id,source_version,source_hash,source_profile,effective_version,effective_hash,effective_profile)';
BEGIN
 IF strpos(body,'''erp-hcm''')<>0 OR length(body)-length(replace(body,needle,''))<>length(needle)
 THEN RAISE EXCEPTION 'STAGING_ERP_ADMIN_DEFINITION_PREDECESSOR_DRIFT'; END IF;
 EXECUTE replace(body,needle,$row$,
 ('erp-hcm','erp-hcm.expenses.v1','8c64585572da7c57a55d52afd94714a1a43f2549a5c8bf18fa35f6128e64c723','role-erp-administrator','erp-hcm.expenses.v1','8c64585572da7c57a55d52afd94714a1a43f2549a5c8bf18fa35f6128e64c723','role-erp-administrator')
 ) accepted(id,source_version,source_hash,source_profile,effective_version,effective_hash,effective_profile)$row$);
END $definition$;

DO $commands$
DECLARE signature regprocedure; body text;
 apps constant text:='''orgmaster'',''ai-pdm'',''financial-management-system'',''projed'',''grease-trap''';
 expanded_apps constant text:=apps||',''erp-hcm''';
 role_case constant text:='WHEN ''grease-trap'' THEN ''grease-trap-full-application-administration'' END';
 writer_role_case constant text:='CASE target->>''applicationId'' WHEN ''orgmaster'' THEN ''role-orgmaster-admin'' WHEN ''ai-pdm'' THEN ''role-application-system-admin'' WHEN ''financial-management-system'' THEN ''fms-full-catalog-administration'' WHEN ''projed'' THEN ''projed-full-application-administration'' WHEN ''grease-trap'' THEN ''grease-trap-full-application-administration'' END';
 writer_catalog_guard constant text:='IF NOT orgmaster_core.administrative_catalog_current_v1(target->>''applicationId'',binding)';
BEGIN
 FOR signature IN SELECT unnest(ARRAY[
  'orgmaster_core.assert_administration_policy_v1(jsonb)'::regprocedure,
  'orgmaster_core.assert_administration_command_v1(jsonb)'::regprocedure,
  'orgmaster_core.submit_administration_command_private_v1(jsonb,text,text,jsonb)'::regprocedure])
 LOOP
  body:=pg_get_functiondef(signature);
  IF signature='orgmaster_core.submit_administration_command_private_v1(jsonb,text,text,jsonb)'::regprocedure THEN
   -- 045's private writer has a role CASE, not a contiguous application enum.
   -- 050 and 082 extend that CASE; 082's enum replacement is a no-op here.
   IF length(body)-length(replace(body,writer_role_case,''))<>length(writer_role_case)
    OR length(body)-length(replace(body,writer_catalog_guard,''))<>length(writer_catalog_guard)
    OR strpos(body,'WHEN ''erp-hcm'' THEN ''role-erp-administrator''')<>0
   THEN RAISE EXCEPTION 'STAGING_ERP_ADMIN_WRITER_PREDECESSOR_DRIFT'; END IF;
   EXECUTE replace(body,writer_role_case,replace(writer_role_case,' END',' WHEN ''erp-hcm'' THEN ''role-erp-administrator'' END'));
   CONTINUE;
  END IF;
  -- 090 may already mention ERP in its independent publication hook. Only
  -- reject drift in the exact administration enum being extended here.
  IF strpos(body,apps)=0 OR strpos(body,expanded_apps)<>0
  THEN RAISE EXCEPTION 'STAGING_ERP_ADMIN_COMMAND_PREDECESSOR_DRIFT: %',signature; END IF;
  body:=replace(body,apps,expanded_apps);
  IF signature='orgmaster_core.assert_administration_command_v1(jsonb)'::regprocedure THEN
   IF strpos(body,'BETWEEN 1 AND 5')=0 THEN RAISE EXCEPTION 'STAGING_ERP_ADMIN_BATCH_PREDECESSOR_DRIFT'; END IF;
   body:=replace(body,'BETWEEN 1 AND 5','BETWEEN 1 AND 6');
  ELSE
   IF length(body)-length(replace(body,role_case,''))<>length(role_case)
   THEN RAISE EXCEPTION 'STAGING_ERP_ADMIN_ROLE_PREDECESSOR_DRIFT'; END IF;
   body:=replace(body,role_case,'WHEN ''grease-trap'' THEN ''grease-trap-full-application-administration'' WHEN ''erp-hcm'' THEN ''role-erp-administrator'' END');
  END IF;
  EXECUTE body;
 END LOOP;
END $commands$;

DO $projection$
DECLARE body text:=pg_get_viewdef('orgmaster_core.v_effective_administrative_grants_v1'::regclass,true);
 allowed_apps constant text:='ARRAY[''orgmaster''::text, ''ai-pdm''::text, ''financial-management-system''::text, ''projed''::text, ''grease-trap''::text]';
 expanded_allowed_apps constant text:='ARRAY[''orgmaster''::text, ''ai-pdm''::text, ''financial-management-system''::text, ''projed''::text, ''grease-trap''::text, ''erp-hcm''::text]';
 current_catalog_apps constant text:='ARRAY[''orgmaster''::text, ''financial-management-system''::text, ''projed''::text, ''grease-trap''::text]';
 expanded_current_catalog_apps constant text:='ARRAY[''orgmaster''::text, ''financial-management-system''::text, ''projed''::text, ''grease-trap''::text, ''erp-hcm''::text]';
BEGIN
 -- 082 extended both original arrays. Native PG17.10 readback confirms one
 -- complete allowed-app array and one complete current-catalog array.
 IF length(body)-length(replace(body,allowed_apps,''))<>length(allowed_apps)
  OR length(body)-length(replace(body,current_catalog_apps,''))<>length(current_catalog_apps)
  OR strpos(body,'''erp-hcm''')<>0 THEN RAISE EXCEPTION 'STAGING_ERP_ADMIN_VIEW_PREDECESSOR_DRIFT'; END IF;
 body:=replace(body,allowed_apps,expanded_allowed_apps);
 -- ERP uses its current exact definition, never the AI-PDM compatibility branch.
 body:=replace(body,current_catalog_apps,expanded_current_catalog_apps);
 EXECUTE 'CREATE OR REPLACE VIEW orgmaster_core.v_effective_administrative_grants_v1 WITH(security_barrier=true) AS '||body;
END $projection$;

-- ERP's native 090 transaction hook covers its sessions. Preserve the normal
-- administration event, but confine its admission barrier to the changed App.
DO $lifecycle$
DECLARE body text; needle text; replacement text;
BEGIN
 body:=pg_get_functiondef('orgmaster_core.enqueue_administration_invalidation_v1(uuid,uuid,text,text,text,jsonb,jsonb,jsonb)'::regprocedure);
 -- 083 already extended 075's local scope to ProJED and grease-trap. Native
 -- PG17.10 source readback confirms this complete current CASE tail once.
 needle:='WHEN ''orgmaster'' THEN true WHEN ''projed'' THEN true WHEN ''grease-trap'' THEN true ELSE false END';
 replacement:='WHEN ''orgmaster'' THEN true WHEN ''projed'' THEN true WHEN ''grease-trap'' THEN true WHEN ''erp-hcm'' THEN true ELSE false END';
 IF length(body)-length(replace(body,needle,''))<>length(needle)
  OR strpos(body,replacement)<>0 THEN RAISE EXCEPTION 'STAGING_ERP_ADMIN_LIFECYCLE_PREDECESSOR_DRIFT'; END IF;
 EXECUTE replace(body,needle,replacement);
 body:=pg_get_functiondef('orgmaster_core.lifecycle_blocks_application_v1(uuid,text,text)'::regprocedure);
 needle:='ARRAY[''ai-pdm'',''financial-management-system'',''orgmaster'',''projed'',''grease-trap'']::text[]';
 replacement:='ARRAY[''ai-pdm'',''financial-management-system'',''orgmaster'',''projed'',''grease-trap'',''erp-hcm'']::text[]';
 IF length(body)-length(replace(body,needle,''))<>length(needle)
  OR strpos(body,replacement)<>0 THEN RAISE EXCEPTION 'STAGING_ERP_ADMIN_ADMISSION_PREDECESSOR_DRIFT'; END IF;
 EXECUTE replace(body,needle,replacement);
END $lifecycle$;

-- ERP publication changes continue through 090's native deferred lifecycle
-- prepare/publish hooks, including revocation before changed authority is visible.
