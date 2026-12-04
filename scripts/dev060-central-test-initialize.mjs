import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import pg from 'pg'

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
