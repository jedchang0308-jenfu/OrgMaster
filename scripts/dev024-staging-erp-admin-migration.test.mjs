import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { applyStagingErpAdminMigration, STAGING_ERP_ADMIN_MIGRATION as migration } from './dev024-staging-erp-admin-migration.mjs'
import { STAGING_TEST_EMPLOYEE_MIGRATION } from './dev024-staging-test-employee-migration.mjs'

const sourceRevision = 'a'.repeat(40)
const sql = await readFile(new URL('../' + migration.path, import.meta.url), 'utf8')
const sourceSha256 = createHash('sha256').update(sql).digest('hex')
const receipt = { version: migration.version, name: migration.name, source_sha256: sourceSha256, source_revision: sourceRevision }
function setup({ target = STAGING_TEST_EMPLOYEE_MIGRATION.target, present = null, applyError, badReadback = false } = {}) {
  const calls = []
  let inserted = false
  const database = { async query(text, values) {
    calls.push({ text, values })
    if (text.startsWith('SELECT current_database()')) { const { projectId, ...row } = target; return { rows: [row] } }
    if (text.includes('FROM orgmaster_core.staging_schema_migrations')) return { rows: inserted ? badReadback ? [] : [receipt] : present ? [present] : [] }
    if (text === sql && applyError) throw new Error(applyError)
    if (text.startsWith('INSERT INTO')) inserted = true
    return { rows: [] }
  } }
  return { calls, run: overrides => applyStagingErpAdminMigration({ database, projectId: target.projectId, sourceRevision, ...overrides }) }
}

test('staging ERP migration binds exact target and refuses production before any transaction', async () => {
  for (const change of [{ projectId: 'jenfu-platform-prod' }, { database: 'jenfu_prod' }, { sessionUser: 'other' },
    { marker: 'other' }, { postgresVersionNum: 180000 }]) {
    const { calls, run } = setup({ target: { ...STAGING_TEST_EMPLOYEE_MIGRATION.target, ...change } })
    await assert.rejects(run(), /STAGING_TEST_EMPLOYEE_TARGET_INVALID/)
    assert.equal(calls.some(call => call.text === 'BEGIN'), false)
  }
})

test('staging ERP applies exactly 002 and records source hash with readback in one transaction', async () => {
  const { calls, run } = setup()
  assert.equal((await run()).status, 'APPLIED')
  assert.equal(calls.filter(call => call.text === sql).length, 1)
  assert.deepEqual(calls.find(call => call.text.startsWith('INSERT INTO')).values,
    [migration.version, migration.name, sourceSha256, sourceRevision])
  assert.equal(calls.at(-1).text, 'COMMIT')
})

test('staging ERP matching receipt is read only and mismatch rolls back without applying', async () => {
  const valid = setup({ present: receipt })
  assert.equal((await valid.run()).status, 'PRESENT')
  assert.equal(valid.calls.some(call => call.text === sql), false)
  for (const change of [{ name: 'wrong' }, { source_sha256: '0'.repeat(64) }, { source_revision: 'b'.repeat(40) }]) {
    const invalid = setup({ present: { ...receipt, ...change } })
    await assert.rejects(invalid.run(), /STAGING_ERP_ADMIN_MIGRATION_LEDGER_MISMATCH/)
    assert.equal(invalid.calls.some(call => call.text === sql), false)
    assert.equal(invalid.calls.at(-1).text, 'ROLLBACK')
  }
})

test('staging ERP preserves predecessor failure and refuses an absent receipt readback', async () => {
  for (const options of [{ applyError: 'STAGING_ERP_ADMIN_COMMAND_PREDECESSOR_DRIFT' }, { badReadback: true }]) {
    const { calls, run } = setup(options)
    await assert.rejects(run(), options.applyError ? /COMMAND_PREDECESSOR_DRIFT/ : /MIGRATION_READBACK_FAILED/)
    assert.equal(calls.at(-1).text, 'ROLLBACK')
    assert.equal(calls.some(call => call.text === 'COMMIT'), false)
  }
})

test('staging catalog stays outside production manifest and leaves 090 native reader in place', async () => {
  const profile = JSON.parse(await readFile(new URL('../config/release/dev040-orgmaster-independent-production-v3.json', import.meta.url), 'utf8'))
  assert.equal(profile.migrations.entries.some(entry => entry.path === migration.path), false)
  assert.doesNotMatch(sql, /(?:CREATE|ALTER|DROP)\s+(?:OR REPLACE\s+)?FUNCTION\s+orgmaster_contract\.read_erp_session_authority_v1/iu)
  assert.doesNotMatch(sql, /(?:INSERT INTO|UPDATE|DELETE FROM)\s+orgmaster_core\.(?:persistence_artifacts|managed_daily_identities|workload_principal_bindings)/iu)
  assert.match(sql, /WHEN ''erp-hcm'' THEN true/)
})

