import { expect, it, vi } from 'vitest'
import { publishAfterOrgmasterPdmRevocation } from '../scripts/lib/orgmaster-pdm-publication.mts'

function fixture(scope: () => Promise<string[] | null>) {
  const events: string[] = [], scans: { kind: string; values: unknown[] }[] = []
  const database = { query: vi.fn(async (sql: string, values: unknown[] = []) => {
    if (sql.includes('lock_pdm_session_publication')) { events.push('lock'); return { rows: [{ version: '7' }] } }
    if (/read_(pdm|fms)_session_impact/.test(sql)) {
      const kind = sql.includes('read_pdm_') ? 'pdm' : 'fms'
      scans.push({ kind, values }); events.push(kind)
    }
    return { rows: [] }
  }) }
  const write = vi.fn(async () => { events.push('write'); return 'applied' })
  const resolveScope = vi.fn(async () => { events.push('scope'); return scope() })
  const run = () => publishAfterOrgmasterPdmRevocation({ actor: 'owner', commandKey: 'refresh', request: {},
    enabled: true, fms: { enabled: true }, client: { readback: vi.fn(), dispatch: vi.fn() } as never,
    transaction: callback => callback(), database: () => database as never, deliveryDatabase: () => database as never,
    write, impactPrincipals: resolveScope })
  return { run, events, scans, write, resolveScope }
}
it('freezes one owner scope after the publication lock for both PDM/FMS before and after the write', async () => {
  const f = fixture(async () => ['affected-principal'])
  expect(await f.run()).toBe('applied')
  expect(f.resolveScope).toHaveBeenCalledOnce()
  expect(f.events).toEqual(['lock', 'scope', 'pdm', 'fms', 'write', 'pdm', 'fms'])
  expect(f.scans.map(scan => [scan.kind, scan.values[1]])).toEqual([
    ['pdm', ['affected-principal']], ['fms', ['affected-principal']],
    ['pdm', ['affected-principal']], ['fms', ['affected-principal']],
  ])
})
it('retains complete PDM/FMS evaluation when the owner cannot establish a scope', async () => {
  const f = fixture(async () => null)
  await f.run()
  expect(f.scans).toHaveLength(4)
  expect(f.scans.every(scan => scan.values.length === 1)).toBe(true)
})
it('never performs the write when owner scope resolution fails', async () => {
  const f = fixture(async () => { throw new Error('owner unavailable') })
  await expect(f.run()).rejects.toThrow('owner unavailable')
  expect(f.write).not.toHaveBeenCalled()
  expect(f.scans).toHaveLength(0)
})
