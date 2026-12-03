import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'
import pg from 'pg'

const args = process.argv.slice(2), option = key => args[args.indexOf(key) + 1]
const filename = option('--config'), output = option('--receipt')
if (!args.includes('--config') || !path.isAbsolute(filename ?? '') ||
    !args.includes('--receipt') || !path.isAbsolute(output ?? '')) throw Error('LOCAL_PUBLICATION_SETUP_ARGUMENTS_INVALID')
const config = JSON.parse(await readFile(filename, 'utf8')), target = new URL(config.migratorUrl), origin = new URL(config.origin)
if (config.format !== 'orgmaster.local-host.v1' || config.mode !== 'integrated' ||
    process.env.NODE_ENV === 'production' || process.env.K_SERVICE || process.env.K_REVISION ||
    target.hostname !== '127.0.0.1' || !['postgres:', 'postgresql:'].includes(target.protocol) ||
    !/^\/jenfu_local_[a-z0-9_]+$/.test(target.pathname) || origin.protocol !== 'http:' ||
    !['localhost', '127.0.0.1'].includes(origin.hostname) || !path.isAbsolute(config.disposableDataDirectory ?? '')) throw Error('LOCAL_PUBLICATION_SETUP_TARGET_INVALID')
const db = new pg.Client({ connectionString: config.migratorUrl })
await db.connect()
try {
  const physical = (await db.query("SELECT current_setting('data_directory') root,session_user,current_user")).rows[0]
  if (path.resolve(physical.root).toLowerCase() !== path.resolve(config.disposableDataDirectory).toLowerCase() ||
      physical.session_user !== 'postgres' || physical.current_user !== 'postgres') throw Error('LOCAL_PUBLICATION_SETUP_CONTROL_INVALID')
  await db.query('SET SESSION AUTHORIZATION jenfu_orgmaster_migrator')
  const read = async () => ({
    pdm: (await db.query('SELECT enabled,revision::text,operation_sha256 FROM orgmaster_core.pdm_session_publication_control_v1 WHERE singleton')).rows[0],
    fms: (await db.query('SELECT enabled,revision::text,operation_sha256 FROM orgmaster_core.fms_session_publication_control_v1 WHERE singleton')).rows[0],
    fmsReady: (await db.query('SELECT orgmaster_contract.is_fms_authority_publication_ready_v1() ready')).rows[0].ready,
    pending: (await db.query(`SELECT operation_id,decision,cardinality(principal_ids) pdm_targets,cardinality(fms_principal_ids) fms_targets
      FROM orgmaster_core.pdm_session_publication_v1 WHERE (cardinality(principal_ids)>0 AND terminal_receipt IS NULL)
      OR (cardinality(fms_principal_ids)>0 AND fms_terminal_receipt IS NULL)`)).rows,
  })
  const before = await read(), transitions = {}
  await db.query('BEGIN')
  try {
    for (const app of ['pdm', 'fms']) {
      if (!before[app].enabled) {
        const hash = createHash('sha256').update(JSON.stringify({ contract: 'orgmaster.local-publication-setup.v1', database: target.pathname.slice(1), app, expected: before[app].revision, enabled: true })).digest('hex')
        transitions[app] = (await db.query(`SELECT orgmaster_core.transition_${app}_session_publication_v1($1,true,$2,clock_timestamp()+interval '2 minutes') result`, [before[app].revision, hash])).rows[0].result
      }
    }
    await db.query('COMMIT')
  } catch (error) { await db.query('ROLLBACK'); throw error }
  const after = await read(), result = { database: target.pathname.slice(1), before, transitions, after }
  await writeFile(output, JSON.stringify(result, null, 2) + '\n'); console.log(JSON.stringify(result))
} finally { await db.end() }
