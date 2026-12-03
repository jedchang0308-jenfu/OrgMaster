import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import pg from 'pg'
import { createServer } from 'vite'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { unwrapMigrationTransaction } from './lib/dev040-orgmaster-independent-release.mjs'
import { executeMigration } from './lib/dev060-local-native-bootstrap-owner.mjs'

const args = process.argv.slice(2)
const option = name => args[args.indexOf(name) + 1]
const configPath = option('--config')
const commandId = option('--command-id')
const receiptPath = args.includes('--receipt') ? option('--receipt') : null
const projedPeople = args.includes('--projed-people')
const fullSuitePerson = args.includes('--full-suite-person')
const extraPeople = projedPeople || fullSuitePerson
if ([projedPeople,fullSuitePerson,args.includes('--grant-super')].filter(Boolean).length > 1) throw new Error('LOCAL_TEST_OPERATOR_ARGUMENTS_INVALID')
const ownerActor = projedPeople ? 'owner-workload:orgmaster-local-test-projed-people' : fullSuitePerson ? 'owner-workload:orgmaster-local-test-full-suite-person' : 'owner-workload:orgmaster-local-test-operators'
if (!args.includes('--config') || !path.isAbsolute(configPath ?? '') ||
    !args.includes('--command-id') || !/^[a-f0-9-]{36}$/.test(commandId ?? '') ||
    (receiptPath !== null && !path.isAbsolute(receiptPath ?? ''))) throw new Error('LOCAL_TEST_OPERATOR_ARGUMENTS_INVALID')
const config = JSON.parse(await readFile(configPath, 'utf8'))
if (config.format !== 'orgmaster.local-host.v1' || config.mode !== 'integrated' ||
    process.env.NODE_ENV === 'production' || process.env.K_SERVICE || process.env.K_REVISION) throw new Error('LOCAL_TEST_INITIALIZATION_FORBIDDEN')
const origin = new URL(config.origin), target = new URL(config.migratorUrl)
const runtimeTarget = new URL(config.databaseUrl)
if (origin.protocol !== 'http:' || origin.origin !== config.origin || !['localhost', '127.0.0.1'].includes(origin.hostname) ||
    !['postgres:', 'postgresql:'].includes(target.protocol) || target.hostname !== '127.0.0.1' ||
    !/^\/jenfu_local_[a-z0-9_]+$/.test(target.pathname) || runtimeTarget.host !== target.host || runtimeTarget.pathname !== target.pathname) throw new Error('LOCAL_TEST_TARGET_INVALID')
