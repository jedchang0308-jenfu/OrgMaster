import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createDisposablePostgresManager } from './lib/dev014-disposable-postgres.mjs'
import { unwrapMigrationTransaction } from './lib/dev040-orgmaster-independent-release.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const sourcePath = 'db/migrations/091_dev060_local_persistent_session_policy.sql'
const source = await readFile(path.join(root, sourcePath), 'utf8')
const manager = createDisposablePostgresManager()
const handle = await manager.startDisposablePostgres({ purpose: 'ORGMASTER DEV-060 local persistent session policy' })
const digest = value => createHash('sha256').update(value).digest('hex')
const result = { scope: 'task-owned disposable PostgreSQL; no shared or production database', migration: { path: sourcePath, sourceSha256: digest(source.replace(/\r\n/g,'\n')), appliedSha256: digest(unwrapMigrationTransaction(source)) }, cases: [] }
try {
  const db = handle.client
  await db.query("CREATE ROLE jenfu_orgmaster_migrator NOLOGIN; CREATE SCHEMA orgmaster_core AUTHORIZATION jenfu_orgmaster_migrator")
  await db.query('SET ROLE jenfu_orgmaster_migrator')
  await db.query(`CREATE TABLE orgmaster_core.app_sessions (
    id uuid PRIMARY KEY, app_id text NOT NULL, identity_issuer text NOT NULL, principal_id text NOT NULL,
    expires_at timestamptz NOT NULL, revoked_at timestamptz, session_schema_version smallint NOT NULL,
    epoch_kind text NOT NULL, principal_auth_epoch bigint NOT NULL, authenticated_at timestamptz NOT NULL,
    assurance_level text NOT NULL)`)
  await db.query(`CREATE FUNCTION orgmaster_core.assert_administration_session_v1(p_actor jsonb,p_principal text,p_recent boolean) RETURNS void
    LANGUAGE plpgsql VOLATILE AS $fn$
    DECLARE session_row orgmaster_core.app_sessions%ROWTYPE;
    BEGIN
      SELECT * INTO STRICT session_row FROM orgmaster_core.app_sessions WHERE id=(p_actor->>'sessionId')::uuid AND app_id='orgmaster';
      IF session_row.revoked_at IS NOT NULL OR session_row.expires_at<=clock_timestamp() OR session_row.principal_id IS DISTINCT FROM p_principal
        THEN RAISE EXCEPTION 'IDENTITY_CONTEXT_REQUIRED'; END IF;
    END; $fn$`)
  await db.query('RESET ROLE')
  await db.query(unwrapMigrationTransaction(source))
  const def = (await db.query("SELECT pg_get_functiondef('orgmaster_core.assert_administration_session_v1(jsonb,text,boolean)'::regprocedure) definition")).rows[0].definition
  assert.match(def, /session_row\.local_persistent AND session_row\.local_policy_version='jenfu\.local-session-policy\.v1'/u)
  result.cases.push('forward migration added explicit local policy columns and narrowed writer expiry bypass')

  const expired = new Date(Date.now() - 60_000).toISOString()
  await db.query(`INSERT INTO orgmaster_core.app_sessions(id,app_id,identity_issuer,principal_id,expires_at,session_schema_version,epoch_kind,principal_auth_epoch,authenticated_at,assurance_level)
    VALUES ('00000000-0000-4000-8000-000000000001','orgmaster','https://issuer.invalid','p-formal',$1,2,'principal',1,$1,'aal1')`, [expired])
  await assert.rejects(db.query("SELECT orgmaster_core.assert_administration_session_v1('{\"sessionId\":\"00000000-0000-4000-8000-000000000001\"}'::jsonb,'p-formal',false)"), /IDENTITY_CONTEXT_REQUIRED/u)
  result.cases.push('expired bounded/formal session remained rejected')

  await db.query(`INSERT INTO orgmaster_core.app_sessions(id,app_id,identity_issuer,principal_id,expires_at,session_schema_version,epoch_kind,principal_auth_epoch,authenticated_at,assurance_level,local_persistent,local_policy_version)
    VALUES ('00000000-0000-4000-8000-000000000002','orgmaster','urn:orgmaster:standalone','p-local',$1,2,'principal',1,$1,'aal1',true,'jenfu.local-session-policy.v1')`, [expired])
  await db.query("SELECT orgmaster_core.assert_administration_session_v1('{\"sessionId\":\"00000000-0000-4000-8000-000000000002\"}'::jsonb,'p-local',false)")
  result.cases.push('explicit local-unbounded session passed despite the inert bounded-record expiry')
  await assert.rejects(db.query(`UPDATE orgmaster_core.app_sessions SET local_policy_version='jenfu.local-session-policy.v2' WHERE id='00000000-0000-4000-8000-000000000002'`), /app_sessions_local_persistence_policy_v1/u)
  result.cases.push('unknown local policy version rejected by database constraint')
  result.postgres = { version: handle.serverVersion, pid: handle.process.pid, port: handle.port, database: handle.databaseName, cleanup: 'task-owned cluster stopped and temp root removed in finally' }
} finally {
  const cleanup = await manager.stopDisposablePostgres(handle)
  result.cleanup = { clientClosed: cleanup.clientClosed, clusterStopped: cleanup.clusterStopped, portReleased: cleanup.portReleased, tempRemoved: cleanup.tempRemoved }
}
process.stdout.write(JSON.stringify(result, null, 2) + '\n')
