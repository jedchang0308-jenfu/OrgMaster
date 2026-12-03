import { readFile, writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'

// A diagnostic owner window for this task's existing disposable cluster only.
// No product import, role grant, extension, counter reset or server restart.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2), action = args[0], option = name => args[args.indexOf(name) + 1]
if (!['enable', 'status', 'restore'].includes(action) || !args.includes('--config') || !path.isAbsolute(option('--config') ?? '') ||
    process.env.NODE_ENV === 'production' || process.env.K_SERVICE || process.env.K_REVISION) throw Error('LOCAL_MEASUREMENT_ARGUMENTS_FORBIDDEN')
const config = JSON.parse(await readFile(option('--config'), 'utf8')), target = new URL(config.migratorUrl)
const dataRoot = path.resolve(root, '.codex-tmp/dev021-pg'), statePath = path.resolve(root, '.codex-tmp/dev021-function-measurement-state.json')
if (config.format !== 'orgmaster.local-host.v1' || config.mode !== 'integrated' || target.hostname !== '127.0.0.1' ||
    target.port !== '53461' || target.pathname !== '/jenfu_local_shared_daily' ||
    path.resolve(config.disposableDataDirectory ?? '').toLowerCase() !== dataRoot.toLowerCase()) throw Error('LOCAL_MEASUREMENT_TARGET_FORBIDDEN')
const db = new pg.Client({ connectionString: config.migratorUrl, application_name: 'orgmaster-dev021-task-function-measurement' })
await db.connect()
let state
async function readState() {
  const setting = (await db.query(`SELECT name,setting,source,sourcefile,sourceline,context,pending_restart
    FROM pg_settings WHERE name='track_functions'`)).rows[0]
  const fileEntries = (await db.query(`SELECT sourcefile,sourceline,seqno,name,setting,applied,error
    FROM pg_file_settings WHERE name='track_functions' ORDER BY seqno`)).rows
  const autoPath = path.join(dataRoot, 'postgresql.auto.conf').replaceAll('\\', '/').toLowerCase()
  const autoEntries = fileEntries.filter(row => row.sourcefile.replaceAll('\\', '/').toLowerCase() === autoPath)
  return { setting, autoEntries, fileEntries }
}
async function persist() {
  await writeFile(statePath, JSON.stringify(state, null, 2) + '\n')
  await mkdir(path.join(root, 'output/dev060-local-host'), { recursive: true })
  await writeFile(path.join(root, 'output/dev060-local-host/function-measurement-window.json'), JSON.stringify(state, null, 2) + '\n')
}
async function reloadAndRead(expected) {
  const reloaded = (await db.query('SELECT pg_reload_conf() reloaded')).rows[0].reloaded
  if (!reloaded) throw Error('LOCAL_MEASUREMENT_RELOAD_FAILED')
  for (let i = 0; i < 40; i++) {
    await new Promise(resolve => setTimeout(resolve, 100))
    const current = await readState()
    if (current.setting.setting === expected && !current.setting.pending_restart) return current
  }
  throw Error('LOCAL_MEASUREMENT_RELOAD_READBACK_FAILED')
}
try {
  const physical = (await db.query(`SELECT current_database() database,host(inet_server_addr()) host,inet_server_port() port,
    current_setting('data_directory') data_directory,pg_postmaster_start_time() postmaster_started,
    session_user,current_user,rolsuper FROM pg_roles WHERE rolname=session_user`)).rows[0]
  if (physical.database !== 'jenfu_local_shared_daily' || physical.host !== '127.0.0.1' || physical.port !== 53461 ||
      path.resolve(physical.data_directory).toLowerCase() !== dataRoot.toLowerCase() ||
      physical.session_user !== 'postgres' || physical.current_user !== 'postgres' || !physical.rolsuper) throw Error('LOCAL_MEASUREMENT_PHYSICAL_TARGET_FORBIDDEN')
  try { state = JSON.parse(await readFile(statePath, 'utf8')) } catch (error) { if (error.code !== 'ENOENT') throw error }
  if (state && (state.database !== physical.database || state.dataDirectory !== dataRoot ||
      state.postmasterStarted !== physical.postmaster_started.toISOString())) throw Error('LOCAL_MEASUREMENT_STATE_TARGET_DRIFT')
  if (action === 'enable') {
    if (state) {
      if (state.phase !== 'active') throw Error('LOCAL_MEASUREMENT_EXISTING_STATE_REQUIRES_STATUS_OR_RESTORE')
      const current = await readState()
      if (current.setting.setting !== 'all' || Date.parse(state.expiresAt) <= Date.now()) throw Error('LOCAL_MEASUREMENT_WINDOW_NOT_ACTIVE')
      console.log(JSON.stringify({ reused: true, ...state, current })); process.exitCode = 0
    } else {
      const before = await readState()
      if (!['none', 'pl', 'all'].includes(before.setting.setting) || before.setting.context !== 'superuser' ||
          ['session', 'client'].includes(before.setting.source) || before.autoEntries.some(row => row.error)) throw Error('LOCAL_MEASUREMENT_ORIGINAL_SETTING_UNSUPPORTED')
      state = { format: 'orgmaster.local-function-measurement.v1', owner: 'ORGMASTER/DEV-060', database: physical.database,
        dataDirectory: dataRoot, postmasterStarted: physical.postmaster_started.toISOString(), phase: 'prepared',
        openedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 2 * 60 * 60_000).toISOString(), before,
        restoreMode: before.autoEntries.length ? 'restore-existing-auto-setting' : 'reset-originally-absent-auto-setting',
        measurementLimit: 'Each App worker must independently prove backend track_functions=all and a same-source positive control; SQL inlining may not be countable.' }
      await writeFile(statePath, JSON.stringify(state, null, 2) + '\n', { flag: 'wx' })
      await db.query("ALTER SYSTEM SET track_functions = 'all'")
      state.after = await reloadAndRead('all'); state.phase = 'active'; await persist()
      console.log(JSON.stringify(state))
    }
  } else if (action === 'status') {
    console.log(JSON.stringify({ state: state ?? null, current: await readState() }))
  } else {
    if (!state) throw Error('LOCAL_MEASUREMENT_ORIGINAL_STATE_REQUIRED')
    const current = await readState()
    if (state.phase === 'restored') {
      if (current.setting.setting !== state.before.setting.setting) throw Error('LOCAL_MEASUREMENT_RESTORED_VALUE_DRIFT')
      console.log(JSON.stringify({ reused: true, ...state, current }))
    } else {
      if (!['prepared', 'active', 'restore-pending'].includes(state.phase) || current.setting.setting !== 'all' ||
          current.autoEntries.some(row => row.setting !== 'all' || row.error)) throw Error('LOCAL_MEASUREMENT_EXTERNAL_SETTING_DRIFT')
      state.phase = 'restore-pending'; await persist()
      if (state.before.autoEntries.length) {
        const value = state.before.autoEntries.at(-1).setting
        if (!['none', 'pl', 'all'].includes(value)) throw Error('LOCAL_MEASUREMENT_ORIGINAL_AUTO_SETTING_INVALID')
        await db.query("ALTER SYSTEM SET track_functions = '" + value + "'")
      } else await db.query('ALTER SYSTEM RESET track_functions')
      state.restored = await reloadAndRead(state.before.setting.setting)
      if (state.before.autoEntries.length === 0 && state.restored.autoEntries.length !== 0 ||
          state.restored.setting.source !== state.before.setting.source) throw Error('LOCAL_MEASUREMENT_RESTORE_SOURCE_DRIFT')
      state.phase = 'restored'; state.restoredAt = new Date().toISOString(); await persist(); console.log(JSON.stringify(state))
    }
  }
} finally { await db.end() }
