import type { EmployeeRelationship } from '../src/governance/employeeRelationship'
import type { OrgmasterDatabase } from './orgmasterDatabase'

type Account = {
  principalId: string | null
  kind?: string
  googleSubject?: string
  systems?: Array<{ projed?: { googleSubject: string } }>
  employeeRelationship?: EmployeeRelationship
}

// Both existing administrator directories call this only AFTER their normal
// verified-session/administrator read. Targets come from that read, never from
// browser-supplied Principal IDs or email/name matching. These existing contracts
// already have the OrgMaster runtime ACL; no schema, grants or owner records change.
export const USER_EMPLOYEE_RELATIONSHIPS_SQL = `
WITH targets AS MATERIALIZED (
  SELECT DISTINCT principal_id, google_subject
  FROM jsonb_to_recordset($1::jsonb) AS target(principal_id text, google_subject text)
), relationships AS (
  SELECT target.principal_id, mapping.employee_id
  FROM targets target
  JOIN orgmaster_contract.v_active_principal_mappings_v1 mapping USING (principal_id)
  WHERE mapping.employee_status = 'active'
  UNION
  SELECT target.principal_id, link.employee_id
  FROM targets target
  CROSS JOIN LATERAL orgmaster_contract.read_projed_employee_link_v1(target.principal_id, target.google_subject) link
  WHERE target.google_subject IS NOT NULL AND link.status = 'ACTIVE'
)
SELECT target.principal_id,
  COALESCE(array_agg(DISTINCT relationship.employee_id) FILTER (WHERE relationship.employee_id IS NOT NULL), ARRAY[]::text[]) AS employee_ids,
  transaction_timestamp() AS observed_at
FROM (SELECT DISTINCT principal_id FROM targets) target
LEFT JOIN relationships relationship USING (principal_id)
GROUP BY target.principal_id`

export async function projectUserEmployeeRelationships<T extends { users: Account[] }>(
  database: Pick<OrgmasterDatabase, 'query'>, snapshot: T,
): Promise<T> {
  if (!Array.isArray(snapshot.users)) throw new Error('USER_DIRECTORY_INVALID')
  if (!snapshot.users.length) return snapshot
  const targets = snapshot.users.flatMap(account => account.principalId ? [{
    principal_id: account.principalId,
    google_subject: account.googleSubject ?? account.systems?.find(system => system.projed)?.projed?.googleSubject ?? null,
  }] : [])
  const relationships = new Map<string, EmployeeRelationship>()
  let available = true
  try {
    if (targets.length) {
      const result = await database.query(USER_EMPLOYEE_RELATIONSHIPS_SQL, [JSON.stringify(targets)])
      for (const row of result.rows) {
        if (typeof row.principal_id !== 'string' || !Array.isArray(row.employee_ids)
          || !row.employee_ids.every((id: unknown) => typeof id === 'string' && id.length > 0)
          || relationships.has(row.principal_id)) throw new Error('USER_EMPLOYEE_RELATIONSHIP_INVALID')
        const ids: string[] = [...new Set<string>(row.employee_ids)]
        const observed = row.observed_at instanceof Date ? row.observed_at.toISOString() : row.observed_at
        if (typeof observed !== 'string' || !Number.isFinite(Date.parse(observed))) throw new Error('USER_EMPLOYEE_RELATIONSHIP_INVALID')
        relationships.set(row.principal_id, {
          status: ids.length === 1 ? 'ACTIVE' : ids.length === 0 ? 'NONE' : 'CONFLICT',
          employeeId: ids.length === 1 ? ids[0] : null, observedAt: observed,
        })
      }
    }
  } catch {
    // An unavailable/partial central read never asserts absence of employment.
    available = false
    relationships.clear()
  }
  return { ...snapshot, users: snapshot.users.map(account => {
    const employeeRelationship: EmployeeRelationship = account.principalId
      ? relationships.get(account.principalId) ?? { status: 'UNAVAILABLE', employeeId: null, observedAt: null }
      : { status: available ? 'NONE' : 'UNAVAILABLE', employeeId: null, observedAt: null }
    // Normalize the directory's legacy two-value display field only when known.
    // ProJED's unrelated personal/external account kind is never rewritten.
    const kind = account.kind === 'employee' || account.kind === 'nonemployee'
      ? employeeRelationship.status === 'ACTIVE' ? 'employee' : employeeRelationship.status === 'NONE' ? 'nonemployee' : account.kind
      : account.kind
    return { ...account, ...(account.kind === undefined ? {} : { kind }), employeeRelationship }
  }) }
}
