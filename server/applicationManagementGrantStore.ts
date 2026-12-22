import { randomUUID } from 'node:crypto'
import { readApplicationRoleCatalogs } from './applicationRoleCatalogRegistry'
import { appendGovernanceAudit, commitGovernanceMutation, loadOrganizationSource, readGovernanceStore } from './orgmasterGovernanceStore'
import { currentPublishedPolicyV3 } from '../src/governance/evaluatePermission'
import { hasCrossAppOverride } from '../src/governance/privilegedAssignments'
import type { GovernanceActorContext, GovernanceCommandReceiptV2, GovernanceDocumentV3, GovernanceRoleAssignmentV3, ManagementGrantV1 } from '../src/governance/types'
import { isActiveAt } from '../src/governance/validation'
import {administrationPolicy,hasDirectAdministrativeGrant} from '../src/governance/administration'
import {withAdministrativePrincipalSource} from './orgmasterAdministrationIdentity'
import {usesCloudSqlPersistence,withPersistenceTransaction,currentPersistenceTransactionDatabase} from './orgmasterPersistenceRepository'
import {
  ApplicationEntitlementError,
  FINANCIAL_APPLICATION_ID,
  FINANCIAL_PROTECTED_OPERATIONS,
  FINANCIAL_ROLE_ASSIGNMENT_MANAGE,
  FINANCIAL_ROLE_ASSIGNMENT_PUBLISH,
  type FinancialManagementGrantInput,
  type FinancialManagementGrantOperation,
  type FinancialManagementGrantPublishInput,
  assertExpectedRevisions,
  assertPrivilegedAdmin,
  activeFinancialGrants,
  commandRequestHash,
  grantKey,
  hasFinancialOwnerRole,
  isActiveEmployee,
  previewHash as makePreviewHash,
  publishFinancialPolicy,
} from './applicationEntitlementCommon'

function activeAdmission(document: GovernanceDocumentV3, principalId: string, employeeId: string) {
  const link = document.draft.identityLinks.find((entry) => entry.principalId === principalId && entry.employeeId === employeeId && entry.status === 'active')
  if (!link) return null
  return (document.draft.principalAdmissions ?? []).find((admission) => admission.identityLinkId === link.id && admission.status === 'active') ?? null
}

function activeCrossAppOverrideHolders(document: GovernanceDocumentV3, at: string) {
  const policy = currentPublishedPolicyV3(document)
  if (!policy) return new Set<string>()
  const candidates = new Map<string, { principalId: string; employeeId: string }>()
  for (const grant of policy.managementGrants) {
    if (grant.applicationId !== 'ai-pdm' || grant.capability !== 'orgmaster.cross_app_override'
      || !isActiveAt(grant.status, grant.validFrom, grant.validTo, at)) continue
    candidates.set(`${grant.principalId}|${grant.employeeId}`, { principalId: grant.principalId, employeeId: grant.employeeId })
  }
  return new Set([...candidates.entries()]
    .filter(([, candidate]) => hasCrossAppOverride(document, { ...candidate, issuer: '', subject: '', bootstrap: false }, at))
    .map(([key]) => key))
}

function isSolePrivilegedFinancialOwnerBootstrap(operation: FinancialManagementGrantOperation, document: GovernanceDocumentV3, actor: GovernanceActorContext, at: string) {
  if (!actor.employeeId || operation.operation !== 'upsert' || operation.principalId !== actor.principalId || operation.employeeId !== actor.employeeId) return false
  if (!hasCrossAppOverride(document, actor, at) || !hasFinancialOwnerRole(document, actor, at)) return false
  const holders = activeCrossAppOverrideHolders(document, at)
  if (holders.size !== 1 || !holders.has(`${actor.principalId}|${actor.employeeId}`)) return false
  const policy = currentPublishedPolicyV3(document)
  if (!policy) return false
  const activeCapabilities = new Set(policy.managementGrants
    .filter((grant) => grant.applicationId === FINANCIAL_APPLICATION_ID && grant.principalId === actor.principalId
      && grant.employeeId === actor.employeeId && isActiveAt(grant.status, grant.validFrom, grant.validTo, at))
    .map((grant) => grant.capability))
  const missingProtectedCapabilities = FINANCIAL_PROTECTED_OPERATIONS.filter((capability) => !activeCapabilities.has(capability))
  return missingProtectedCapabilities.length > 0
    && operation.capabilities.length === missingProtectedCapabilities.length
    && operation.capabilities.every((capability) => missingProtectedCapabilities.includes(capability as typeof FINANCIAL_PROTECTED_OPERATIONS[number]))
}

