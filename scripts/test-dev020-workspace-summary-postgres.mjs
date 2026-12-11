import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createDisposablePostgresManager } from './lib/dev014-disposable-postgres.mjs'

const manager = createDisposablePostgresManager()
const fixture = await manager.startDisposablePostgres({ purpose: 'DEV-020 revision-only workspace snapshot' })
const db = fixture.client
const hash = payload => createHash('sha256').update(JSON.stringify(payload)).digest('hex')
const report = { targetClass: fixture.targetClass, serverVersion: fixture.serverVersion, rounds: [] }
try {
  await db.query(`CREATE ROLE jenfu_orgmaster_migrator NOLOGIN;
    CREATE ROLE jenfu_orgmaster_runtime NOLOGIN;
    CREATE ROLE unrelated_workspace_reader NOLOGIN;
    CREATE SCHEMA orgmaster_core AUTHORIZATION jenfu_orgmaster_migrator;
    SET ROLE jenfu_orgmaster_migrator;
    CREATE TABLE orgmaster_core.persistence_batches(id uuid PRIMARY KEY, status text);
    CREATE TABLE orgmaster_core.persistence_authority(singleton boolean PRIMARY KEY, active_batch_id uuid);
    CREATE TABLE orgmaster_core.persistence_artifacts(batch_id uuid, artifact_key text, artifact_kind text,
      canonical_sha256 char(64), payload jsonb, PRIMARY KEY(batch_id, artifact_key));
    GRANT USAGE ON SCHEMA orgmaster_core TO jenfu_orgmaster_runtime, unrelated_workspace_reader;
    RESET ROLE;`)
  const migration = await readFile(new URL('../db/migrations/098_dev020_workspace_summary.sql', import.meta.url), 'utf8')
  await db.query(migration)
  const batch = '00000000-0000-4000-8000-000000000020'
  await db.query('INSERT INTO orgmaster_core.persistence_batches VALUES ($1,$2);', [batch, 'active'])
  await db.query('INSERT INTO orgmaster_core.persistence_authority VALUES (true,$1)', [batch])
  const entries = Array.from({ length: 101 }, (_, index) => ({ id: index ? `draft-${index}` : 'current-1' }))
  const manifest = { app: 'OrgMaster', workspaceVersion: 1, currentVersionId: 'current-1', entries }
  const insert = async (key, kind, payload) => db.query(`INSERT INTO orgmaster_core.persistence_artifacts VALUES ($1,$2,$3,$4,$5)
    ON CONFLICT(batch_id,artifact_key) DO UPDATE SET payload=excluded.payload,canonical_sha256=excluded.canonical_sha256`,
  [batch, key, kind, hash(payload), payload])
  await insert('orgmaster-workspace.v1.json', 'workspace-manifest', manifest)
  for (const [index, entry] of entries.entries()) {
    await insert(`orgmaster-versions/${entry.id}.json`, 'workspace-version', {
      app: 'OrgMaster', version: 8, kind: index ? 'draft' : 'document', savedAt: '2026-12-11T00:00:00Z',
      state: { fixtureOnly: `body-${index}-` + 'x'.repeat(100000) },
    })
  }
  // An unlisted artifact is neither disclosed nor included in summary scans.
  await insert('orgmaster-versions/not-in-manifest.json', 'workspace-version', { private: true })
  const query = 'SELECT * FROM orgmaster_core.read_workspace_summary_v1($1::text[])'
  const run = async (known, expectedBodies) => {
    await db.query('SET ROLE jenfu_orgmaster_runtime')
    const started = performance.now()
    const rows = (await db.query(query, [known])).rows
    await db.query('RESET ROLE')
    const bodies = rows.filter(row => row.artifact_kind === 'workspace-version' && row.payload !== null).length
    assert.equal(rows.length, 102)
    assert.equal(bodies, expectedBodies)
    report.rounds.push({ sqlStatements: 1, versionBodies: bodies, elapsedMs: Math.round((performance.now() - started) * 100) / 100 })
    return rows.filter(row => row.artifact_kind === 'workspace-version').map(row => row.revision)
  }
  let known = await run([], 101)
  known = await run(known, 0)
  const manifestBefore = hash(manifest)
  await insert('orgmaster-versions/draft-1.json', 'workspace-version', { app: 'OrgMaster', version: 8, kind: 'draft', savedAt: '2026-12-11T01:00:00Z', state: { fixtureOnly: 'changed' } })
  known = await run(known, 1)
  assert.equal((await db.query("SELECT trim(canonical_sha256) revision FROM orgmaster_core.persistence_artifacts WHERE artifact_key='orgmaster-workspace.v1.json'")).rows[0].revision, manifestBefore)
  known = await run(known, 0)
  const plan = (await db.query('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' + query, [known])).rows[0]['QUERY PLAN'][0]
  report.plan = { actualRows: plan.Plan['Actual Rows'], executionMs: plan['Execution Time'], sharedHitBlocks: plan.Plan['Shared Hit Blocks'] }
  await db.query('SET ROLE unrelated_workspace_reader')
  await assert.rejects(db.query(query, [[]]), { code: '42501' })
  await db.query('RESET ROLE')
  report.unrelatedReaderDenied = true
  await db.query('SET ROLE jenfu_orgmaster_runtime')
  await assert.rejects(db.query('SELECT payload FROM orgmaster_core.persistence_artifacts'), { code: '42501' })
  await db.query('RESET ROLE')
  report.runtimeDirectTableReadDenied = true
} finally {
  report.cleanup = await fixture.cleanup()
  console.log(JSON.stringify(report, null, 2))
}
