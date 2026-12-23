import { createServer } from 'node:http'
import { once } from 'node:events'
import { generateKeyPairSync } from 'node:crypto'
import { createProjedExternalMiddleware, PROJED_EXTERNAL_NOTIFICATION_PATH } from '../../server/orgmasterProjedExternalApi.ts'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { withAdministrationPostgresFixture, prepareAdministrationInitializationFixture,
  drainAdministrationFixtureEvents, createAdministrativeHumanFixture } from './dev070-administration-postgres-fixture.mjs'
import { createProjedExternalService, parseProjedExternalDecision } from '../../server/orgmasterProjedExternal.ts'

// Only offer test actions and the consumer projection. No cross-site DB credentials.
export async function withExternalDecision(platformRoot, publicKey, receipt, run) {
  const orgmasterRoot = fileURLToPath(new URL('../../', import.meta.url))
  const adapter = await import(pathToFileURL(resolve(platformRoot, 'scripts/lib/dev022-administration-lifecycle-fixture.mjs')).href)
  await withAdministrationPostgresFixture(async fixture => {
    const { admin, connect, handle } = fixture
    await admin.query('CREATE ROLE projed_runtime_disposable LOGIN')
    const dir = resolve(orgmasterRoot, 'db/migrations')
    for (const name of (await readdir(dir)).filter(n => /^0(5[1-9]|6\d)_.*\.sql$/.test(n)).sort())
      await admin.query(await readFile(resolve(dir, name), 'utf8'))
    if (receipt.install) await receipt.install({handle,connect})
    else await installRemoteReceipt(admin, receipt)
    const main = await readFile(resolve(dir, '144_dev075_projed_withdrawal_receipt.sql'), 'utf8')
    if (process.env.DEV023_STAGING_WITHDRAWAL_QA === '1') {
      assert.ok(receipt.install, 'requires the shared ProJet fixture')
      await installStagingWithdrawal(admin, handle, dir, main)
    } else {
      await admin.query(await readFile(resolve(dir, '123_dev074_projed_notification_readback.sql'), 'utf8'))
      await admin.query(main)
    }
    const runtime = await connect('orgmaster-prod-runtime@jenfu-platform-prod.iam')
    const consumer = await connect('projed_runtime_disposable')
    const platform = await connect('platform-prod-runtime@jenfu-platform-prod.iam')
    await (await prepareAdministrationInitializationFixture(fixture)).initialize()
    await drainAdministrationFixtureEvents(fixture, adapter.createAdministrationLifecycleFixtureDispatch({ database: platform, handle }))
    await adapter.initializePrincipalForAdministrationFixture({ database: platform, handle, principalId: 'principal-legacy' })
    const human = await createAdministrativeHumanFixture(fixture)
    const actor = { ...human.actor, principalId: human.principalId }
    const googleSubject = 'synthetic-google-a'
    const { principalId } = (await runtime.query('SELECT orgmaster_core.enroll_projed_principal_v1($1,$2,$3,$4,$5) result',
      [randomUUID(), 'https://securetoken.google.com/local-test', 'firebase-a', googleSubject, new Date().toISOString()])).rows[0].result
    assert.ok(principalId && principalId !== human.principalId)
    await admin.query('SET ROLE jenfu_orgmaster_migrator')
    try {
      await admin.query('SELECT request_id FROM projed_contract.v_external_withdrawal_receipts_v1')
    } finally { await admin.query('RESET ROLE') }
    const service = createProjedExternalService(runtime)
    await withLocalEndpoint(service, publicKey, origin => run({
      principalId, googleSubject,
      origin, qualificationSource: { host: handle.host, port: handle.port, database: handle.databaseName },
      async approve(id, revision) {
        const command = parseProjedExternalDecision({ commandId: randomUUID(), requestId: id,
          expectedRevision: revision, action: 'approve', note: 'isolated native invite' })
        const result = await runtime.query('SELECT orgmaster_core.manage_projed_external_request_v1($1,$2) result',
          [JSON.stringify(actor), JSON.stringify(command)])
        assert.equal(result.rows[0].result.status, 'ACTIVE')
      },
      async read(id) {
        const result = await consumer.query('SELECT * FROM orgmaster_contract.read_projed_external_qualification_v1($1,$2)', [id, principalId])
        assert.equal(result.rowCount, 1)
        return result.rows[0]
      },
    }))
  }, { orgmasterRoot, platformRoot })
}


// Test-only listener for the fixed local origin accepted by ProJet's publisher.
async function withLocalEndpoint(service, publicKey, run) {
  assert.ok(!process.env.K_SERVICE && !process.env.K_REVISION)
  const origin = 'http://localhost:12123'
  const env = {
    NODE_ENV: 'development', PORTAL_AI_ENVIRONMENT: 'local', ORGMASTER_AI_ENABLED: '1',
    ORGMASTER_AI_ORIGIN: origin, ORGMASTER_AI_PLATFORM_ORIGIN: 'http://localhost:12023',
    JENFU_AI_LOCAL_WORKLOAD_PRIVATE_KEY: generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }),
    JENFU_AI_LOCAL_WORKLOAD_PUBLIC_KEYS_JSON: JSON.stringify({ projed: publicKey }),
  }
  const previous = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]))
  const middleware = createProjedExternalMiddleware(service, undefined, 'internal')
  const server = createServer((req, res) => middleware(req, res, () => res.writeHead(404).end()))
  try {
    Object.assign(process.env, env)
    server.listen(12123, 'localhost')
    await once(server, 'listening')
    const denied = await fetch(origin + PROJED_EXTERNAL_NOTIFICATION_PATH, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
      headers: { authorization: 'JenfuLocal invalid', 'content-type': 'application/json' }, body: '{}',
    })
    assert.equal(denied.status, 401)
    assert.equal((await denied.json()).code, 'EXTERNAL_CALLER_INVALID')
    await run(origin)
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    if (server.listening) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    assert.equal(server.address(), null)
  }
}