function validateOperation(operation: FinancialManagementGrantOperation, document: GovernanceDocumentV3, source: Awaited<ReturnType<typeof loadOrganizationSource>>, actor: GovernanceActorContext) {
  if (!operation.principalId.trim() || !operation.employeeId.trim()) throw new ApplicationEntitlementError('PRINCIPAL_NOT_FOUND')
  if (!isActiveEmployee(source, operation.employeeId)) throw new ApplicationEntitlementError('EMPLOYEE_NOT_FOUND')
  if (!Array.isArray(operation.capabilities) || operation.capabilities.length === 0 || new Set(operation.capabilities).size !== operation.capabilities.length || operation.capabilities.some((capability) => capability !== FINANCIAL_ROLE_ASSIGNMENT_MANAGE && capability !== FINANCIAL_ROLE_ASSIGNMENT_PUBLISH && !FINANCIAL_PROTECTED_OPERATIONS.includes(capability as typeof FINANCIAL_PROTECTED_OPERATIONS[number]))) throw new ApplicationEntitlementError('INVALID_COMMAND')
  const selfTargeted = operation.principalId === actor.principalId || operation.employeeId === actor.employeeId
  const bootstrap = selfTargeted && isSolePrivilegedFinancialOwnerBootstrap(operation, document, actor, new Date().toISOString())
  const policy=currentPublishedPolicyV3(document),at=new Date().toISOString(),initialized=policy&&administrationPolicy(policy).initializedByCommandId!==null
  const catalogOperations=new Set(['financial-management-system.catalog.read','financial-management-system.catalog.edit','financial-management-system.catalog.publish','financial-management-system.catalog.import','financial-management-system.catalog.activate'])
  const explicitRootSelf=initialized&&operation.operation==='upsert'&&operation.principalId===actor.principalId&&operation.employeeId===actor.employeeId&&hasCrossAppOverride(document,actor,at)&&hasDirectAdministrativeGrant(policy,actor.principalId,actor.employeeId!,FINANCIAL_APPLICATION_ID,at)&&operation.capabilities.every(capability=>catalogOperations.has(capability))
  if (selfTargeted && !bootstrap&&!explicitRootSelf) throw new ApplicationEntitlementError('SELF_GRANT_FORBIDDEN')
  const native=source.administrativePrincipals?.filter(value=>value.principalId===operation.principalId&&value.employeeId===operation.employeeId)
  const admission = source.administrativePrincipals!==undefined?(native?.length===1?native[0]:null):activeAdmission(document, operation.principalId, operation.employeeId)
  if (!admission) throw new ApplicationEntitlementError('PRINCIPAL_NOT_FOUND')
  if (initialized?!['human_personal','human_privileged'].includes(admission.accountType):admission.accountType !== (bootstrap ? 'human_privileged' : 'human_personal')) throw new ApplicationEntitlementError('UNSUPPORTED_SUBJECT')
  if(initialized&&operation.operation==='upsert'&&operation.capabilities.some(capability=>catalogOperations.has(capability))&&!hasDirectAdministrativeGrant(policy,operation.principalId,operation.employeeId,FINANCIAL_APPLICATION_ID,at))throw new ApplicationEntitlementError('APP_MANAGEMENT_GRANT_REQUIRED')
  const from = Date.parse(operation.validFrom)
  const until = operation.validUntil === null ? null : Date.parse(operation.validUntil)
  if (!Number.isFinite(from) || (operation.validUntil !== null && !Number.isFinite(until)) || (until !== null && from >= until)) throw new ApplicationEntitlementError('INVALID_VALIDITY')
  if (!operation.reason.trim() || operation.reason.trim().length > 240) throw new ApplicationEntitlementError('INVALID_COMMAND')
}

function currentGrants(document: GovernanceDocumentV3) {
  return activeFinancialGrants(document)
}

function applyGrantOperations(document: GovernanceDocumentV3, operations: FinancialManagementGrantOperation[], actor: GovernanceActorContext) {
  let grants = [...document.draft.managementGrants]
  for (const operation of operations) {
    for (const capability of operation.capabilities) {
      const key = `${operation.principalId}|${operation.employeeId}|${FINANCIAL_APPLICATION_ID}|${capability}`
      const existingIndex = grants.findIndex((grant) => grantKey(grant) === key)
      const existing = existingIndex >= 0 ? grants[existingIndex] : null
      const next: ManagementGrantV1 = {
        id: existing?.id ?? `financial-management-grant-${commandRequestHash({ principalId: operation.principalId, employeeId: operation.employeeId, capability, validFrom: operation.validFrom, validUntil: operation.validUntil }).slice(0, 32)}`,
        principalId: operation.principalId,
        employeeId: operation.employeeId,
        applicationId: FINANCIAL_APPLICATION_ID,
        capability,
        status: operation.operation === 'upsert' ? 'active' : 'revoked',
        validFrom: operation.validFrom,
        validTo: operation.validUntil,
        grantedByPrincipalId: actor.principalId,
        reason: operation.reason.trim(),
      }
      if (existingIndex >= 0) grants[existingIndex] = next
      else if (operation.operation === 'upsert') grants.push(next)
      else throw new ApplicationEntitlementError('ASSIGNMENT_NOT_FOUND')
    }
  }
  return grants
}