test('validator enum guard remains exact without treating unrelated ERP hook text as enum state', () => {
  const block = sql.split('DO $commands$')[1].split('END $commands$;')[0]
  // Regress the cloud PG17.10 failure: presence of ERP anywhere in the writer
  // is not evidence that its administration enum/role CASE has been extended.
  assert.doesNotMatch(block, /strpos\(body,'''erp-hcm'''\)/u)
  assert.match(block, /IF strpos\(body,apps\)=0 OR strpos\(body,expanded_apps\)<>0/u)
  assert.match(block, /expanded_apps constant text:=apps\|\|',''erp-hcm''';/u)
  assert.match(block, /length\(body\)-length\(replace\(body,role_case,''\)\)<>length\(role_case\)/u)
})

test('private writer predecessor is reconstructed from 045/050/082 role patches and has no five-app enum', async () => {
  const source = async name => readFile(new URL('../db/migrations/' + name, import.meta.url), 'utf8')
  const initial = await source('045_dev070_administration_commands_v1.sql')
  const v2 = await source('050_dev070_administrative_definitions_v2.sql')
  const v4 = await source('082_dev070_application_admin_full_compatibility.sql')
  const decode = literal => literal.slice(1, -1).replaceAll("''", "'")
  const stringLiteral = "('(?:''|[^'])*')"
  const constant = (text, name) => decode(text.match(new RegExp(name + ' constant text:=' + stringLiteral + ';', 'u'))[1])
  const assigned = (text, name) => decode(text.match(new RegExp(name + '(?: text)?:=' + stringLiteral + ';', 'u'))[1])
  const writerStart = initial.indexOf('CREATE FUNCTION orgmaster_core.submit_administration_command_private_v1(')
  const writerEnd = initial.indexOf('CREATE FUNCTION orgmaster_core.apply_administration_command_v1(', writerStart)
  let writer = initial.slice(writerStart, writerEnd)
  writer = writer.replaceAll(assigned(v2, 'role_needle'), assigned(v2, 'role_replacement'))
  const oldApps = assigned(v4, 'old_apps'), newApps = assigned(v4, 'new_apps')
  assert.equal(writer.includes(oldApps), false)
  writer = writer.replaceAll(oldApps, newApps)
  const literalReplacements = [...v4.matchAll(new RegExp('body:=replace\\(body,' + stringLiteral + ',\\s*' + stringLiteral + '\\);', 'gu'))]
  for (const match of literalReplacements) writer = writer.replaceAll(decode(match[1]), decode(match[2]))
  const block = sql.split('DO $commands$')[1].split('END $commands$;')[0]
  const roleCase = constant(block, 'writer_role_case')
  const catalogGuard = constant(block, 'writer_catalog_guard')
  assert.equal(writer.split(roleCase).length - 1, 1)
  assert.equal(writer.split(catalogGuard).length - 1, 1)
  assert.equal(writer.includes(newApps), false)
  assert.equal(writer.includes("WHEN 'erp-hcm' THEN 'role-erp-administrator'"), false)
  assert.match(block, /IF signature='orgmaster_core\.submit_administration_command_private_v1\(jsonb,text,text,jsonb\)'::regprocedure THEN/u)
  assert.match(block, /length\(body\)-length\(replace\(body,writer_role_case,''\)\)<>length\(writer_role_case\)/u)
  assert.match(block, /length\(body\)-length\(replace\(body,writer_catalog_guard,''\)\)<>length\(writer_catalog_guard\)/u)
  assert.ok(block.indexOf('CONTINUE;') < block.indexOf('IF strpos(body,apps)=0'))
})