async function installRemoteReceipt(admin, receipt) {
  // In shared deployments the view is in this database. Only this disposable
  // pair uses a dedicated short-lived reader to reach the other nonce cluster.
  assert.match(receipt.database, /^dev139_s3_[a-f0-9]{32}$/)
  assert.ok(Number.isInteger(receipt.port) && receipt.port > 0 && receipt.port < 65536)
  assert.match(receipt.secret, /^[a-f0-9-]{36}$/)
  await admin.query(`CREATE SCHEMA receipt_qa;
    CREATE EXTENSION dblink WITH SCHEMA receipt_qa;
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA receipt_qa FROM PUBLIC;
    CREATE SCHEMA projed_contract;
    CREATE FUNCTION receipt_qa.read_ids() RETURNS TABLE(request_id uuid)
    LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
      SELECT * FROM receipt_qa.dblink(
        'host=127.0.0.1 port=${receipt.port} dbname=${receipt.database} user=joint_receipt_reader password=${receipt.secret} connect_timeout=3',
        'SELECT request_id FROM projed_contract.v_external_withdrawal_receipts_v1') AS r(request_id uuid) $$;
    REVOKE ALL ON FUNCTION receipt_qa.read_ids() FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION receipt_qa.read_ids() TO jenfu_orgmaster_migrator;
    CREATE VIEW projed_contract.v_external_withdrawal_receipts_v1 AS SELECT * FROM receipt_qa.read_ids();
    GRANT USAGE ON SCHEMA projed_contract TO jenfu_orgmaster_migrator;
    GRANT SELECT ON projed_contract.v_external_withdrawal_receipts_v1 TO jenfu_orgmaster_migrator;`)
}

async function installStagingWithdrawal(admin, handle, dir, main) {
  assert.equal(handle.targetClass, 'task-owned-local')
  assert.equal(handle.host, '127.0.0.1')
  assert.match(handle.databaseName, /^dev014_[a-f0-9]{20}$/)
  assert.equal((await admin.query('SELECT current_database() db')).rows[0].db, handle.databaseName)
  const read = async name => (await readFile(resolve(dir, 'staging', name), 'utf8')).replaceAll('\r\n', '\n')
  const previous = await read('014_dev023_staging_fms_projection.sql')
  const candidate = await read('015_dev023_staging_withdrawal_receipt.sql')
  const start = candidate.indexOf('-- Ledger extension')
  assert.ok(start > 0)
  const trigger = '-- An active grant'
  assert.ok(candidate.includes(trigger))
  assert.equal(candidate.slice(candidate.indexOf(trigger)).trim(),
    main.slice(main.indexOf(trigger)).replaceAll('\r\n', '\n').replace(/COMMIT;\s*$/, '').trim())
  await admin.query('BEGIN')
  await assert.rejects(admin.query(candidate), /STAGING_WITHDRAWAL_TARGET_INVALID/)
  await admin.query('ROLLBACK')
  const role = 'SET LOCAL ROLE jenfu_orgmaster_migrator;'
  const notification = await read('013_dev023_staging_notification.sql')
  const reader = notification.indexOf('CREATE FUNCTION orgmaster_contract.read_projed_external_notification_v1')
  assert.ok(reader > 0)
  await admin.query('BEGIN')
  await assert.rejects(admin.query(notification), /STAGING_NOTIFICATION_TARGET_INVALID/)
  await admin.query('ROLLBACK')
  await admin.query(`BEGIN; ${role} ${notification.slice(reader)} COMMIT;`)
  const ledger = 'orgmaster_core.staging_schema_migrations'
  const constraint = previous.match(/ALTER TABLE orgmaster_core\.staging_schema_migrations ADD CONSTRAINT staging_migration_name_pair_v14 CHECK [^;]+;/)[0]
  await admin.query(`BEGIN; ${role} CREATE TABLE ${ledger}(version text,name text); ${constraint} COMMIT;`)
  const install = role + candidate.slice(start)
  const refused = async (setup, error) => {
    await admin.query('BEGIN')
    if (setup) await admin.query(setup)
    await assert.rejects(admin.query(install), error)
    await admin.query('ROLLBACK')
  }
  await refused('', /STAGING_WITHDRAWAL_PREDECESSOR_REQUIRED/)
  await admin.query(`INSERT INTO ${ledger} VALUES ('dev023-staging-fms-projection-014','014_dev023_staging_fms_projection.sql')`)
  const view = 'projed_contract.v_external_withdrawal_receipts_v1'
  await refused(`ALTER VIEW ${view} RENAME TO missing_receipt`, /STAGING_WITHDRAWAL_VIEW_REQUIRED/)
  await refused(`REVOKE SELECT ON ${view} FROM jenfu_orgmaster_migrator`, /STAGING_WITHDRAWAL_SELECT_REQUIRED/)
  await admin.query(`BEGIN; ${install}
    INSERT INTO ${ledger} VALUES ('dev023-staging-withdrawal-receipt-015','015_dev023_staging_withdrawal_receipt.sql');
    COMMIT;`)
  await assert.rejects(admin.query(`INSERT INTO ${ledger} VALUES ('invalid','invalid')`), { code: '23514' })
  console.log('DEV023 isolated staging 015 target, ledger, receipt view, grant and 144 parity PASS')
}
