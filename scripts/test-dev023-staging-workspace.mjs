import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createDisposablePostgresManager } from './lib/dev014-disposable-postgres.mjs'

const manager = createDisposablePostgresManager({ maxConnections: 8 })
const handle = await manager.startDisposablePostgres({ purpose: 'DEV023 STG 012 isolated workspace reader' })
try {
  assert.equal(handle.targetClass,'task-owned-local')
  assert.equal(handle.host,'127.0.0.1')
  const db=handle.client
  const source=async name=>(await readFile(new URL('../db/migrations/'+name,import.meta.url),'utf8')).replaceAll('\r\n','\n')
  const compare=await source('098_dev020_workspace_summary.sql')
  const candidate=await source('staging/012_dev023_staging_workspace.sql')
  const start='-- Revision metadata'
  assert.ok(candidate.includes(start))
  assert.equal(candidate.slice(candidate.indexOf(start)).trim(),compare.slice(compare.indexOf(start),compare.indexOf('COMMIT;')).trim())
  await db.query(`CREATE ROLE jenfu_orgmaster_migrator NOLOGIN; CREATE ROLE jenfu_orgmaster_runtime NOLOGIN;
    CREATE ROLE unrelated NOLOGIN;
    CREATE SCHEMA orgmaster_core AUTHORIZATION jenfu_orgmaster_migrator;
    SET ROLE jenfu_orgmaster_migrator;
    GRANT USAGE ON SCHEMA orgmaster_core TO jenfu_orgmaster_runtime,unrelated;
    CREATE TABLE orgmaster_core.staging_schema_migrations(version text,name text,CONSTRAINT staging_migration_name_pair_v11 CHECK (true));
    INSERT INTO orgmaster_core.staging_schema_migrations VALUES ('dev023-staging-session-011','011_dev023_staging_session.sql');
    CREATE TABLE orgmaster_core.persistence_authority(active_batch_id int,singleton boolean);
    CREATE TABLE orgmaster_core.persistence_batches(id int,status text);
    CREATE TABLE orgmaster_core.persistence_artifacts(batch_id int,artifact_key text,artifact_kind text,canonical_sha256 text,payload jsonb);
    INSERT INTO orgmaster_core.persistence_authority VALUES(1,true);
    INSERT INTO orgmaster_core.persistence_batches VALUES (1,'active'),(2,'inactive');
    INSERT INTO orgmaster_core.persistence_artifacts VALUES
      (1,'orgmaster-workspace.v1.json','workspace-manifest','a','{"entries":[{"id":"v1"},{"id":"../bad"}]}'),
      (1,'orgmaster-versions/v1.json','workspace-version','b','{"id":"v1"}'),
      (1,'orgmaster-versions/../bad.json','workspace-version','c','{}'),
      (1,'orgmaster-versions/unreferenced.json','workspace-version','e','{}'),
      (2,'orgmaster-versions/v1.json','workspace-version','d','{}');`)
  await db.query(candidate.slice(candidate.indexOf('-- Ledger extension')))
  await db.query("INSERT INTO orgmaster_core.staging_schema_migrations VALUES('dev023-staging-workspace-012','012_dev023_staging_workspace.sql')")
  await assert.rejects(db.query("INSERT INTO orgmaster_core.staging_schema_migrations VALUES('bad','bad')"),{code:'23514'})
  await db.query('SET ROLE jenfu_orgmaster_runtime')
  const sql='SELECT revision,payload FROM orgmaster_core.read_workspace_summary_v1($1::text[]) ORDER BY revision'
  const cold=(await db.query(sql,[[]])).rows
  assert.deepEqual(cold.map(r=>r.revision),['a','b'])
  assert.deepEqual(cold[1].payload,{id:'v1'})
  const warm=(await db.query(sql,[['a','b']])).rows
  assert.deepEqual(warm,[cold[0],{revision:'b',payload:null}])
  await assert.rejects(db.query('SELECT * FROM orgmaster_core.persistence_artifacts'),{code:'42501'})
  await db.query('SET ROLE unrelated')
  await assert.rejects(db.query(sql,[[]]),{code:'42501'})
  console.log('STAGING_012_PASS canonical reader, cold, warm, isolation, ledger, ACL')
} finally {
  await manager.stopDisposablePostgres(handle)
}
