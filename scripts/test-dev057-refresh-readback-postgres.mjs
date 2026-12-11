import assert from 'node:assert/strict'
import fs from 'node:fs'
import pg from 'pg'
import { startDisposablePostgres } from './lib/dev014-disposable-postgres.mjs'
import { readRefreshWindowSnapshot } from './dev014-production-lifecycle-readback.mjs'
import { TARGET } from './lib/orgmaster-production-database.mjs'

// An owned local cluster only. Production-like SQL names exercise the actual
// session guards without connecting to a configured or shared database.
const handle=await startDisposablePostgres({purpose:'DEV-057 read-only refresh-window SQL verification'})
fs.mkdirSync('output/dev057-refresh-readback',{recursive:true})
fs.writeFileSync('output/dev057-refresh-readback/runtime.json',JSON.stringify({taskRoot:handle.taskRoot,dataRoot:handle.dataRoot,process:handle.process,port:handle.port},null,2)+'\n')
const clients=[]
const report={scope:'TASK_OWNED_LOCAL_ONLY',postgres:handle.serverVersion,cases:[],productionDatabaseAccess:false}
try {
  await handle.client.query('CREATE DATABASE jenfu_prod')
  await handle.client.query(`CREATE ROLE jenfu_orgmaster_migrator; CREATE ROLE "${TARGET.login}" LOGIN; GRANT jenfu_orgmaster_migrator TO "${TARGET.login}"`)
  const connect=async user=>{const c=new pg.Client({host:handle.host,port:handle.port,database:'jenfu_prod',user,ssl:false});await c.connect();clients.push(c);return c}
  const admin=await connect('postgres'),reader=await connect(TARGET.login)
  await admin.query(`CREATE SCHEMA orgmaster_core;
    CREATE TABLE orgmaster_core.schema_migrations(version integer);
    INSERT INTO orgmaster_core.schema_migrations SELECT generate_series(1,105);
    CREATE TABLE orgmaster_core.managed_identity_refresh_outbox(
      request_id integer,trigger text,state text,completion_disposition text,attempt_count integer,
      created_at timestamptz,updated_at timestamptz,completed_at timestamptz,last_error_code text,lease_until timestamptz);
    GRANT USAGE ON SCHEMA orgmaster_core TO jenfu_orgmaster_migrator;
    GRANT SELECT ON orgmaster_core.managed_identity_refresh_outbox TO jenfu_orgmaster_migrator;
    INSERT INTO orgmaster_core.managed_identity_refresh_outbox VALUES
      (1,'periodic','completed','applied',1,'2026-12-10','2026-12-10','2026-12-10',NULL,NULL),
      (2,'periodic','completed','applied',1,'2026-12-10','2026-12-11 14:00Z','2026-12-11 14:00Z',NULL,NULL),
      (3,'manual','completed','applied',1,'2026-12-11 14:00Z','2026-12-11 14:01Z','2026-12-11 14:01Z',NULL,NULL),
      (4,'periodic','completed','superseded',1,'2026-12-11 14:00Z','2026-12-11 14:02Z','2026-12-11 14:02Z',NULL,NULL),
      (5,'domain','dead','terminal',5,'2026-12-11 14:00Z','2026-12-11 14:03Z','2026-12-11 14:03Z','LEASE_EXHAUSTED',NULL),
      (6,'periodic','retry',NULL,2,'2026-12-11 14:00Z','2026-12-11 14:04Z',NULL,'42501',NULL),
      (7,'periodic','leased',NULL,1,'2026-12-10','2026-12-10',NULL,NULL,'2026-12-10')`)
  const since='2026-12-11T13:51:33Z'
  await assert.rejects(reader.query('SELECT count(*) FROM orgmaster_core.schema_migrations'),error=>error.code==='42501')
  const hash=async()=> (await admin.query('SELECT md5(jsonb_agg(to_jsonb(r) ORDER BY request_id)::text) AS hash FROM orgmaster_core.managed_identity_refresh_outbox r')).rows[0].hash
  const before=await hash(),result=await readRefreshWindowSnapshot(reader,since)
  assert.equal(result.appliedInWindow,2)
  assert.equal(result.refresh.reduce((n,r)=>n+r.count,0),5)
  assert.deepEqual(result.currentOpen,{count:2,expiredLeases:1})
  assert.deepEqual(result.currentLastErrorsOnRowsUpdatedInWindow,[{code:'42501',count:1},{code:'LEASE_EXHAUSTED',count:1}])
  assert.equal(await hash(),before)
  assert.equal(result.ledgerRead,false)
  report.cases.push('105-row ledger is irrelevant and inaccessible; old completed excluded; current pending includes old lease; applied, superseded and dead remain distinct; no row mutation')
  await admin.query("BEGIN; INSERT INTO orgmaster_core.managed_identity_refresh_outbox VALUES(8,'periodic','completed','applied',1,'2026-12-11 14:00Z','2026-12-11 14:05Z','2026-12-11 14:05Z',NULL,NULL)")
  assert.equal((await readRefreshWindowSnapshot(reader,since)).appliedInWindow,2)
  await admin.query('COMMIT')
  assert.equal((await readRefreshWindowSnapshot(reader,since)).appliedInWindow,3)
  report.cases.push('an uncommitted completed/applied row is invisible; only a committed row increases the snapshot')
  await assert.rejects(readRefreshWindowSnapshot(admin,since),/DATABASE_IDENTITY_INVALID/u)
  report.cases.push('wrong actual SQL session rejected before owner role/table access')
  report.status='PASS'
} finally {
  await Promise.all(clients.map(c=>c.end()))
  report.cleanup=await handle.cleanup()
  fs.mkdirSync('output/dev057-refresh-readback',{recursive:true})
  fs.writeFileSync('output/dev057-refresh-readback/postgres.json',JSON.stringify(report,null,2)+'\n')
}
console.log(JSON.stringify(report))
