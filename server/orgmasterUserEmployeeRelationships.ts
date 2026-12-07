import type { EmployeeRelationship } from '../src/governance/employeeRelationship'
import type { OrgmasterDatabase } from './orgmasterDatabase'

type Account = {
  principalId: string | null
  kind?: string
  employeeRelationship?: EmployeeRelationship
}

// Both existing administrator directories call this only AFTER their normal
// verified-session/administrator read. Principal targets come from that read;
// Both the directory and ProJED login consume the same owner contract.
// No app metadata, browser-supplied IDs, or email/name matching determines employment.
export const USER_EMPLOYEE_RELATIONSHIPS_SQL = `
WITH targets AS MATERIALIZED (
  SELECT DISTINCT principal_id
  FROM jsonb_to_recordset($1::jsonb) AS target(principal_id text)
)
SELECT relationship.*
FROM (SELECT DISTINCT principal_id FROM targets) target
CROSS JOIN LATERAL orgmaster_contract.read_principal_employee_relationship_v1(target.principal_id) relationship`

export async function projectUserEmployeeRelationships<T extends { users: Account[] }>(
  database: Pick<OrgmasterDatabase, 'query'>, snapshot: T,
): Promise<T> {
  if (!Array.isArray(snapshot.users)) throw new Error('USER_DIRECTORY_INVALID')
  if (!snapshot.users.length) return snapshot
  const targets = snapshot.users.flatMap(account => account.principalId ? [{
    principal_id: account.principalId,
  }] : [])
  const relationships = new Map<string, EmployeeRelationship>()
  let available = true
  try {
    if (targets.length) {
      const result = await database.query(USER_EMPLOYEE_RELATIONSHIPS_SQL, [JSON.stringify(targets)])
      for (const row of result.rows) {
        if (row.contract_version !== 'orgmaster.principal-employee-relationship.v1'
          || typeof row.principal_id !== 'string' || !['ACTIVE','NONE','CONFLICT'].includes(row.status)
          || (row.status === 'ACTIVE' ? typeof row.employee_id !== 'string' || !row.employee_id
            || !['CENTRAL','CONFIRMED_LINK'].includes(row.relationship_source) : row.employee_id !== null)
          || relationships.has(row.principal_id)) throw new Error('USER_EMPLOYEE_RELATIONSHIP_INVALID')
        const observed = row.observed_at instanceof Date ? row.observed_at.toISOString() : row.observed_at
        if (typeof observed !== 'string' || !Number.isFinite(Date.parse(observed))) throw new Error('USER_EMPLOYEE_RELATIONSHIP_INVALID')
        relationships.set(row.principal_id, {
          status: row.status, employeeId: row.employee_id, observedAt: observed,
          ...(row.status === 'ACTIVE' ? { source: row.relationship_source } : {}),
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
