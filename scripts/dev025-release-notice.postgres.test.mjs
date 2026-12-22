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
  const projection = `SELECT event_id, scope, starts_at, updated_at, least(expires_at, statement_timestamp()+interval '90 seconds') AS expires_at
    FROM ${table} WHERE expires_at > statement_timestamp()`
  await assert.rejects(c.query(projection), { code: '42P01' })
  await c.query('BEGIN')
  await c.query(sql)
  await c.query('ROLLBACK')
  await assert.rejects(c.query(projection), { code: '42P01' })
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
      startsAt: iso(60000), expiresAt: iso(360000) }
    const release = 'a'.repeat(64), foreign = 'b'.repeat(64)
    const race = await Promise.allSettled([changeNotice(c, release, schedule), changeNotice(other, release, schedule)])
    assert.equal(race.filter(r => r.status === 'fulfilled' && r.value === 1).length, 1)
    assert.equal(race.filter(r => r.status === 'rejected' && r.reason.message === 'NOTICE_CONFLICT').length, 1)
    const cancel = { action: 'cancel', eventId: schedule.eventId, generation: 1 }
    const extend = { ...schedule, action: 'reschedule', scope: 'all', expiresAt: iso(420000), generation: 1 }
    await assert.rejects(changeNotice(c, foreign, cancel), /NOTICE_CONFLICT/)
    await assert.rejects(changeNotice(c, foreign, extend), /NOTICE_CONFLICT/)
    await assert.rejects(changeNotice(c, release, { ...extend, eventId: randomUUID() }), /NOTICE_CONFLICT/)
    await assert.rejects(changeNotice(c, release, { ...schedule, generation: 1, eventId: randomUUID() }), /NOTICE_CONFLICT/)
    assert.equal(await changeNotice(c, release, extend), 2)
    await assert.rejects(changeNotice(c, release, cancel), /NOTICE_CONFLICT/)
    await other.query('SET ROLE jenfu_orgmaster_runtime')
    const row = (await other.query(projection)).rows[0]
    assert.equal(row.event_id, schedule.eventId)
    assert.equal(row.scope, 'all')
    assert.ok(row.expires_at < new Date(extend.expiresAt))
    for (const query of [`SELECT owner_ref FROM ${table}`, `SELECT generation FROM ${table}`,
      `UPDATE ${table} SET scope='all'`, `DELETE FROM ${table}`, `INSERT INTO ${table} DEFAULT VALUES`])
      await assert.rejects(other.query(query), { code: '42501' })
    assert.equal(await changeNotice(c, release, { ...cancel, generation: 2 }), 3)
    assert.equal((await other.query(projection)).rowCount, 0)
    await assert.rejects(changeNotice(c, release, { ...schedule, generation: 3, expiresAt: iso(90000000) }), { code: '23514' })
    assert.equal(await noticeGeneration(c), 3)
    const short = { ...schedule, eventId: randomUUID(), generation: 3, startsAt: iso(-1000), expiresAt: iso(500) }
    assert.equal(await changeNotice(c, release, short), 4)
    await c.query('SELECT pg_sleep(0.6)')
    assert.equal((await other.query(projection)).rowCount, 0)
    await assert.rejects(changeNotice(c, release, { ...extend, generation: 4, eventId: short.eventId }), /NOTICE_CONFLICT/)
    assert.equal(await changeNotice(c, foreign, { ...schedule, generation: 4, eventId: randomUUID() }), 5)
  } finally { await other.end() }
})
