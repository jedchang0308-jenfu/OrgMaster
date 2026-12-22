import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { reconcileOrgmasterPdmPublications, type Database, type Client } from '../scripts/lib/orgmaster-pdm-publication.mts'

it.each(['prepare','cancelled'] as const)('does not starve unrelated %s events or bypass an earlier barrier', async phase => {
  const rows = ['first','second','first','other','lost'].map(id => ({
    operation_id:randomUUID(), baseline_version:'1', publication_version:'2', principal_ids:[id],
    prepare_event_id:randomUUID(), terminal_event_id:randomUUID(), decision:phase === 'prepare' ? null : phase,
  }))
  const attempts: string[] = []
  const database = {async query(sql:string, values?:unknown[]) {
    if (sql.startsWith('SELECT')) {
      expect(sql).not.toContain('LIMIT 2')
      return {rows: sql.includes('owner_delivery AND') === (phase === 'prepare') ? rows : []}
    }
    return {rowCount:values?.[0] === rows[4].operation_id ? 0 : 1}
  }} as Database
  const client:Client = {readback:async()=>null, dispatch:async command => {
    attempts.push(command.operationId)
    if (['first','second'].includes(command.principalIds[0])) throw Error('UNAVAILABLE')
    return { contractVersion:'ai-pdm.session-revocation-receipt.v1', operationId:command.operationId,
      eventId:command.eventId, phase:command.phase, digest:command.digest, receiptId:randomUUID(), appliedAt:new Date().toISOString() }
  }}
  expect(await reconcileOrgmasterPdmPublications(database,client)).toEqual({selected:4, completed:1})
  expect(attempts).not.toContain(rows[2].operation_id)
  expect(attempts).toContain(rows[3].operation_id)
  expect(attempts).toContain(rows[4].operation_id)
})
