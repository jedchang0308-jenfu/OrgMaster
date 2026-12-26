import type { GovernanceCommandV2, GovernanceDocumentV2, GovernanceRoleAssignmentV2, ExternalRoleCatalogSnapshotV1, GovernanceCommandReceiptV2, GovernanceExpectedCatalogV1, GovernanceCommandQueryResultV1 } from './types'
import type { PrivilegedAssignmentExpected, PrivilegedAssignmentRequest } from './privilegedAssignments'
import type { GovernanceDocumentViewV2 } from './governancePresentation'
import type { EmployeeRecommendationRequest, EmployeeRecommendationResponse } from './employeeRecommendations'
import type { AdministrationCommand,AdministrationCatalogBindings } from './administration'
import type { AdministrativeGrantV1 } from './types'
export interface AdministrationWorkspace {
 contractVersion:'orgmaster.administration-workspace.v1';governanceRevision:string;organizationRevision:string;administrationVersion:number;initialized:boolean;
 grants:AdministrativeGrantV1[];catalogBindings:AdministrationCatalogBindings;admission:{read:boolean;mutate:boolean};correlationId:string
 eligiblePrincipals?:Array<{principalId:string;employeeId:string;employeeName?:string;accountType:'human_personal'|'human_privileged'}>
}
export interface AdministrationPreview {contractVersion:'orgmaster.administration-preview.v1';commandId:string;requestHash:string;previewHash:string;expiresAt:string;diff:{grantIds:string[];result:string;operation?:string;employeeId?:string;applicationId?:keyof typeof import('./administration').ADMINISTRATIVE_ROLE_IDS|null;applicationIds?:Array<keyof typeof import('./administration').ADMINISTRATIVE_ROLE_IDS>};correlationId:string}
export interface AdministrationCommandReceipt {commandId:string;result:'applied'|'no_change';administrationVersion:number;publishedPolicyId:string;grantIds:string[];outboxIds:string[];activation:'pending'|'acknowledged';correlationId:string}

import { captureOrgMasterPermissionInvalidation } from '../auth/permissionInvalidation'
import { isOrgMasterPermissionProjection } from '../auth/permissionContract'

