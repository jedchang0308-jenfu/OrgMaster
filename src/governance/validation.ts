import { validErpExpenseAssignment } from './erpExpenses'
import { historicalAiPdmRoleSnapshotMatches, ORGMASTER_WORKSPACE_VIEWER_ROLE, RELEASE_READER, RELEASE_PERMISSION, requiresExpiry, validateExternalRoleCatalog } from './aiPdmCatalog'
import { historicalFinancialRoleSnapshotMatches, validateFinancialExternalRoleCatalog } from './financialCatalog'
import { classifyAssignmentSurface, genericV2AssignmentSurfaceIssue, isSystemAdminRoleIdentity } from './assignmentSurface'
import type { ExternalRoleCatalogSnapshotV1, GovernanceDocumentV1, GovernanceDocumentV2, GovernanceDocumentV3, GovernanceOrgSource, GovernancePolicyDataV1, GovernancePolicyDataV2, GovernancePolicyDataV3, GovernancePolicyVersionV1, GovernanceRoleAssignmentV2, GovernanceRoleDelegationV2, GovernanceScopeV1 } from './types'
import { isSha256, issuerFingerprintSha256, principalFingerprintSha256 } from './identityAdmission'
import { administrationPolicySchema } from './administration'

export type GovernanceValidationIssue = { code: string; path: string; message: string }
export class GovernanceValidationError extends Error {
  constructor(public readonly issues: GovernanceValidationIssue[]) { super('GOVERNANCE_VALIDATION_FAILED'); this.name = 'GovernanceValidationError' }
}

const CODE = /^[a-z0-9][a-z0-9._-]{0,79}$/
const iso = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value))
const inWindow = (from: string, to: string | null, at: string) => Date.parse(from) <= Date.parse(at) && (to === null || Date.parse(at) < Date.parse(to))
export function scopeKey(scope: GovernanceScopeV1) { return scope.kind === 'global' ? 'global' : `${scope.kind}:${scope.value}` }
export function scopeMatches(assignment: GovernanceScopeV1, requested: GovernanceScopeV1) {
  if (assignment.kind === 'global') return true
  if (assignment.kind !== requested.kind) return false
  return assignment.value === requested.value
}
export function isScopeValid(scope: unknown): scope is GovernanceScopeV1 {
  return !!scope && typeof scope === 'object' && ((scope as { kind?: string }).kind === 'global'
    || ['workspace', 'department', 'project', 'product'].includes((scope as { kind?: string }).kind ?? '')
      && typeof (scope as { value?: unknown }).value === 'string'
      && (scope as { value: string }).value.trim().length > 0)
}

