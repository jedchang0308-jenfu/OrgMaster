import type { Pool } from 'pg'

/** Called under the existing admission/publication locks, before either dry run.
 * Observe only immutable Directory keys; never scope a publication by email or
 * by currently eligible accounts (inactive aliases may regain or lose access).
 */
export async function readManagedRefreshImpactPrincipals(database: Pick<Pool, 'query'>,
  key: { directoryCustomerId: string; directoryUserId: string }): Promise<string[] | null> {
  const identity = await database.query<{ employee_id: string; principal_id: string | null }>(
    'SELECT employee_id,principal_id FROM orgmaster_core.read_managed_login_identity_v1($1,$2)',
    [key.directoryCustomerId, key.directoryUserId])
  // Conflict, inactive, or missing identity: preserve the complete evaluator.
  if (!identity.rows.length) return null
  const employeeId = identity.rows[0]?.employee_id
  if (identity.rows.length !== 1 || typeof employeeId !== 'string' || !employeeId || employeeId.length > 255
    || employeeId.trim() !== employeeId) throw new Error('MANAGED_LIFECYCLE_DATABASE_CONTRACT_INVALID')
  const principal = identity.rows[0].principal_id
  if (principal !== null && (typeof principal !== 'string' || !principal || principal.length > 255 || principal.trim() !== principal))
    throw new Error('MANAGED_LIFECYCLE_DATABASE_CONTRACT_INVALID')
  const { rows } = await database.query<{ principal_id: string }>(`
    WITH RECURSIVE document AS MATERIALIZED (
      SELECT payload->>'activePolicyVersionId' AS active_id, payload->'publishedVersions' AS versions
      FROM orgmaster_core.read_active_persistence_artifact_v1('orgmaster-governance.v3.json')
    ), publication AS MATERIALIZED (
      SELECT version.value AS payload FROM document
      CROSS JOIN LATERAL jsonb_array_elements(document.versions) version(value)
      WHERE version.value->>'id'=document.active_id AND version.value->>'kind'='assignment-governance-v3'
    ), affected(employee_id) AS (
      SELECT $1::text
      UNION
      SELECT delegation.value->>'toEmployeeId' FROM affected source
      CROSS JOIN publication
      CROSS JOIN LATERAL jsonb_array_elements(COALESCE(publication.payload#>'{policy,roleDelegations}','[]')) delegation(value)
      WHERE delegation.value->>'fromEmployeeId'=source.employee_id AND delegation.value->>'status'='active'
        AND nullif(delegation.value->>'toEmployeeId','') IS NOT NULL
    )
    SELECT DISTINCT candidate.principal_id COLLATE "C" AS principal_id FROM (
      SELECT alias.principal_id FROM orgmaster_contract.v_principal_alias_history_v1 alias JOIN affected USING(employee_id)
      UNION ALL
      SELECT mapping.principal_id FROM orgmaster_contract.v_active_principal_mappings_v1 mapping JOIN affected USING(employee_id)
      UNION ALL
      SELECT link.principal_id FROM orgmaster_core.projed_employee_links_v1 link JOIN affected USING(employee_id)
      UNION ALL SELECT $2::text
    ) candidate WHERE candidate.principal_id IS NOT NULL ORDER BY principal_id
  `, [employeeId, principal])
  return rows.map(({ principal_id: id }) => {
    if (typeof id !== 'string' || !id || id.length > 255 || id.trim() !== id)
      throw new Error('MANAGED_LIFECYCLE_DATABASE_CONTRACT_INVALID')
    return id
  })
}
