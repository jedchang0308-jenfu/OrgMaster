import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as database from './orgmasterDatabase'
import { readCurrentGovernanceArtifact, readPersistenceArtifact, withPersistenceTransaction } from './orgmasterPersistenceRepository'

const input = { artifactKind: 'governance' as const, artifactKey: 'orgmaster-governance.v3.json', localPath: '' }
const row = { rowCount: 1, rows: [{ artifact_kind: 'governance', payload: { schemaVersion: 3 } }] }
const reset = { code: 'ECONNRESET' }
let query = vi.fn()
beforeEach(() => {
  query = vi.fn()
  vi.stubEnv('ORGMASTER_PERSISTENCE_MODE', 'cloud-sql')
  vi.stubEnv('ORGMASTER_POSTGRES_URL', 'mock')
  vi.spyOn(database, 'createOrgmasterDatabase').mockReturnValue({ query, end: vi.fn() })
})
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.useRealTimers() })

it('reads the complete document while a prior schema lacks the compact reader and probes again on demand', async () => {
  vi.useFakeTimers()
  query.mockRejectedValueOnce({ code: '42883' }).mockResolvedValueOnce(row)
    .mockResolvedValueOnce({ rowCount: 1, rows: [{ document: {}, revision: 'a'.repeat(64) }] })
  expect(await readCurrentGovernanceArtifact()).toBeNull()
  expect(await readCurrentGovernanceArtifact()).toBeNull()
  expect((await readPersistenceArtifact(input)).payload.schemaVersion).toBe(3)
  vi.advanceTimersByTime(60_001)
  expect((await readCurrentGovernanceArtifact())?.revision).toBe('a'.repeat(64))
  expect(query).toHaveBeenCalledTimes(3)
})
it('recovers one dropped standalone SELECT with a fresh authoritative read', async () => {
  query.mockRejectedValueOnce(reset).mockResolvedValueOnce(row)
  expect((await readPersistenceArtifact(input)).payload.schemaVersion).toBe(3)
  expect(query).toHaveBeenCalledTimes(2)
})
it.each([['ECONNRESET', 2], ['42501', 1], ['57014', 1]] as const)('fails closed on %s', async (code, count) => {
  query.mockRejectedValue({ code })
  await expect(readPersistenceArtifact(input)).rejects.toThrow('PERSISTENCE_READ_FAILED')
  expect(query).toHaveBeenCalledTimes(count)
})
it('does not repeat a read in an owned transaction', async () => {
  const client = { query: vi.fn().mockResolvedValueOnce({}).mockRejectedValueOnce(reset).mockResolvedValueOnce({}), release: vi.fn() }
  vi.mocked(database.createOrgmasterDatabase).mockReturnValue(Object.assign({ query, end: vi.fn() }, { connect: async () => client }))
  await expect(withPersistenceTransaction(() => readPersistenceArtifact(input))).rejects.toThrow('PERSISTENCE_READ_FAILED')
  expect(client.query.mock.calls.map(([sql]) => sql.split(' ')[0])).toEqual(['BEGIN', 'SELECT', 'ROLLBACK'])
  expect(client.release).toHaveBeenCalledOnce()
})
