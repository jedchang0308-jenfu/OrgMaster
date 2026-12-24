import { erpCatalogState } from './erpExpenseCatalog'
import { PdmPublicationError } from './orgmasterPdmPublication'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { readFinancialEmployeeDirectory } from './fmsEmployeeDirectory'
import { financialWorkspaceReturnUrl } from './fmsWorkspaceNavigation'
import { ORGMASTER_PERMISSIONS } from '../src/governance/aiPdmCatalog'
import type { Connect, Plugin, PreviewServer, ViteDevServer } from 'vite'
import { applyDraftCommand, publishGovernance, readGovernanceAudit, readGovernanceCommandResult, readGovernanceForDisplay, readDraftIssues, activeEditingView, readGovernanceStore, validateAssignmentCandidate, GovernanceStoreError } from './orgmasterGovernanceStore'
import { developmentPermissionForActor, resolveDevelopmentIdentity } from './orgmasterGovernanceIdentity'
import { withGovernanceSessionReadDiagnostic } from './orgmasterGovernanceReadDiagnostic'
import { evaluateVerifiedPrincipalPermission, hasEffectiveOrgmasterWorkspaceRole } from '../src/governance/evaluatePermission'
import { hasPlatformAppointment, publishedAdministrationPolicy } from '../src/governance/administration'
import { GovernanceValidationError } from '../src/governance/validation'
import { isImmediateGovernanceCommand } from '../src/governance/immediateChanges'
import { publishGovernanceChange } from './orgmasterGovernanceStore'
import { ensureCommandShape } from '../src/governance/commands'
import type { GovernanceActorContext, GovernanceCommandReceiptV2, GovernanceCommandV2, GovernanceDocumentV3, GovernanceExpectedCatalogV1, GovernanceIdentityLinkV1 } from '../src/governance/types'
import { createHash, randomUUID } from 'node:crypto'
import { readActiveAiPdmRoleCatalog } from './applicationRoleCatalogRegistry'
import { storedGovernanceCatalogs } from './governanceReduction'
import { readVerifiedRequestIdentity, verifiedGovernanceActor } from './orgmasterRequestIdentity'
import { hasCrossAppOverride, PrivilegedAssignmentError, type PrivilegedAssignmentRequest } from '../src/governance/privilegedAssignments'
import { previewPrivilegedAssignment, publishPrivilegedAssignment, readPrivilegedAssignmentReceipt, readPrivilegedAssignmentWorkspace } from './privilegedAssignmentStore'
import {
  AiPdmRoleCapabilityStoreError,
  previewAiPdmRoleCapabilityChange,
  publishAiPdmRoleCapabilityChange,
  readAiPdmRoleCapabilityChangeFeed,
  readAiPdmRoleCapabilityProjection,
  readAiPdmRoleCapabilityWorkspace,
  readAiPdmRoleCapabilityReceipt,
  resolveAiPdmRoleCapabilityUnknown,
  type AiPdmRoleCapabilityMutation,
} from './aiPdmRoleCapabilityStore'
import { ApplicationEntitlementError, canManageFinancialAssignments, type FinancialManagementCapability, type FinancialManagementGrantInput, type FinancialRoleAssignmentInput, type FinancialRoleAssignmentPublishInput, type FinancialManagementGrantPublishInput } from './applicationEntitlementCommon'
import { previewFinancialRoleAssignment, publishFinancialRoleAssignment, readFinancialRoleAssignmentReceipt, readFinancialRoleAssignmentWorkspace } from './applicationRoleAssignmentStore'
import { previewFinancialManagementGrant, publishFinancialManagementGrant, readFinancialManagementGrantReceipt, readFinancialManagementGrantWorkspace } from './applicationManagementGrantStore'
import { FinancialCatalogReleaseError, publishedFinancialRoleCatalog } from './financialCatalogReleaseStore'
import { activateFinancialCatalog, previewFinancialCatalogActivation, readFinancialCatalogActivationReceipt, readFinancialCatalogActivationWorkspace, type FinancialCatalogActivationOptions } from './financialCatalogActivationStore'
import { readFinancialCatalogHandoffSource } from './financialCatalogIntent'
import { createDefaultFinancialCatalogInitializationOwnerReader } from './financialCatalogInitializationOwnerHttp'
import { previewFinancialInitialAuthority, publishFinancialInitialAuthority, readFinancialInitialAuthorityReceipt, type FinancialInitialAuthorityInput, type FinancialInitialAuthorityPublishInput } from './financialInitialAuthorityStore'
import { resolveIdentityLinkUpsert, assertIdentityLinkStatusMutationAllowed as assertIdentityLinkStatusMutationAllowedPolicy } from './orgmasterIdentityLinkPolicy'
import { recommendGovernanceEmployees } from './employeeRecommendationService'
import { LOCAL_IDENTITY_ISSUER } from '../contracts/local-principal-sandbox/v1/protocol.mjs'
import { warnOrgmasterLocalPersistenceDiagnostic, withOrgmasterLocalPrincipalDiagnosticContext } from './orgmasterPersistenceRepository'
import { handleAdministrationRequest,createAdministrationRequestHandler,type AdministrationRequestOptions } from './orgmasterAdministrationApi'
import type {OrgmasterAuthRuntime} from './orgmasterAuthApi'

