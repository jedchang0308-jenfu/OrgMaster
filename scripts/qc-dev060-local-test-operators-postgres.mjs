import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import pg from 'pg'
import { unwrapMigrationTransaction } from './lib/dev040-orgmaster-independent-release.mjs'

const filename = process.argv[process.argv.indexOf('--config') + 1]
if (!process.argv.includes('--config') || !path.isAbsolute(filename ?? '')) throw Error('DISPOSABLE_CONFIG_REQUIRED')
const config = JSON.parse(await readFile(filename, 'utf8')), target = new URL(config.migratorUrl)
const projedPeople = process.argv.includes('--projed-people')
const fullSuitePerson = process.argv.includes('--full-suite-person'), extraPeople = projedPeople || fullSuitePerson
assert.equal(projedPeople && fullSuitePerson, false)
const functionName = projedPeople ? 'initialize_local_test_projed_people_v1' : fullSuitePerson ? 'initialize_local_test_full_suite_person_v1' : 'initialize_local_test_operators_v1'
const call = 'SELECT orgmaster_core.' + functionName + '($1) result'
const expectedPrincipals = projedPeople ? ['dev021-projed-admin', 'dev021-projed-outsider', 'dev021-projed-viewer'] : fullSuitePerson ? ['local-dev021-full-suite'] : ['local-dev021-finance-operator', 'local-dev021-super-only']
assert.equal(config.mode, 'integrated'); assert.equal(target.hostname, '127.0.0.1')
assert.match(target.pathname, /^\/jenfu_local_dev021_admin082c$/)
const db = new pg.Client({ connectionString: config.migratorUrl }), cases = []
await db.connect()
try {
  assert.equal(path.resolve((await db.query('SHOW data_directory')).rows[0].data_directory).toLowerCase(), path.resolve(config.disposableDataDirectory).toLowerCase())
  await db.query('BEGIN')
  const sql = unwrapMigrationTransaction(await readFile(new URL('../db/migrations/local/' + (extraPeople ? '057_dev021_projed_test_people.sql' : '056_dev021_additive_test_operators.sql'), import.meta.url)))
  await db.query(sql.replace('CREATE FUNCTION orgmaster_core.' + functionName, 'CREATE OR REPLACE FUNCTION orgmaster_core.' + functionName))
  await db.query('SET SESSION AUTHORIZATION jenfu_orgmaster_migrator')
  const read = async () => (await db.query(`SELECT artifact_key,payload FROM orgmaster_core.persistence_authority p
    JOIN orgmaster_core.persistence_artifacts a ON a.batch_id=p.active_batch_id WHERE p.singleton`)).rows
  const before = await read(), id = randomUUID()
  const receipt = (await db.query(call, [id])).rows[0].result
  assert.deepEqual((await db.query(call, [id])).rows[0].result, receipt)
  cases.push('same command replays exact immutable receipt')
  const after = await read(), doc = after.find(a => a.artifact_key === 'orgmaster-governance.v3.json').payload
  const old = before.find(a => a.artifact_key === 'orgmaster-governance.v3.json').payload
  const pub = doc.publishedVersions.find(p => p.id === doc.activePolicyVersionId), oldPub = old.publishedVersions.find(p => p.id === old.activePolicyVersionId)
  for (const key of Object.keys(oldPub.policy)) {
    if ((extraPeople ? ['identityLinks', 'principalAdmissions'] : ['identityLinks', 'principalAdmissions', 'roleAssignments', 'managementGrants']).includes(key)) assert.deepEqual(pub.policy[key].slice(0, oldPub.policy[key].length), oldPub.policy[key])
    else assert.deepEqual(pub.policy[key], oldPub.policy[key])
  }
  assert.deepEqual(doc.publishedVersions.slice(0, old.publishedVersions.length), old.publishedVersions)
  for (const key of Object.keys(old.draft)) {
    if ((extraPeople ? ['identityLinks', 'principalAdmissions'] : ['identityLinks', 'principalAdmissions', 'roleAssignments', 'managementGrants']).includes(key)) assert.deepEqual(doc.draft[key].slice(0, old.draft[key].length), old.draft[key])
    else if (!['basePolicyVersionId', 'updatedAt'].includes(key)) assert.deepEqual(doc.draft[key], old.draft[key])
  }
  cases.push('all prior policy, draft entries, historical publications and administration grants preserved')
  const oldWorkspace = before.find(a => a.artifact_key.startsWith('orgmaster-versions/')).payload
  const nextWorkspace = after.find(a => a.artifact_key.startsWith('orgmaster-versions/')).payload
  assert.deepEqual(nextWorkspace.state.employees.slice(0, oldWorkspace.state.employees.length), oldWorkspace.state.employees)
  for (const key of Object.keys(oldWorkspace.state)) if (key !== 'employees') assert.deepEqual(nextWorkspace.state[key], oldWorkspace.state[key])
  cases.push('all prior employees and unrelated organization data preserved')
  const targets = (await db.query("SELECT snapshot_text::jsonb->'principals' targets FROM orgmaster_core.principal_lifecycle_events_v2 WHERE operation_id=$1", [id])).rows[0].targets
  assert.deepEqual(targets.map(p => p.principalId).sort(), expectedPrincipals)
  cases.push('native frozen identity lifecycle targets only the exact new people')
  assert.equal((await db.query('SELECT * FROM orgmaster_contract.v_active_principal_accounts_v1 WHERE principal_id=ANY($1::text[])', [expectedPrincipals])).rows.length, 0)
  cases.push('new identities remain unavailable before normal lifecycle ACK')
  if (extraPeople) {
    assert.deepEqual(pub.policy.roleAssignments, oldPub.policy.roleAssignments)
    assert.deepEqual(pub.policy.managementGrants, oldPub.policy.managementGrants)
    assert.deepEqual(pub.policy.administration, oldPub.policy.administration)
    cases.push('identity admission adds no business/management/administrator grants')
  } else {
  const grants = pub.policy.managementGrants.filter(g => g.principalId === 'local-dev021-finance-operator')
  assert.deepEqual(grants.map(g => g.capability).sort(), ['financial-management-system.role_assignment.manage', 'financial-management-system.role_assignment.publish'])
  assert.equal(pub.policy.roleAssignments.filter(g => g.employeeId === 'employee-local-dev021-super-only').length, 0)
  assert.equal(pub.policy.administration.grants.filter(g => g.principalId === 'local-dev021-finance-operator').length, 0)
  cases.push('operator has explicit owner appointment and exactly two management grants; super-only has zero business appointments')
  }
  await db.query('SAVEPOINT denial')
  await assert.rejects(db.query(call, [randomUUID()]), extraPeople ? /LOCAL_TEST_PROJED_PERSON_ALREADY_EXISTS/ : /LOCAL_TEST_OPERATOR_ALREADY_EXISTS/)
  await db.query('ROLLBACK TO SAVEPOINT denial')
  cases.push('different command cannot replace existing fixture people')
  if (extraPeople) {
    await assert.rejects(db.query('SELECT orgmaster_core.initialize_local_test_people_private_v1($1,$2)', [id, projedPeople ? 'full-suite' : 'projed']), /LOCAL_TEST_PEOPLE_COMMAND_CONFLICT/)
    await db.query('ROLLBACK TO SAVEPOINT denial')
    cases.push('same command cannot be replayed for another fixed fixture group')
  }
  await db.query('SET SESSION AUTHORIZATION local_orgmaster_runtime_d060_20261029')
  await assert.rejects(db.query(call, [randomUUID()]), error => error.code === '42501')
  await db.query('ROLLBACK TO SAVEPOINT denial')
  cases.push('actual runtime cannot execute owner initializer')
  await db.query('ROLLBACK')
  const result = { database: target.pathname.slice(1), rollback: true, cases }
  await writeFile(new URL('../output/dev060-local-host/' + (projedPeople ? 'additive-projed-people-postgres-result.json' : fullSuitePerson ? 'additive-full-suite-person-postgres-result.json' : 'additive-operators-postgres-result.json'), import.meta.url), JSON.stringify(result, null, 2) + '\n')
  console.log(JSON.stringify(result))
} finally { await db.query('ROLLBACK').catch(() => {}); await db.end() }
