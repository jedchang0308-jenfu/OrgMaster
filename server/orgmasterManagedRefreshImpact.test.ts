import { expect, it, vi } from 'vitest'
import { readManagedRefreshImpactPrincipals } from './orgmasterManagedRefreshImpact'

const key = { directoryCustomerId: 'immutable-customer', directoryUserId: 'immutable-user' }
it('keeps the complete evaluator when a Directory key cannot prove one current employee', async () => {
  const query = vi.fn().mockResolvedValue({ rows: [{ targets: null }] })
  expect(await readManagedRefreshImpactPrincipals({ query } as never, key)).toBeNull()
  expect(query).toHaveBeenCalledOnce()
})
it.each([
  { rows: [] },
  { rows: [{ targets: [] }, { targets: ['p'] }] },
  { rows: [{ targets: [' p '] }] },
])('rejects ambiguous or malformed owner identity metadata before publication', async ({ rows }) => {
  const query = vi.fn().mockResolvedValue({ rows })
  await expect(readManagedRefreshImpactPrincipals({ query } as never, key)).rejects.toThrow('MANAGED_LIFECYCLE_DATABASE_CONTRACT_INVALID')
  expect(query).toHaveBeenCalledOnce()
})
it('propagates owner-reader failure instead of interpreting unavailable metadata as no affected access', async () => {
  const query = vi.fn().mockRejectedValue(new Error('reader unavailable'))
  await expect(readManagedRefreshImpactPrincipals({ query } as never, key)).rejects.toThrow('reader unavailable')
})
