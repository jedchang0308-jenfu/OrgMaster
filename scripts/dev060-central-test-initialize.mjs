import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import pg from 'pg'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { executeMigration } from './lib/dev060-local-native-bootstrap-owner.mjs'
import { unwrapMigrationTransaction } from './lib/dev040-orgmaster-independent-release.mjs'

const args = process.argv.slice(2)
function argument(name) {
  const index = args.indexOf(name)
  if (index < 0 || !args[index + 1] || !path.isAbsolute(args[index + 1])) throw new Error(name + ' requires an absolute path')
  return args[index + 1]
}
const config = JSON.parse(await readFile(argument('--config'), 'utf8'))
if (config.format !== 'orgmaster.local-host.v1' || config.mode !== 'integrated' || process.env.K_SERVICE || process.env.K_REVISION || process.env.NODE_ENV === 'production') throw new Error('LOCAL_TEST_INITIALIZATION_FORBIDDEN')
const origin = new URL(config.origin)
const database = new URL(config.migratorUrl)
if (origin.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(origin.hostname) || origin.origin !== config.origin ||
  !['postgres:', 'postgresql:'].includes(database.protocol) || database.hostname !== '127.0.0.1' || !/^\/jenfu_local_[a-z0-9_]+$/.test(database.pathname)) throw new Error('LOCAL_TEST_TARGET_INVALID')
const command = JSON.parse(await readFile(argument('--command'), 'utf8'))
const client = new pg.Client({ connectionString: config.migratorUrl })
await client.connect()
try {
  if (config.disposableDataDirectory) {
    const physical = (await client.query("SELECT current_setting('data_directory') root,session_user,current_user")).rows[0]
    if (!path.isAbsolute(config.disposableDataDirectory) ||
      path.resolve(physical.root).toLowerCase() !== path.resolve(config.disposableDataDirectory).toLowerCase() ||
      physical.session_user !== 'postgres' || physical.current_user !== 'postgres') throw new Error('LOCAL_TEST_CONTROL_TARGET_INVALID')
    await client.query('SET SESSION AUTHORIZATION jenfu_orgmaster_migrator')
  }
  if (args.includes('--prepare') && !args.includes('--status')) {
    const root = fileURLToPath(new URL('../', import.meta.url))
    const sourcePath = 'db/migrations/local/049_dev070_central_test_administration.sql'
    const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
    const frozen = execFileSync('git', ['show', revision + ':' + sourcePath], { cwd: root })
    const bytes = Buffer.from((await readFile(path.join(root, sourcePath), 'utf8')).replaceAll('\r\n', '\n'))
    const hash = value => createHash('sha256').update(value).digest('hex')
    if (hash(frozen) !== hash(bytes)) throw new Error('LOCAL_TEST_SOURCE_NOT_FROZEN')
    const sql = unwrapMigrationTransaction(bytes)
    const previous = (await client.query('SELECT source_revision FROM orgmaster_core.local_native_bootstrap_receipts WHERE source_path=$1', [sourcePath])).rows[0]
    await executeMigration(client, { owner: 'orgmaster', localOnly: true, version: 'local-dev070-orgmaster-049-central-test',
      name: 'dev070_central_test_administration', path: sourcePath, sourceSha256: hash(bytes), appliedSha256: hash(sql), sql }, previous?.source_revision ?? revision)
  }
  if (args.includes('--status')) {
    const result = await client.query(`SELECT orgmaster_core.administration_receipt_response_v1(result) receipt
      FROM orgmaster_core.administrative_command_receipts_v1
      WHERE command_id=$1 AND actor_kind='owner_workload' AND actor_id='owner-workload:orgmaster-local-test-initialize'`, [command.commandId])
    console.log(JSON.stringify(result.rows[0]?.receipt ?? { status: 'not_found' }))
  } else {
  const result = await client.query('SELECT orgmaster_core.initialize_local_test_administration_v1($1::jsonb) receipt', [JSON.stringify(command)])
  const receipt = result.rows[0].receipt
  if (args.includes('--receipt')) await writeFile(argument('--receipt'), JSON.stringify(receipt, null, 2) + '\n')
  console.log(JSON.stringify(receipt))
  }
} finally {
  await client.end()
}