// Sanitized schema-only pg_get_viewdef from native cloud PG17.10 READ ONLY.
// Provider execution: erp-view-source-1210-ec2b-b5v7r. No business data is embedded.
test('projection patch targets both complete native PG17.10 arrays and preserves every other view fence', () => {
  const nativeView = String.raw` WITH publication AS (
         SELECT orgmaster_core.read_administration_publication_v1() AS payload
        ), native AS (
         SELECT v_active_principal_accounts_v1.principal_id,
            min(v_active_principal_accounts_v1.employee_id) AS employee_id
           FROM orgmaster_contract.v_active_principal_accounts_v1
          WHERE v_active_principal_accounts_v1.employee_status = 'active'::text AND (v_active_principal_accounts_v1.account_type = ANY (ARRAY['human_personal'::text, 'human_privileged'::text]))
          GROUP BY v_active_principal_accounts_v1.principal_id
         HAVING count(DISTINCT v_active_principal_accounts_v1.employee_id) = 1 AND count(DISTINCT v_active_principal_accounts_v1.account_type) = 1
        ), grants AS (
         SELECT publication.payload,
            grant_row.value AS grant_payload
           FROM publication
             CROSS JOIN LATERAL jsonb_array_elements(COALESCE(publication.payload #> '{policy,administration,grants}'::text[], '[]'::jsonb)) grant_row(value)
        )
 SELECT grants.payload AS publication,
    grants.grant_payload
   FROM grants
     JOIN native ON native.principal_id = (grants.grant_payload ->> 'principalId'::text) AND native.employee_id = (grants.grant_payload ->> 'employeeId'::text)
     JOIN orgmaster_core.v_current_workspace_employees_v1 employee ON employee.employee_id = native.employee_id AND employee.employee_status = 'active'::text
  WHERE (grants.grant_payload ->> 'status'::text) = 'active'::text AND (grants.grant_payload ->> 'subjectKind'::text) = 'principal'::text AND (grants.grant_payload ->> 'basis'::text) = 'manual'::text AND ((grants.grant_payload ->> 'validFrom'::text)::timestamp with time zone) <= CURRENT_TIMESTAMP AND ((grants.grant_payload ->> 'validTo'::text) IS NULL OR ((grants.grant_payload ->> 'validTo'::text)::timestamp with time zone) > CURRENT_TIMESTAMP) AND ((grants.grant_payload ->> 'roleCode'::text) = 'platform_super_admin'::text AND (grants.grant_payload ->> 'applicationId'::text) IS NULL AND (grants.grant_payload #>> '{scope,kind}'::text[]) = 'platform'::text AND (grants.grant_payload ->> 'validTo'::text) IS NULL AND (grants.grant_payload ->> 'catalogBinding'::text) IS NULL OR (grants.grant_payload ->> 'roleCode'::text) = 'application_system_admin'::text AND (grants.grant_payload #>> '{scope,kind}'::text[]) = 'global'::text AND ((grants.grant_payload ->> 'applicationId'::text) = ANY (ARRAY['orgmaster'::text, 'ai-pdm'::text, 'financial-management-system'::text, 'projed'::text, 'grease-trap'::text])) AND
        CASE
            WHEN (grants.grant_payload ->> 'applicationId'::text) = ANY (ARRAY['orgmaster'::text, 'financial-management-system'::text, 'projed'::text, 'grease-trap'::text]) THEN orgmaster_core.administrative_catalog_current_v1(grants.grant_payload ->> 'applicationId'::text, grants.grant_payload -> 'catalogBinding'::text)
            ELSE orgmaster_core.full_access_definition_v1('ai-pdm'::text, grants.grant_payload -> 'catalogBinding'::text) OR orgmaster_core.administrative_catalog_current_legacy_v1(grants.grant_payload ->> 'applicationId'::text, grants.grant_payload -> 'catalogBinding'::text)
        END) AND NOT (EXISTS ( SELECT
           FROM orgmaster_contract.v_principal_lifecycle_targets_v2 target
             JOIN orgmaster_core.principal_lifecycle_delivery_v2 delivery ON delivery.event_id = target.event_id::uuid
          WHERE target.principal_id = (grants.grant_payload ->> 'principalId'::text) AND delivery.status <> 'completed'::text AND orgmaster_core.lifecycle_blocks_application_v1(delivery.event_id, target.principal_id, grants.grant_payload ->> 'applicationId'::text)));`
  assert.equal(createHash('sha256').update(nativeView).digest('hex'),
    '823692320c939404cecfe6409baf2a9eb39d95918177493dab88d107c6b5aabe')
  const block = sql.split('DO $projection$')[1].split('END $projection$;')[0]
  const decode = literal => literal.slice(1, -1).replaceAll("''", "'")
  const constant = name => decode(block.match(new RegExp(name + " constant text:=('(?:''|[^'])*');", 'u'))[1])
  const allowed = constant('allowed_apps'), current = constant('current_catalog_apps')
  const expandedAllowed = constant('expanded_allowed_apps'), expandedCurrent = constant('expanded_current_catalog_apps')
  assert.equal(nativeView.split(allowed).length - 1, 1)
  assert.equal(nativeView.split(current).length - 1, 1)
  assert.equal(nativeView.split("'grease-trap'::text]").length - 1, 2)
  assert.match(block, /length\(body\)-length\(replace\(body,allowed_apps,''\)\)<>length\(allowed_apps\)/u)
  assert.match(block, /length\(body\)-length\(replace\(body,current_catalog_apps,''\)\)<>length\(current_catalog_apps\)/u)
  assert.match(block, /body:=replace\(body,allowed_apps,expanded_allowed_apps\)/u)
  assert.match(block, /body:=replace\(body,current_catalog_apps,expanded_current_catalog_apps\)/u)
  const patched = nativeView.replaceAll(allowed, expandedAllowed).replaceAll(current, expandedCurrent)
  assert.equal(patched.match(/'erp-hcm'::text/gu)?.length, 2)
  assert.ok(patched.includes("ARRAY['human_personal'::text, 'human_privileged'::text]"))
  assert.ok(patched.includes('orgmaster_core.lifecycle_blocks_application_v1'))
  assert.ok(patched.includes('orgmaster_core.administrative_catalog_current_legacy_v1'))
  assert.equal(patched.replaceAll(expandedAllowed, allowed).replaceAll(expandedCurrent, current), nativeView)
  assert.equal(expandedAllowed, allowed.slice(0, -1) + ", 'erp-hcm'::text]")
  assert.equal(expandedCurrent, current.slice(0, -1) + ", 'erp-hcm'::text]")
})

