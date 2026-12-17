import type { GovernanceRoleAssignmentV2 } from './types'

export const erpExpenseCatalogVersion = 'erp-hcm.expenses.v1'
export const legacyExpenses = [
  { id: 'role-erp-applicant', code: 'ERP_APPLICANT', name: '員工請款' },
  { id: 'role-erp-reviewer', code: 'ERP_REVIEWER', name: '管理部審核' },
  { id: 'role-erp-finance', code: 'ERP_FINANCE', name: '財務收件' },
] as const

export const erpOperationsVersion = 'erp-hcm.operations.v2'
export const erpOperations = [
  { id: 'role-erp-rd', code: 'ERP_RD', name: 'RD' },
  { id: 'role-erp-rd-lead', code: 'ERP_RD_LEAD', name: 'RD 主管' },
  { id: 'role-erp-qa-qc', code: 'ERP_QA_QC', name: 'QA/QC' },
  { id: 'role-erp-production', code: 'ERP_PRODUCTION', name: '生產人員' },
  { id: 'role-erp-production-planner', code: 'ERP_PRODUCTION_PLANNER', name: '採購／生管' },
  { id: 'role-erp-sales', code: 'ERP_SALES', name: '業務人員' },
  { id: 'role-erp-finance-staff', code: 'ERP_FINANCE_STAFF', name: '財務人員' },
  { id: 'role-erp-repair-requester', code: 'ERP_REPAIR_REQUESTER', name: '報修填報' },
  { id: 'role-erp-repair-handler', code: 'ERP_REPAIR_HANDLER', name: '報修承辦' },
  { id: 'role-erp-attendance-reporter', code: 'ERP_ATTENDANCE_REPORTER', name: '出勤填報' },
  { id: 'role-erp-attendance-manager', code: 'ERP_ATTENDANCE_MANAGER', name: '出勤管理' },
] as const
export const erpExpenseRoles = [...legacyExpenses, ...erpOperations] as const
export function erpRoleVersion(id: string) {
  return erpOperations.some(role => role.id === id) ? erpOperationsVersion : erpExpenseCatalogVersion
}

export function validErpExpenseAssignment(row: GovernanceRoleAssignmentV2) {
  return row.applicationId === 'erp-hcm' && row.catalogVersion === erpRoleVersion(row.roleId)
    && (row.status === 'active' || row.status === 'revoked')
    && row.scope?.kind === 'global' && Object.keys(row.scope).length === 1
    && row.effectState === 'not-synchronized'
    && erpExpenseRoles.some(role => role.id === row.roleId
      && role.code === row.roleCodeSnapshot && role.name === row.roleNameSnapshot)
}
