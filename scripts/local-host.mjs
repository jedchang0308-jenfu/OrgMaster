import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readBinding, acquireDataService, releaseDataService } from '@jenfu/local-data-service'
import pg from 'pg'
import { resolveLocalHostMode } from './lib/local-host-mode.mjs'
import { createHostControl } from './lib/local-host-control.mjs'
import { checkHostAuth } from './lib/local-host-health.mjs'
const shutdown = new AbortController()
// This channel exists only on the ChildProcess handle retained by its launcher.
// No HTTP endpoint, port lookup or listener adoption can request this shutdown.
const parentIpc = process.connected === true
const onParentMessage = message => {
 if (parentIpc && process.connected && message === 'shutdown') shutdown.abort()
}
const onParentDisconnect = () => shutdown.abort()
if (parentIpc) {
 process.on('message', onParentMessage)
 process.on('disconnect', onParentDisconnect)
}
const root = fileURLToPath(new URL('../',import.meta.url))
if (process.env.K_SERVICE || process.env.K_REVISION || process.env.NODE_ENV === 'production') throw new Error('LOCAL_HOST_DEVELOPMENT_ONLY')
const args = process.argv.slice(2)
for (let index = 0; index < args.length; index++) {
 if (args[index] === '--config') {
  if (!args[index + 1] || args[index + 1].startsWith('--')) throw new Error('--config requires a JSON path')
  index++
 } else if (!['--integrated', '--standalone', '--help', '--no-browser', '--status', '--stop', '--check-only'].includes(args[index])) {
  throw new Error('Unknown local:host option ' + args[index])
 }
}
const configIndex = args.indexOf('--config')
if (args.includes('--integrated') && args.includes('--standalone')) throw new Error('LOCAL_HOST_MODE_CONFLICT')
const integrated = args.includes('--integrated')
const filename = path.resolve(configIndex >= 0 ? args[configIndex+1] : process.env.ORGMASTER_LOCAL_HOST_CONFIG ||
 path.join(root, integrated ? '.local-host.integrated.local.json' : '.local-host.local.json'))
if (args.includes('--help')) { console.log('npm run dev:local [solo|joint] -- [--config absolute-json] [--status|--stop] [--check-only] [--no-browser]'); process.exit(0) }
if (args.includes('--status') && args.includes('--stop')) throw new Error('Choose --status or --stop')
const config = JSON.parse(readFileSync(filename,'utf8'))
const mode = resolveLocalHostMode(args, config.mode)
const origin = new URL(config.origin)
if (config.format !== 'orgmaster.local-host.v1' || config.origin !== origin.origin || origin.protocol !== 'http:' || !['localhost','127.0.0.1'].includes(origin.hostname)) throw new Error('LOCAL_HOST_CONFIG_INVALID')
const runtimeDatabase = new URL(config.databaseUrl)
if (!['postgres:', 'postgresql:'].includes(runtimeDatabase.protocol) || runtimeDatabase.hostname !== '127.0.0.1' ||
 !/^\/jenfu_local_[a-z0-9_]+$/.test(runtimeDatabase.pathname) || !runtimeDatabase.username || !runtimeDatabase.password ||
 runtimeDatabase.search || runtimeDatabase.hash) throw new Error('LOCAL_HOST_DATABASE_INVALID')
const environment = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(ORGMASTER_|JENFU_|GOOGLE_|FIREBASE_|K_SERVICE|K_REVISION|VITE_JENFU_)/.test(name)))
if (mode === 'integrated') {
 if (!config.environment || config.environment.ORGMASTER_PUBLIC_BASE_URL !== config.origin ||
     config.environment.ORGMASTER_JENFU_SSO_HANDOFF_MODE !== 'on') throw new Error('LOCAL_HOST_INTEGRATED_BINDING_INVALID')
 Object.assign(environment,config.environment)
}
Object.assign(environment,{ NODE_ENV: 'development', JENFU_LOCAL_HOST_MODE: mode, ORGMASTER_LOCAL_HOST_CONFIG: filename,
 ORGMASTER_POSTGRES_URL: config.databaseUrl, ORGMASTER_PERSISTENCE_MODE: 'cloud-sql' })
// Pure configuration validation ends before DB, lease, child or listener setup.
if (args.includes('--check-only')) {
 console.log(JSON.stringify({ configured: true, mode, origin: origin.origin, database: runtimeDatabase.pathname.slice(1) }))
 process.exit(0)
}
const control = await createHostControl({ root, mode, origin: config.origin, signal: shutdown.signal, abort: () => shutdown.abort(),
 command: args.includes('--status') ? 'status' : args.includes('--stop') ? 'stop' : null })
if (!control) process.exit(0)
process.once('SIGINT', () => shutdown.abort())
process.once('SIGTERM', () => shutdown.abort())
try {
for (const name of Object.keys(process.env)) {
 if (!Object.hasOwn(environment,name)) delete process.env[name]
}
Object.assign(process.env,environment)
const { run } = await import('./dev-local.mjs')
const { inspectPortOwnership } = await import('./dev-local-processes.mjs')
const worktreeHash = createHash('sha256').update(root.toLowerCase()).digest('hex').slice(0, 16)
const consumer = 'orgmaster:' + mode + ':' + worktreeHash
let binding
let lease
try {
 if (config.dataServiceBinding) {
  if (!path.isAbsolute(config.dataServiceBinding)) throw new Error('LOCAL_DATA_BINDING_PATH_INVALID')
  binding = await readBinding(config.dataServiceBinding)
  lease = await acquireDataService(binding, { consumer, worktree: root })
  const database = new URL(config.databaseUrl)
  if (Number(database.port || 5432) !== lease.port || !['localhost', '127.0.0.1'].includes(database.hostname)) {
   throw new Error('LOCAL_DATA_SERVICE_TARGET_MISMATCH')
  }
 }
 const database = new pg.Client({ connectionString: config.databaseUrl, connectionTimeoutMillis: 5000 })
 try {
  await database.connect()
  const result = await database.query(`SELECT current_database() name,host(inet_server_addr()) host,
    (SELECT shobj_description(oid,'pg_database') FROM pg_database WHERE datname=current_database()) marker,
    rolsuper OR rolcreaterole OR rolcreatedb OR rolbypassrls OR rolreplication elevated,
    pg_has_role(rolname,'jenfu_orgmaster_migrator','MEMBER') migrator,
    pg_has_role(rolname,'jenfu_orgmaster_runtime','MEMBER') runtime
    FROM pg_roles WHERE rolname=session_user`)
  const target = result.rows[0]
  if (!target || target.elevated || target.migrator || !target.runtime || target.host !== '127.0.0.1' ||
    target.name !== runtimeDatabase.pathname.slice(1) || !target.marker?.startsWith('jenfu.local-principal-bootstrap.v1:')) {
   throw new Error('LOCAL_HOST_RUNTIME_ROLE_INVALID')
  }
 } finally {
  await database.end()
 }
 process.exitCode = shutdown.signal.aborted ? 0 : await run(['--port',origin.port,'--no-browser'], {
  shutdownSignal: shutdown.signal,
  inspectPortOwnership: input => inspectPortOwnership({
   ...input, health: () => checkHostAuth(config.origin, mode),
  }),
 })
} finally {
 try {
  if (lease) await releaseDataService(binding, { consumer, worktree: root, lease: lease.lease })
 } finally {
  if (parentIpc) {
   process.off('message', onParentMessage)
   process.off('disconnect', onParentDisconnect)
   if (process.connected) process.disconnect()
  }
 }
}
} finally { await control() }
