import { expect, it, vi } from 'vitest'
import { readManagedRefreshImpactPrincipals } from './orgmasterManagedRefreshImpact'

const key = { directoryCustomerId: 'immutable-customer', directoryUserId: 'immutable-user' }
it('keeps the complete evaluator when a Directory key cannot prove one current employee', async () => {
  const query = vi.fn().mockResolvedValue({ rows: [] })
  expect(await readManagedRefreshImpactPrincipals({ query } as never, key)).toBeNull()
  expect(query).toHaveBeenCalledOnce()
})
it.each([
  { rows: [{ employee_id: 'a', principal_id: 'p' }, { employee_id: 'b', principal_id: 'q' }] },
  { rows: [{ employee_id: '', principal_id: 'p' }] },
  { rows: [{ employee_id: 'a', principal_id: ' p ' }] },
])('rejects ambiguous or malformed owner identity metadata before publication', async ({ rows }) => {
  const query = vi.fn().mockResolvedValue({ rows })
  await expect(readManagedRefreshImpactPrincipals({ query } as never, key)).rejects.toThrow('MANAGED_LIFECYCLE_DATABASE_CONTRACT_INVALID')
  expect(query).toHaveBeenCalledOnce()
})
it('propagates owner-reader failure instead of interpreting unavailable metadata as no affected access', async () => {
  const query = vi.fn().mockRejectedValue(new Error('reader unavailable'))
  await expect(readManagedRefreshImpactPrincipals({ query } as never, key)).rejects.toThrow('reader unavailable')
})
