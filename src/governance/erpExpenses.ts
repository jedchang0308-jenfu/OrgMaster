import type { GovernanceRoleAssignmentV2 } from './types'

export const erpExpenseCatalogVersion = 'erp-hcm.expenses.v1'
export const erpExpenseRoles = [
  { id: 'role-erp-applicant', code: 'ERP_APPLICANT', name: '員工請款' },
  { id: 'role-erp-reviewer', code: 'ERP_REVIEWER', name: '管理部審核' },
  { id: 'role-erp-finance', code: 'ERP_FINANCE', name: '財務收件' },
] as const

export function validErpExpenseAssignment(row: GovernanceRoleAssignmentV2) {
  return row.applicationId === 'erp-hcm' && row.catalogVersion === erpExpenseCatalogVersion
    && (row.status === 'active' || row.status === 'revoked')
    && row.scope?.kind === 'global' && Object.keys(row.scope).length === 1
    && row.effectState === 'not-synchronized'
    && erpExpenseRoles.some(role => role.id === row.roleId
      && role.code === row.roleCodeSnapshot && role.name === row.roleNameSnapshot)
}
