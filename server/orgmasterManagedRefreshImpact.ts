import type { Pool } from 'pg'

/** Called under the existing admission/publication locks, before either dry run.
 * Observe only immutable Directory keys; never scope a publication by email or
 * by currently eligible accounts (inactive aliases may regain or lose access).
 */
export async function readManagedRefreshImpactPrincipals(database: Pick<Pool, 'query'>,
  key: { directoryCustomerId: string; directoryUserId: string }): Promise<string[] | null> {
  const { rows } = await database.query<{ targets: string[] | null }>(
    'SELECT orgmaster_core.read_managed_refresh_impact_v1($1,$2) AS targets',
    [key.directoryCustomerId, key.directoryUserId])
  if (rows.length !== 1) throw new Error('MANAGED_LIFECYCLE_DATABASE_CONTRACT_INVALID')
  const targets = rows[0].targets
  if (targets === null) return null
  if (!Array.isArray(targets) || targets.some(id => typeof id !== 'string' || !id || id.length > 255 || id.trim() !== id)) {
    throw new Error('MANAGED_LIFECYCLE_DATABASE_CONTRACT_INVALID')
  }
  return targets
}
