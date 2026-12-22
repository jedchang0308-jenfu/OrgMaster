import { parseNoticeCommand, verifyNoticeIntent, applyNoticeCommand } from './lib/dev025-release-notice-job.mjs'
import { sha256 } from './lib/dev012-production-migration-runner.mjs'
import { createServer } from 'node:http'
import { tsImport } from 'tsx/esm/api'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { startDisposablePostgres } from './lib/dev014-disposable-postgres.mjs'
import { releaseNoticeEntry, RELEASE_NOTICE_ENTRY } from './lib/dev025-release-notice-append.mjs'
import { changeNotice, noticeGeneration } from './lib/release-notice-owner.mjs'

test('notice DDL, runtime projection and release-scoped compare-and-set on a disposable PostgreSQL cluster', async t => {
  const db = await startDisposablePostgres({ purpose: 'DEV025 isolated release notice' })
  t.after(async () => {
    const cleanup = await db.cleanup()
    assert.ok(cleanup.clusterStopped && cleanup.portReleased && cleanup.tempRemoved)
  })
  t.diagnostic('PostgreSQL ' + db.serverVersion + ' on task-owned loopback port ' + db.port)
  const c = db.client
  const table = 'orgmaster_core.release_notice_v1'
  await c.query(`CREATE ROLE jenfu_orgmaster_migrator NOLOGIN;
    CREATE ROLE jenfu_orgmaster_runtime NOLOGIN;
    CREATE SCHEMA orgmaster_core AUTHORIZATION jenfu_orgmaster_migrator;
    GRANT USAGE ON SCHEMA orgmaster_core TO jenfu_orgmaster_runtime`)
  const entry = releaseNoticeEntry(readFileSync(RELEASE_NOTICE_ENTRY.path))
  const sql = Buffer.from(entry.sqlBase64, 'base64').toString('utf8')
  const { queryReleaseNotice } = await tsImport('../server/orgmasterPersistenceRepository.ts', import.meta.url)
  const { serviceStatus } = await tsImport('../server/serviceStatus.ts', import.meta.url)
  assert.equal(await queryReleaseNotice(c), null)
  await c.query('BEGIN')
  await c.query(sql)
  await c.query('ROLLBACK')
  assert.equal(await queryReleaseNotice(c), null)
  await c.query('BEGIN')
  await c.query(sql)
  await c.query('COMMIT')
  await c.query('SET ROLE jenfu_orgmaster_migrator')
  assert.equal(await noticeGeneration(c), 0)
  const other = new pg.Client({ host: db.host, port: db.port, database: db.databaseName, user: 'postgres' })
  await other.connect()
  try {
    await other.query('SET ROLE jenfu_orgmaster_migrator')
    const iso = ms => new Date(Date.now() + ms).toISOString()
    const schedule = { action: 'schedule', generation: 0, eventId: randomUUID(), scope: 'writes',
      startsAt: iso(600000), expiresAt: iso(900000) }
    const release = 'a'.repeat(64), foreign = 'b'.repeat(64)
    const race = await Promise.allSettled([changeNotice(c, release, schedule), changeNotice(other, release, schedule)])
    assert.equal(race.filter(r => r.status === 'fulfilled' && r.value === 1).length, 1)
    assert.equal(race.filter(r => r.status === 'rejected' && r.reason.message === 'NOTICE_CONFLICT').length, 1)
    const cancel = { action: 'cancel', eventId: schedule.eventId, generation: 1 }
    const extend = { ...schedule, action: 'reschedule', scope: 'all', expiresAt: iso(1200000), generation: 1 }
    await assert.rejects(changeNotice(c, foreign, cancel), /NOTICE_CONFLICT/)
    await assert.rejects(changeNotice(c, foreign, extend), /NOTICE_CONFLICT/)
    await assert.rejects(changeNotice(c, release, { ...extend, eventId: randomUUID() }), /NOTICE_CONFLICT/)
    await assert.rejects(changeNotice(c, release, { ...schedule, generation: 1, eventId: randomUUID() }), /NOTICE_CONFLICT/)
    assert.equal(await changeNotice(c, release, extend), 2)
    await assert.rejects(changeNotice(c, release, cancel), /NOTICE_CONFLICT/)
    await other.query('SET ROLE jenfu_orgmaster_runtime')
    const server = createServer(serviceStatus(db.taskRoot, () => queryReleaseNotice(other)))
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    t.after(() => { server.closeAllConnections(); server.close() })
    const status = async () => (await fetch('http://127.0.0.1:' + server.address().port + '/api/service-status')).json()
    const row = await status()
    assert.deepEqual(row, { state: 'scheduled', version: 1, eventId: schedule.eventId, scope: 'all',
      startsAt: schedule.startsAt, expiresAt: extend.expiresAt, updatedAt: new Date(row.updatedAt).toISOString() })
    assert.ok(Date.parse(row.startsAt) > Date.now() + 540000)
    for (const query of [`SELECT owner_ref FROM ${table}`, `SELECT generation FROM ${table}`,
      `UPDATE ${table} SET scope='all'`, `DELETE FROM ${table}`, `INSERT INTO ${table} DEFAULT VALUES`])
      await assert.rejects(other.query(query), { code: '42501' })
    assert.equal(await changeNotice(c, release, { ...cancel, generation: 2 }), 3)
    assert.equal((await status()).state, 'ready')
    await assert.rejects(changeNotice(c, release, { ...schedule, generation: 3, expiresAt: iso(90000000) }), { code: '23514' })
    assert.equal(await noticeGeneration(c), 3)
    const short = { ...schedule, eventId: randomUUID(), generation: 3, startsAt: iso(-1000), expiresAt: iso(500) }
    assert.equal(await changeNotice(c, release, short), 4)
    assert.equal((await status()).state, 'ready')
    await c.query('SELECT pg_sleep(0.6)')
    assert.equal((await status()).state, 'ready')
    await assert.rejects(changeNotice(c, release, { ...extend, generation: 4, eventId: short.eventId }), /NOTICE_CONFLICT/)
    assert.equal(await changeNotice(c, foreign, { ...schedule, generation: 4, eventId: randomUUID() }), 5)
    await changeNotice(c, foreign, {action:'cancel',generation:5,eventId:(await status()).eventId})
    const releaseId = 'ORGMASTER-REL-20261222013108477-AAAAAAA'
    const intent = {schemaVersion:'jenfu.dev040.orgmaster-release-intent.v2',ownerApplicationId:'orgmaster',
      releaseId,sourceRevision:'a'.repeat(40),deadlineAt:iso(1800000)}
    const bytes = Buffer.from(JSON.stringify(intent))
    const args = ['--operation-mode','DEV025_NOTICE',releaseId,sha256(bytes)]
    const invoke = (...parts) => {
      const command = parseNoticeCommand([...args,...parts])
      verifyNoticeIntent(command,bytes)
      return applyNoticeCommand(c,command)
    }
    assert.throws(() => invoke('read','--sql'), /NOTICE_ARGUMENT_INVALID/)
    assert.throws(() => invoke('schedule','6',schedule.eventId,'all',iso(-1),iso(1000)), /NOTICE_WINDOW_INVALID/)
    assert.throws(() => invoke('schedule','6',schedule.eventId,'all',iso(1000),iso(1900000)), /NOTICE_WINDOW_INVALID/)
    assert.throws(() => verifyNoticeIntent(parseNoticeCommand([...args,'read']),Buffer.from('{}')), /NOTICE_INTENT_DIGEST_INVALID/)
    assert.equal((await invoke('read')).generation,'6')
    assert.equal((await invoke('schedule','6',schedule.eventId,'writes',schedule.startsAt,schedule.expiresAt)).owned,true)
    assert.equal((await status()).scope,'writes')
    assert.equal((await invoke('reschedule','7',schedule.eventId,'all',iso(700000),extend.expiresAt)).generation,'8')
    assert.equal((await status()).scope,'all')
    await assert.rejects(invoke('cancel','7',schedule.eventId),/NOTICE_CONFLICT/)
    assert.equal((await invoke('cancel','8',schedule.eventId)).generation,'9')
    assert.equal((await status()).state,'ready')
  } finally { await other.end() }
})
