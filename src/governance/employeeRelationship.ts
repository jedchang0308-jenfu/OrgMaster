/** Display metadata only. Application access is always decided by its existing contract. */
export type EmployeeRelationship = {
  status: 'ACTIVE' | 'NONE' | 'UNAVAILABLE' | 'CONFLICT'
  employeeId: string | null
  observedAt: string | null
  source?: 'CENTRAL' | 'CONFIRMED_LINK'
}

export function employeeIdentityKind(relationship?: EmployeeRelationship): 'employee' | 'nonemployee' | 'unknown' {
  return relationship?.status === 'ACTIVE' ? 'employee' : relationship?.status === 'NONE' ? 'nonemployee' : 'unknown'
}

export function employeeIdentityLabel(relationship?: EmployeeRelationship): string {
  const kind = employeeIdentityKind(relationship)
  return kind === 'employee' ? '員工' : kind === 'nonemployee' ? '非員工' : '待確認'
}