export function validatePolicyData(data: GovernancePolicyDataV1, source?: GovernanceOrgSource, at = new Date().toISOString()): GovernanceValidationIssue[] {
  const issues: GovernanceValidationIssue[] = []
  const issue = (code: string, path: string, message: string) => issues.push({ code, path, message })
  const ids = <T extends { id: string }>(items: T[], path: string) => {
    const seen = new Set<string>(); items.forEach((item, index) => { if (!item.id || seen.has(item.id)) issue('DUPLICATE_ID', `${path}[${index}].id`, 'id 必須唯一'); seen.add(item.id) })
  }
  ids(data.applications, 'applications'); ids(data.identityLinks, 'identityLinks'); ids(data.applicationRoles, 'applicationRoles'); ids(data.permissions, 'permissions'); ids(data.rolePermissionGrants, 'rolePermissionGrants'); ids(data.roleAssignments, 'roleAssignments'); ids(data.delegations, 'delegations'); ids(data.approvalPolicies, 'approvalPolicies')
  const appIds = new Set(data.applications.filter((v) => v.status === 'active').map((v) => v.id))
  const employeeIds = new Set(source?.state.employees.map((v) => v.id) ?? [])
  const roleIds = new Set(data.applicationRoles.map((v) => v.id)); const permissionIds = new Set(data.permissions.map((v) => v.id))
  const orgRoleIds = new Set(source?.state.roles.map((v) => v.id) ?? [])
  const identityKeys = new Set<string>(); const identityPrincipals = new Set<string>()
  data.identityLinks.forEach((link, index) => {
    if (!link.issuer?.trim() || link.issuer.length > 255 || !link.subject?.trim() || link.subject.length > 255) issue('IDENTITY_INVALID', `identityLinks[${index}]`, 'issuer／subject 必須為 1–255 字元')
    if (!link.principalId?.trim() || link.principalId.length > 255) issue('IDENTITY_INVALID', `identityLinks[${index}].principalId`, 'principalId 必須為 1–255 字元')
    if (source && !employeeIds.has(link.employeeId)) issue('EMPLOYEE_NOT_FOUND', `identityLinks[${index}].employeeId`, 'employee 不存在')
    if (link.status === 'active') {
      const key = `${link.issuer}\0${link.subject}`; if (identityKeys.has(key)) issue('IDENTITY_CONFLICT', `identityLinks[${index}]`, 'active issuer + subject 重複'); identityKeys.add(key)
      if (identityPrincipals.has(link.principalId)) issue('IDENTITY_CONFLICT', `identityLinks[${index}]`, 'active principalId 重複'); identityPrincipals.add(link.principalId)
    }
    if (!iso(link.validFrom) || (link.validTo !== null && !iso(link.validTo)) || (link.validTo !== null && Date.parse(link.validFrom) >= Date.parse(link.validTo))) issue('EFFECTIVE_PERIOD_INVALID', `identityLinks[${index}]`, '有效期間無效')
  })
  const appRoleCodes = new Set<string>(); data.applicationRoles.forEach((role, index) => { if (!appIds.has(role.applicationId)) issue('APPLICATION_NOT_FOUND', `applicationRoles[${index}]`, 'application 不存在'); if (!CODE.test(role.code)) issue('CODE_INVALID', `applicationRoles[${index}].code`, 'code 格式無效'); const key = `${role.applicationId}:${role.code}`; if (appRoleCodes.has(key)) issue('DUPLICATE_CODE', `applicationRoles[${index}].code`, '同 application code 重複'); appRoleCodes.add(key) })
  const permissionCodes = new Set<string>(); data.permissions.forEach((permission, index) => { if (!appIds.has(permission.applicationId)) issue('APPLICATION_NOT_FOUND', `permissions[${index}]`, 'application 不存在'); if (!CODE.test(permission.code)) issue('CODE_INVALID', `permissions[${index}].code`, 'code 格式無效'); const key = `${permission.applicationId}:${permission.kind}:${permission.code}`; if (permissionCodes.has(key)) issue('DUPLICATE_CODE', `permissions[${index}].code`, '同 application／kind code 重複'); permissionCodes.add(key) })
  data.rolePermissionGrants.forEach((grant, index) => { if (!roleIds.has(grant.roleId)) issue('REFERENCE_NOT_FOUND', `rolePermissionGrants[${index}].roleId`, 'role 不存在'); if (!permissionIds.has(grant.permissionId)) issue('REFERENCE_NOT_FOUND', `rolePermissionGrants[${index}].permissionId`, 'permission 不存在') })
  data.roleAssignments.forEach((assignment, index) => { if (source && !employeeIds.has(assignment.employeeId)) issue('EMPLOYEE_NOT_FOUND', `roleAssignments[${index}]`, 'employee 不存在'); if (!roleIds.has(assignment.roleId)) issue('REFERENCE_NOT_FOUND', `roleAssignments[${index}].roleId`, 'role 不存在'); if (!isScopeValid(assignment.scope)) issue('SCOPE_INVALID', `roleAssignments[${index}].scope`, 'scope 無效'); if (!iso(assignment.validFrom) || (assignment.validTo !== null && !iso(assignment.validTo)) || (assignment.validTo !== null && Date.parse(assignment.validFrom) >= Date.parse(assignment.validTo))) issue('EFFECTIVE_PERIOD_INVALID', `roleAssignments[${index}]`, '有效期間無效') })
  data.delegations.forEach((delegation, index) => { if (!appIds.has(delegation.applicationId)) issue('APPLICATION_NOT_FOUND', `delegations[${index}]`, 'application 不存在'); if (source && (!employeeIds.has(delegation.fromEmployeeId) || !employeeIds.has(delegation.toEmployeeId))) issue('EMPLOYEE_NOT_FOUND', `delegations[${index}]`, 'employee 不存在'); if (delegation.fromEmployeeId === delegation.toEmployeeId) issue('DELEGATION_SELF', `delegations[${index}]`, '代理人不可與來源相同'); delegation.permissionIds.forEach((id) => { if (!permissionIds.has(id)) issue('REFERENCE_NOT_FOUND', `delegations[${index}].permissionIds`, 'permission 不存在') }); if (!isScopeValid(delegation.scope) || !iso(delegation.validFrom) || !iso(delegation.validTo) || Date.parse(delegation.validFrom) >= Date.parse(delegation.validTo)) issue('DELEGATION_INVALID', `delegations[${index}]`, '代理設定無效') })
  const policies = data.approvalPolicies
  policies.forEach((policy, index) => { if (policy.applicationId !== 'ai-pdm') issue('APPLICATION_INVALID', `approvalPolicies[${index}]`, '審核政策只能屬於 AI-PDM'); if (!isScopeValid(policy.scope)) issue('SCOPE_INVALID', `approvalPolicies[${index}].scope`, 'scope 無效'); if (!Number.isInteger(policy.quorum) || policy.quorum < 1 || policy.quorum > 9) issue('QUORUM_INVALID', `approvalPolicies[${index}].quorum`, 'quorum 必須為 1–9'); if (policy.sequence !== 'parallel' || policy.selfApproval !== 'deny' || policy.unresolvedBehavior !== 'deny') issue('POLICY_MODE_UNSUPPORTED', `approvalPolicies[${index}]`, 'MVP 僅支援 parallel／deny'); if (!iso(policy.validFrom) || (policy.validTo !== null && !iso(policy.validTo)) || (policy.validTo !== null && Date.parse(policy.validFrom) >= Date.parse(policy.validTo))) issue('EFFECTIVE_PERIOD_INVALID', `approvalPolicies[${index}]`, '有效期間無效'); policy.reviewerSelectors.forEach((selector, selectorIndex) => { if (selector.kind === 'application_role' && !roleIds.has(selector.roleId)) issue('REFERENCE_NOT_FOUND', `approvalPolicies[${index}].reviewerSelectors[${selectorIndex}]`, 'role 不存在'); if (selector.kind === 'organization_role' && source && !orgRoleIds.has(selector.organizationRoleId)) issue('REFERENCE_NOT_FOUND', `approvalPolicies[${index}].reviewerSelectors[${selectorIndex}]`, 'organization role 不存在'); if (selector.kind === 'employee' && source && !employeeIds.has(selector.employeeId)) issue('EMPLOYEE_NOT_FOUND', `approvalPolicies[${index}].reviewerSelectors[${selectorIndex}]`, 'employee 不存在') }) })
  for (let i = 0; i < policies.length; i += 1) for (let j = i + 1; j < policies.length; j += 1) { const a = policies[i]; const b = policies[j]; if (a.status === 'active' && b.status === 'active' && a.actionCode === b.actionCode && scopeKey(a.scope) === scopeKey(b.scope) && overlaps(a.validFrom, a.validTo, b.validFrom, b.validTo)) issue('POLICY_OVERLAP', `approvalPolicies[${j}]`, '同 action／scope 有效期間重疊') }
  if (source) { const positionIds = new Set(source.state.positions.map((v) => v.id)); data.roleAssignments.forEach((a, i) => { if (!employeeIds.has(a.employeeId)) issue('EMPLOYEE_NOT_FOUND', `roleAssignments[${i}]`, 'employee 不存在') }); source.state.assignments.forEach((a) => { if (!positionIds.has(a.positionId)) issue('ORGANIZATION_INVALID', 'organization', 'assignment position 不存在') }) }
  return issues
}
export function overlaps(aFrom: string, aTo: string | null, bFrom: string, bTo: string | null) { return Date.parse(aFrom) < (bTo ? Date.parse(bTo) : Infinity) && Date.parse(bFrom) < (aTo ? Date.parse(aTo) : Infinity) }
export function validateDocument(document: GovernanceDocumentV1, source?: GovernanceOrgSource): GovernanceValidationIssue[] {
  const issues = validatePolicyData(document.draft, source)
  if (document.app !== 'OrgMaster' || document.schemaVersion !== 1) issues.push({ code: 'SCHEMA_UNSUPPORTED', path: '', message: 'schemaVersion 必須為 1' })
  if (document.activePolicyVersionId && !document.publishedVersions.some((v) => v.id === document.activePolicyVersionId)) issues.push({ code: 'ACTIVE_VERSION_NOT_FOUND', path: 'activePolicyVersionId', message: 'active version 不存在' })
  return issues
}
export function assertValidDocument(document: GovernanceDocumentV1, source?: GovernanceOrgSource) { const issues = validateDocument(document, source); if (issues.length) throw new GovernanceValidationError(issues); return document }
export function buildOrganizationSnapshot(source: GovernanceOrgSource, capturedAt = new Date().toISOString()) {
  return { workspaceVersionId: source.workspaceVersionId, workspaceRevision: source.workspaceRevision, capturedAt, employees: source.state.employees.map((v) => ({ id: v.id, primaryAssignmentId: v.primaryAssignmentId })), departments: source.state.departments.map((v) => ({ id: v.id, parentId: v.parentId })), organizationRoles: source.state.roles.map((v) => ({ id: v.id })), positions: source.state.positions.map(({ id, roleId, departmentId, parentPositionId, status }) => ({ id, roleId, departmentId, parentPositionId, status })), assignments: source.state.assignments.map(({ id, employeeId, positionId, assignmentType, validFrom, validTo }) => ({ id, employeeId, positionId, assignmentType, validFrom, validTo })) }
}
export function isActiveAt(status: string, from: string, to: string | null, at: string) { return status === 'active' && iso(from) && inWindow(from, to, at) }

