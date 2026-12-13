import { mkdirSync, mkdtempSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll } from 'vitest'
import { randomUUID } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import { isolatedPublicationClient } from '../scripts/lib/dev057-isolated-pdm-publication.mts'
import { ordinaryPdmImpact, pdmPublicationCommand, pdmRevocationCommand, parsePdmPublicationReceipt,
  parsePdmRevocationReceipt } from '../scripts/lib/orgmaster-pdm-revocation-wire.mts'
import { publishAfterOrgmasterPdmRevocation } from '../scripts/lib/orgmaster-pdm-publication.mts'

const operation = { operationId: randomUUID(), baselineVersion: '5', publicationVersion: '6', principalIds: ['recipient'] }
const event = randomUUID()
const accounts = [['employee-1', 'human_personal', 'issuer', 'subject']]
const prior = [[null, null, accounts, []]]
const next = [[null, '2027-01-01', accounts, [['role']]], ['2027-01-01', null, accounts, []]]
const binding = { db: 'dev014_' + 'a'.repeat(20), port: 21201, host: '127.0.0.1' }
const temp = mkdtempSync(join(tmpdir(), 'orgmaster-dev014-disposable-pg-'))
const dataRoot = join(temp, 'cluster')
mkdirSync(dataRoot)
afterAll(() => { rmdirSync(dataRoot); rmdirSync(temp) })
const handle = { dataRoot, targetClass: 'task-owned-local', ...binding, databaseName: binding.db,
  client: { query: vi.fn(async (sql: string) => ({ rows: sql.startsWith('SHOW') ? [{ data_directory: dataRoot }] : [binding] })) } as any }

it('limits the opt-in to a verified local cluster and the two disposable database forms', async () => {
  for (const databaseName of ['jenfu_local_other', 'jenfu_local_dev014_abcdef', 'jenfu_prod']) {
    await expect(isolatedPublicationClient({ ...handle, databaseName }, {} as any, vi.fn())).rejects.toThrow()
  }
  const db = 'jenfu_local_' + binding.db
  const data = (directory: string) => ({ ...handle, databaseName: db, client: {
    query: vi.fn(async (sql: string) => ({ rows: sql.startsWith('SHOW') ? [{ data_directory: directory }] : [{ ...binding, db }] })),
  } as any })
  await expect(isolatedPublicationClient(data(temp), {} as any, vi.fn())).rejects.toThrow()
  await expect(isolatedPublicationClient(data(dataRoot), {} as any, vi.fn())).resolves.toBeDefined()
})

it('allows changes of role and delegation intervals only for identical account timelines', () => {
  expect(ordinaryPdmImpact([['recipient', prior, next]])).toBe(true)
  expect(ordinaryPdmImpact([['recipient', next, prior]])).toBe(true)
  for (const after of [null, [], [[null, null, [], []]], [[null, '2027-01-01', accounts, []]],
    [[null, null, [['different']], []]]]) {
    expect(ordinaryPdmImpact([['recipient', prior, after]])).toBe(false)
  }
})

it('separates v1 and v2 digests, receipts and preservation proof', () => {
  const v1 = pdmRevocationCommand(operation, event, 'prepare')
  const v2 = pdmPublicationCommand(operation, event, 'prepare')
  expect(v2.digest).not.toEqual(v1.digest)
  const common = { eventId: event, operationId: operation.operationId, phase: 'prepare', appliedAt: new Date().toISOString(), receiptId: randomUUID() }
  const revoked = { ...common, contractVersion: 'ai-pdm.session-revocation-receipt.v1', digest: v1.digest }
  const preserved = { ...common, contractVersion: 'ai-pdm.session-publication-receipt.v2', digest: v2.digest, sessionsPreserved: true }
  expect(() => parsePdmRevocationReceipt(preserved, v1)).toThrow()
  for (const bad of [revoked, { ...preserved, sessionsPreserved: false }, { ...preserved, digest: v1.digest },
    { ...preserved, eventId: randomUUID() }, { ...preserved, phase: 'published' }]) {
    expect(() => parsePdmPublicationReceipt(bad, v2)).toThrow()
  }
})

it.each([true, false])('routes only explicitly opted-in assignment publication and recovers a lost prepare, opted in %s', async enabled => {
  const receipts = new Map<string, unknown>(), sent: string[] = []
  const receive = (message: any, preserve: boolean) => {
    const receipt = { eventId: message.eventId, operationId: message.operationId, phase: message.phase,
      digest: message.digest, receiptId: randomUUID(), appliedAt: new Date().toISOString(),
      ...(preserve ? { contractVersion: 'ai-pdm.session-publication-receipt.v2', sessionsPreserved: true }
        : { contractVersion: 'ai-pdm.session-revocation-receipt.v1' }) }
    sent.push(message.contractVersion + '/' + message.phase)
    receipts.set(message.eventId, receipt)
    return receipt
  }
  const v1 = { readback: vi.fn(), dispatch: vi.fn(async command => receive(command, false)) } as any
  const client = await isolatedPublicationClient(handle, v1, async (path, command) => {
    if (path === '/api/internal/pdm-session-publication/v2/readback')
      return receipts.has(command.eventId) ? Response.json(receipts.get(command.eventId)) : new Response(null, { status: 404 })
    expect(path).toBe('/api/internal/pdm-session-publication/v2')
    const receipt = receive(command, true)
    if (command.phase === 'prepare') throw new TypeError('lost reply')
    return Response.json(receipt)
  })
  let applied = false, row: any
  const database = { query: vi.fn(async (sql: string, values: any[]) => {
    if (sql.includes('current_database()')) return { rows: [binding] }
    if (sql.includes('lock_pdm_session_publication')) return { rows: [{ version: applied ? '6' : '5' }] }
    if (sql.includes('read_pdm_session_impact')) return { rows: [{ principal_id: 'recipient', effect: applied ? next : prior }] }
    if (sql.includes('ROLLBACK TO')) applied = false
    if (sql.includes('INSERT INTO orgmaster_core.pdm_session_publication')) {
      row = { operation_id: operation.operationId, prepare_event_id: event, terminal_event_id: randomUUID(),
        owner_delivery: false, principal_ids: values[5], baseline_version: values[3], publication_version: values[4],
        request_hash: values[2], impact_hash: values[6], preserve_sessions: sql.includes('owner_delivery , preserve_sessions') }
    }
    if (sql.includes("decision='published'")) row = { ...row, prepare_receipt: JSON.parse(values[1]), decision: 'published' }
    if (sql.includes('pdm_reviewer_delivery_clear')) return { rows: [{ clear: true }] }
    return { rows: row ? [row] : [] }
  }) }
  await publishAfterOrgmasterPdmRevocation({ actor: 'admin', commandKey: 'test', request: {}, enabled: true,
    client, assignmentPublication: enabled, transaction: run => run(), database: () => database as never,
    deliveryDatabase: () => database as never, write: async () => { applied = true } })
  const expected = enabled ? 'jenfu.pdm-session-publication.v2' : 'jenfu.pdm-session-revocation.v1'
  expect(sent).toEqual([expected + '/prepare', expected + '/published'])
})
