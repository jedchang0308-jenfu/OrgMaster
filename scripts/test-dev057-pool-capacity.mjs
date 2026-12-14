// Node 24, PG18. No external target or role is accepted by this probe.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { closeOrgmasterDatabase, createOrgmasterDatabase } from '../server/orgmasterDatabase.ts'
import { createDisposablePostgresManager } from './lib/dev014-disposable-postgres.mjs'

assert.ok(!process.env.K_SERVICE && !process.env.K_REVISION && process.env.ORGMASTER_DEPLOYMENT_ENV !== 'production')
const file = resolve('output/dev057-login-performance', 'pool-' + Date.now(), 'result.json')
await mkdir(resolve(file, '..'), { recursive: true })
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const report = {
  scope: 'isolated synthetic pool only', status: 'FAILED', node: process.version,
  source: git('rev-parse', 'HEAD'), dirty: !!git('status', '--porcelain'),
  inputs: {}, phases: [], started: new Date().toISOString(),
}
for (const path of ['server/orgmasterDatabase.ts', 'scripts/test-dev057-pool-capacity.mjs',
  'config/release/dev040-orgmaster-independent-production-v3.json']) {
  report.inputs[path] = createHash('sha256').update(await readFile(path)).digest('hex')
}
const profile = JSON.parse(await readFile('config/release/dev040-orgmaster-independent-production-v3.json', 'utf8'))
assert.equal(profile.runtime.poolMax, 6)
assert.equal(profile.runtime.maxInstances, 1)
// Leave headroom beyond six application slots, the observer and PG's three
// reserved connections. An over-budget client must be visible to this probe.
const manager = createDisposablePostgresManager({ maxConnections: 12 })
const handle = await manager.startDisposablePostgres({ purpose: 'DEV-057 isolated runtime pool' })
const observer = handle.client
console.log(file)
try {
  assert.equal(handle.targetClass, 'task-owned-local')
  assert.match(handle.serverVersion, /^18\./)
  assert.equal(handle.host, '127.0.0.1')
  assert.match(handle.databaseName, /^dev014_[0-9a-f]{20}$/)
  const check = (await observer.query(`SELECT current_database() db, inet_server_port() port,
    host(inet_server_addr()) host, current_setting('data_directory') dir`)).rows[0]
  assert.deepEqual([check.db, check.host, check.port, await realpath(check.dir)],
    [handle.databaseName, handle.host, handle.port, await realpath(handle.dataRoot)])
  report.postgres = handle.serverVersion
  report.cluster = (await observer.query(`SELECT current_setting('max_connections')::int AS capacity,
    current_setting('superuser_reserved_connections')::int AS reserved`)).rows[0]
  assert.ok(report.cluster.capacity - report.cluster.reserved - 1 > 6)
  // The sole observer is outside the application budget. All other connections
  // must come through the production factory under this disposable login.
  await observer.query('CREATE ROLE synthetic_runtime LOGIN')
  const url = `postgresql://synthetic_runtime@127.0.0.1:${handle.port}/${handle.databaseName}`
  const env = { ORGMASTER_DEPLOYMENT_ENV: 'production', ORGMASTER_POSTGRES_POOL_MAX: String(profile.runtime.poolMax) }
  const runtime = () => createOrgmasterDatabase(url, env)
  const pool = runtime()
  const inventory = async () => (await observer.query(`SELECT count(*)::int clients,
    count(*) FILTER (WHERE xact_start IS NOT NULL)::int transactions
    FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid()`)).rows[0]
  const deadlocks = async () => Number((await observer.query(
    'SELECT deadlocks FROM pg_stat_database WHERE datname=current_database()')).rows[0].deadlocks)
  const before = await deadlocks()
  report.cold = await inventory()
  assert.equal(report.cold.clients, 0)
  const wave = async (name, count) => {
    const cpu = process.cpuUsage(), start = performance.now()
    const phase = { name, count, peak: 0, queuePeak: 0, errors: [], samplesMs: [] }
    report.phases.push(phase)
    const outcomes = await Promise.allSettled(Array.from({ length: count }, async () => {
      const at = performance.now()
      assert.equal(runtime(), pool)
      const pending = pool.query('SELECT pg_sleep(0.01), 1 AS ok')
      phase.peak = Math.max(phase.peak, pool.totalCount)
      phase.queuePeak = Math.max(phase.queuePeak, pool.waitingCount)
      assert.equal((await pending).rows[0].ok, 1)
      phase.peak = Math.max(phase.peak, pool.totalCount)
      phase.samplesMs.push(performance.now() - at)
    }))
    phase.elapsedMs = performance.now() - start
    const usage = process.cpuUsage(cpu)
    phase.nodeCpuMs = (usage.user + usage.system) / 1000
    phase.errors = outcomes.filter(x => x.status === 'rejected').map(x =>
      x.reason?.code ?? (/timeout/i.test(x.reason?.message) ? 'TIMEOUT' : 'ERROR'))
    phase.samplesMs.sort((a, b) => a - b)
    phase.p95 = phase.samplesMs[Math.ceil(count * .95) - 1]
    phase.p99 = phase.samplesMs[Math.ceil(count * .99) - 1]
    assert.deepEqual(phase.errors, [])
    assert.equal(phase.peak, Math.min(count, 6))
    assert.equal(pool.idleCount, pool.totalCount)
    assert.equal(pool.waitingCount, 0)
  }
  await wave('cold', 1)
  await wave('parallel', 10)
  await wave('spike', profile.runtime.concurrency)
  const held = []
  try {
    for (let i = 0; i < 6; i++) held.push(await pool.connect())
    report.saturated = await inventory()
    assert.equal(report.saturated.clients, 6)
    assert.throws(() => createOrgmasterDatabase(url, { ...env, ORGMASTER_POSTGRES_POOL_MAX: '7' }), /POOL_MAX_INVALID/)
    assert.throws(() => createOrgmasterDatabase(url, { ...env, ORGMASTER_POSTGRES_POOL_MAX: '5' }), /POOL_CONFIG_CHANGED/)
    const client = held[0]
    await client.query('BEGIN')
    await client.query('CREATE TEMP TABLE rollback_probe (id integer)')
    await assert.rejects(client.query('SELECT 1/0'), { code: '22012' })
    await client.query('ROLLBACK')
    assert.equal((await client.query("SELECT to_regclass('pg_temp.rollback_probe') AS probe")).rows[0].probe, null)
    report.rollback = true
  } finally { for (const client of held) client.release() }
  await wave('reuse', 6)
  report.returned = { ...await inventory(), idle: pool.idleCount, waiting: pool.waitingCount }
  assert.deepEqual(report.returned, { clients: 6, transactions: 0, idle: 6, waiting: 0 })
  const last = await pool.connect()
  const closing = closeOrgmasterDatabase()
  try { assert.throws(runtime, /POOL_DRAINING/) } finally { last.release() }
  await closing
  for (let i = 0; i < 40; i++) {
    report.closed = await inventory()
    if (!report.closed.clients) break
    await delay(25)
  }
  assert.equal(report.closed.clients, 0)
  report.deadlocks = await deadlocks() - before
  assert.equal(report.deadlocks, 0)
  report.status = 'PASS'
} finally {
  try { await closeOrgmasterDatabase() } finally {
    report.cleanup = await handle.cleanup()
    report.finished = new Date().toISOString()
    const ok = ['clientClosed','clusterStopped','portReleased','tempRemoved','pathConfined'].every(k => report.cleanup[k])
    if (!ok) report.status = 'FAILED'
    await writeFile(file, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' })
    assert.ok(ok)
  }
}