export function validateGenericV2AssignmentSurface(assignment: GovernanceRoleAssignmentV2, catalog?: ExternalRoleCatalogSnapshotV1): GovernanceValidationIssue[] {
  if (assignment.applicationId !== 'ai-pdm') return []
  const catalogRole = catalog?.roles.find((entry) => entry.stableRoleId === assignment.roleId)
  const issue = genericV2AssignmentSurfaceIssue('ai-pdm', { stableRoleId: assignment.roleId, code: assignment.roleCodeSnapshot }, catalogRole)
  return issue ? [{ code: issue, path: 'roleAssignments', message: issue === 'PRIVILEGED_ASSIGNMENT_SURFACE_REQUIRED' ? '特權角色必須使用專用治理介面' : 'catalog role policy 不完整或矛盾' }] : []
}

export function validatePolicyDataV2(data: GovernancePolicyDataV2, source?: GovernanceOrgSource, catalogs: ExternalRoleCatalogSnapshotV1[] = [], at = new Date().toISOString()): GovernanceValidationIssue[] {
  const issues: GovernanceValidationIssue[] = []
  const add = (code: string, path: string, message: string) => issues.push({ code, path, message })
  const reader = data.applicationRoles.find(role => role.id === RELEASE_READER.id)
  if (reader) {
    const grants = data.rolePermissionGrants.filter(grant => grant.roleId === reader.id && grant.effect === 'allow')
    if (reader.applicationId !== 'orgmaster' || reader.code !== RELEASE_READER.code ||
        grants.some(grant => grant.permissionId !== RELEASE_PERMISSION.id ||
          !data.permissions.some(p => p.id === grant.permissionId && p.applicationId === 'orgmaster' && p.code === RELEASE_PERMISSION.code))) {
      add('RELEASE_READER_PERMISSION_INVALID', 'rolePermissionGrants', '發布驗證僅可查詢員工登入帳號')
    }
  }
  const viewerRoleId = ORGMASTER_WORKSPACE_VIEWER_ROLE.id
  if (data.rolePermissionGrants.some(grant => grant.roleId === viewerRoleId && grant.effect === 'allow')) {
    add('WORKSPACE_VIEWER_PERMISSION_INVALID', 'rolePermissionGrants', '工作區唯讀角色不可授予其他操作權限')
  }
  for (const [index, assignment] of data.roleAssignments.entries()) {
    if (requiresExpiry(assignment.roleId) && !assignment.validTo) {
      add('EFFECTIVE_PERIOD_INVALID', `roleAssignments[${index}].validTo`, assignment.roleId === viewerRoleId ? '工作區唯讀指派必須設定截止時間' : '發布驗證必須設定截止時間')
    }
  }
  const ids = <T extends { id: string }>(items: T[], path: string) => { const seen = new Set<string>(); items.forEach((item, index) => { if (!item.id || seen.has(item.id)) add('DUPLICATE_ID', `${path}[${index}].id`, 'id 必須唯一'); seen.add(item.id) }) }
  ids(data.applications, 'applications'); ids(data.identityLinks, 'identityLinks'); ids(data.applicationRoles, 'applicationRoles'); ids(data.permissions, 'permissions'); ids(data.rolePermissionGrants, 'rolePermissionGrants'); ids(data.roleAssignments, 'roleAssignments'); ids(data.roleDelegations, 'roleDelegations'); ids(data.principalAdmissions ?? [], 'principalAdmissions')
  const identityById = new Map(data.identityLinks.map((link) => [link.id, link]))
  for (const [index, admission] of (data.principalAdmissions ?? []).entries()) {
    if (!isSha256(admission.principalFingerprintSha256) || !isSha256(admission.issuerFingerprintSha256) || !isSha256(admission.evidenceRefSha256)) add('ADMISSION_FINGERPRINT_INVALID', `principalAdmissions[${index}]`, 'fingerprint 必須為 64 位小寫 SHA-256')
    if (!['human_personal', 'human_privileged', 'legacy_shared', 'service'].includes(admission.accountType)) add('ADMISSION_ACCOUNT_TYPE_INVALID', `principalAdmissions[${index}].accountType`, 'accountType 無效')
    if (!['not_applicable', 'pending_replacement', 'replacement_verified', 'login_disabled', 'retired'].includes(admission.sharedRetirementState)) add('ADMISSION_RETIREMENT_STATE_INVALID', `principalAdmissions[${index}].sharedRetirementState`, 'sharedRetirementState 無效')
    if (!iso(admission.recordedAt)) add('ADMISSION_RECORDED_AT_INVALID', `principalAdmissions[${index}].recordedAt`, 'recordedAt 無效')
    const link = admission.identityLinkId ? identityById.get(admission.identityLinkId) : undefined
    if (admission.accountType === 'human_personal' || admission.accountType === 'human_privileged') {
      if (!link || link.status !== 'active') add('ADMISSION_IDENTITY_LINK_REQUIRED', `principalAdmissions[${index}].identityLinkId`, 'human admission 必須指向 active identity link')
      else {
        if (admission.principalFingerprintSha256 !== principalFingerprintSha256(link.issuer, link.subject) || admission.issuerFingerprintSha256 !== issuerFingerprintSha256(link.issuer)) add('ADMISSION_FINGERPRINT_MISMATCH', `principalAdmissions[${index}]`, 'fingerprint 與 identity link 不符')
      }
      if (admission.sharedRetirementState !== 'not_applicable') add('ADMISSION_RETIREMENT_STATE_INVALID', `principalAdmissions[${index}].sharedRetirementState`, 'human admission 必須為 not_applicable')
    } else if (admission.identityLinkId !== null || admission.sharedRetirementState === 'not_applicable' && admission.accountType === 'legacy_shared') add('ADMISSION_IDENTITY_LINK_FORBIDDEN', `principalAdmissions[${index}]`, 'shared/service admission 不得建立 identity link')
  }
  const appIds = new Set(data.applications.filter((v) => v.status === 'active').map((v) => v.id)); const employeeIds = new Set(source?.state.employees.map((v) => v.id) ?? []); const roles = new Map(data.applicationRoles.map((role) => [role.id, role])); const permissions = new Map(data.permissions.map((permission) => [permission.id, permission])); const catalogByApp = new Map([...catalogs].reverse().map((catalog) => [catalog.applicationId, catalog]))
  for (const catalog of catalogs) { if (catalog.validationState === 'stale') add('EXTERNAL_CATALOG_STALE', `catalogs.${catalog.applicationId}`, '外部 catalog 已過期'); if (catalog.validationState === 'invalid') add('EXTERNAL_CATALOG_INVALID', `catalogs.${catalog.applicationId}`, '外部 catalog 驗證失敗'); if (catalog.validationState === 'unavailable') add('EXTERNAL_CATALOG_UNAVAILABLE', `catalogs.${catalog.applicationId}`, '外部 catalog 暫時無法取得') }
  for (const [index, role] of data.applicationRoles.entries()) { if (role.applicationId !== 'orgmaster') add('EXTERNAL_CATALOG_READ_ONLY', `applicationRoles[${index}]`, '外部 application role 只能由外部系統定義'); if (!appIds.has(role.applicationId)) add('APPLICATION_NOT_FOUND', `applicationRoles[${index}]`, 'application 不存在') }
  for (const [index, permission] of data.permissions.entries()) { if (permission.applicationId !== 'orgmaster') add('EXTERNAL_CATALOG_READ_ONLY', `permissions[${index}]`, '外部 permission 只能由外部系統定義'); if (!appIds.has(permission.applicationId)) add('APPLICATION_NOT_FOUND', `permissions[${index}]`, 'application 不存在') }
  for (const [index, grant] of data.rolePermissionGrants.entries()) { const role = roles.get(grant.roleId); const permission = permissions.get(grant.permissionId); if (!role || !permission) add('REFERENCE_NOT_FOUND', `rolePermissionGrants[${index}]`, 'role／permission 不存在'); else if (role.applicationId !== 'orgmaster' || permission.applicationId !== 'orgmaster') add('EXTERNAL_CATALOG_READ_ONLY', `rolePermissionGrants[${index}]`, '外部 role permission mapping 只讀') }
  const activeIdentityKeys = new Set<string>()
  const activePrincipalIds = new Set<string>()
  for (const [index, link] of data.identityLinks.entries()) {
    if (!link.issuer?.trim() || link.issuer.length > 255 || !link.subject?.trim() || link.subject.length > 255 || !link.principalId?.trim() || link.principalId.length > 255) add('IDENTITY_INVALID', `identityLinks[${index}]`, 'principalId／issuer／subject 必須為 1–255 字元')
    if (source && !employeeIds.has(link.employeeId)) add('EMPLOYEE_NOT_FOUND', `identityLinks[${index}].employeeId`, 'employee 不存在')
    if (link.status === 'active') {
      const identityKey = `${link.issuer}\0${link.subject}`
      if (activeIdentityKeys.has(identityKey)) add('IDENTITY_CONFLICT', `identityLinks[${index}]`, 'active issuer + subject 重複')
      activeIdentityKeys.add(identityKey)
      if (activePrincipalIds.has(link.principalId)) add('IDENTITY_CONFLICT', `identityLinks[${index}]`, 'active principalId 重複')
      activePrincipalIds.add(link.principalId)
    }
    if (!iso(link.validFrom) || (link.validTo !== null && !iso(link.validTo)) || (link.validTo !== null && Date.parse(link.validFrom) >= Date.parse(link.validTo))) add('EFFECTIVE_PERIOD_INVALID', `identityLinks[${index}]`, '有效期間無效')
  }
  const activeAssignments = new Map<string, GovernanceRoleAssignmentV2>()
  for (const [index, assignment] of data.roleAssignments.entries()) {
    const role = roles.get(assignment.roleId)
    if (assignment.applicationId === 'erp-hcm' && !validErpExpenseAssignment(assignment)) {
      add('ERP_ROLE_ASSIGNMENT_INVALID', `roleAssignments[${index}]`, 'ERP 指派須使用已發布的 ERP 一般角色及全域範圍')
    }
    const currentCatalog = assignment.applicationId === 'ai-pdm' || assignment.applicationId === 'financial-management-system' ? catalogByApp.get(assignment.applicationId) : undefined
    // Revoked FMS rows retain their original owner-published snapshot. They do
    // not grant access, and restoring them must still use the current catalog.
    const historicalFinancialCatalog = assignment.applicationId === 'financial-management-system' && assignment.status === 'revoked'
      ? catalogs.find(entry => entry.applicationId === assignment.applicationId && entry.catalogVersion === assignment.catalogVersion
        && !validateFinancialExternalRoleCatalog(entry).length) : undefined
    // Removed roles may still be referenced by revoked records. Never use
    // historical authority to approve an active assignment or restoration.
    const revokedPdm = assignment.applicationId === 'ai-pdm' && assignment.status === 'revoked'
      && !currentCatalog?.roles.some(role => role.stableRoleId === assignment.roleId)
      ? catalogs.find(entry => entry.applicationId === 'ai-pdm' && entry.catalogVersion === assignment.catalogVersion
        && !validateExternalRoleCatalog(entry).length) : undefined
    const catalog = historicalFinancialCatalog ?? revokedPdm ?? currentCatalog
    const catalogRole = catalog?.roles.find((entry) => entry.stableRoleId === assignment.roleId)
    if (source && !employeeIds.has(assignment.employeeId)) add('EMPLOYEE_NOT_FOUND', `roleAssignments[${index}].employeeId`, 'employee 不存在')
    if (!role && assignment.applicationId === 'orgmaster') add('REFERENCE_NOT_FOUND', `roleAssignments[${index}].roleId`, 'OrgMaster role 不存在')
    if (!isScopeValid(assignment.scope)) add('SCOPE_INVALID', `roleAssignments[${index}].scope`, 'scope 無效')
    if (!iso(assignment.validFrom) || (assignment.validTo !== null && !iso(assignment.validTo)) || (assignment.validTo !== null && Date.parse(assignment.validFrom) >= Date.parse(assignment.validTo))) add('EFFECTIVE_PERIOD_INVALID', `roleAssignments[${index}]`, '有效期間無效')
    if (assignment.applicationId === 'orgmaster') { if (!role || role.applicationId !== 'orgmaster' || assignment.catalogVersion !== null || assignment.effectState !== 'orgmaster-enforced' || assignment.roleCodeSnapshot !== role.code || assignment.roleNameSnapshot !== role.name) add('INTERNAL_ASSIGNMENT_INVALID', `roleAssignments[${index}]`, 'OrgMaster assignment snapshot 無效') }
    if (assignment.applicationId === 'ai-pdm' || assignment.applicationId === 'financial-management-system') {
      if (!catalog || (assignment.applicationId === 'financial-management-system' ? validateFinancialExternalRoleCatalog(catalog) : validateExternalRoleCatalog(catalog)).length) add('EXTERNAL_CATALOG_INVALID', `roleAssignments[${index}]`, '外部 catalog 無效')
      if (!catalogRole) add('EXTERNAL_ROLE_UNKNOWN', `roleAssignments[${index}].roleId`, '外部 role 不存在')
      else {
        const historicalRole=assignment.applicationId==='ai-pdm'&&historicalAiPdmRoleSnapshotMatches(assignment,catalogRole,catalogs)
        const surfaceIssue = genericV2AssignmentSurfaceIssue(assignment.applicationId, { stableRoleId: assignment.roleId, code: assignment.roleCodeSnapshot }, historicalRole?{...catalogRole,status:'active'}:catalogRole)
        if (surfaceIssue) add(surfaceIssue, `roleAssignments[${index}]`, surfaceIssue === 'PRIVILEGED_ASSIGNMENT_SURFACE_REQUIRED' ? '特權角色必須使用專用治理介面' : 'catalog role policy 不完整或矛盾')
        // A retained assignment is provenance, not a fresh grant. The owner
        // command separately rejects creation/restoration of inactive roles.
        if (catalogRole.status !== 'active' && !(assignment.applicationId==='ai-pdm'&&historicalAiPdmRoleSnapshotMatches(assignment,catalogRole,catalogs))) add('EXTERNAL_ROLE_INACTIVE', `roleAssignments[${index}].roleId`, '外部 role 已停用')
        if (!catalogRole.assignable) add('EXTERNAL_ROLE_UNASSIGNABLE', `roleAssignments[${index}].roleId`, '外部 role 不可指派')
        if (!catalogRole.allowedScopeKinds.includes(assignment.scope.kind)) add('EXTERNAL_SCOPE_UNSUPPORTED', `roleAssignments[${index}].scope`, '外部 role 不允許此 scope')
        const currentSnapshot = assignment.catalogVersion === catalog?.catalogVersion &&
          assignment.roleCodeSnapshot === catalogRole.code && assignment.roleNameSnapshot === catalogRole.displayName
        const historicalSnapshot = assignment.applicationId === 'ai-pdm'
          ? historicalAiPdmRoleSnapshotMatches(assignment, catalogRole, catalogs)
          : assignment.applicationId === 'financial-management-system'
            && historicalFinancialRoleSnapshotMatches(assignment, catalogRole, catalogs)
        if ((!currentSnapshot && !historicalSnapshot) || assignment.effectState !== 'not-synchronized') add('EXTERNAL_ASSIGNMENT_SNAPSHOT_INVALID', `roleAssignments[${index}]`, '外部 role snapshot 與 catalog 不一致')
      }
    }
    if (assignment.status === 'active') { const key = `${assignment.employeeId}|${assignment.applicationId}|${assignment.roleId}|${scopeKey(assignment.scope)}`; if (activeAssignments.has(key)) add('DUPLICATE_ACTIVE_ASSIGNMENT', `roleAssignments[${index}]`, '同一員工／角色／scope 只能有一筆 active assignment'); activeAssignments.set(key, assignment) }
  }
  for (const [index, delegation] of data.roleDelegations.entries()) {
    const sourceAssignment = data.roleAssignments.find((assignment) => assignment.id === delegation.sourceAssignmentId); const delegateSource = sourceAssignment?.applicationId === 'ai-pdm' ? sourceAssignment : undefined; const catalog = catalogByApp.get('ai-pdm'); const catalogRole = catalog?.roles.find((entry) => entry.stableRoleId === delegation.roleId)
    if (!sourceAssignment || !delegateSource || (delegation.status === 'active' && sourceAssignment.status !== 'active')) add('ROLE_DELEGATION_INVALID', `roleDelegations[${index}].sourceAssignmentId`, '代理來源 assignment 無效')
    if (delegation.fromEmployeeId === delegation.toEmployeeId) add('DELEGATION_SELF', `roleDelegations[${index}]`, '代理人不可與來源相同')
    if (source && (!employeeIds.has(delegation.fromEmployeeId) || !employeeIds.has(delegation.toEmployeeId))) add('EMPLOYEE_NOT_FOUND', `roleDelegations[${index}]`, 'employee 不存在')
    const historicalDelegation = delegateSource?.catalogVersion === delegation.catalogVersion &&
      historicalAiPdmRoleSnapshotMatches({ catalogVersion: delegation.catalogVersion,
        roleId: delegation.roleId, roleCodeSnapshot: delegateSource.roleCodeSnapshot,
         roleNameSnapshot: delegateSource.roleNameSnapshot, scope: delegation.scope }, catalogRole, catalogs)
    if (!catalog || !catalogRole || (delegation.catalogVersion !== catalog.catalogVersion && !historicalDelegation)) add('ROLE_DELEGATION_INVALID', `roleDelegations[${index}]`, '代理 catalog role 無效')
    if (catalogRole) {
      // Retained delegation is provenance, just like its source assignment.
      // Fresh delegation commands still require a selectable current role.
      const surfaceIssue = genericV2AssignmentSurfaceIssue('ai-pdm', { stableRoleId: delegation.roleId, code: catalogRole.code }, historicalDelegation ? { ...catalogRole, status: 'active' } : catalogRole)
      if (surfaceIssue) add(surfaceIssue, `roleDelegations[${index}]`, surfaceIssue === 'PRIVILEGED_ASSIGNMENT_SURFACE_REQUIRED' ? '特權角色不得使用一般代理路徑' : 'catalog role policy 不完整或矛盾')
      if (catalogRole.delegationAllowed !== true) add('ROLE_DELEGATION_INVALID', `roleDelegations[${index}]`, '外部 role 不允許代理')
    }
    if (delegateSource && (delegation.fromEmployeeId !== delegateSource.employeeId || delegation.applicationId !== delegateSource.applicationId || delegation.roleId !== delegateSource.roleId || delegation.catalogVersion !== delegateSource.catalogVersion || scopeKey(delegation.scope) !== scopeKey(delegateSource.scope) || delegation.effectState !== 'not-synchronized')) add('ROLE_DELEGATION_INVALID', `roleDelegations[${index}]`, '代理必須完整繼承來源 assignment')
    if (!iso(delegation.validFrom) || !iso(delegation.validTo) || Date.parse(delegation.validFrom) >= Date.parse(delegation.validTo) || (delegateSource && (Date.parse(delegation.validFrom) < Date.parse(delegateSource.validFrom) || (delegateSource.validTo !== null && Date.parse(delegation.validTo) > Date.parse(delegateSource.validTo))))) add('ROLE_DELEGATION_INVALID', `roleDelegations[${index}]`, '代理期間不可超出來源 assignment')
  }
  return issues
}