function ensureGovernorContinuity(grants: ManagementGrantV1[],document?:GovernanceDocumentV3) {
  const policy=document&&currentPublishedPolicyV3(document),at=new Date().toISOString()
  if(policy&&administrationPolicy(policy).grants.some(grant=>grant.applicationId===FINANCIAL_APPLICATION_ID&&isActiveAt(grant.status,grant.validFrom,grant.validTo,at)))return
  const active = grants.filter((grant) => grant.applicationId === FINANCIAL_APPLICATION_ID && grant.status === 'active')
  const manage = new Set(active.filter((grant) => grant.capability === FINANCIAL_ROLE_ASSIGNMENT_MANAGE).map((grant) => `${grant.principalId}|${grant.employeeId}`))
  const publish = new Set(active.filter((grant) => grant.capability === FINANCIAL_ROLE_ASSIGNMENT_PUBLISH).map((grant) => `${grant.principalId}|${grant.employeeId}`))
  if (![...manage].some((key) => publish.has(key))) throw new ApplicationEntitlementError('GOVERNANCE_CONTINUITY_REQUIRED')
}

function redacted(grant: ManagementGrantV1) {
  return { grantId: grant.id, principalId: grant.principalId, employeeId: grant.employeeId, applicationId: grant.applicationId, capability: grant.capability, status: grant.status, validFrom: grant.validFrom, validUntil: grant.validTo }
}

function buildPreview(document: GovernanceDocumentV3, organizationRevision: string, input: FinancialManagementGrantInput, actor: GovernanceActorContext) {
  const before = currentGrants(document)
  const after = applyGrantOperations(document, input.operations, actor)
  ensureGovernorContinuity(after,document)
  const { commandId: _commandId, requestHash: _requestHash, previewHash: _previewHash, ...requestCore } = input as FinancialManagementGrantPublishInput
  const requestHash = commandRequestHash({ applicationId: FINANCIAL_APPLICATION_ID, ...requestCore })
  const preview = {
    applicationId: FINANCIAL_APPLICATION_ID,
    beforeGrants: before.map(redacted),
    afterGrants: after.filter((grant) => grant.applicationId === FINANCIAL_APPLICATION_ID).map(redacted),
    authorizationEffect: 'not_committed' as const,
    organizationRevision,
  }
  return { ...preview, requestHash, previewHash: makePreviewHash(preview) }
}

export async function readFinancialManagementGrantWorkspace(root: string, actor: GovernanceActorContext) {
  const current = await readGovernanceStore(root, 'publication')
  assertPrivilegedAdmin(current.document, actor)
  const source = await loadOrganizationSource(root)
  return { applicationId: FINANCIAL_APPLICATION_ID, governanceRevision: current.revision, organizationRevision: source.workspaceRevision, grants: currentGrants(current.document).map(redacted) }
}

export async function previewFinancialManagementGrant(root: string, actor: GovernanceActorContext, input: FinancialManagementGrantInput) {
 return withPersistenceTransaction(async()=>{
  const current = await readGovernanceStore(root, 'publication')
  let source = await loadOrganizationSource(root)
  if(usesCloudSqlPersistence())source=await withAdministrativePrincipalSource(source,currentPersistenceTransactionDatabase())
  assertPrivilegedAdmin(current.document, actor)
  assertExpectedRevisions(input, current.revision, source.workspaceRevision)
  if (!Array.isArray(input.operations) || input.operations.length === 0 || input.operations.length > 16) throw new ApplicationEntitlementError('INVALID_COMMAND')
  input.operations.forEach((operation) => validateOperation(operation, current.document, source, actor))
  return buildPreview(current.document, source.workspaceRevision, input, actor)
 })
}

function replayReceipt(document: GovernanceDocumentV3, request: FinancialManagementGrantPublishInput): GovernanceCommandReceiptV2 | null {
  const receipt = document.commandReceipts.find((entry) => entry.commandId === request.commandId)
  if (!receipt) return null
  if (receipt.requestHash !== request.requestHash || receipt.previewHash !== request.previewHash) throw new ApplicationEntitlementError('COMMAND_ID_CONFLICT')
  return { ...receipt, replayed: true }
}