// Native schema-only READ ONLY function sources, execution
// erp-lifecycle-source-1210-ec2b-wvcmb; businessWrites=0.
test('both lifecycle patches match native PG17.10 sources and preserve all prior App and failure semantics', () => {
  const nativeEnqueue = String.raw`CREATE OR REPLACE FUNCTION orgmaster_core.enqueue_administration_invalidation_v1(p_event_id uuid, p_command_id uuid, p_source_revision text, p_actor_id text, p_actor_kind text, p_grants jsonb, p_grant_ids jsonb, p_intrinsic_facts jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE targets jsonb; payload text; local_principal text;
BEGIN
  WITH changes AS (
    SELECT grant_row->>'principalId' AS principal_id,grant_row->>'employeeId' AS employee_id,
      grant_row->>'roleCode' AS role_code,grant_row->>'applicationId' AS application_id
    FROM jsonb_array_elements(p_grants) grant_row
    WHERE p_grant_ids ? (grant_row->>'id')
  ), scopes AS (
    SELECT principal_id,employee_id,
      CASE WHEN bool_and((role_code='application_system_admin' AND CASE application_id
        WHEN 'ai-pdm' THEN orgmaster_core.pdm_session_publication_enabled_v1()
        WHEN 'financial-management-system' THEN orgmaster_core.fms_session_publication_enabled_v1()
        WHEN 'orgmaster' THEN true WHEN 'projed' THEN true WHEN 'grease-trap' THEN true ELSE false END) IS TRUE)
        THEN jsonb_build_object('affectedApplicationIds',jsonb_agg(DISTINCT application_id ORDER BY application_id))
        ELSE '{}'::jsonb END AS scope
    FROM changes GROUP BY principal_id,employee_id
  )
  SELECT jsonb_agg(jsonb_build_object('principalId',s.principal_id,'employeeId',s.employee_id,
      'accountType',fact->>'accountType','pairs',fact->'pairs') || s.scope ORDER BY s.principal_id)
    INTO targets FROM scopes s LEFT JOIN jsonb_array_elements(p_intrinsic_facts) fact
      ON fact->>'principalId'=s.principal_id AND fact->>'employeeId'=s.employee_id;
  IF targets IS NULL OR EXISTS (SELECT 1 FROM jsonb_array_elements(targets) target
    WHERE (target->>'accountType' IN ('human_personal','human_privileged')) IS NOT TRUE
      OR jsonb_typeof(target->'pairs') IS DISTINCT FROM 'array' OR jsonb_array_length(target->'pairs')=0)
    THEN RAISE EXCEPTION 'ADMIN_TARGET_INVALID'; END IF;
  payload:=jsonb_build_object('contractVersion','orgmaster.principal-lifecycle.v2','eventId',p_event_id::text,
    'operationId',p_command_id::text||':administration','sourceRevision',p_source_revision,'reasonCode','administration_changed',
    'originatingPrincipalId',p_actor_id,'initiatingPrincipalId',CASE WHEN p_actor_kind='principal' THEN p_actor_id END,
    'principals',targets)::text;
  INSERT INTO orgmaster_core.principal_lifecycle_events_v2(event_id,operation_id,source_revision,
    originating_principal_id,initiating_principal_id,reason_code,snapshot_text,snapshot_hash)
  VALUES(p_event_id,p_command_id::text||':administration',p_source_revision,p_actor_id,
    CASE WHEN p_actor_kind='principal' THEN p_actor_id END,'administration_changed',payload,encode(public.digest(payload,'sha256'),'hex'));
  INSERT INTO orgmaster_core.principal_lifecycle_delivery_v2(event_id) VALUES(p_event_id);
  FOR local_principal IN SELECT DISTINCT target->>'principalId' FROM jsonb_array_elements(targets) target
    WHERE (target->'affectedApplicationIds') ? 'orgmaster' ORDER BY 1
  LOOP
    INSERT INTO orgmaster_core.administration_session_fences_v1(principal_id,last_event_id)
    VALUES(local_principal,p_event_id)
    ON CONFLICT(principal_id) DO UPDATE SET last_event_id=EXCLUDED.last_event_id;
    UPDATE orgmaster_core.app_sessions SET revoked_at=clock_timestamp(),
      revoke_reason='administration_changed',updated_at=clock_timestamp()
      WHERE app_id='orgmaster' AND principal_id=local_principal AND revoked_at IS NULL AND expires_at>clock_timestamp();
  END LOOP;
END;
$function$
`
  const nativeBlocks = String.raw`CREATE OR REPLACE FUNCTION orgmaster_core.lifecycle_blocks_application_v1(p_event uuid, p_principal text, p_application text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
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
$function$
`
  assert.equal(createHash('sha256').update(nativeEnqueue).digest('hex'),
    '159eb18cfc68977f1d8a66e801a1058eac2753bd0a1b9d3cd9add13774bf7e3a')
  assert.equal(createHash('sha256').update(nativeBlocks).digest('hex'),
    'e58f1fc1c5f52e7b318e4039dafe4c697d4b5f58691b8b365105d7744a7961cb')
  const block = sql.split('DO $lifecycle$')[1].split('END $lifecycle$;')[0]
  const decode = literal => literal.slice(1, -1).replaceAll("''", "'")
  const assignments = [...block.matchAll(/(needle|replacement):=('(?:''|[^'])*');/gu)]
    .map(match => ({ name: match[1], value: decode(match[2]) }))
  assert.deepEqual(assignments.map(row => row.name), ['needle', 'replacement', 'needle', 'replacement'])
  assert.equal(nativeEnqueue.includes("WHEN 'orgmaster' THEN true ELSE false END"), false)
  for (const [body, offset] of [[nativeEnqueue, 0], [nativeBlocks, 2]]) {
    const needle = assignments[offset].value, replacement = assignments[offset + 1].value
    assert.equal(body.split(needle).length - 1, 1)
    assert.equal(body.includes(replacement), false)
    const patched = body.replaceAll(needle, replacement)
    assert.equal(patched.split(replacement).length - 1, 1)
    assert.equal(patched.replaceAll(replacement, needle), body)
    assert.equal(patched.match(/'erp-hcm'/gu)?.length, 1)
  }
  const patchedEnqueue = nativeEnqueue.replace(assignments[0].value, assignments[1].value)
  assert.ok(patchedEnqueue.includes("WHEN 'ai-pdm' THEN orgmaster_core.pdm_session_publication_enabled_v1()"))
  assert.ok(patchedEnqueue.includes("WHEN 'financial-management-system' THEN orgmaster_core.fms_session_publication_enabled_v1()"))
  assert.ok(patchedEnqueue.includes("WHEN 'orgmaster' THEN true WHEN 'projed' THEN true WHEN 'grease-trap' THEN true WHEN 'erp-hcm' THEN true ELSE false END"))
  assert.ok(patchedEnqueue.includes("WHERE (target->'affectedApplicationIds') ? 'orgmaster' ORDER BY 1"))
  const patchedBlocks = nativeBlocks.replace(assignments[2].value, assignments[3].value)
  assert.ok(patchedBlocks.includes("IF apps IS NULL OR array_position(apps,NULL) IS NOT NULL"))
  assert.ok(patchedBlocks.includes("OR cardinality(apps)<>jsonb_array_length(target->'affectedApplicationIds') THEN RETURN true"))
  assert.ok(patchedBlocks.includes('RETURN p_application IS NOT NULL AND p_application=ANY(apps)'))
  assert.equal((block.match(/length\(body\)-length\(replace\(body,needle,''\)\)<>length\(needle\)/gu) ?? []).length, 2)
  assert.equal((block.match(/OR strpos\(body,replacement\)<>0/gu) ?? []).length, 2)
})