export function validateDocumentV2(document: GovernanceDocumentV2, source?: GovernanceOrgSource, catalogs: ExternalRoleCatalogSnapshotV1[] = []): GovernanceValidationIssue[] {
  const issues = validatePolicyDataV2(document.draft, source, catalogs)
  if (document.app !== 'OrgMaster' || document.schemaVersion !== 2) issues.push({ code: 'SCHEMA_UNSUPPORTED', path: '', message: 'schemaVersion 必須為 2' })
  if (document.activePolicyVersionId && !document.publishedVersions.some((version) => version.id === document.activePolicyVersionId)) issues.push({ code: 'ACTIVE_VERSION_NOT_FOUND', path: 'activePolicyVersionId', message: 'active version 不存在' })
  for (const catalog of catalogs) issues.push(...validateExternalRoleCatalog(catalog))
  return issues
}

export function validatePolicyDataV3(data: GovernancePolicyDataV3, source?: GovernanceOrgSource, catalogs: ExternalRoleCatalogSnapshotV1[] = [], at = new Date().toISOString()): GovernanceValidationIssue[] {
  const ordinaryAssignments: GovernanceRoleAssignmentV2[] = data.roleAssignments
    .filter((assignment) => !isSystemAdminRoleIdentity({ stableRoleId: assignment.roleId, code: assignment.roleCodeSnapshot }))
    .map(({ basis: _basis, subjectKind: _subjectKind, targetPrincipalId: _targetPrincipalId, sources: _sources, metadata: _metadata, createdByPrincipalId: _createdByPrincipalId, createdReason: _createdReason, ...assignment }) => assignment)
  const issues = validatePolicyDataV2({ ...data, roleAssignments: ordinaryAssignments }, source, catalogs, at)
  if (data.administration !== undefined && !administrationPolicySchema.safeParse(data.administration).success) issues.push({ code: 'ADMINISTRATION_INVALID', path: 'administration', message: '平台管理授權格式無效' })
  const add = (code: string, path: string, message: string) => issues.push({ code, path, message })
  const catalog = catalogs.find((value) => value.applicationId === 'ai-pdm')
  const admissions = data.principalAdmissions ?? []
  const links = new Map(data.identityLinks.map((link) => [link.id, link]))
  const activeKeys = new Set<string>()

  for (const [index, assignment] of data.roleAssignments.entries()) {
    const path = `roleAssignments[${index}]`
    const isSystemAdmin = isSystemAdminRoleIdentity({ stableRoleId: assignment.roleId, code: assignment.roleCodeSnapshot })
    if (assignment.applicationId === 'erp-hcm' &&
      (assignment.subjectKind !== 'employee' || assignment.targetPrincipalId !== null ||
       assignment.basis !== 'manual' || assignment.sources.length !== 0)) {
      add('ERP_ROLE_ASSIGNMENT_INVALID', path, 'ERP 請款角色須直接指派給員工')
    }
    if (assignment.basis === 'manual' && assignment.sources.length) add('ASSIGNMENT_SOURCE_INVALID', `${path}.sources`, 'manual assignment 不得含Position source')
    if (assignment.basis === 'position_adoption' && !assignment.sources.length) add('ASSIGNMENT_SOURCE_INVALID', `${path}.sources`, 'position adoption assignment 必須至少有一個source')
    if (!isSystemAdmin && (assignment.subjectKind !== 'employee' || assignment.targetPrincipalId !== null)) add('ASSIGNMENT_SUBJECT_INVALID', path, '一般角色必須以Employee為subject')
    if (!isSystemAdmin) continue

    const role = catalog?.roles.find((value) => value.stableRoleId === assignment.roleId)
    if (!role || classifyAssignmentSurface('ai-pdm', role) !== 'privileged_system_admin') add('CATALOG_ROLE_CONTRACT_MISMATCH', path, 'system_admin catalog policy不完整或矛盾')
    if (assignment.applicationId !== 'ai-pdm' || assignment.roleId !== 'role-system-admin' || assignment.roleCodeSnapshot !== 'system_admin'
      || assignment.basis !== 'manual' || assignment.subjectKind !== 'principal' || !assignment.targetPrincipalId
      || assignment.scope.kind !== 'global' || assignment.sources.length
      || !['active', 'revoked'].includes(assignment.status)
      || (assignment.status === 'active' && assignment.validTo !== null)
      || (assignment.status === 'revoked' && (assignment.validTo === null || !Number.isFinite(Date.parse(assignment.validTo)) || Date.parse(assignment.validTo) < Date.parse(assignment.validFrom)))
      || (assignment.catalogVersion !== catalog?.catalogVersion &&
        !historicalAiPdmRoleSnapshotMatches(assignment, role, catalogs)) || assignment.effectState !== 'not-synchronized') {
      add('PRIVILEGED_ASSIGNMENT_INVALID', path, 'system_admin只允許server-derived principal-scoped V3 assignment')
    }
    const matchingAdmissions = admissions.filter((admission) => {
      const link = admission.identityLinkId ? links.get(admission.identityLinkId) : undefined
      return admission.accountType === 'human_privileged' && admission.status === 'active' && link?.principalId === assignment.targetPrincipalId
        && link.employeeId === assignment.employeeId && isActiveAt(link.status, link.validFrom, link.validTo, at)
    })
    if (matchingAdmissions.length !== 1) add('PRIVILEGED_PRINCIPAL_REQUIRED', `${path}.targetPrincipalId`, 'target必須唯一解析到同Employee的active human_privileged admission')
    if (assignment.status === 'active') {
      const key = `${assignment.targetPrincipalId}|${assignment.applicationId}|${assignment.roleId}|global`
      if (activeKeys.has(key)) add('DUPLICATE_ACTIVE_ASSIGNMENT', path, '同一exact principal／role／scope只能有一筆active assignment')
      activeKeys.add(key)
    }
  }

  for (const [index, grant] of data.managementGrants.entries()) {
    const link = data.identityLinks.find((value) => value.principalId === grant.principalId && value.employeeId === grant.employeeId)
    const admission = admissions.find((value) => value.identityLinkId === link?.id && value.status === 'active')
    if (!link || !admission || !isActiveAt(link.status, link.validFrom, link.validTo, at)) add('MANAGEMENT_GRANT_PRINCIPAL_INVALID', `managementGrants[${index}]`, 'management grant必須指向active admitted principal')
    if (grant.capability === 'orgmaster.cross_app_override' && admission?.accountType !== 'human_privileged') add('PRIVILEGED_OVERRIDE_PRINCIPAL_INVALID', `managementGrants[${index}]`, 'cross-app override只允許human_privileged principal')
  }
  return issues
}

export function validateDocumentV3(document: GovernanceDocumentV3, source?: GovernanceOrgSource, catalogs: ExternalRoleCatalogSnapshotV1[] = []): GovernanceValidationIssue[] {
  const issues = validatePolicyDataV3(document.draft, source, catalogs)
  if (document.app !== 'OrgMaster' || document.schemaVersion !== 3) issues.push({ code: 'SCHEMA_UNSUPPORTED', path: '', message: 'schemaVersion 必須為 3' })
  if (document.activePolicyVersionId && !document.publishedVersions.some((version) => version.id === document.activePolicyVersionId && version.kind === 'assignment-governance-v3')) issues.push({ code: 'ACTIVE_VERSION_NOT_FOUND', path: 'activePolicyVersionId', message: 'active version 必須是V3' })
  for (const catalog of catalogs) issues.push(...(catalog.applicationId === 'financial-management-system' ? validateFinancialExternalRoleCatalog(catalog) : validateExternalRoleCatalog(catalog)))
  return issues
}
