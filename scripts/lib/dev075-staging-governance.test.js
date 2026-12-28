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