export async function publishFinancialManagementGrant(root: string, actor: GovernanceActorContext, request: FinancialManagementGrantPublishInput) {
  if (!request.commandId.trim()) throw new ApplicationEntitlementError('INVALID_COMMAND')
  const observed = await readGovernanceStore(root, 'publication')
  const replay = replayReceipt(observed.document, request)
  if (replay) return replay
  const committed = await commitGovernanceMutation(root, request.expectedGovernanceRevision, async (current, source) => {
    if(usesCloudSqlPersistence())source=await withAdministrativePrincipalSource(source,currentPersistenceTransactionDatabase())
    assertPrivilegedAdmin(current.document, actor)
    assertExpectedRevisions(request, current.revision, source.workspaceRevision)
    if (!Array.isArray(request.operations) || request.operations.length === 0 || request.operations.length > 16) throw new ApplicationEntitlementError('INVALID_COMMAND')
    request.operations.forEach((operation) => validateOperation(operation, current.document, source, actor))
    const preview = buildPreview(current.document, source.workspaceRevision, request, actor)
    if (request.requestHash !== preview.requestHash) throw new ApplicationEntitlementError('REQUEST_HASH_CONFLICT')
    if (request.previewHash !== preview.previewHash) throw new ApplicationEntitlementError('PREVIEW_HASH_CONFLICT')
    const nextDraft = { ...current.document.draft, managementGrants: applyGrantOperations(current.document, request.operations, actor), updatedAt: new Date().toISOString() }
    const catalogs = await readApplicationRoleCatalogs(root, { requirePublishedFinancial: true })
    let document = publishFinancialPolicy(current.document, nextDraft, catalogs, source, actor, request.operations.map((operation) => operation.reason.trim()).join('; '), new Date().toISOString())
    document = appendGovernanceAudit(document, { commandId: request.commandId, reason: request.operations.map((operation) => operation.reason.trim()).join('; '), type: 'financial_management_grant_batch' }, actor, { action: 'financial_management_grant_batch', entityType: 'applicationManagementGrant', entityId: null, beforeHash: commandRequestHash(preview.beforeGrants), afterHash: commandRequestHash(preview.afterGrants) })
    const auditReference = document.auditEvents.at(-1)?.id ?? null
    const publishedVersion = document.publishedVersions.at(-1)!
    document = appendGovernanceAudit(document, { commandId: randomUUID(), reason: request.operations.map(operation => operation.reason.trim()).join('; '), type: 'PUBLISH_ASSIGNMENTS' }, actor,
      { action: 'PUBLISH_ASSIGNMENTS', entityType: 'assignmentVersion', entityId: publishedVersion.id, beforeHash: null, afterHash: publishedVersion.snapshotHash })
    const receipt: GovernanceCommandReceiptV2 = {
      contractVersion: 'orgmaster.governance-command-receipt.v2', commandId: request.commandId, requestHash: preview.requestHash, previewHash: preview.previewHash, receiptStatus: 'applied', acceptedAt: new Date().toISOString(), terminalAt: new Date().toISOString(), decisionCode: 'COMMAND_APPLIED', auditReference, securityAlertReference: null, sessionRefresh: 'pending', governanceRevision: document.publishedVersions.at(-1)?.id ?? current.revision, replayed: false, attempt: 1,
    }
    document = { ...document, commandReceipts: [...document.commandReceipts, receipt] }
    return { document, reasonCode: 'financial_management_grant_publish', updatedBy: actor.principalId }
  }, actor, (document) => assertPrivilegedAdmin(document, actor), { commandId: request.commandId, request })
  const receipt = committed.document.commandReceipts.find((entry) => entry.commandId === request.commandId)
  if (!receipt) throw new ApplicationEntitlementError('COMMAND_NOT_OBSERVED')
  return { ...receipt, governanceRevision: committed.revision }
}

export async function readFinancialManagementGrantReceipt(root: string, commandId: string) {
  const current = await readGovernanceStore(root, 'publication')
  return current.document.commandReceipts.find((entry) => entry.commandId === commandId) ?? {
    contractVersion: 'orgmaster.governance-command-receipt.v2' as const, commandId, requestHash: '', previewHash: '', receiptStatus: 'not_found' as const, acceptedAt: null, terminalAt: null, decisionCode: 'COMMAND_NOT_FOUND', auditReference: null, securityAlertReference: null, sessionRefresh: 'pending' as const, governanceRevision: current.revision, replayed: false, attempt: 0,
  }
}
