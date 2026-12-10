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