export const GOVERNANCE_API_PATH = '/api/orgmaster/governance'
export type GovernanceVersionSummary = { id: string; kind: 'legacy-policy-v1' | 'assignment-governance-v2' | 'assignment-governance-v3'; versionNumber: number; publishedAt: string; publishedByPrincipalId: string; publishReason: string; snapshotHash: string; organizationVersionId: string | null; effectState: string }
export type GovernanceApiSnapshot = { erpExpenseCatalogReady?: boolean; erpOperationsReady?: boolean; document: GovernanceDocumentViewV2; catalogs: ExternalRoleCatalogSnapshotV1[]; revision: string; activeVersionId: string | null; versions: GovernanceVersionSummary[] }
export type FinancialInitialAuthorityRequest = {
  employeeId: string
  stableRoleIds: string[]
  scope: { kind: 'workspace'; value: string }
  validFrom: string
  validUntil: string | null
  reason: string
  release: Record<string, unknown>
  expectedGovernanceRevision: string
  expectedOrganizationRevision: string
}
export type FinancialInitialAuthorityPreview = {
  applicationId: 'financial-management-system'
  catalogBinding: { catalogVersion: string; catalogSha256: string }
  beforeAssignments: unknown[]
  afterAssignments: Array<{ employeeId: string; roleId: string; roleNameSnapshot: string }>
  beforeGrants: unknown[]
  afterGrants: Array<{ employeeId: string; principalId: string; capability: string }>
  authorizationEffect: 'not_committed'
  organizationRevision: string
  requestHash: string
  previewHash: string
}
export type PrivilegedAssignmentWorkspace = {
  contractVersion: 'orgmaster.privileged-assignment-workspace.v1'
  applicationId: 'ai-pdm'
  stableRoleId: 'role-system-admin'
  catalogVersion: string
  catalogPayloadHash: string
  governanceRevision: string
  organizationVersionId: string
  organizationRevision: string
  sourceDataAt: string
  mutationAllowed: boolean
  blockers: string[]
  role: {
    stableRoleId: 'role-system-admin'
    roleCode: 'system_admin'
    displayName: string
    status: 'active'
    assignable: true
    riskLevel: 'critical'
    subjectKind: 'principal'
    assignmentTier: 'cross_app_override'
    recommendationAllowed: false
    delegationAllowed: false
    allowedScopeKinds: ['global']
  } | null
  eligiblePrincipals: Array<{
    employeeId: string
    principalAdmissionId: string
    principalHint: string
    accountType: 'human_privileged'
    status: 'active'
  }>
  assignments: Array<{
    assignmentId: string
    employeeId: string
    principalAdmissionId: string
    principalHint: string
    status: 'active' | 'revoked'
    validFrom: string
    validTo: string | null
    auditReference: string
  }>
}
export type PrivilegedAssignmentOperationResponse = {
  contractVersion: 'orgmaster.privileged-assignment-operation.v1'
  phase: 'preview'
  operation: 'grant_system_admin' | 'revoke_system_admin'
  applicationId: 'ai-pdm'
  stableRoleId: 'role-system-admin'
  payload: { employeeId: string; principalAdmissionId: string } | { assignmentId: string }
  expected: PrivilegedAssignmentExpected
  reason: string
  requestHash: string
  preview: {
    previewHash: string
    beforeHolderCount: number
    afterHolderCount: number
    targetHint: string
    affectedSessionCount: number
    securityAlertRequired: true
  }
}
export class GovernanceApiError extends Error { constructor(public readonly code: string, public readonly status: number, public readonly issues?: unknown) { super(code) } }
const headers = { 'Content-Type': 'application/json', 'X-OrgMaster-Dev-Issuer': 'urn:orgmaster:dev', 'X-OrgMaster-Dev-Subject': 'local-admin' }
async function request<T>(path: string, init: RequestInit = {}) {
  const invalidate = captureOrgMasterPermissionInvalidation()
  const response = await fetch(`${GOVERNANCE_API_PATH}${path}`, { ...init, headers: { ...headers, ...(init.headers ?? {}) } })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) {
    const code = payload.code ?? payload.error ?? 'GOVERNANCE_REQUEST_FAILED'
    if (response.status === 401 && code !== 'AUTH_RECENT_REQUIRED') invalidate('unauthenticated')
    else if (response.status === 403) invalidate('forbidden')
    throw new GovernanceApiError(code, response.status, payload.issues)
  }
  if (init.method === 'POST' && (path === '/versions' || path === '/active-version' || path === '/changes')) invalidate('permissions-changed')
  return { payload: payload as T, revision: response.headers.get('X-OrgMaster-Governance-Revision') ?? '' }
}
export async function loadGovernance(view?: 'assignments') { return request<GovernanceApiSnapshot>(view ? '/?view=assignments' : '/') }
export function readDraftIssues() {
  return request<{revision: string; count: number; employeeIds: string[]}>('/draft/missing-assignments')
}
export function cleanDraftAssignments(expectedRevision: string, count: number, employeeIds: string[]) {
  return request('/draft/missing-assignments', { method: 'PATCH', body: JSON.stringify({ expectedRevision, count, employeeIds }) })
}
export type GovernanceUserLinks = {
  contractVersion: 'orgmaster.governance-user-links.v1'
  revision: string
  links: (Pick<GovernanceDocumentViewV2['draft']['identityLinks'][number], 'id' | 'principalId' | 'employeeId' | 'issuer' | 'subjectHint' | 'status'>
    & { accountType: string | null })[]
}
export async function loadGovernanceUserLinks() {
  const result = await request<GovernanceUserLinks>('/?view=current')
  if (result.payload.contractVersion !== 'orgmaster.governance-user-links.v1' || !Array.isArray(result.payload.links)
    || !result.revision || result.payload.revision !== result.revision) throw new GovernanceApiError('GOVERNANCE_READ_FAILED', 500)
  return result
}
export async function loadGovernanceSession(principalId: string, signal?: AbortSignal) {
  const response = await fetch(`${GOVERNANCE_API_PATH}/session`, { signal, credentials: 'same-origin', cache: 'no-store' })
  const payload: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const unavailable = response.status === 503 && (payload as { error?: unknown } | null)?.error === 'ORGMASTER_SOURCE_UNAVAILABLE'
    throw new GovernanceApiError(unavailable ? 'ORGMASTER_SOURCE_UNAVAILABLE' : 'PERMISSION_REQUEST_FAILED', response.status)
  }
  if (!isOrgMasterPermissionProjection(payload, principalId)) throw new GovernanceApiError('PERMISSION_CONTRACT_MISMATCH', 503)
  return { payload, revision: response.headers.get('X-OrgMaster-Governance-Revision') ?? '' }
}
export const loadAdministrationWorkspace=()=>request<AdministrationWorkspace>('/administrators')
export const previewAdministration=(command:AdministrationCommand)=>request<AdministrationPreview>('/administrators/preview',{method:'POST',body:JSON.stringify(command)})
export const commitAdministration=(command:AdministrationCommand)=>request<AdministrationCommandReceipt>('/administrators/commands',{method:'POST',body:JSON.stringify(command)})
export const loadAdministrationCommand=(commandId:string)=>request<AdministrationCommandReceipt>(`/administrators/commands/${encodeURIComponent(commandId)}`)
export async function recommendGovernanceEmployees(input: EmployeeRecommendationRequest, signal?: AbortSignal) { return request<EmployeeRecommendationResponse>('/employee-recommendations', { method: 'POST', body: JSON.stringify(input), signal }) }
export async function linkCurrentGovernanceIdentity(revision: string, commandId: string, employeeId: string) { return request<{ status: string; document: GovernanceDocumentViewV2; revision: string }>('/identity-links/current', { method: 'POST', body: JSON.stringify({ expectedRevision: revision, commandId, employeeId }) }) }
export async function patchGovernanceDraft(revision: string, command: GovernanceCommandV2, expectedOrganizationRevision?: string, expectedCatalog?: GovernanceExpectedCatalogV1) { return request<{ status: string; document: GovernanceDocumentViewV2; revision: string }>('/draft', { method: 'PATCH', body: JSON.stringify({ expectedRevision: revision, command, expectedOrganizationRevision, expectedCatalog }) }) }
export async function validateGovernanceAssignment(value: Partial<GovernanceRoleAssignmentV2>) { return request<{ status: 'valid' | 'invalid'; issues: Array<{ code: string; path: string; message: string }>; catalogVersion: string; payloadHash: string; effectState: string; checkedAt: string }>('/validate/assignment', { method: 'POST', body: JSON.stringify(value) }) }
export async function publishGovernancePolicy(revision: string, commandId: string, reason: string, organizationVersionId: string, expectedOrganizationRevision?: string, expectedCatalog?: GovernanceExpectedCatalogV1) { return request<{ versionSummary: GovernanceVersionSummary; revision: string }>('/versions', { method: 'POST', body: JSON.stringify({ expectedRevision: revision, commandId, reason, organizationVersionId, expectedOrganizationRevision, expectedCatalog }) }) }
export async function publishGovernanceChange(revision: string, command: import('./immediateChanges').ImmediateGovernanceCommand, expectedOrganizationRevision?: string, expectedCatalog?: GovernanceExpectedCatalogV1) {
  return request<{ status: string; document: GovernanceDocumentViewV2; revision: string }>('/changes', {
    method: 'POST', body: JSON.stringify({ expectedRevision: revision, command, expectedOrganizationRevision, expectedCatalog }),
  })
}
export async function setActiveGovernanceVersion(revision: string, commandId: string, reason: string, versionId: string | null, expectedOrganizationRevision?: string, expectedCatalog?: GovernanceExpectedCatalogV1) { return request<{ activePolicyVersionId: string | null; revision: string }>('/active-version', { method: 'POST', body: JSON.stringify({ expectedRevision: revision, commandId, reason, versionId, expectedOrganizationRevision, expectedCatalog }) }) }
export async function loadGovernanceVersion(id: string) { return request<{ version: GovernanceDocumentV2['publishedVersions'][number] }>(`/versions/${encodeURIComponent(id)}`) }
export async function loadGovernanceAudit(limit = 50, cursor?: string | null) { return request<{ items: unknown[]; nextCursor: string | null }>(`/audit?limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`) }
export async function loadGovernanceCommandResult(commandId: string) { return request<GovernanceCommandQueryResultV1>(`/commands/${encodeURIComponent(commandId)}`) }
function privilegedOperationBody(requestValue: PrivilegedAssignmentRequest, phase: 'preview' | 'publish') {
  return {
    contractVersion: 'orgmaster.privileged-assignment-operation.v1' as const,
    phase,
    operation: requestValue.operation,
    applicationId: requestValue.applicationId,
    stableRoleId: requestValue.stableRoleId,
    payload: requestValue.operation === 'grant_system_admin'
      ? { employeeId: requestValue.employeeId, principalAdmissionId: requestValue.principalAdmissionId }
      : { assignmentId: requestValue.assignmentId },
    expected: requestValue.expected,
    reason: requestValue.reason.trim(),
  }
}
export async function loadPrivilegedAssignmentWorkspace() { return request<PrivilegedAssignmentWorkspace>('/privileged-assignments?applicationId=ai-pdm&stableRoleId=role-system-admin') }
export async function previewPrivilegedAssignment(requestValue: PrivilegedAssignmentRequest) { return request<PrivilegedAssignmentOperationResponse>('/privileged-assignments/preview', { method: 'POST', body: JSON.stringify(privilegedOperationBody(requestValue, 'preview')) }) }
export async function publishPrivilegedAssignment(requestValue: PrivilegedAssignmentRequest, commandId: string, requestHash: string, previewHash: string) { return request<GovernanceCommandReceiptV2>('/privileged-assignments/publish', { method: 'POST', body: JSON.stringify({ ...privilegedOperationBody(requestValue, 'publish'), commandId, requestHash, preview: { previewHash } }) }) }
export async function loadPrivilegedAssignmentReceipt(commandId: string) { return request<GovernanceCommandReceiptV2>(`/privileged-assignments/commands/${encodeURIComponent(commandId)}`) }
export async function previewFinancialInitialAuthority(input: FinancialInitialAuthorityRequest) { return request<FinancialInitialAuthorityPreview>('/applications/financial-management-system/initial-authority/preview', { method: 'POST', body: JSON.stringify(input) }) }
export async function publishFinancialInitialAuthority(input: FinancialInitialAuthorityRequest, commandId: string, requestHash: string, previewHash: string) { return request<GovernanceCommandReceiptV2 & { authorizationEffect: 'committed' }>('/applications/financial-management-system/initial-authority/publish', { method: 'POST', body: JSON.stringify({ ...input, commandId, requestHash, previewHash }) }) }
export async function loadFinancialInitialAuthorityReceipt(commandId: string) { return request<GovernanceCommandReceiptV2>(`/applications/financial-management-system/initial-authority/commands/${encodeURIComponent(commandId)}`) }
