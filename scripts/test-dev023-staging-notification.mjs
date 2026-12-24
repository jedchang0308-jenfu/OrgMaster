import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { withAdministrationPostgresFixture } from './lib/dev070-administration-postgres-fixture.mjs'

const root = new URL('../db/migrations/', import.meta.url)
const sql = async name => (await readFile(new URL(name, root), 'utf8')).replaceAll('\r\n','\n')
const source = await sql('123_dev074_projed_notification_readback.sql')
const candidate = await sql('staging/013_dev023_staging_notification.sql')
const reader = 'CREATE FUNCTION orgmaster_contract.read_projed_external_notification_v1'
const cloudPredicate = "binding.provider_issuer='https://accounts.google.com' AND length(binding.provider_subject)>0"
assert.equal(candidate.slice(candidate.indexOf(reader)).trim(), source.slice(source.indexOf(reader),source.indexOf('COMMIT;')).replace(
  'orgmaster_core.is_projed_external_executor_provider_v2(binding.provider_issuer,binding.provider_subject,binding.db_session_user,binding.binding_version)',
  cloudPredicate).trim())
assert.ok((await sql('069_dev057_projed_external_qualification.sql')).includes(cloudPredicate))
await withAdministrationPostgresFixture(async ({admin,connect,handle}) => {
  assert.equal(handle.targetClass,'task-owned-local')
  assert.equal(handle.host,'127.0.0.1')
  await admin.query('CREATE ROLE projed_runtime_disposable LOGIN')
  for (const name of (await readdir(root)).filter(name => /^\d{3}_.*\.sql$/.test(name) && Number(name.slice(0,3)) >= 51 && Number(name.slice(0,3)) <= 69).sort()) {
    await admin.query(await sql(name))
  }
  await admin.query('BEGIN')
  await assert.rejects(admin.query(candidate),/STAGING_NOTIFICATION_TARGET_INVALID/)
  await admin.query('ROLLBACK')
  const start = candidate.indexOf('-- Ledger extension')
  assert.ok(start>0)
  await admin.query(`BEGIN; SET LOCAL ROLE jenfu_orgmaster_migrator;
    CREATE TABLE orgmaster_core.staging_schema_migrations(version text,name text,CONSTRAINT staging_migration_name_pair_v12 CHECK (true));
    INSERT INTO orgmaster_core.staging_schema_migrations VALUES ('dev023-staging-workspace-012','012_dev023_staging_workspace.sql');
    ${candidate.slice(start)}
    INSERT INTO orgmaster_core.staging_schema_migrations VALUES ('dev023-staging-notification-013','013_dev023_staging_notification.sql');
    COMMIT;`)
  await assert.rejects(admin.query("INSERT INTO orgmaster_core.staging_schema_migrations VALUES ('invalid','invalid')"),{code:'23514'})
  const runtime = await connect('orgmaster-prod-runtime@jenfu-platform-prod.iam')
  const consumer = await connect('projed_runtime_disposable')
  const notify = value => runtime.query('SELECT orgmaster_core.notify_projed_external_request_v1($1::jsonb)',[value])
  const read = async (value,client=runtime) => (await client.query('SELECT orgmaster_contract.read_projed_external_notification_v1($1::jsonb) AS result',[value])).rows[0].result
  const base = { contractVersion:'orgmaster.projed-external-qualification.v1', requestId:randomUUID() }
  const req = { ...base, action:'submit',invitationId:randomUUID(),inviterPrincipalId:'principal-legacy',boardId:'board-fixture',role:'member',expiresAt:new Date(Date.now()+3600000).toISOString(),contactEmail:'external@example.invalid',company:'',note:'' }
  await assert.rejects(read(req,consumer),{code:'42501'})
  await assert.rejects(read(req,admin),/EXTERNAL_EXECUTOR_INVALID/)
  await assert.rejects(read({...req,extra:true}),/EXTERNAL_REQUEST_INVALID/)
  assert.equal((await read(req)).state,'unknown')
  await notify(req)
  const receipt = await read(req)
  assert.equal(receipt.state,'received')
  assert.equal(receipt.evidenceKind,'immutable_original_request')
  assert.equal((await read({...req,boardId:'other'})).state,'unknown')
  const googleSubject='fixture-'+randomUUID()
  const pub=(await runtime.query('SELECT orgmaster_core.enroll_projed_principal_v1($1,$2,$3,$4,$5) AS result',[randomUUID(),'https://securetoken.google.com/external-isolated','fixture-'+randomUUID(),googleSubject,new Date().toISOString()])).rows[0].result
  assert.equal(pub.principalKind,'personal')
  const bind={...base,action:'bind',principalId:pub.principalId,googleSubject}
  assert.equal((await read(bind)).state,'unknown')
  await notify(bind)
  assert.equal((await read(bind)).evidenceKind,'once_bound_identity')
  assert.equal((await read({...bind,googleSubject:'other'})).state,'unknown')
  const withdraw={...base,action:'withdraw'}
  await notify(withdraw)
  assert.equal((await read(withdraw)).evidenceKind,'irreversible_withdrawal')
  assert.deepEqual(await read(req),receipt)
  console.log('STAGING_013_PASS source, target, ledger, ACL, executor, personal, submit, bind, withdraw, mismatch')
},{platformRoot:process.env.ORGMASTER_DEV057_PLATFORM_ROOT??'C:/VIBE CODING/Jenfu-Platform'})
