import assert from 'node:assert/strict'
import {test} from 'vitest'
import {stagingDirectory,stagingPortalAdmin} from './dev075-staging-governance.mjs'

// Required source QC runs without sibling checkouts or a managed database.
test('STG directory keeps the admin check and exposes only the two runtime readers',()=>{
  const directory=stagingDirectory()
  assert.match(directory.sql,/staging_schema_migrations\) <> 22/)
  assert.match(directory.sql,/assert_administration_session_v1\(p_actor,actor_id,false\)/)
  assert.match(directory.sql,/USER_DIRECTORY_ADMIN_REQUIRED/)
  assert.doesNotMatch(directory.sql,/CREATE OR REPLACE|GRANT SELECT|GRANT .* TO PUBLIC/)
  assert.equal(directory.sql.match(/^CREATE FUNCTION /gm).length,10)
  assert.deepEqual(directory.sql.match(/^GRANT .+$/gm),[
    'GRANT EXECUTE ON FUNCTION orgmaster_core.read_user_directory_v2(jsonb,text) TO jenfu_orgmaster_runtime;',
    'GRANT EXECUTE ON FUNCTION orgmaster_contract.read_principal_employee_relationships_v1(text[]) TO jenfu_orgmaster_runtime;'
  ])
  const readers=[...directory.sql.matchAll(/^CREATE FUNCTION (orgmaster_core\.\w+)\(/gm)].map(m=>m[1])
  const privateReaders=[...directory.sql.matchAll(/^REVOKE ALL ON FUNCTION (orgmaster_core\.\w+)\([^)]*\) FROM PUBLIC,jenfu_orgmaster_runtime;$/gm)].map(m=>m[1])
  assert.deepEqual(privateReaders,readers)
})

test('Portal inherits the owner 138 projection without adding roles or grants',()=>{
  const {sql}=stagingPortalAdmin()
  assert.match(sql,/staging_schema_migrations\) <> 23/)
  assert.match(sql,/g.grant_payload->>'applicationId'<>'erp-hcm'/)
  assert.match(sql,/a.employee_status='active'/)
  assert.doesNotMatch(sql,/\b(?:GRANT|INSERT|UPDATE|DELETE)\b/i)
})

test('STG 025 restores only the scoped target reader from 106',async()=>{
  const {stagingAdminReader}=await import('./dev075-staging-governance.mjs')
  const {sql}=stagingAdminReader()
  assert.match(sql,/staging_schema_migrations\) <> 24/)
  assert.match(sql,/staging_migration_name_pair_v24;/)
  assert.equal(sql.match(/version='/g).length,26)
  assert.equal(sql.slice(sql.indexOf('GRANT')).trim().replace(/\s+/g,' '),
    'GRANT EXECUTE ON FUNCTION orgmaster_contract.read_ai_pdm_active_principal_accounts_v1(text) TO jenfu_orgmaster_runtime;')
})

test('ERP staging preserves pilot v1 and isolates v2/v3 with sealed appointment proof',async()=>{
  const {stagingErpReaders}=await import('./dev075-staging-governance.mjs')
  const {sql,name,version}=stagingErpReaders()
  assert.ok(sql.includes("version='"+version+"' AND name='"+name+"'"))
  assert.match(sql,/<> 25/)
  assert.match(sql,/ENABLE ALWAYS TRIGGER erp_ratification_immutable_v1/)
  assert.match(sql,/ADMIN_ERP_READER_DRIFT/)
  assert.match(sql,/ERP reader privilege boundary invalid/)
  assert.ok(sql.indexOf('isolated ERP authority role required')<sql.indexOf('GRANT USAGE'))
  assert.deepEqual(sql.match(/^GRANT EXECUTE .*$/gm)?.map(line=>line.split('(')[0]),[
    'GRANT EXECUTE ON FUNCTION orgmaster_contract.read_platform_super_admin_v1',
    'GRANT EXECUTE ON FUNCTION orgmaster_contract.read_erp_session_authority_v2',
    'GRANT EXECUTE ON FUNCTION orgmaster_contract.read_erp_claim_supervisor_v3'])
  assert.doesNotMatch(sql,/^COMMIT;|^BEGIN;|REQUIRES_OWNER_BUNDLE|REVOKE USAGE|CREATE ROLE|CREATE OR REPLACE VIEW|REVOKE .*read_erp_session_authority_v1/im)
})

test('ERP schema usage cannot expose unrelated contracts through inherited privileges',async()=>{
  const {stagingErpReaders}=await import('./dev075-staging-governance.mjs')
  const {sql}=stagingErpReaders()
  const before=sql.slice(0,sql.indexOf('GRANT USAGE ON SCHEMA orgmaster_contract'))
  for(const check of ['has_function_privilege','has_table_privilege','has_any_column_privilege','has_sequence_privilege','STAGING_ERP_READERS_UNEXPECTED_ACCESS'])
    assert.ok(before.includes(check),check)
})
