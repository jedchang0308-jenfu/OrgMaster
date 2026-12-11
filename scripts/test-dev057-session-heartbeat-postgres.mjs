import assert from 'node:assert/strict'
import pg from 'pg'
import { createOrgmasterSessionRepository } from '../server/orgmasterSessionRepository.ts'
import { createDisposablePostgresManager } from './lib/dev014-disposable-postgres.mjs'

const fixture = await createDisposablePostgresManager().startDisposablePostgres({ purpose: 'DEV057 concurrent session revocation and bounded heartbeat' })
const db = fixture.client
const connection = { host: fixture.host, port: fixture.port, database: fixture.databaseName, user: 'postgres' }
const revoker = new pg.Client({ ...connection, application_name: 'dev057-heartbeat-revoker' })
const reader = new pg.Client({ ...connection, application_name: 'dev057-heartbeat-reader' })
const queries = []
const sessions = createOrgmasterSessionRepository({ query: (...args) => { queries.push(args[0]); return reader.query(...args) }, end: () => reader.end() })
const report = { serverVersion: fixture.serverVersion }
try {
  await revoker.connect(); await reader.connect()
  await db.query(`CREATE SCHEMA orgmaster_core;
    CREATE TABLE orgmaster_core.app_sessions(
      id uuid PRIMARY KEY, session_id_hash text UNIQUE, identity_issuer text, identity_subject text,
      principal_id text, employee_id text, app_id text, auth_epoch bigint, issued_at timestamptz,
      authenticated_at timestamptz, expires_at timestamptz, last_seen_at timestamptz, revoked_at timestamptz,
      revoke_reason text, assurance_level text, created_at timestamptz, updated_at timestamptz,
      session_schema_version integer, epoch_kind text, principal_auth_epoch bigint);
    CREATE TABLE orgmaster_core.heartbeat_probe(value integer);
    CREATE FUNCTION orgmaster_core.count_heartbeat() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF OLD.last_seen_at IS DISTINCT FROM NEW.last_seen_at THEN
        INSERT INTO orgmaster_core.heartbeat_probe VALUES(1); END IF; RETURN NEW; END $$;
    CREATE TRIGGER heartbeat_probe AFTER UPDATE ON orgmaster_core.app_sessions
      FOR EACH ROW EXECUTE FUNCTION orgmaster_core.count_heartbeat();`)
  await sessions.create({ sessionIdHash: 'hash', identityIssuer: 'issuer', identitySubject: 'subject',
    principalId: 'principal', employeeId: 'employee', authEpoch: 0, sessionSchemaVersion: 2,
    epochKind: 'principal', principalAuthEpoch: 7, issuedAt: '2026-01-01T00:00:00Z',
    authenticatedAt: '2026-01-01T00:00:00Z', expiresAt: '2030-01-01T00:00:00Z', assuranceLevel: 'aal1' })
  queries.length = 0
  assert.equal((await sessions.findByHash('hash')).revokedAt, null)
  assert.equal(queries.length, 2)
  report.dueHeartbeatStatements = queries.length
  queries.length = 0
  await sessions.findByHash('hash'); await sessions.findByHash('hash')
  assert.equal(queries.length, 2)
  report.warmStatementsPerRequest = 1
  assert.equal(queries.filter(sql => /UPDATE/.test(sql)).length, 0)
  // Both readers can initially observe a due heartbeat; the guarded update must
  // recheck after the first commits and avoid a second physical row update.
  await db.query("UPDATE orgmaster_core.app_sessions SET last_seen_at=CURRENT_TIMESTAMP-INTERVAL '2 minutes'")
  await db.query('TRUNCATE orgmaster_core.heartbeat_probe')
  const concurrent = createOrgmasterSessionRepository({ query: (...args) => db.query(...args), end: async () => {} })
  await Promise.all([sessions.findByHash('hash'), concurrent.findByHash('hash')])
  const lastSeen = (await db.query('SELECT last_seen_at FROM orgmaster_core.app_sessions')).rows[0].last_seen_at
  assert.ok(Date.now() - lastSeen.getTime() < 60000)
  assert.equal(Number((await db.query('SELECT count(*) FROM orgmaster_core.heartbeat_probe')).rows[0].count), 1)
  report.concurrentHeartbeat = 'PASS'
  report.concurrentHeartbeatPhysicalWrites = 1
  await db.query("UPDATE orgmaster_core.app_sessions SET last_seen_at=CURRENT_TIMESTAMP-INTERVAL '2 minutes'")
  await revoker.query('BEGIN')
  await revoker.query("UPDATE orgmaster_core.app_sessions SET revoked_at=CURRENT_TIMESTAMP,revoke_reason='logout' WHERE session_id_hash='hash'")
  queries.length = 0
  const pending = sessions.findByHash('hash')
  let waited = false
  for (let attempt = 0; attempt < 100; attempt++) {
    if ((await db.query("SELECT wait_event_type FROM pg_stat_activity WHERE application_name='dev057-heartbeat-reader'")).rows[0]?.wait_event_type === 'Lock') { waited = true; break }
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  assert.equal(waited, true)
  await revoker.query('COMMIT')
  assert.notEqual((await pending).revokedAt, null)
  assert.equal(queries.length, 1)
  assert.equal(queries.some(sql => /UPDATE/.test(sql)), false)
  report.concurrentRevocationReadback = 'REVOKED'
  report.revokedSessionHeartbeatWrites = 0
  assert.equal(await sessions.findByHash('unknown'), null)
} finally {
  await revoker.end(); await reader.end()
  report.cleanup = await fixture.cleanup()
  console.log(JSON.stringify(report, null, 2))
}
