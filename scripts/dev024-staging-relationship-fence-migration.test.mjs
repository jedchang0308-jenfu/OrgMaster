import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { applyStagingRelationshipFenceMigration, STAGING_RELATIONSHIP_FENCE_MIGRATION as migration } from './dev024-staging-relationship-fence-migration.mjs'
import { STAGING_TEST_EMPLOYEE_MIGRATION } from './dev024-staging-test-employee-migration.mjs'

const sql = await readFile(new URL('../' + migration.path, import.meta.url), 'utf8')
const original = await readFile(new URL('../db/migrations/088_dev057_central_employee_relationship.sql', import.meta.url), 'utf8')
const sourceRevision = 'a'.repeat(40), sourceSha256 = createHash('sha256').update(sql).digest('hex')
const receipt = { name: migration.name, source_sha256: sourceSha256, source_revision: sourceRevision }
const decode = literal => literal.slice(1, -1).replaceAll("''", "'")
const needle = decode(sql.match(/needle constant text:=('(?:''|[^'])*');/u)[1])
const replacement = decode(sql.match(/replacement constant text:=('(?:''|[^'])*');/u)[1])

function setup({ target = STAGING_TEST_EMPLOYEE_MIGRATION.target, present, applyError, badReadback = false } = {}) {
  const calls = []; let inserted = false
  const database = { async query(text, values) {
    calls.push({ text, values })
    if (text.startsWith('SELECT current_database()')) { const { projectId, ...row } = target; return { rows: [row] } }
    if (text === sql && applyError) throw new Error(applyError)
    if (text !== sql && text.includes('FROM orgmaster_core.staging_schema_migrations')) return { rows: inserted ? badReadback ? [] : [receipt] : present ? [present] : [] }
    if (text.startsWith('INSERT INTO')) inserted = true
    return { rows: [] }
  } }
  return { calls, run: overrides => applyStagingRelationshipFenceMigration({ database, projectId: target.projectId, sourceRevision, ...overrides }) }
}

test('004 changes only the exact snapshot-key declaration from immutable 088', () => {
  const body = original.split('CREATE FUNCTION orgmaster_core.fence_projed_employee_relationships_v1()')[1].split('REVOKE ALL ON FUNCTION')[0]
  assert.equal(body.split(needle).length - 1, 1)
  assert.equal(body.includes(replacement), false)
  const repaired = body.replace(needle, replacement)
  assert.equal(repaired.replace(replacement, needle), body)
  assert.ok(repaired.includes("IF before_state IS NULL THEN RAISE EXCEPTION 'PROJED_EMPLOYEE_RELATIONSHIP_FENCE_MISSING'"))
  assert.ok(repaired.includes('PERFORM projed_contract.invalidate_google_sessions_v1(target.subject);'))
  assert.doesNotMatch(sql, /DISABLE\s+TRIGGER|session_replication_role|GRANT\s|CREATE\s+(?:OR REPLACE\s+)?TRIGGER/iu)
  assert.match(sql, /length\(body\)-length\(replace\(body,needle,''\)\)<>length\(needle\)/u)
})

// Evaluate only the exact concatenation expression declared by the migration,
// not a separately maintained key implementation. This is a source-level model;
// the native new-identity prepare and ERP cases still run on cloud PG17.10.
function keyFactory(declaration) {
  const tokens = declaration.replace(/^DECLARE snapshot_key text:=/u, '').replace(/;$/u, '').split('||')
  return ({ relation, operation, depth }) => tokens.map(token => {
    if (token.startsWith("'")) return decode(token)
    if (token === 'TG_RELID::text') return String(relation)
    if (token === 'TG_OP') return operation
    if (token === 'pg_trigger_depth()::text') return String(depth)
    throw new Error('Unexpected key expression token: ' + token)
  }).join('')
}
function fence(key) {
  const snapshots = new Map()
  return {
    before(event) { snapshots.set(key(event), 'native-before-snapshot') },
    after(event) { const name = key(event); if (!snapshots.has(name)) throw new Error('PROJED_EMPLOYEE_RELATIONSHIP_FENCE_MISSING'); snapshots.delete(name) },
    size: () => snapshots.size,
  }
}

test('004 separates both UPSERT statement events that collide under the original 088 key', () => {
  const insert = { relation: 100, operation: 'INSERT', depth: 1 }, update = { ...insert, operation: 'UPDATE' }
  const old = fence(keyFactory(needle))
  old.before(insert); old.before(update); old.after(update)
  assert.throws(() => old.after(insert), /PROJED_EMPLOYEE_RELATIONSHIP_FENCE_MISSING/)
  const current = fence(keyFactory(replacement))
  current.before(insert); current.before(update); current.after(update); current.after(insert)
  assert.equal(current.size(), 0)
  assert.throws(() => current.after(insert), /PROJED_EMPLOYEE_RELATIONSHIP_FENCE_MISSING/)
})

test('004 isolates other relations and recursively nested same-operation statements without a stack', () => {
  const outer = { relation: 100, operation: 'UPDATE', depth: 1 }
  const nested = { ...outer, depth: 2 }, other = { ...outer, relation: 200 }
  const current = fence(keyFactory(replacement))
  current.before(outer); current.before(nested); current.before(other)
  assert.equal(current.size(), 3)
  current.after(other); current.after(nested); current.after(outer)
  assert.equal(current.size(), 0)
})

test('004 refuses production and mismatched PostgreSQL before opening a transaction', async () => {
  for (const change of [{ projectId: 'jenfu-platform-prod' }, { database: 'jenfu_prod' }, { postgresVersionNum: 180000 }, { sessionUser: 'other' }]) {
    const f = setup({ target: { ...STAGING_TEST_EMPLOYEE_MIGRATION.target, ...change } })
    await assert.rejects(f.run(), /STAGING_TEST_EMPLOYEE_TARGET_INVALID/)
    assert.equal(f.calls.some(call => call.text === 'BEGIN'), false)
  }
})

test('004 applies once with immutable ledger readback and replays only matching source', async () => {
  const applied = setup(); assert.equal((await applied.run()).status, 'APPLIED')
  assert.equal(applied.calls.filter(call => call.text === sql).length, 1)
  assert.deepEqual(applied.calls.find(call => call.text.startsWith('INSERT INTO')).values, [migration.version, migration.name, sourceSha256, sourceRevision])
  assert.equal(applied.calls.at(-1).text, 'COMMIT')
  const replay = setup({ present: receipt }); assert.equal((await replay.run()).status, 'PRESENT')
  assert.equal(replay.calls.some(call => call.text === sql), false)
  const mismatch = setup({ present: { ...receipt, source_sha256: '0'.repeat(64) } })
  await assert.rejects(mismatch.run(), /STAGING_RELATIONSHIP_FENCE_LEDGER_MISMATCH/)
  assert.equal(mismatch.calls.at(-1).text, 'ROLLBACK')
})

test('004 preserves a native predecessor error and rolls back failed receipt readback', async () => {
  for (const options of [{ applyError: 'STAGING_RELATIONSHIP_FENCE_PREDECESSOR_DRIFT' }, { badReadback: true }]) {
    const f = setup(options)
    await assert.rejects(f.run(), options.applyError ? /PREDECESSOR_DRIFT/ : /READBACK_FAILED/)
    assert.equal(f.calls.at(-1).text, 'ROLLBACK')
    assert.equal(f.calls.some(call => call.text === 'COMMIT'), false)
  }
})

test('004 keeps the separate staging ledger and never joins the production manifest', async () => {
  const profile = JSON.parse(await readFile(new URL('../config/release/dev040-orgmaster-independent-production-v3.json', import.meta.url), 'utf8'))
  assert.equal(profile.migrations.entries.some(entry => entry.path === migration.path), false)
  assert.match(sql, /staging_migration_name_pair_v4/u)
  assert.match(sql, /dev024-staging-lifecycle-003/u)
  assert.doesNotMatch(sql, /orgmaster_core\.schema_migrations/u)
})
