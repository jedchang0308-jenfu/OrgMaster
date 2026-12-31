import { randomUUID } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import { publishAfterOrgmasterPdmRevocation, type Client } from '../scripts/lib/orgmaster-pdm-publication.mts'

function attempt(overrides = {}, recover = true, fail = false) {
  const prior = { expired: true, decision: null, operation_id: randomUUID(), principal_ids: ['principal-test-02'],
    baseline_version: '51', publication_version: '52', prepare_event_id: randomUUID(), terminal_event_id: randomUUID(), ...overrides }
  const events: string[] = []
  let scans = 0
  const database = { query: vi.fn(async (sql: string) => {
    if (sql.includes('lock_pdm')) return { rows: [{ version: scans ? '54' : '53' }] }
    if (sql.includes('read_pdm')) return { rows: [{ principal_id: prior.principal_ids[0], effect: scans++ > 0 }] }
    if (sql.includes('principal_ids &&')) return { rows: [prior], rowCount: 1 }
    if (sql.includes('SET decision')) events.push('cancel')
    if (sql.includes('SET terminal_receipt')) events.push('receipt')
    return { rows: [], rowCount: 1 }
  }) }
  const client: Client = { readback: async () => null, dispatch: async message => {
    events.push(message.phase)
    if (fail) throw Error('offline')
    return { contractVersion: 'ai-pdm.session-revocation-receipt.v1', eventId: message.eventId,
      operationId: message.operationId, phase: message.phase, digest: message.digest,
      receiptId: randomUUID(), appliedAt: new Date().toISOString() }
  } }
  const run = () => publishAfterOrgmasterPdmRevocation({ actor:'owner', commandKey:'assign', request:{},
    client, enabled:true, recoverExpiredOverlap:recover, database:()=>database as never, deliveryDatabase:()=>database as never,
    transaction: async callback => { const result = await callback(); events.push('commit'); return result },
    write: async () => { events.push('plan'); return 'ok' } })
  return { run, events }
}

it('commits cancellation and verifies the terminal receipt before replanning', async () => {
  const f = attempt()
  expect(await f.run()).toBe('ok')
  expect(f.events).toEqual(['plan','cancel','commit','prepare','cancelled','receipt','plan','commit'])
})
it.each([{expired:false},{owner_delivery:true},{preserve_sessions:true},{decision:'published'}])('keeps protected overlap %j', async prior => {
  const f = attempt(prior)
  await expect(f.run()).rejects.toThrow('PDM_PUBLICATION_PENDING')
  expect(f.events).toEqual(['plan'])
})
it('stops on failed delivery', async () => {
  const f = attempt({}, true, true)
  await expect(f.run()).rejects.toThrow('PDM_PUBLICATION_PENDING')
  expect(f.events).toEqual(['plan','cancel','commit','prepare'])
})
it('keeps recovery opt-in', async () => {
  const f = attempt({}, false)
  await expect(f.run()).rejects.toThrow('PDM_PUBLICATION_PENDING')
  expect(f.events).toEqual(['plan'])
})

it('rechecks only the original published receipt after lifecycle delivery', async () => {
  const {finishPublishedPdmCommand} = await import('../scripts/lib/orgmaster-pdm-publication.mts')
  const query = vi.fn().mockResolvedValueOnce({rows:[{decision:'published',principal_ids:['p']}]})
    .mockResolvedValueOnce({rows:[{clear:false}]})
  const dispatch = vi.fn()
  await expect(finishPublishedPdmCommand({query} as never, {dispatch,readback:vi.fn()}, 'owner', 'operation'))
    .rejects.toThrow('PDM_PUBLICATION_PENDING')
  expect(query.mock.calls[0][0]).toContain("command_key=$2 AND decision='published'")
  expect(query.mock.calls[0][1]).toEqual(['owner','operation'])
  expect(query.mock.calls[1][0]).toContain('pdm_reviewer_delivery_clear_v1')
  expect(dispatch).not.toHaveBeenCalled()
})
