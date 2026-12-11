import test from 'node:test'
import assert from 'node:assert/strict'
import { configureStagingPdmPublication as configure, STAGING_PDM_CONTROL as target, stagingPdmOperationSha256 as operationSha } from './dev024-staging-pdm-publication-owner.mjs'

const now = Date.parse('2026-12-11T01:00:00Z')
const claims = () => ({ iss: 'https://accounts.google.com', aud: target.audience, sub: '106752914849273100296',
  email: target.login + '.gserviceaccount.com', email_verified: true, iat: now / 1000, exp: now / 1000 + 3600 })
const input = (database, more = {}) => ({ database, projectId: target.projectId, sourceRevision: target.runtimeSource,
  ownerClaims: claims(), deadlineAt: new Date(now + 240_000).toISOString(), now, ...more })
class Database {
  constructor() {
    this.identity = { db: target.database, login: target.login, version: target.version, marker: target.marker, migrator: true, runtime: false }
    this.state = { enabled: false, revision: '0', operation_sha256: null }
    this.admin = [{ effective_root_count: '1', administration_version: '2', recovery_required: false }]
    this.original = [{ decision: 'cancelled', terminal_received: true }]
    this.pending = '0'; this.calls = []; this.transitions = 0
  }
  async query(sql, values = []) {
    const q = sql.replace(/\s+/g, ' ').trim(); this.calls.push(q)
    if (q.startsWith('BEGIN')) { this.snapshot = structuredClone(this.state); return { rows: [] } }
    if (q === 'ROLLBACK') { this.state = this.snapshot; return { rows: [] } }
    if (q === 'COMMIT' || q.startsWith('SET LOCAL')) return { rows: [] }
    if (q.startsWith('SELECT current_database')) return { rows: [this.identity] }
    if (q.includes('FROM orgmaster_core.schema_migrations')) return { rows: [
      { version: 'dev057-orgmaster-056', checksum: 'b3b20950b25d8960a491b8dae2601b5d252909b0a39cef901eedd458b199cb32' },
      { version: 'dev057-orgmaster-057', checksum: 'cf6483689047ff30b37ce60f91e3a3f75914794597d7bdf274a5ffe830e3571a' },
    ] }
    if (q.startsWith('SELECT decision')) { assert.deepEqual(values, [target.originalOperation, target.originalCommand]); return { rows: this.original } }
    if (q.includes('read_administration_state_v1')) return { rows: structuredClone(this.admin) }
    if (q.startsWith('SELECT enabled')) return { rows: [{ ...this.state }] }
    if (q.startsWith('SELECT count')) return { rows: [{ pending: this.pending }] }
    if (q.includes('transition_pdm_session_publication_v1')) {
      assert.deepEqual(values.slice(0, 3), ['0', true, operationSha]); this.transitions++
      this.state = { enabled: true, revision: '1', operation_sha256: operationSha }
      return { rows: [{ state: { enabled: true, revision: this.badReadback ? '99' : '1', operationSha256: operationSha } }] }
    }
    throw new Error('UNEXPECTED_SQL:' + q)
  }
}

test('plan is read only and requires the original operation terminal receipt', async () => {
  const db = new Database(); const result = await configure(input(db))
  assert.equal(result.status, 'READY'); assert.equal(db.transitions, 0)
  assert.equal(db.calls[0], 'BEGIN READ ONLY'); assert.equal(db.calls.at(-1), 'ROLLBACK')
})
test('enable uses one native transition and a repeated committed command is read back', async () => {
  const db = new Database(); const before = structuredClone(db.admin)
  assert.equal((await configure(input(db, { action: 'enable' }))).status, 'ENABLED')
  assert.equal((await configure(input(db, { action: 'enable' }))).status, 'PRESENT')
  assert.equal(db.transitions, 1); assert.deepEqual(db.admin, before)
  assert.equal(db.calls.some(q => /^(UPDATE|INSERT|DELETE|ALTER|CREATE)/.test(q)), false)
})
test('production database and runtime membership are refused before any transition', async () => {
  for (const changed of [{ db: 'jenfu_prod' }, { runtime: true }, { login: 'unowned' }]) {
    const db = new Database(); Object.assign(db.identity, changed)
    await assert.rejects(configure(input(db)), /TARGET_INVALID/); assert.equal(db.transitions, 0)
  }
})
test('runtime provider subject cannot borrow the owner operator', async () => {
  const db = new Database()
  await assert.rejects(configure(input(db, { ownerClaims: { ...claims(), sub: '115705907875929824238' } })), /OWNER_INVALID/)
  assert.equal(db.calls.length, 0)
})
test('expired, unbounded or foreign-source inputs do not open a transaction', async () => {
  for (const changed of [{ deadlineAt: new Date(now).toISOString() }, { deadlineAt: new Date(now + 300_001).toISOString() }, { projectId: 'jenfu-platform-prod' }, { sourceRevision: '0'.repeat(40) }]) {
    const db = new Database(); await assert.rejects(configure(input(db, changed)), /INPUT_INVALID/); assert.equal(db.calls.length, 0)
  }
})
test('unacknowledged original cancellation and any pending delivery block enablement', async () => {
  for (const change of [db => { db.original[0].terminal_received = false }, db => { db.pending = '1' }]) {
    const db = new Database(); change(db)
    await assert.rejects(configure(input(db, { action: 'enable' })), /ORIGINAL_NOT_TERMINAL|PENDING_DELIVERY/)
    assert.equal(db.transitions, 0); assert.equal(db.calls.at(-1), 'ROLLBACK')
  }
})
test('an independent control version is not overwritten', async () => {
  const db = new Database(); db.state.revision = '2'
  await assert.rejects(configure(input(db, { action: 'enable' })), /REVISION_CONFLICT/); assert.equal(db.transitions, 0)
})
test('invalid native result rolls back and cannot be reported enabled', async () => {
  const db = new Database(); db.badReadback = true
  await assert.rejects(configure(input(db, { action: 'enable' })), /READBACK_INVALID/)
  assert.equal(db.state.enabled, false); assert.equal(db.calls.at(-1), 'ROLLBACK')
})