export const API_PATH = '/api/orgmaster/governance'
const MAX_BODY = 1024 * 1024
const V2_COMMANDS = ['UPSERT_IDENTITY_LINK', 'SET_IDENTITY_LINK_STATUS', 'UPSERT_APPLICATION_ROLE', 'SET_APPLICATION_ROLE_STATUS', 'UPSERT_PERMISSION', 'SET_PERMISSION_STATUS', 'SET_ROLE_PERMISSION_GRANT', 'REMOVE_ROLE_PERMISSION_GRANT', 'UPSERT_ROLE_ASSIGNMENT', 'REVOKE_ROLE_ASSIGNMENT', 'RESTORE_ROLE_ASSIGNMENT', 'REMOVE_ROLE_ASSIGNMENT', 'UPSERT_ROLE_DELEGATION', 'REVOKE_ROLE_DELEGATION'] as const
const LEGACY_EXTERNAL_COMMANDS = ['UPSERT_DELEGATION', 'REVOKE_DELEGATION', 'UPSERT_APPROVAL_POLICY', 'SET_APPROVAL_POLICY_STATUS']
function sendJson(response: ServerResponse, status: number, payload: unknown, revision?: string) { response.statusCode = status; response.setHeader('Content-Type', 'application/json; charset=utf-8'); response.setHeader('Cache-Control', 'no-store'); if (revision) response.setHeader('X-OrgMaster-Governance-Revision', revision); response.end(JSON.stringify(payload)) }
function readBody(request: IncomingMessage) { return new Promise<string>((resolve, reject) => { const chunks: Buffer[] = []; let size = 0; request.on('data', (chunk: Buffer | string) => { const buffer = Buffer.from(chunk); size += buffer.length; if (size > MAX_BODY) { reject(new GovernanceStoreError('PAYLOAD_TOO_LARGE')); request.destroy(); return } chunks.push(buffer) }); request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8'))); request.on('error', reject) }) }
async function parseBody(request: IncomingMessage) { const contentType = String(request.headers['content-type'] ?? '').toLowerCase(); if (!contentType.startsWith('application/json')) throw new GovernanceStoreError('INVALID_JSON'); const raw = await readBody(request); if (!raw) throw new GovernanceStoreError('INVALID_JSON'); try { return JSON.parse(raw) as Record<string, unknown> } catch { throw new GovernanceStoreError('INVALID_JSON') } }
function sanitizeIdentity(link: any) { const { subject: _subject, ...rest } = link; return { ...rest, subjectHint: typeof link.subject === 'string' && link.subject.length > 4 ? `••••${link.subject.slice(-4)}` : '••••', subjectFingerprint: createHash('sha256').update(`${link.issuer}\0${link.subject}`).digest('hex').slice(0, 12) } }
function sanitizedDocument(document: any) { return { ...document,
  commandReceipts: document.commandReceipts?.map(({ financialCatalogActivation: _activationProof, ...receipt }: GovernanceCommandReceiptV2) => receipt),
  draft: { ...document.draft, identityLinks: document.draft.identityLinks.map(sanitizeIdentity) }, publishedVersions: document.publishedVersions.map((version: any) => ({ ...version, policy: { ...version.policy, identityLinks: version.policy.identityLinks.map(sanitizeIdentity) } })) } }
export function governanceErrorStatus(code: string) { if (code === 'IDENTITY_CONTEXT_REQUIRED' || code === 'IDENTITY_REQUIRED') return 401; if (code === 'IDENTITY_AUTHORITY_UNAVAILABLE' || code === 'IDENTITY_PROVIDER_NOT_CONFIGURED' || code === 'EXTERNAL_CATALOG_UNAVAILABLE' || code === 'ROLE_CAPABILITY_READ_FAILED' || code === 'ORGMASTER_SOURCE_UNAVAILABLE' || code === 'SECURITY_ALERT_PERSIST_FAILED' || code === 'FINANCIAL_CATALOG_UNAVAILABLE' || code === 'CATALOG_REGISTRY_UNAVAILABLE' || code === 'FINANCIAL_CATALOG_RELEASE_UNAVAILABLE' || code === 'ENTITLEMENT_AUTHORITY_SWITCH_FAILED' || code === 'authority_transaction_mode_invalid') return 503; if (['GOVERNANCE_ADMIN_REQUIRED', 'GOVERNANCE_PUBLISH_REQUIRED', 'ROLE_POSITION_ADOPTION_FORBIDDEN', 'PRIVILEGED_OVERRIDE_REQUIRED', 'PRIVILEGED_VIEW_REQUIRED', 'PRIVILEGED_MUTATION_REQUIRED', 'PRIVILEGED_SELF_ASSIGNMENT_DENIED', 'STEP_UP_REQUIRED', 'APP_MANAGEMENT_GRANT_REQUIRED', 'APP_PUBLISH_GRANT_REQUIRED', 'PRIVILEGED_ADMIN_REQUIRED', 'INITIAL_AUTHORITY_TARGET_INVALID', 'ENTITLEMENT_AUTHORITY_SWITCH_FORBIDDEN', 'ENTITLEMENT_AUTHORITY_SYSTEM_ADMIN_REQUIRED'].includes(code)) return 403; if (['POLICY_VERSION_NOT_FOUND', 'ROLE_NOT_FOUND', 'PRIVILEGED_ASSIGNMENT_NOT_FOUND', 'EMPLOYEE_NOT_FOUND', 'PRINCIPAL_NOT_FOUND', 'COMMAND_NOT_FOUND', 'ASSIGNMENT_NOT_FOUND', 'IDENTITY_LINK_NOT_FOUND', 'ENTITLEMENT_AUTHORITY_STATE_NOT_FOUND'].includes(code)) return 404; if (code === 'PAYLOAD_TOO_LARGE') return 413; if (['REVISION_CONFLICT', 'COMMAND_ID_REUSED', 'COMMAND_STILL_PROCESSING', 'COMMAND_PROCESSING_LEASE_EXPIRED', 'COMMAND_NOT_OBSERVED', 'COMMAND_ALREADY_TERMINAL', 'REQUEST_HASH_MISMATCH', 'PREVIEW_HASH_MISMATCH', 'CATALOG_VERSION_CONFLICT', 'CATALOG_PAYLOAD_HASH_MISMATCH', 'ORGANIZATION_VERSION_INVALID', 'EXTERNAL_CATALOG_READ_ONLY', 'EXTERNAL_CATALOG_VERSION_CONFLICT', 'EXTERNAL_CATALOG_STALE', 'LEGACY_MIGRATION_UNRESOLVED', 'LEGACY_POLICY_REACTIVATION_FORBIDDEN', 'GOVERNANCE_V3_MIGRATION_REQUIRED', 'GOVERNANCE_REVISION_CONFLICT', 'ORGANIZATION_REVISION_CONFLICT', 'CATALOG_BINDING_CONFLICT', 'PREVIEW_HASH_CONFLICT', 'REQUEST_HASH_CONFLICT', 'COMMAND_ID_CONFLICT', 'IDENTITY_LINK_CONFLICT', 'IDENTITY_ACCOUNT_FLOW_REQUIRED', 'ENTITLEMENT_AUTHORITY_VERSION_CONFLICT', 'ENTITLEMENT_AUTHORITY_OPERATION_REUSED', 'ENTITLEMENT_AUTHORITY_ACTIVE_VERSION_REQUIRED', 'ENTITLEMENT_AUTHORITY_SOURCE_UNCHANGED', 'FINANCIAL_CATALOG_RELEASE_CONFLICT', 'INITIAL_AUTHORITY_ALREADY_EXISTS', 'legacy_receipt_unbound'].includes(code)) return 409; if (['GOVERNANCE_VALIDATION_FAILED', 'EXTERNAL_CATALOG_INVALID', 'EXTERNAL_ROLE_UNKNOWN', 'EXTERNAL_ROLE_INACTIVE', 'EXTERNAL_ROLE_UNASSIGNABLE', 'EXTERNAL_SCOPE_UNSUPPORTED', 'ROLE_DELEGATION_INVALID', 'PUBLISHER_NOT_LINKED', 'GOVERNANCE_ADMIN_CONTINUITY_REQUIRED', 'POSITION_NOT_FOUND', 'POSITION_NOT_ADOPTED', 'PRIVILEGED_PRINCIPAL_REQUIRED', 'CATALOG_ROLE_CONTRACT_MISMATCH', 'UNSUPPORTED_SUBJECT', 'UNSUPPORTED_SCOPE', 'INVALID_VALIDITY', 'CATALOG_INCOMPATIBLE', 'INITIAL_AUTHORITY_ROLE_SET_INVALID', 'SELF_GRANT_FORBIDDEN', 'GOVERNANCE_CONTINUITY_REQUIRED', 'DUPLICATE_ACTIVE_ASSIGNMENT', 'EMPLOYEE_NOT_ACTIVE', 'SELF_IDENTITY_LINK_DEACTIVATION_FORBIDDEN', 'IDENTITY_LINK_ACTIVE_ADMISSION_FORBIDDEN', 'ENTITLEMENT_AUTHORITY_EMPLOYEE_INACTIVE', 'ENTITLEMENT_AUTHORITY_TARGET_IDENTITY_INVALID', 'ENTITLEMENT_AUTHORITY_ASSIGNMENT_INVALID', 'FINANCIAL_CATALOG_RELEASE_INVALID'].includes(code)) return 422; if (['INVALID_JSON', 'INVALID_COMMAND', 'ENTITLEMENT_AUTHORITY_SWITCH_INPUT_INVALID'].includes(code)) return 400; if (code === 'LEGACY_GOVERNANCE_EVALUATOR_RETIRED' || code === 'CHANGE_CURSOR_EXPIRED') return 410; return 500 }
function errorResponse(response: ServerResponse, error: unknown) { if (error instanceof PdmPublicationError) {
  sendJson(response, error.code === 'PDM_PUBLICATION_PENDING' ? 503 : 409, { error: error.code })
  return
}
  const applicationError = error instanceof ApplicationEntitlementError; const releaseError = error instanceof FinancialCatalogReleaseError; const code = applicationError ? error.code : releaseError ? error.code : error instanceof GovernanceStoreError ? error.code : error instanceof AiPdmRoleCapabilityStoreError ? error.code : error instanceof PrivilegedAssignmentError ? error.code : error instanceof GovernanceValidationError ? 'GOVERNANCE_VALIDATION_FAILED' : 'GOVERNANCE_READ_FAILED'; if (governanceErrorStatus(code) >= 500) console.error(JSON.stringify({ event: 'orgmaster_governance_request_failed', code, details: error instanceof GovernanceStoreError ? error.details ?? null : null })); if (applicationError) { const retryable = ['FINANCIAL_CATALOG_UNAVAILABLE', 'CATALOG_REGISTRY_UNAVAILABLE', 'GOVERNANCE_REVISION_CONFLICT', 'ORGANIZATION_REVISION_CONFLICT'].includes(code); sendJson(response, governanceErrorStatus(code), { code, message: '目前無法完成權限治理操作。', correlationId: `corr-${randomUUID()}`, ...(retryable ? { retryable: true } : {}) }); return } sendJson(response, governanceErrorStatus(code), { error: code, ...(error instanceof GovernanceValidationError ? { issues: error.issues } : {}) }) }

function actorOrThrow(request: IncomingMessage, enabled: boolean, sessionRequired = false) { const actor = verifiedGovernanceActor(request) ?? resolveDevelopmentIdentity(request, enabled); if (!actor) throw new GovernanceStoreError(sessionRequired || enabled ? 'IDENTITY_CONTEXT_REQUIRED' : 'IDENTITY_PROVIDER_NOT_CONFIGURED'); return actor }
function aiPdmActorOrThrow(request: IncomingMessage, enabled: boolean) { const actor = resolveDevelopmentIdentity(request, enabled) ?? verifiedGovernanceActor(request); if (!actor) throw new GovernanceStoreError(enabled ? 'IDENTITY_CONTEXT_REQUIRED' : 'IDENTITY_PROVIDER_NOT_CONFIGURED'); return actor }
function independentlyAuthorizedFinancialRoute(path: string) {
  const base = '/applications/financial-management-system'
  return [`${base}/catalog/activation`, `${base}/catalog/activation/preview`, `${base}/catalog/activation/activate`, `${base}/catalog/releases/publish`,
    `${base}/employees`, `${base}/role-assignments`, `${base}/role-assignments/preview`, `${base}/role-assignments/publish`].includes(path)
    || new RegExp(`^${base}/(?:catalog/activation|role-assignments)/commands/[^/]+$`, 'u').test(path)
}
function canManage(document: any, actor: GovernanceActorContext) { return canPermission(document, actor, 'orgmaster.governance.manage') }
async function displayRoleCatalogs(document: GovernanceDocumentV3, root: string) {
  const financial = publishedFinancialRoleCatalog(document)
  const financialCatalogs = financial ? [financial] : []
  try { return [await readActiveAiPdmRoleCatalog(root), ...financialCatalogs] }
  catch (error) {
    const stored = storedGovernanceCatalogs(document)?.filter(value => value.applicationId === 'ai-pdm')
    if (!stored?.length && !financial) throw error
    // Historical metadata keeps existing assignments visible, but cannot enable new grants.
    return [...(stored ?? []).map(value => ({ ...value, validationState: 'unavailable' as const })), ...financialCatalogs]
  }
}
function canPermission(document: any, actor: GovernanceActorContext, permissionCode: string) { const development = developmentPermissionForActor(actor, permissionCode); if (development !== null) return development; if (actor.bootstrap && !document.activePolicyVersionId) return true; return evaluateVerifiedPrincipalPermission(document, actor, permissionCode).status === 'allowed' }
function canManageAiPdmRoleCapability(document: any, actor: GovernanceActorContext) { return actor.bootstrap || canPermission(document, actor, 'orgmaster.governance.manage') }
export function currentIdentityLinkValue(document: GovernanceDocumentV3, actor: GovernanceActorContext, employeeId: string, at = new Date().toISOString()): GovernanceIdentityLinkV1 {
  try { return resolveIdentityLinkUpsert(document, { employeeId, principalId: actor.principalId, issuer: actor.issuer, subject: actor.subject, newIdentityLinkId: `identity-${randomUUID()}` }, at) }
  catch (error) { if (error instanceof Error && error.message === 'IDENTITY_LINK_CONFLICT') throw new GovernanceStoreError('IDENTITY_LINK_CONFLICT'); throw error }
}
export function assertIdentityLinkStatusMutationAllowed(document: GovernanceDocumentV3, actor: GovernanceActorContext, id: string, status: 'active' | 'inactive') {
  try { assertIdentityLinkStatusMutationAllowedPolicy(document, { identityLinkId: id, employeeId: document.draft.identityLinks.find((link) => link.id === id)?.employeeId ?? '', status, actor }) }
  catch (error) { throw new GovernanceStoreError(error instanceof Error ? error.message : 'IDENTITY_LINK_CONFLICT') }
}
function aiPdmRoleCapabilityPath(path: string) {
  const match = path.match(/^\/applications\/ai-pdm\/role-capabilities\/([^/]+)(?:\/(preview|publish))?$/)
  return match ? { stableRoleId: decodeURIComponent(match[1]), action: match[2] as 'preview' | 'publish' | undefined } : null
}
function aiPdmCommandPath(path: string) {
  const match = path.match(/^\/applications\/ai-pdm\/commands\/([^/]+)$/)
  return match ? decodeURIComponent(match[1]) : null
}
function aiPdmResolveCommandPath(path: string) {
  const match = path.match(/^\/applications\/ai-pdm\/commands\/([^/]+)\/resolve-unknown$/)
  return match ? decodeURIComponent(match[1]) : null
}
export function aiPdmMutation(body: Record<string, unknown>, stableRoleId: string, action: 'preview' | 'publish'): AiPdmRoleCapabilityMutation {
  const operation = String(body.operation ?? '')
  if (operation !== 'set_position_adoptions' && operation !== 'set_assignment_sources') throw new AiPdmRoleCapabilityStoreError('INVALID_COMMAND')
  const mutation: AiPdmRoleCapabilityMutation = {
    stableRoleId,
    operation,
    baseProjectionCursor: Number(body.baseProjectionCursor ?? body.changeCursor),
    commandId: String(body.commandId ?? (action === 'preview' ? 'preview' : '')),
    reason: String(body.reason ?? ''),
    expectedCatalogVersion: String(body.expectedCatalogVersion ?? ''),
    expectedCatalogPayloadHash: String(body.expectedCatalogPayloadHash ?? ''),
    expectedGovernanceRevision: String(body.expectedGovernanceRevision ?? ''),
    expectedOrganizationRevision: String(body.expectedOrganizationRevision ?? ''),
    requestHash: body.requestHash === undefined ? undefined : String(body.requestHash),
  }
  if (operation === 'set_position_adoptions') {
    if (!Array.isArray(body.adoptedPositionIds)) throw new AiPdmRoleCapabilityStoreError('INVALID_COMMAND')
    mutation.adoptedPositionIds = body.adoptedPositionIds.map((value) => String(value))
  } else {
    if (!Array.isArray(body.changes)) throw new AiPdmRoleCapabilityStoreError('INVALID_COMMAND')
    mutation.changes = body.changes.map((value) => {
      if (!value || typeof value !== 'object') throw new AiPdmRoleCapabilityStoreError('INVALID_COMMAND')
      const item = value as Record<string, unknown>
      return { employeeId: String(item.employeeId ?? ''), positionId: String(item.positionId ?? ''), selected: item.selected === true }
    })
  }
  if (!mutation.expectedCatalogVersion || !mutation.expectedCatalogPayloadHash || !mutation.expectedGovernanceRevision || !mutation.expectedOrganizationRevision) throw new AiPdmRoleCapabilityStoreError('REVISION_CONFLICT')
  if (action === 'publish' && !mutation.commandId.trim()) throw new AiPdmRoleCapabilityStoreError('INVALID_COMMAND')
  return mutation
}

export function privilegedMutation(body: Record<string, unknown>, phase: 'preview' | 'publish') {
  if (body.contractVersion !== 'orgmaster.privileged-assignment-operation.v1' || body.phase !== phase || body.applicationId !== 'ai-pdm' || body.stableRoleId !== 'role-system-admin') throw new PrivilegedAssignmentError('INVALID_COMMAND')
  const operation = body.operation
  const payload = body.payload
  const expected = body.expected
  if ((operation !== 'grant_system_admin' && operation !== 'revoke_system_admin') || !payload || typeof payload !== 'object' || Array.isArray(payload) || !expected || typeof expected !== 'object' || Array.isArray(expected)) throw new PrivilegedAssignmentError('INVALID_COMMAND')
  const value = payload as Record<string, unknown>
  const versions = expected as Record<string, unknown>
  const base = {
    applicationId: 'ai-pdm' as const,
    stableRoleId: 'role-system-admin' as const,
    expected: {
      catalogVersion: String(versions.catalogVersion ?? ''),
      catalogPayloadHash: String(versions.catalogPayloadHash ?? ''),
      governanceRevision: String(versions.governanceRevision ?? ''),
      organizationRevision: String(versions.organizationRevision ?? ''),
    },
    reason: String(body.reason ?? ''),
  }
  const request: PrivilegedAssignmentRequest = operation === 'grant_system_admin'
    ? { ...base, operation, employeeId: String(value.employeeId ?? ''), principalAdmissionId: String(value.principalAdmissionId ?? '') }
    : { ...base, operation, assignmentId: String(value.assignmentId ?? '') }
  if (phase === 'preview') return { request }
  const preview = body.preview
  if (!preview || typeof preview !== 'object' || Array.isArray(preview)) throw new PrivilegedAssignmentError('INVALID_COMMAND')
  return {
    request,
    commandId: String(body.commandId ?? ''),
    requestHash: String(body.requestHash ?? ''),
    previewHash: String((preview as Record<string, unknown>).previewHash ?? ''),
  }
}

function privilegedOperationResponse(request: PrivilegedAssignmentRequest, preview: Awaited<ReturnType<typeof previewPrivilegedAssignment>>) {
  return {
    contractVersion: 'orgmaster.privileged-assignment-operation.v1',
    phase: 'preview',
    operation: request.operation,
    applicationId: request.applicationId,
    stableRoleId: request.stableRoleId,
    payload: request.operation === 'grant_system_admin'
      ? { employeeId: request.employeeId, principalAdmissionId: request.principalAdmissionId }
      : { assignmentId: request.assignmentId },
    expected: request.expected,
    reason: request.reason.trim(),
    requestHash: preview.requestHash,
    preview: {
      previewHash: preview.previewHash,
      beforeHolderCount: preview.beforeHolderCount,
      afterHolderCount: preview.afterHolderCount,
      targetHint: preview.targetHint,
      affectedSessionCount: preview.affectedSessionCount,
      securityAlertRequired: true,
    },
  }
}

function recordBody(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function governanceWriteContext(body: Record<string, unknown>): { expectedOrganizationRevision?: string; expectedCatalog?: GovernanceExpectedCatalogV1 } {
  const expectedCatalog = recordBody(body.expectedCatalog)
  return {
    ...(body.expectedOrganizationRevision === undefined ? {} : { expectedOrganizationRevision: String(body.expectedOrganizationRevision) }),
    ...(body.expectedCatalog === undefined ? {} : { expectedCatalog: {
      catalogVersion: String(expectedCatalog.catalogVersion ?? ''),
      catalogSha256: String(expectedCatalog.catalogSha256 ?? ''),
    } }),
  }
}

function financialExpected(body: Record<string, unknown>) {
  const nested = recordBody(body.expected)
  return { ...nested, ...body }
}

export function financialRoleAssignmentRequest(body: Record<string, unknown>, phase: 'preview' | 'publish'): FinancialRoleAssignmentInput | FinancialRoleAssignmentPublishInput {
  const expected = financialExpected(body)
  const scope = recordBody(body.scope)
  const request: FinancialRoleAssignmentInput = {
    operation: body.operation === 'revoke' ? 'revoke' : 'upsert',
    employeeId: String(body.employeeId ?? ''),
    stableRoleId: body.stableRoleId === undefined ? undefined : String(body.stableRoleId),
    assignmentId: body.assignmentId === undefined ? undefined : String(body.assignmentId),
    scope: { kind: 'workspace', value: String(scope.value ?? scope.key ?? '') },
    validFrom: String(body.validFrom ?? ''),
    validUntil: body.validUntil === null || body.validUntil === undefined ? null : String(body.validUntil),
    reason: String(body.reason ?? ''),
    expectedCatalogVersion: String(expected.expectedCatalogVersion ?? expected.catalogVersion ?? ''),
    expectedCatalogPayloadHash: String(expected.expectedCatalogPayloadHash ?? expected.expectedCatalogSha256 ?? expected.catalogSha256 ?? ''),
    expectedGovernanceRevision: String(expected.expectedGovernanceRevision ?? expected.governanceRevision ?? ''),
    expectedOrganizationRevision: String(expected.expectedOrganizationRevision ?? expected.organizationRevision ?? ''),
  }
  if (phase === 'publish') return { ...request, commandId: String(body.commandId ?? ''), requestHash: String(body.requestHash ?? ''), previewHash: String(body.previewHash ?? '') }
  return request
}

export function financialManagementGrantRequest(body: Record<string, unknown>, phase: 'preview' | 'publish'): FinancialManagementGrantInput | FinancialManagementGrantPublishInput {
  const expected = financialExpected(body)
  const operations = Array.isArray(body.operations) ? body.operations.map((raw) => {
    const operation = recordBody(raw)
    return {
      operation: operation.operation === 'revoke' ? 'revoke' as const : 'upsert' as const,
      principalId: String(operation.principalId ?? ''),
      employeeId: String(operation.employeeId ?? ''),
      capabilities: Array.isArray(operation.capabilities) ? operation.capabilities.map(String) as FinancialManagementCapability[] : [],
      validFrom: String(operation.validFrom ?? ''),
      validUntil: operation.validUntil === null || operation.validUntil === undefined ? null : String(operation.validUntil),
      reason: String(operation.reason ?? ''),
    }
  }) : []
  const request: FinancialManagementGrantInput = {
    operations,
    expectedGovernanceRevision: String(expected.expectedGovernanceRevision ?? expected.governanceRevision ?? ''),
    expectedOrganizationRevision: String(expected.expectedOrganizationRevision ?? expected.organizationRevision ?? ''),
  }
  if (phase === 'publish') return { ...request, commandId: String(body.commandId ?? ''), requestHash: String(body.requestHash ?? ''), previewHash: String(body.previewHash ?? '') }
  return request
}

export function financialCatalogReleaseRequest(body: Record<string, unknown>) {
  const release = recordBody(body.release ?? body.catalogRelease)
  const expected = financialExpected(body)
  return {
    release,
    commandId: String(body.commandId ?? ''),
    reason: String(body.reason ?? ''),
    expectedGovernanceRevision: String(expected.expectedGovernanceRevision ?? expected.governanceRevision ?? ''),
    expectedOrganizationRevision: String(expected.expectedOrganizationRevision ?? expected.organizationRevision ?? ''),
    requestHash: String(body.requestHash ?? ''),
    previewHash: String(body.previewHash ?? ''),
    ...(Object.hasOwn(body, 'fmsCheckpoint') ? { fmsCheckpoint: body.fmsCheckpoint } : {}),
    ...(Object.hasOwn(body, 'initializationOperationId') ? { initializationOperationId: String(body.initializationOperationId) } : {}),
  }
}

export function financialInitialAuthorityRequest(body: Record<string, unknown>, phase: 'preview' | 'publish'): FinancialInitialAuthorityInput | FinancialInitialAuthorityPublishInput {
  const expected = financialExpected(body)
  const scope = recordBody(body.scope)
  const request: FinancialInitialAuthorityInput = {
    employeeId: String(body.employeeId ?? ''),
    stableRoleIds: Array.isArray(body.stableRoleIds) ? body.stableRoleIds.map(String) : [],
    scope: { kind: 'workspace', value: String(scope.value ?? scope.key ?? '') },
    validFrom: String(body.validFrom ?? ''),
    validUntil: body.validUntil === null || body.validUntil === undefined ? null : String(body.validUntil),
    reason: String(body.reason ?? ''),
    release: recordBody(body.release ?? body.catalogRelease),
    expectedGovernanceRevision: String(expected.expectedGovernanceRevision ?? expected.governanceRevision ?? ''),
    expectedOrganizationRevision: String(expected.expectedOrganizationRevision ?? expected.organizationRevision ?? ''),
  }
  return phase === 'publish'
    ? { ...request, commandId: String(body.commandId ?? ''), requestHash: String(body.requestHash ?? ''), previewHash: String(body.previewHash ?? '') }
    : request
}

async function handle(request: IncomingMessage, response: ServerResponse, root: string, devEnabled: boolean, accountEnrollmentEnabled: boolean, catalogOptions: FinancialCatalogActivationOptions = {},administrationHandler=handleAdministrationRequest) {
  const url = new URL(request.url ?? '/', 'http://orgmaster.local'); const path = url.pathname.slice(API_PATH.length) || '/';
  if(await administrationHandler(request,response,root,path,()=>parseBody(request))) return
  if (path === '/employee-authority-switch') { sendJson(response, 410, { error: 'LEGACY_AUTHORITY_SWITCH_RETIRED' }); return }
  const actor = path.startsWith('/applications/ai-pdm/') ? aiPdmActorOrThrow(request, devEnabled) : actorOrThrow(request, devEnabled, path === '/session')
  const firstCatalog = path.match(/^\/applications\/financial-management-system\/catalog\/staging-first\/(preview|activate)$/u)
  if (firstCatalog && request.method === 'POST') {
    if (url.search || !readVerifiedRequestIdentity(request)) throw new GovernanceStoreError('IDENTITY_CONTEXT_REQUIRED')
    const { stagingFinancialCatalog } = await import('./stagingFinancialCatalog')
    const result = await stagingFinancialCatalog(root, request, await parseBody(request), firstCatalog[1] === 'activate')
    sendJson(response, 200, result)
    return
  }
  if (path === '/applications/financial-management-system/return' && request.method === 'GET') {
    const target = financialWorkspaceReturnUrl()
    if (!target) throw new GovernanceStoreError('ORGMASTER_SOURCE_UNAVAILABLE')
    response.statusCode = 303; response.setHeader('Location', target); response.setHeader('Cache-Control', 'no-store'); response.setHeader('Referrer-Policy', 'no-referrer'); response.end(); return
  }
  const commandResultPath = path.match(/^\/commands\/([^/]+)$/)
  if (commandResultPath && request.method === 'GET') {
    const result = await readGovernanceCommandResult(root, decodeURIComponent(commandResultPath[1]), actor)
    sendJson(response, 200, result)
    return
  }
  const readCurrent = path.startsWith('/applications/financial-management-system/catalog/') && catalogOptions.persistence
    ? catalogOptions.persistence.read : readGovernanceStore
  const usersView = request.method === 'GET' && path === '/' && url.searchParams.get('view') === 'current'
  const cleanup = path === '/draft/missing-assignments' && request.method === 'PATCH' && !!readVerifiedRequestIdentity(request)
  const inspect = path === '/draft/missing-assignments' && request.method === 'GET' && !!readVerifiedRequestIdentity(request)
  const assignmentsView = request.method === 'GET' && path === '/' && url.searchParams.get('view') === 'assignments'
  const effectiveCommand = path === '/changes' || path === '/validate/assignment' || path === '/employee-recommendations'
  const applicationCommand = path.startsWith('/applications/') || path.startsWith('/privileged-assignments')
  const readStore = () => applicationCommand && !catalogOptions.persistence && readVerifiedRequestIdentity(request)
    ? readGovernanceStore(root, 'publication')
    : inspect || cleanup || ((effectiveCommand || assignmentsView || usersView || path === '/session') && readVerifiedRequestIdentity(request))
    ? readGovernanceForDisplay(root) : readCurrent(root)
  const governanceRead = actor.issuer === LOCAL_IDENTITY_ISSUER
    ? withOrgmasterLocalPrincipalDiagnosticContext(readStore)
    : path === '/session' && request.method === 'GET' && readVerifiedRequestIdentity(request)
      ? withGovernanceSessionReadDiagnostic(readStore)
      : readStore()
  const current = await governanceRead.catch(error => {
    if (path === '/session') {
      warnOrgmasterLocalPersistenceDiagnostic('governance_session_store_read', error, undefined, {
        localPrincipalRequest: actor.issuer === LOCAL_IDENTITY_ISSUER,
      })
      throw new GovernanceStoreError('ORGMASTER_SOURCE_UNAVAILABLE')
    }
    throw error
  }); const document = assignmentsView || effectiveCommand ? activeEditingView(current.document) : current.document
  const at = new Date().toISOString()
  const workspaceAccess = hasEffectiveOrgmasterWorkspaceRole(document, actor, at)
  if (inspect) {
    if (!workspaceAccess || !canManage(document, actor)) throw new GovernanceStoreError('GOVERNANCE_ADMIN_REQUIRED')
    sendJson(response, 200, await readDraftIssues(root, current.revision), current.revision)
    return
  }
  if (cleanup) {
    if (!workspaceAccess || !canManage(document, actor)) throw new GovernanceStoreError('GOVERNANCE_ADMIN_REQUIRED')
    const body = await parseBody(request)
    const { cleanMissingDraftAssignments } = await import('./orgmasterGovernanceStore')
    const result = await cleanMissingDraftAssignments(root, actor, String(body.expectedRevision ?? ''), body.employeeIds as string[], Number(body.count))
    sendJson(response, 200, result, result.revision)
    return
  }
  const policy = publishedAdministrationPolicy(document)
  const administrationAccess = Boolean(policy && actor.employeeId && hasPlatformAppointment(policy, actor.principalId, actor.employeeId, at))
  if (path !== '/session' && administrationAccess && !workspaceAccess && !independentlyAuthorizedFinancialRoute(path)) throw new GovernanceStoreError('GOVERNANCE_ADMIN_REQUIRED')
  if (['/', '/audit', '/draft', '/changes', '/versions', '/active-version', '/employee-recommendations', '/validate/assignment'].includes(path)
    || path.startsWith('/versions/') || path.startsWith('/commands/') || path.startsWith('/identity-links/') || path.startsWith('/privileged-assignments')) {
    if (policy?.administration?.initializedByCommandId && !workspaceAccess && actor.issuer !== LOCAL_IDENTITY_ISSUER) throw new GovernanceStoreError('GOVERNANCE_ADMIN_REQUIRED')
  }
  if (path === '/employee-recommendations' && request.method === 'POST') {
    if (!canManage(document, actor)) throw new GovernanceStoreError('GOVERNANCE_ADMIN_REQUIRED')
    const body = await parseBody(request)
    const controller = new AbortController()
    const onClose = () => controller.abort()
    response.once('close', onClose)
    try {
      const result = await recommendGovernanceEmployees(root, body, { ...current, document }, actor, controller.signal)
      if (!response.destroyed) sendJson(response, 200, result, current.revision)
    } catch (error) {
      if (response.destroyed || controller.signal.aborted) return
      const code = error instanceof GovernanceStoreError ? error.code : ''
      if (code === 'EMPLOYEE_RECOMMENDATION_FORBIDDEN' || code === 'EMPLOYEE_RECOMMENDATION_BUSY') {
        sendJson(response, code === 'EMPLOYEE_RECOMMENDATION_FORBIDDEN' ? 403 : 429, { error: code })
      } else throw error
    } finally { response.removeListener('close', onClose) }
    return
  }
  if (path === '/session' && request.method === 'GET') {
    sendJson(response, 200, {
      contractVersion: 'orgmaster.frontend-permission-projection.v1', applicationId: 'orgmaster',
      principalId: actor.principalId, generatedAt: new Date().toISOString(), governanceRevision: current.revision,
      // v1 is the frozen 15-key administration projection. Business guards
      // evaluate their registered actions separately, including App full access.
      permissions: Object.fromEntries(ORGMASTER_PERMISSIONS.map(({ code }) => [code, canPermission(document, actor, code)])),
      management: { crossAppOverride: hasCrossAppOverride(document, actor), administrationAccess, workspaceAccess, financialAssignmentAccess: canManageFinancialAssignments(document, actor, at) }
    }, current.revision)
    return
  }
  if (path === '/' && request.method === 'GET') {
    if (!canManage(document, actor) && !(usersView && canPermission(document, actor, 'orgmaster.identity.view')))
      throw new GovernanceStoreError('GOVERNANCE_ADMIN_REQUIRED')
    const activeVersion = document.publishedVersions.find(version => version.id === document.activePolicyVersionId)
    if (activeVersion && !activeVersion.organizationSnapshot) throw new GovernanceStoreError('GOVERNANCE_READ_FAILED')
    if (usersView) {
      // The user detail dialog needs the masked link and the first current
      // admission only. Do not leak draft fields, audit data, catalog proofs
      // or command receipts. This is deliberately not a governance snapshot.
      if (activeVersion?.kind !== 'assignment-governance-v3') throw new GovernanceStoreError('GOVERNANCE_READ_FAILED')
      const accounts = new Map<string, string>()
      for (const row of activeVersion.policy.principalAdmissions ?? []) {
        if (row.identityLinkId !== null && row.status === 'active' && !accounts.has(row.identityLinkId)) {
          accounts.set(row.identityLinkId, row.accountType)
        }
      }
      const links = activeVersion.policy.identityLinks.map(link => ({
        id: link.id, employeeId: link.employeeId, principalId: link.principalId, issuer: link.issuer,
        status: link.status, subjectHint: sanitizeIdentity(link).subjectHint, accountType: accounts.get(link.id) ?? null,
      }))
      sendJson(response, 200, { contractVersion: 'orgmaster.governance-user-links.v1', links, revision: current.revision }, current.revision)
      return
    }
    sendJson(response, 200, { document: sanitizedDocument(document), catalogs: await displayRoleCatalogs(document, root), ...(await erpCatalogState().catch(() => null) || { erpExpenseCatalogReady: false, erpOperationsReady: false }), revision: current.revision, activeVersionId: document.activePolicyVersionId, versions: document.publishedVersions.map((version: any) => ({ id: version.id, kind: version.kind ?? 'legacy-policy-v1', versionNumber: version.versionNumber, publishedAt: version.publishedAt, publishedByPrincipalId: version.publishedByPrincipalId, publishReason: version.publishReason, snapshotHash: version.snapshotHash, organizationVersionId: version.organizationSnapshot?.workspaceVersionId ?? null, effectState: version.effectState ?? 'legacy' })) }, current.revision); return }
  if (path === '/applications/financial-management-system/catalog/activation' && request.method === 'GET') {
    const workspace = await readFinancialCatalogActivationWorkspace(root, actor, { ...catalogOptions, handoffSource: readFinancialCatalogHandoffSource() ?? catalogOptions.handoffSource })
    sendJson(response, 200, workspace, workspace.governanceRevision); return
  }
  if (path === '/applications/financial-management-system/catalog/activation/preview' && request.method === 'POST') {
    const requestData = financialCatalogReleaseRequest(await parseBody(request))
    const preview = await previewFinancialCatalogActivation(root, actor, requestData.release, requestData, { ...catalogOptions, handoffSource: readFinancialCatalogHandoffSource() ?? catalogOptions.handoffSource })
    sendJson(response, 200, preview, current.revision); return
  }
  if (['/applications/financial-management-system/catalog/activation/activate', '/applications/financial-management-system/catalog/releases/publish'].includes(path) && request.method === 'POST') {
    const requestData = financialCatalogReleaseRequest(await parseBody(request))
    const receipt = await activateFinancialCatalog(root, actor, requestData.release, requestData, { ...catalogOptions, handoffSource: readFinancialCatalogHandoffSource() ?? catalogOptions.handoffSource })
    sendJson(response, 200, { ...receipt, authorizationEffect: receipt.replayed ? 'replayed' : 'committed' }, receipt.governanceRevision); return
  }
  const financialCatalogCommand = path.match(/^\/applications\/financial-management-system\/catalog\/activation\/commands\/([^/]+)$/)
  if (financialCatalogCommand && request.method === 'GET') {
    const receipt = await readFinancialCatalogActivationReceipt(root, actor, decodeURIComponent(financialCatalogCommand[1]), catalogOptions)
    sendJson(response, receipt.receiptStatus === 'not_found' ? 404 : 200, receipt, receipt.governanceRevision); return
  }
  if (path === '/applications/financial-management-system/initial-authority/preview' && request.method === 'POST') { const body = await parseBody(request); const preview = await previewFinancialInitialAuthority(root, actor, financialInitialAuthorityRequest(body, 'preview')); sendJson(response, 200, preview, current.revision); return }
  if (path === '/applications/financial-management-system/initial-authority/publish' && request.method === 'POST') { const body = await parseBody(request); const published = await publishFinancialInitialAuthority(root, actor, financialInitialAuthorityRequest(body, 'publish') as FinancialInitialAuthorityPublishInput); sendJson(response, 200, { ...published, authorizationEffect: 'committed' }, published.governanceRevision); return }
  const financialInitialAuthorityCommand = path.match(/^\/applications\/financial-management-system\/initial-authority\/commands\/([^/]+)$/)
  if (financialInitialAuthorityCommand && request.method === 'GET') { const receipt = await readFinancialInitialAuthorityReceipt(root, decodeURIComponent(financialInitialAuthorityCommand[1])); sendJson(response, receipt.receiptStatus === 'not_found' ? 404 : 200, receipt, receipt.governanceRevision); return }
  if (path.startsWith('/versions/') && request.method === 'GET') { const id = decodeURIComponent(path.slice('/versions/'.length)); const version = document.publishedVersions.find((entry: any) => entry.id === id); if (!version) throw new GovernanceStoreError('POLICY_VERSION_NOT_FOUND'); sendJson(response, 200, { version: sanitizedDocument({ ...document, draft: document.draft, publishedVersions: [version] }).publishedVersions[0] }, current.revision); return }
  if (path === '/audit' && request.method === 'GET') { const audit = await readGovernanceAudit(root, Number(url.searchParams.get('limit') ?? 50), Number(url.searchParams.get('cursor') ?? 0)); sendJson(response, 200, audit, current.revision); return }
  if (path === '/applications/financial-management-system/employees' && request.method === 'GET') { const directory = await readFinancialEmployeeDirectory(root, actor, url.searchParams); sendJson(response, 200, directory, directory.governanceRevision); return }
  if (path === '/applications/financial-management-system/role-assignments' && request.method === 'GET') { const workspace = await readFinancialRoleAssignmentWorkspace(root, actor); sendJson(response, 200, workspace, workspace.governanceRevision); return }
  if (path === '/applications/financial-management-system/role-assignments/preview' && request.method === 'POST') { const body = await parseBody(request); const preview = await previewFinancialRoleAssignment(root, actor, financialRoleAssignmentRequest(body, 'preview')); sendJson(response, 200, preview, current.revision); return }
  if (path === '/applications/financial-management-system/role-assignments/publish' && request.method === 'POST') { const body = await parseBody(request); const published = await publishFinancialRoleAssignment(root, actor, financialRoleAssignmentRequest(body, 'publish') as FinancialRoleAssignmentPublishInput); sendJson(response, 200, { ...published, authorizationEffect: 'committed' }, published.governanceRevision); return }
  const financialAssignmentCommand = path.match(/^\/applications\/financial-management-system\/role-assignments\/commands\/([^/]+)$/)
  if (financialAssignmentCommand && request.method === 'GET') { const receipt = await readFinancialRoleAssignmentReceipt(root, decodeURIComponent(financialAssignmentCommand[1]), actor); sendJson(response, receipt.receiptStatus === 'not_found' ? 404 : 200, receipt, receipt.governanceRevision); return }
  if (path === '/applications/financial-management-system/management-grants' && request.method === 'GET') { const workspace = await readFinancialManagementGrantWorkspace(root, actor); sendJson(response, 200, workspace, workspace.governanceRevision); return }
  if (path === '/applications/financial-management-system/management-grants/preview' && request.method === 'POST') { const body = await parseBody(request); const preview = await previewFinancialManagementGrant(root, actor, financialManagementGrantRequest(body, 'preview')); sendJson(response, 200, preview, current.revision); return }
  if (path === '/applications/financial-management-system/management-grants/publish' && request.method === 'POST') { const body = await parseBody(request); const published = await publishFinancialManagementGrant(root, actor, financialManagementGrantRequest(body, 'publish') as FinancialManagementGrantPublishInput); sendJson(response, 200, { ...published, authorizationEffect: 'committed' }, published.governanceRevision); return }
  const financialGrantCommand = path.match(/^\/applications\/financial-management-system\/management-grants\/commands\/([^/]+)$/)
  if (financialGrantCommand && request.method === 'GET') { const receipt = await readFinancialManagementGrantReceipt(root, decodeURIComponent(financialGrantCommand[1])); sendJson(response, receipt.receiptStatus === 'not_found' ? 404 : 200, receipt, receipt.governanceRevision); return }
  if (path === '/privileged-assignments' && request.method === 'GET') {
    if (url.searchParams.get('applicationId') !== 'ai-pdm' || url.searchParams.get('stableRoleId') !== 'role-system-admin') throw new PrivilegedAssignmentError('INVALID_COMMAND')
    const workspace = await readPrivilegedAssignmentWorkspace(root, actor)
    sendJson(response, 200, workspace, workspace.governanceRevision)
    return
  }
  if (path === '/privileged-assignments/preview' && request.method === 'POST') {
    const body = await parseBody(request)
    const parsed = privilegedMutation(body, 'preview')
    const preview = await previewPrivilegedAssignment(root, actor, parsed.request)
    sendJson(response, 200, privilegedOperationResponse(parsed.request, preview), current.revision)
    return
  }
  if (path === '/privileged-assignments/publish' && request.method === 'POST') {
    const body = await parseBody(request)
    const parsed = privilegedMutation(body, 'publish')
    if (!parsed.commandId || !parsed.requestHash || !parsed.previewHash) throw new PrivilegedAssignmentError('INVALID_COMMAND')
    const session = readVerifiedRequestIdentity(request)
    const receipt = await publishPrivilegedAssignment(root, actor, session ? {
      sessionId: session.id,
      principalId: session.principalId,
      assuranceLevel: session.assuranceLevel,
      authenticatedAt: session.authenticatedAt,
    } : {
      sessionId: '', principalId: actor.principalId, assuranceLevel: 'aal1', authenticatedAt: null,
    }, { ...parsed.request, commandId: parsed.commandId, requestHash: parsed.requestHash, previewHash: parsed.previewHash })
    sendJson(response, 200, receipt, receipt.governanceRevision)
    return
  }
  const privilegedReceipt = path.match(/^\/privileged-assignments\/commands\/([^/]+)$/)
  if (privilegedReceipt && request.method === 'GET') {
    const receipt = await readPrivilegedAssignmentReceipt(root, decodeURIComponent(privilegedReceipt[1]))
    sendJson(response, 200, receipt, receipt.governanceRevision)
    return
  }
  if (path === '/applications/ai-pdm/role-capabilities' && request.method === 'GET') {
    const workspace = await readAiPdmRoleCapabilityWorkspace(root)
    sendJson(response, 200, workspace, workspace.governanceRevision)
    return
  }
  const receiptCommandId = aiPdmCommandPath(path)
  if (receiptCommandId && request.method === 'GET') { const receipt = await readAiPdmRoleCapabilityReceipt(root, receiptCommandId); sendJson(response, 200, receipt, current.revision); return }
  const resolveCommandId = aiPdmResolveCommandPath(path)
  if (resolveCommandId && request.method === 'POST') {
    if (!canManageAiPdmRoleCapability(document, actor)) throw new GovernanceStoreError('GOVERNANCE_ADMIN_REQUIRED')
    const body = await parseBody(request)
    const action = body.action === 'cancel_if_absent_or_expired' ? body.action : null
    if (!action || typeof body.requestHash !== 'string' || !body.requestHash.trim()) throw new AiPdmRoleCapabilityStoreError('INVALID_COMMAND')
    const receipt = await resolveAiPdmRoleCapabilityUnknown(root, resolveCommandId, body.requestHash, action)
    sendJson(response, 200, receipt, current.revision); return
  }
  const roleCapabilityPath = aiPdmRoleCapabilityPath(path)
  if (roleCapabilityPath && roleCapabilityPath.action === undefined && request.method === 'GET') {
    const projection = await readAiPdmRoleCapabilityProjection(root, roleCapabilityPath.stableRoleId)
    sendJson(response, 200, projection, current.revision)
    return
  }
  if (roleCapabilityPath && roleCapabilityPath.action && request.method === 'POST') {
    if (!canManageAiPdmRoleCapability(document, actor)) throw new GovernanceStoreError('GOVERNANCE_ADMIN_REQUIRED')
    const body = await parseBody(request)
    const mutation = aiPdmMutation(body, roleCapabilityPath.stableRoleId, roleCapabilityPath.action)
    if (roleCapabilityPath.action === 'preview') {
      const preview = await previewAiPdmRoleCapabilityChange(root, mutation)
      sendJson(response, 200, { ...preview, authorizationEffect: 'not_committed' }, current.revision)
      return
    }
    const published = await publishAiPdmRoleCapabilityChange(root, mutation)
    sendJson(response, 200, { ...published, authorizationEffect: 'committed', sessionRefresh: 'pending' }, current.revision)
    return
  }
  if (path === '/applications/ai-pdm/change-feed' && request.method === 'GET') {
    const after = Math.max(0, Number(url.searchParams.get('after') ?? 0))
    const limit = Math.max(1, Math.min(100, Number(url.searchParams.get('limit') ?? 100)))
    const feed = await readAiPdmRoleCapabilityChangeFeed(root, Number.isFinite(after) ? after : 0, Number.isFinite(limit) ? limit : 100)
    sendJson(response, 200, feed, current.revision)
    return
  }
  if (path === '/identity-links/current' && request.method === 'POST') {
    if (!canManage(document, actor)) throw new GovernanceStoreError('GOVERNANCE_ADMIN_REQUIRED')
    if (accountEnrollmentEnabled) throw new GovernanceStoreError('IDENTITY_ACCOUNT_FLOW_REQUIRED')
    const body = await parseBody(request)
    const expected = String(body.expectedRevision ?? request.headers['x-orgmaster-governance-revision'] ?? '')
    if (expected !== current.revision) throw new GovernanceStoreError('REVISION_CONFLICT')
    const employeeId = String(body.employeeId ?? '')
    const commandId = String(body.commandId ?? '')
    const value = currentIdentityLinkValue(document, actor, employeeId)
    const command: GovernanceCommandV2 = { type: 'UPSERT_IDENTITY_LINK', commandId, reason: '連結目前登入身分', value }
    const result = await applyDraftCommand(root, current.revision, command, actor, (_locked, source) => {
      const employee = source.state.employees.find((candidate) => candidate.id === employeeId)
      if (!employee) throw new GovernanceStoreError('EMPLOYEE_NOT_FOUND')
      if (employee.status === 'inactive') throw new GovernanceStoreError('EMPLOYEE_NOT_ACTIVE')
    })
    sendJson(response, 200, { status: result.status, document: sanitizedDocument(result.document), revision: result.revision }, result.revision)
    return
  }
  if (path === '/changes' && request.method === 'POST') {
    const body = await parseBody(request)
    const command = body.command as any
    if (!command || !isImmediateGovernanceCommand(command)
      || (command.type !== 'ADOPT_ROLE_CATALOG' && !ensureCommandShape(command))
      || typeof command.commandId !== 'string' || typeof command.reason !== 'string') throw new GovernanceStoreError('INVALID_COMMAND')
    const result = await publishGovernanceChange(root, String(body.expectedRevision ?? ''), command, actor, governanceWriteContext(body))
    sendJson(response, 200, { status: result.status, document: sanitizedDocument(activeEditingView(result.document)), revision: result.revision }, result.revision)
    return
  }
  if (path === '/draft' && request.method === 'PATCH') {
    const body = await parseBody(request)
    if (!canManage(document, actor)) throw new GovernanceStoreError('GOVERNANCE_ADMIN_REQUIRED')
    const expected = String(body.expectedRevision ?? request.headers['x-orgmaster-governance-revision'] ?? '')
    const candidate = body.command as any
    if (!ensureCommandShape(candidate)) throw new GovernanceStoreError('INVALID_JSON')
    if (LEGACY_EXTERNAL_COMMANDS.includes(String(candidate.type))) throw new GovernanceStoreError('EXTERNAL_CATALOG_READ_ONLY')
    if (!(V2_COMMANDS as readonly string[]).includes(String(candidate.type))) throw new GovernanceStoreError('INVALID_JSON')
    if (accountEnrollmentEnabled && (candidate.type === 'UPSERT_IDENTITY_LINK' || candidate.type === 'SET_IDENTITY_LINK_STATUS')) throw new GovernanceStoreError('IDENTITY_ACCOUNT_FLOW_REQUIRED')
    if (candidate.type === 'SET_IDENTITY_LINK_STATUS') assertIdentityLinkStatusMutationAllowed(document, actor, String(candidate.id ?? ''), candidate.status === 'inactive' ? 'inactive' : 'active')
    const result = isImmediateGovernanceCommand(candidate)
      ? await publishGovernanceChange(root, expected, candidate as GovernanceCommandV2, actor, governanceWriteContext(body))
      : await applyDraftCommand(root, expected, candidate as GovernanceCommandV2, actor, undefined, governanceWriteContext(body))
    sendJson(response, 200, { status: result.status, document: sanitizedDocument(result.document), revision: result.revision }, result.revision)
    return
  }
  if (path === '/validate/assignment' && request.method === 'POST') { const body = await parseBody(request); if (!canPermission(document, actor, 'orgmaster.governance.simulate')) throw new GovernanceStoreError('GOVERNANCE_ADMIN_REQUIRED'); const result = await validateAssignmentCandidate(root, body as any); sendJson(response, 200, result, current.revision); return }
  if (path === '/versions' && request.method === 'POST') {
    if (document.activePolicyVersionId) throw new GovernanceStoreError('INVALID_COMMAND')
    const body = await parseBody(request)
    if (!canManage(document, actor)) throw new GovernanceStoreError('GOVERNANCE_ADMIN_REQUIRED')
    if (!canPermission(document, actor, 'orgmaster.governance.publish')) throw new GovernanceStoreError('GOVERNANCE_PUBLISH_REQUIRED')
    const expected = String(body.expectedRevision ?? request.headers['x-orgmaster-governance-revision'] ?? '')
    const result = await publishGovernance(root, expected, String(body.commandId ?? ''), String(body.reason ?? ''), String(body.organizationVersionId ?? ''), actor, governanceWriteContext(body))
    const version = result.document.publishedVersions.find(value => value.id === result.versionId)
    sendJson(response, result.status === 'replayed' ? 200 : 201, { status: result.status, versionSummary: version ? {
      id: version.id, kind: version.kind, versionNumber: version.versionNumber, publishedAt: version.publishedAt,
      snapshotHash: version.snapshotHash, organizationVersionId: version.organizationSnapshot.workspaceVersionId,
      effectState: 'effectState' in version ? version.effectState : 'legacy',
    } : null, revision: result.revision }, result.revision)
    return
  }
  if (path === '/active-version' && request.method === 'POST') throw new GovernanceStoreError('INVALID_COMMAND')
  if ((path === '/evaluate/permission' || path === '/evaluate/reviewers') && request.method === 'POST') { sendJson(response, 410, { error: 'LEGACY_GOVERNANCE_EVALUATOR_RETIRED' }); return }
  sendJson(response, 404, { error: 'ROUTE_NOT_FOUND' })
}
function middleware(root: string, devEnabled: boolean, accountEnrollmentEnabled = false, catalogOptions: FinancialCatalogActivationOptions = {},administration:AdministrationRequestOptions={}) { const resolvedCatalogOptions = { initializationOwnerReader: createDefaultFinancialCatalogInitializationOwnerReader(), ...catalogOptions },administrationHandler=createAdministrationRequestHandler(undefined,administration); return (request: IncomingMessage, response: ServerResponse, next: Connect.NextFunction) => { if (!request.url?.startsWith(API_PATH)) return next(); void handle(request, response, root, devEnabled, accountEnrollmentEnabled, resolvedCatalogOptions,administrationHandler).catch((error) => errorResponse(response, error)) } }
export function createOrgmasterGovernanceMiddleware(root = process.cwd(), devEnabled = false, accountEnrollmentEnabled = false, catalogOptions: FinancialCatalogActivationOptions = {},administration:AdministrationRequestOptions={}): Connect.NextHandleFunction { return middleware(root, devEnabled, accountEnrollmentEnabled, catalogOptions,administration) }
export function orgmasterGovernanceApiPlugin(options: { accountEnrollmentEnabled?: boolean; catalogActivation?: FinancialCatalogActivationOptions;runtime?:()=>OrgmasterAuthRuntime } = {}): Plugin {
 const install=(server:ViteDevServer|PreviewServer,root:string,development:boolean)=>{const runtime=options.runtime?.();server.middlewares.use(middleware(root,development,options.accountEnrollmentEnabled===true,{...options.catalogActivation,...(runtime?.financialCatalogInitializationOwnerReader?{initializationOwnerReader:runtime.financialCatalogInitializationOwnerReader,handoffSource:runtime.financialCatalogHandoffSource??'formal'}:{})},{lifecycle:runtime?.administrationLifecycle,verifyRuntime:runtime?.administrationLocalGuard}))}
 return {name:'orgmaster-local-governance-api',configureServer(server){install(server,server.config.root,server.config.command==='serve'&&server.config.mode==='development')},configurePreviewServer(server){install(server,process.cwd(),false)}}
}