const client = new pg.Client({ connectionString: config.migratorUrl })
let delivery, loader
try {
  await client.connect()
  // Same owner/bootstrap pattern as the native local administration bridge.
  // An admin control connection is admitted only for this exact disposable root.
  if (config.disposableDataDirectory) {
    const physical = (await client.query('SELECT current_setting(\'data_directory\') root,session_user,current_user')).rows[0]
    if (!path.isAbsolute(config.disposableDataDirectory) ||
        path.resolve(physical.root).toLowerCase() !== path.resolve(config.disposableDataDirectory).toLowerCase() ||
        physical.session_user !== 'postgres' || physical.current_user !== 'postgres') throw new Error('LOCAL_TEST_OPERATOR_CONTROL_INVALID')
    await client.query('SET SESSION AUTHORIZATION jenfu_orgmaster_migrator')
  }
  if (args.includes('--prepare')) {
    const sourcePath = extraPeople ? 'db/migrations/local/057_dev021_projed_test_people.sql' : 'db/migrations/local/056_dev021_additive_test_operators.sql'
    const bytes = Buffer.from((await readFile(new URL('../' + sourcePath, import.meta.url), 'utf8')).replaceAll('\r\n', '\n'))
    const sql = unwrapMigrationTransaction(bytes), hash = value => createHash('sha256').update(value).digest('hex')
    const previous = (await client.query('SELECT source_revision FROM orgmaster_core.local_native_bootstrap_receipts WHERE source_path=$1', [sourcePath])).rows[0]
    await executeMigration(client, { owner: 'orgmaster', localOnly: true, version: extraPeople ? 'local-dev021-orgmaster-057' : 'local-dev021-orgmaster-056',
      name: extraPeople ? 'dev021_projed_test_people' : 'dev021_additive_test_operators', path: sourcePath, sql, sourceSha256: hash(bytes), appliedSha256: hash(sql) },
    previous?.source_revision ?? execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim())
  }
  Object.assign(process.env, config.environment, { NODE_ENV: 'development', JENFU_LOCAL_HOST_MODE: 'integrated', ORGMASTER_PUBLIC_BASE_URL: config.origin, ORGMASTER_POSTGRES_URL: config.databaseUrl })
  loader = await createServer({ configFile: false, server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' })
  const { publishAfterOrgmasterPdmRevocation } = await loader.ssrLoadModule('/server/orgmasterPdmPublication.ts')
  delivery = new pg.Client({ connectionString: config.migratorUrl }); await delivery.connect()
  if (config.disposableDataDirectory) await delivery.query('SET SESSION AUTHORIZATION jenfu_orgmaster_migrator')
  const coordinated = write => publishAfterOrgmasterPdmRevocation({
    actor: ownerActor, commandKey: commandId,
    request: { contractVersion: extraPeople ? 'orgmaster.local-test-people.v1' : 'orgmaster.local-test-operators.v1', ...(extraPeople ? { fixtureKey: projedPeople ? 'projed' : 'full-suite' } : {}), commandId, phase: args.includes('--grant-super') ? 'super-grant' : 'identities' },
    ownerDelivery: true,
    enabled: async db => (await db.query('SELECT orgmaster_core.pdm_session_publication_enabled_v1() enabled')).rows[0].enabled,
    transaction: async run => { await client.query('BEGIN'); try { const value = await run(); await client.query('COMMIT'); return value } catch (e) { await client.query('ROLLBACK'); throw e } },
    database: () => client, deliveryDatabase: () => delivery, write,
  })
  let receipt
  if (args.includes('--grant-super')) {
    const existing = (await client.query(`SELECT orgmaster_core.administration_receipt_response_v1(result) receipt
      FROM orgmaster_core.administrative_command_receipts_v1 WHERE command_id=$1 AND actor_kind='owner_workload'
      AND actor_id='owner-workload:orgmaster-local-test-operators' AND target_principal_id='local-dev021-super-only'
      AND operation='grant_platform_administrator'`, [commandId])).rows[0]
    if (existing) receipt = await coordinated(async () => existing.receipt)
    else {
    const basis = (await client.query(`SELECT btrim(a.canonical_sha256) governance_revision,
      (SELECT workspace_revision FROM orgmaster_core.v_current_workspace_employees_v1 LIMIT 1) organization_revision,
      orgmaster_core.read_administration_publication_v1() publication
      FROM orgmaster_core.persistence_authority p JOIN orgmaster_core.persistence_artifacts a
      ON a.batch_id=p.active_batch_id AND a.artifact_key='orgmaster-governance.v3.json' WHERE p.singleton`)).rows[0]
    const command = { contractVersion: 'orgmaster.administration-command.v1', commandId,
      environmentKey: target.pathname.slice(1), operation: 'grant_platform_administrator', grantId: null,
      target: { principalId: 'local-dev021-super-only', employeeId: 'employee-local-dev021-super-only',
        directoryKey: { source: 'central-test', issuer: 'urn:jenfu:local-principal-sandbox' },
        applicationId: null, validFrom: basis.publication.publishedAt, validTo: null },
      expected: { governanceRevision: basis.governance_revision, organizationRevision: basis.organization_revision,
        administrationVersion: basis.publication.policy.administration.version }, catalogBindings: {}, previewHash: '0'.repeat(64),
      reason: 'DEV-021 isolated super-only negative fixture' }
    receipt = await coordinated(async () => (await client.query('SELECT orgmaster_core.grant_local_test_super_only_v1($1::jsonb) receipt', [JSON.stringify(command)])).rows[0].receipt)
    }
  } else receipt = await coordinated(async () => (await client.query(projedPeople ? 'SELECT orgmaster_core.initialize_local_test_projed_people_v1($1::uuid) receipt' : fullSuitePerson ? 'SELECT orgmaster_core.initialize_local_test_full_suite_person_v1($1::uuid) receipt' : 'SELECT orgmaster_core.initialize_local_test_operators_v1($1::uuid) receipt', [commandId])).rows[0].receipt)
  if (receiptPath) await writeFile(receiptPath, JSON.stringify(receipt, null, 2) + '\n')
  console.log(JSON.stringify(receipt))
} finally { await delivery?.end(); await client.end(); await loader?.close() }
