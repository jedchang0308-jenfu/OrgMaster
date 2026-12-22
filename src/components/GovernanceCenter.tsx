import { InlineSpinner } from './InlineSpinner'
import { erpRoleVersion, erpExpenseRoles, legacyExpenses } from '../governance/erpExpenses'
import { GovernanceChanges } from './GovernanceChanges'
import { isImmediateGovernanceCommand, type ImmediateGovernanceCommand } from '../governance/immediateChanges'
import { GovernanceGreaseTrap } from './GovernanceGreaseTrap'
import { GovernanceProjedExternal } from './GovernanceProjedExternal'
import { GovernanceUsers, type UserIdentityLink } from './GovernanceUsers'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { cleanDraftAssignments, readDraftIssues, loadGovernance, loadGovernanceUserLinks, type GovernanceUserLinks, loadGovernanceCommandResult, patchGovernanceDraft, publishGovernanceChange, validateGovernanceAssignment, type GovernanceApiSnapshot } from '../governance/apiClient'
import { describeGovernanceFailure, formatGovernanceDateTime, type GovernanceFailureView } from '../governance/governancePresentation'
import { aiPdmRoleSelectable, isRetiredAssignmentRole, isSystemAdminRoleIdentity } from '../governance/assignmentSurface'
import { historicalAiPdmRoleSnapshotMatches, ORGMASTER_WORKSPACE_VIEWER_ROLE, GOVERNANCE_APPLICATIONS, RELEASE_READER, requiresExpiry } from '../governance/aiPdmCatalog'
import type { GovernanceCommandV2, GovernanceRoleAssignmentV2, GovernanceRoleDelegationV2, ExternalRoleCatalogSnapshotV1 } from '../governance/types'
import type { Department, Employee, Role } from '../types'
import { GovernanceEmployeeRecommendations } from './GovernanceEmployeeRecommendations'
import { ADMINISTRATIVE_APPLICATION_IDS } from '../governance/administrationContract'
import { GovernanceAdministratorDialog, GovernanceAdministratorRow, type AdministratorTarget } from './GovernanceAdministratorAssignments'
import { employeeRecommendationAllowed, type EmployeeRecommendationRequest } from '../governance/employeeRecommendations'
import './GovernanceCenter.css'
import { useOrgMasterPermissions } from '../auth/OrgMasterPermissionProvider'
import { useAuthSession } from '../auth/AuthGate'

export type GovernanceSectionId = 'identity' | 'catalog' | 'assignments' | 'delegation' | 'versions' | 'audit' | 'check' | 'administrators' | 'external' | 'users' | 'projed-users' | 'grease-trap'
type Props = { employees: Employee[]; departments: Department[]; roles: Role[]; currentOrganizationVersionId: string | null; currentOrganizationRevision?: string | null; visibility?: 'active' | 'hidden'; initialSection?: GovernanceSectionId; onSectionChange?: (section: GovernanceSectionId) => void; workspaceMutationAllowed?: boolean; refreshToken?: number; onChanged?: () => void; onOpenEmployee?: (employeeId: string) => void }
type SectionId = GovernanceSectionId
const NAV: Array<{ id: SectionId; label: string }> = [
  { id: 'users', label: '使用者管理' },
  { id: 'assignments', label: '角色指派' }, { id: 'delegation', label: '角色代理（開發中）' },
]
const now = () => new Date().toISOString()
const activeAt = (status: string, from: string, to: string | null, at = now()) => status === 'active' && Date.parse(from) <= Date.parse(at) && (to === null || Date.parse(at) < Date.parse(to))
function employeeName(employees: Employee[], employeeId: string) { return employees.find((employee) => employee.id === employeeId)?.name ?? employeeId }
function accountTypeLabel(accountType?: string) { return accountType === 'human_personal' ? '日常帳號' : accountType === 'human_privileged' ? '特權帳號' : accountType === 'legacy_shared' ? '共用帳號' : accountType === 'service' ? '服務帳號' : '未分類' }
function scopeLabel(scope: GovernanceRoleAssignmentV2['scope']) { return scope.kind === 'global' ? '全域' : `${scope.kind}：${scope.value}` }
function roleLabel(catalogs: ExternalRoleCatalogSnapshotV1[], _draft: GovernanceApiSnapshot['document']['draft'], assignment: GovernanceRoleAssignmentV2) { if (assignment.applicationId === 'orgmaster') return assignment.roleNameSnapshot; const role = catalogs.find(catalog => catalog.applicationId === assignment.applicationId)?.roles.find((candidate) => candidate.stableRoleId === assignment.roleId); return role?.presentationName ?? role?.displayName ?? assignment.roleNameSnapshot }
function isPrivilegedSystemAdminAssignment(assignment: GovernanceRoleAssignmentV2) { return assignment.applicationId === 'ai-pdm' && (assignment.roleId === 'role-system-admin' || assignment.roleCodeSnapshot === 'system_admin') }
type AssignmentStatusColor = 'effective' | 'future' | 'expired' | 'revoked'
type MatrixRoleTarget = { applicationId: GovernanceRoleAssignmentV2['applicationId']; id: string; name: string; allowedScopeKinds: readonly string[]; assignable: boolean }
type AssignmentDialogState = { kind: 'add'; applicationId: 'ai-pdm' | 'orgmaster' | 'erp-hcm'; roleId: string; roleName: string } | { kind: 'details'; applicationId: GovernanceRoleAssignmentV2['applicationId']; roleId: string; roleName: string; employeeId: string }
type UnconfirmedCommand = { commandId: string; actorPrincipalId: string; operation: string; retrySend: () => Promise<unknown>; canRetry?: boolean }
function writeOutcomeUncertain(error: unknown) {
  const value = error as { status?: number; code?: string } | null
  return typeof value?.status === 'number' ? value.status >= 500 : typeof value?.code !== 'string'
}
function assignmentStatusColor(assignment: GovernanceRoleAssignmentV2, at: number): AssignmentStatusColor { if (assignment.status === 'revoked') return 'revoked'; const from = Date.parse(assignment.validFrom); const to = assignment.validTo ? Date.parse(assignment.validTo) : null; if (Number.isFinite(from) && from > at) return 'future'; if (to !== null && Number.isFinite(to) && to <= at) return 'expired'; return 'effective' }
function assignmentStatusLabel(status: AssignmentStatusColor) { return status === 'effective' ? '有效' : status === 'future' ? '尚未生效' : status === 'expired' ? '已到期' : '已撤銷' }
function assignmentLifecycleEditable(assignment: GovernanceRoleAssignmentV2) { return assignment.applicationId !== 'financial-management-system' && (!('basis' in assignment) || (assignment.basis === 'manual' && 'subjectKind' in assignment && assignment.subjectKind === 'employee' && 'targetPrincipalId' in assignment && assignment.targetPrincipalId === null)) }
function applicationName(applicationId: GovernanceRoleAssignmentV2['applicationId'], applications: Array<{ id: string; name: string }>) { return applicationId === 'erp-hcm' ? 'ERP / HCM' : applicationId === 'financial-management-system' ? 'JF-FMS' : applications.find((application) => application.id === applicationId)?.name ?? (applicationId === 'ai-pdm' ? 'AI-PDM' : 'OrgMaster') }

export function GovernanceCenter({ employees, departments, roles: _roles, currentOrganizationVersionId, currentOrganizationRevision = null, visibility = 'active', initialSection = 'users', onSectionChange, workspaceMutationAllowed = true, refreshToken = 0, onChanged, onOpenEmployee }: Props) {
  const [loadedSnapshot, setSnapshot] = useState<GovernanceApiSnapshot | null>(null)
  const { allows, state: permissionState } = useOrgMasterPermissions()
  const management = permissionState?.kind === 'ready' ? permissionState.projection.management : undefined
  const auth = useAuthSession()
  const actor = auth?.session.user ?? { principalId: '', employeeId: '' }
  const [revision, setRevision] = useState('')
  const entrySection = initialSection === 'grease-trap' || initialSection === 'catalog' || initialSection === 'administrators' || initialSection === 'check' ? 'assignments' : initialSection === 'projed-users' || initialSection === 'identity' ? 'users' : initialSection === 'versions' || initialSection === 'audit' ? 'assignments' : initialSection
  const [assignmentTab, setAssignmentTab] = useState<'assignments' | 'changes'>(initialSection === 'versions' || initialSection === 'audit' ? 'changes' : 'assignments')
  const [section, setSection] = useState<SectionId>(entrySection)
  const [failure, setFailure] = useState<GovernanceFailureView | null>(null)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [mobileReadOnly, setMobileReadOnly] = useState(false)
  const [administratorTarget, setAdministratorTarget] = useState<AdministratorTarget | null>(null)
  const [expiryEdit, setExpiryEdit] = useState<{id: string; value: string} | null>(null)
  const [assignmentEmployeeId, setAssignmentEmployeeId] = useState('')
  const [assignmentApplicationId, setAssignmentApplicationId] = useState<'ai-pdm' | 'orgmaster' | 'erp-hcm'>('ai-pdm')
  const [assignmentRoleId, setAssignmentRoleId] = useState('')
  const [assignmentScopeKind, setAssignmentScopeKind] = useState<'global' | 'workspace' | 'department' | 'project' | 'product'>('workspace')
  const [assignmentScopeValue, setAssignmentScopeValue] = useState('current')
  const [assignmentValidFrom, setAssignmentValidFrom] = useState(now().slice(0, 16))
  const [assignmentValidTo, setAssignmentValidTo] = useState('')
  const [assignmentDialog, setAssignmentDialog] = useState<AssignmentDialogState | null>(null)
  const [assignmentRemovalId, setAssignmentRemovalId] = useState<string | null>(null)
  const commandPendingRef = useRef(false)
  const [unconfirmedCommand, setUnconfirmedCommand] = useState<UnconfirmedCommand | null>(null)
  const unconfirmedRef = useRef<UnconfirmedCommand | null>(null)
  const currentActorRef = useRef('')
  const assignmentDialogRef = useRef<HTMLDialogElement>(null)
  const [clockNow, setClockNow] = useState(Date.now())
  const [delegationSourceId, setDelegationSourceId] = useState('')
  const [delegationToEmployeeId, setDelegationToEmployeeId] = useState('')
  const [delegationValidTo, setDelegationValidTo] = useState('')
  const [delegationReason, setDelegationReason] = useState('')

  const clearFeedback = useCallback(() => { setFailure(null); setNotice('') }, [])
  const recordFailure = useCallback((error: unknown) => { setNotice(''); setFailure(describeGovernanceFailure(error)) }, [])
  const view = section === 'users' ? 'current' : 'full'
  const requestId = useRef(0)
  const [snapshotOwner, setSnapshotOwner] = useState<{ principalId: string; view: 'full' | 'current' }>()
  const [links, setLinks] = useState<GovernanceUserLinks | null>(null)
  const sameView = snapshotOwner?.principalId === actor.principalId && snapshotOwner.view === view
  const snapshot = view === 'full' && sameView ? loadedSnapshot : null
  const directory = view === 'current' && sameView ? links : null
  const refresh = useCallback(async (reset = true) => {
    const id = ++requestId.current
    if (reset) clearFeedback()
    try {
      if (view === 'current') {
        const loaded = await loadGovernanceUserLinks()
        if (id !== requestId.current) return false
        setSnapshot(null)
        setLinks(loaded.payload)
        setRevision('') // A directory response carries no authoring state.
      } else {
        const loaded = await loadGovernance('assignments')
        if (id !== requestId.current) return false
        setLinks(null)
        setSnapshot(loaded.payload)
        setRevision(loaded.revision || loaded.payload.revision)
      }
      setSnapshotOwner({ principalId: actor.principalId, view })
      return true
    } catch (error) {
      if (id === requestId.current) recordFailure(error)
      return false
    }
  }, [clearFeedback, recordFailure, view, actor.principalId])
  useEffect(() => {
    if (visibility === 'hidden') return
    void refresh()
    return () => { requestId.current++ }
  }, [refresh, refreshToken, visibility])
  useEffect(() => { const media = window.matchMedia('(max-width: 767px)'); const update = () => setMobileReadOnly(media.matches); update(); media.addEventListener('change', update); return () => media.removeEventListener('change', update) }, [])
  useEffect(() => { if (!notice) return; const timer = window.setTimeout(() => setNotice(''), 3200); return () => window.clearTimeout(timer) }, [notice])
  useEffect(() => { setSection(entrySection); setAssignmentTab(initialSection === 'versions' || initialSection === 'audit' ? 'changes' : 'assignments') }, [entrySection, initialSection])
  useEffect(() => { const timer = window.setInterval(() => setClockNow(Date.now()), 60_000); return () => window.clearInterval(timer) }, [])
  useEffect(() => { const dialog = assignmentDialogRef.current; if (assignmentDialog && dialog && !dialog.open) dialog.showModal(); else if (!assignmentDialog && dialog?.open) dialog.close() }, [assignmentDialog])

  const document = snapshot?.document ?? { activePolicyVersionId: null }
  // A user-list response cannot stand in for the complete history/editor.
  const draft = snapshot?.document?.draft ?? null
  const catalogs = snapshot?.catalogs ?? []
  const catalog = catalogs.find((entry) => entry.applicationId === 'ai-pdm')
  const catalogReady = catalog?.validationState === 'valid'
  const publicationCatalog = catalogReady
    ? { catalogVersion: catalog.catalogVersion, catalogSha256: catalog.catalogSha256 ?? catalog.payloadHash }
    : undefined
  const expectedCatalog = catalog && ['dynamic-policy-v1', 'dynamic-policy-v2'].includes(catalog.publicationFormat ?? '')
    ? publicationCatalog
    : undefined
  const actorPrincipalId = actor.principalId
  currentActorRef.current = actorPrincipalId
  useEffect(() => {
    if (!actorPrincipalId || !unconfirmedRef.current || unconfirmedRef.current.actorPrincipalId === actorPrincipalId) return
    unconfirmedRef.current = null
    setUnconfirmedCommand(null)
  }, [actorPrincipalId])
  const publishedPolicy = snapshot?.document.publishedVersions.find((version) => version.id === document.activePolicyVersionId)
  const effectivePolicy = publishedPolicy?.policy ?? draft
  const identityMutationAllowed = workspaceMutationAllowed && allows('orgmaster.governance.manage') && !mobileReadOnly && !unconfirmedCommand
  const userIdentityLinks = useMemo<UserIdentityLink[]>(() => {
    if (!directory?.links.length) return []
    // Preserve first-match display semantics, including repeated draft IDs.
    const names = new Map<string, string>(), activeEmployees = new Set<string>()
    for (const employee of employees) {
      if (!names.has(employee.id)) names.set(employee.id, employee.name)
      if (employee.status === 'active') activeEmployees.add(employee.id)
    }
    return directory.links.map(link => ({
      ...link, employeeName: names.get(link.employeeId) ?? link.employeeId,
      employeeActive: activeEmployees.has(link.employeeId),
      accountType: accountTypeLabel(link.accountType ?? undefined),
      canChangeStatus: identityMutationAllowed && link.accountType === null && link.principalId !== actorPrincipalId,
    }))
  }, [directory, employees, identityMutationAllowed, actorPrincipalId])
  const checkingIdentity = useRef(false)
  async function setIdentityStatus(link: UserIdentityLink) {
    if (!link.canChangeStatus || !identityMutationAllowed || checkingIdentity.current || !directory) return
    const id = requestId.current
    checkingIdentity.current = true
    setBusy(true)
    try {
      // Fetch the complete authoring input on demand. Never construct an
      // editable document or a new CAS revision from the directory response.
      const full = await loadGovernance()
      if (id !== requestId.current || currentActorRef.current !== actorPrincipalId) return
      const draft = full.payload.document.draft
      const matches = draft.identityLinks.filter(row => row.id === link.id)
      const current = matches[0]
      if (full.revision !== directory.revision || full.payload.revision !== full.revision
        || matches.length !== 1 || current.employeeId !== link.employeeId || current.principalId !== link.principalId
        || current.status !== link.status || current.issuer !== link.issuer
        || draft.principalAdmissions?.some(row => row.identityLinkId === link.id && row.status === 'active')) {
        recordFailure({ code: 'REVISION_CONFLICT' })
        return
      }
      const catalog = full.payload.catalogs.find(row => row.applicationId === 'ai-pdm')
      const binding = catalog?.validationState === 'valid' && ['dynamic-policy-v1','dynamic-policy-v2'].includes(catalog.publicationFormat ?? '')
        ? { catalogVersion: catalog.catalogVersion, catalogSha256: catalog.catalogSha256 ?? catalog.payloadHash } : undefined
      const applied = await runCommand({ type: 'SET_IDENTITY_LINK_STATUS', commandId: crypto.randomUUID(),
        reason: link.status === 'active' ? '停用身分連結' : '重新啟用身分連結', id: link.id,
        status: link.status === 'active' ? 'inactive' : 'active' },
      link.status === 'active' ? '身分連結已停用' : '身分連結已重新啟用', binding, full.revision)
      if (applied && id === requestId.current) await refresh(false)
    } catch (error) {
      if (id === requestId.current) recordFailure(error)
    } finally { checkingIdentity.current = false; setBusy(false) }
  }
  const mutationAllowed = identityMutationAllowed && allows('orgmaster.governance.publish') && catalogReady
  const canCreateReader = identityMutationAllowed && allows('orgmaster.governance.publish') && effectivePolicy
    && !effectivePolicy.applicationRoles.some(role => role.id === RELEASE_READER.id)
  const canCreateWorkspaceViewer = identityMutationAllowed && allows('orgmaster.governance.publish') && effectivePolicy
    && !effectivePolicy.applicationRoles.some(role => role.id === ORGMASTER_WORKSPACE_VIEWER_ROLE.id)
  const internalRoles = useMemo(() => effectivePolicy?.applicationRoles.filter((role) => role.applicationId === 'orgmaster' && role.status === 'active') ?? [], [effectivePolicy])
  const externalRoles = catalog?.roles.filter((role) => role.status === 'active') ?? []
  const erpRoles = snapshot?.erpOperationsReady ? erpExpenseRoles : legacyExpenses
  const selectableRoles = assignmentApplicationId === 'erp-hcm'
    ? erpRoles.map(role => ({ ...role, allowedScopeKinds: ['global'] as const }))
    : assignmentApplicationId === 'orgmaster' ? internalRoles.filter(role => !isRetiredAssignmentRole('orgmaster', role.id)).map((role) => ({ id: role.id, code: role.code, name: role.name, allowedScopeKinds: ['global'] as const })) : externalRoles.filter((role) => aiPdmRoleSelectable(role)).sort((a,b)=>(a.presentationOrder??99)-(b.presentationOrder??99)).map((role) => ({ id: role.stableRoleId, code: role.code, name: role.presentationName??role.displayName, allowedScopeKinds: role.allowedScopeKinds }))
  const roleAssignments = effectivePolicy?.roleAssignments ?? []
  const ordinaryRoleAssignments = useMemo(() => effectivePolicy?.roleAssignments.filter((assignment) => !isPrivilegedSystemAdminAssignment(assignment)) ?? [], [effectivePolicy?.roleAssignments])
  const matrixApplications = useMemo(() => {
    return GOVERNANCE_APPLICATIONS.map(({ id: applicationId }) => {
      const assignments = ordinaryRoleAssignments.filter((assignment) => assignment.applicationId === applicationId)
      const assigned = new Set(assignments.map((assignment) => assignment.roleId))
      const roles = new Map<string, MatrixRoleTarget & { order: number }>()
      if (applicationId === 'orgmaster') {
        for (const role of effectivePolicy?.applicationRoles ?? []) {
          if (role.applicationId !== applicationId || (role.status !== 'active' && !assigned.has(role.id))) continue
          roles.set(role.id, {
            applicationId, id: role.id, name: role.name, allowedScopeKinds: ['global'],
            assignable: role.status === 'active',
            order: role.code === 'orgmaster_admin' ? 0 : 99,
          })
        }
      }
      for (const roleCatalog of catalogs) {
        if (roleCatalog.applicationId !== applicationId) continue
        for (const role of roleCatalog.roles) {
          if (applicationId === 'ai-pdm' && isSystemAdminRoleIdentity(role)) continue
          const selectable = applicationId === 'ai-pdm' ? aiPdmRoleSelectable(role) && role.allowedScopeKinds.length > 0
            : role.status === 'active' && role.assignable && role.subjectKind === 'employee' && role.assignmentTier === 'app_admin' && role.assignmentPolicy !== 'existing_only' && role.assignmentDisposition !== 'legacy-only'
          if (!assigned.has(role.stableRoleId) && (role.status !== 'active' || (applicationId === 'ai-pdm' && !selectable))) continue
          roles.set(role.stableRoleId, {
            applicationId, id: role.stableRoleId, name: role.presentationName ?? role.displayName,
            allowedScopeKinds: role.allowedScopeKinds, assignable: selectable && roleCatalog.validationState === 'valid',
            order: role.presentationOrder ?? 99,
          })
        }
      }
      for (const assignment of assignments) {
        if (roles.has(assignment.roleId)) continue
        roles.set(assignment.roleId, {
          applicationId, id: assignment.roleId, name: assignment.roleNameSnapshot || '角色名稱未記錄',
          allowedScopeKinds: [], assignable: false, order: 99,
        })
      }
      return {
        id: applicationId, name: applicationName(applicationId, draft?.applications ?? []),
        retiredRoles: [...roles.values()].filter(role => assigned.has(role.id) && isRetiredAssignmentRole(applicationId, role.id)),
        roles: [...roles.values()].filter(role => !isRetiredAssignmentRole(applicationId, role.id)).sort((left, right) => left.order - right.order || left.name.localeCompare(right.name, 'zh-Hant')),
      }
    })
  }, [catalogs, draft, effectivePolicy, ordinaryRoleAssignments])
  const delegationSourceAssignments = roleAssignments.filter((assignment) => {
    if (assignment.applicationId !== 'ai-pdm' || !activeAt(assignment.status, assignment.validFrom, assignment.validTo)) return false
    const role = catalog?.roles.find((candidate) => candidate.stableRoleId === assignment.roleId)
    const employee = employees.find((candidate) => candidate.id === assignment.employeeId)
    return Boolean(role && employee?.status === 'active' && aiPdmRoleSelectable(role)
      && role.delegationAllowed === true && !isSystemAdminRoleIdentity(role))
  })
  const delegationSource = delegationSourceAssignments.find((assignment) => assignment.id === delegationSourceId)
  const delegationRecipients = employees.filter((employee) => employee.status === 'active' && employee.id !== delegationSource?.employeeId)
  const publishMutationAllowed = identityMutationAllowed && allows('orgmaster.governance.publish')
  const publishedAiPdmCatalog = publishedPolicy && publishedPolicy.kind !== 'legacy-policy-v1'
    ? (publishedPolicy as typeof publishedPolicy & { externalRoleCatalogs: ExternalRoleCatalogSnapshotV1[] })
      .externalRoleCatalogs.find((entry) => entry.applicationId === 'ai-pdm')
    : undefined
  const catalogUpdatePending = Boolean(publicationCatalog && (!publishedAiPdmCatalog ||
    publishedAiPdmCatalog.catalogVersion !== publicationCatalog.catalogVersion ||
    (publishedAiPdmCatalog.catalogSha256 ?? publishedAiPdmCatalog.payloadHash) !== publicationCatalog.catalogSha256))
  const recommendationRole = externalRoles.find(role => role.stableRoleId === assignmentRoleId)
  const recommendationRequest = useMemo<EmployeeRecommendationRequest | null>(() => {
    const from = Date.parse(assignmentValidFrom), to = assignmentValidTo ? Date.parse(assignmentValidTo) : null
    if (assignmentDialog?.kind !== 'add' || assignmentApplicationId !== 'ai-pdm' || !currentOrganizationVersionId || !currentOrganizationRevision
      || !catalog || !employeeRecommendationAllowed(recommendationRole) || !Number.isFinite(from)
      || (to !== null && (!Number.isFinite(to) || to <= from)) || (assignmentScopeKind !== 'global' && !assignmentScopeValue.trim())) return null
    return {
      applicationId: 'ai-pdm', roleId: assignmentRoleId, expectedRevision: revision,
      expectedOrganizationVersionId: currentOrganizationVersionId, expectedOrganizationRevision: currentOrganizationRevision,
      expectedCatalogVersion: catalog.catalogVersion, expectedCatalogPayloadHash: catalog.payloadHash,
      scope: assignmentScopeKind === 'global' ? { kind: 'global' } : { kind: assignmentScopeKind, value: assignmentScopeValue.trim() },
      validFrom: new Date(from).toISOString(), validTo: to === null ? null : new Date(to).toISOString(),
    }
  }, [assignmentDialog, assignmentApplicationId, currentOrganizationVersionId, currentOrganizationRevision, catalog, recommendationRole, assignmentRoleId, revision, assignmentScopeKind, assignmentScopeValue, assignmentValidFrom, assignmentValidTo])

  useEffect(() => {
    const selected = selectableRoles.find((role) => role.id === assignmentRoleId)
    if (selected && !selected.allowedScopeKinds.includes(assignmentScopeKind as never)) {
      const first = selected.allowedScopeKinds[0]
      setAssignmentScopeKind(first)
      setAssignmentScopeValue(first === 'workspace' ? 'current' : '')
    }
  }, [assignmentRoleId, assignmentScopeKind, selectableRoles])

  async function confirmCommandResult(pending: UnconfirmedCommand) {
    try {
      const result = (await loadGovernanceCommandResult(pending.commandId)).payload
      if (currentActorRef.current !== pending.actorPrincipalId) return false
      if (result.commandId !== pending.commandId || result.status !== 'committed' || result.result?.operation !== pending.operation) {
        const next = { ...pending, canRetry: result.commandId === pending.commandId && result.status === 'not_observed' }
        unconfirmedRef.current = next
        setUnconfirmedCommand(next)
        setNotice('操作結果尚未確認；請稍後再次查詢，系統不會重新送出。')
        return false
      }
      if (!await refresh(false) || currentActorRef.current !== pending.actorPrincipalId) return false
      unconfirmedRef.current = null
      setUnconfirmedCommand(null)
      setFailure(null)
      setNotice('已查明原操作完成，並重新載入目前資料。')
      onChanged?.()
      return true
    } catch {
      if (currentActorRef.current === pending.actorPrincipalId) setNotice('目前無法查明操作結果；請稍後再次查詢，系統不會重新送出。')
      return false
    }
  }
  async function handleWriteFailure(error: unknown, pending: UnconfirmedCommand) {
    if (currentActorRef.current !== pending.actorPrincipalId) return false
    if (!writeOutcomeUncertain(error)) { recordFailure(error); return false }
    unconfirmedRef.current = pending
    setUnconfirmedCommand(pending)
    setNotice('回應中斷，正在查詢原操作結果。')
    return confirmCommandResult(pending)
  }
  async function retryUnconfirmedCommand() {
    const pending = unconfirmedRef.current
    if (!pending?.canRetry || commandPendingRef.current || pending.actorPrincipalId !== currentActorRef.current) return
    commandPendingRef.current = true; setBusy(true)
    try {
      await pending.retrySend()
      await confirmCommandResult(pending)
    } catch (error) {
      if (currentActorRef.current === pending.actorPrincipalId) {
        recordFailure(error)
        await confirmCommandResult(pending)
      }
    } finally { commandPendingRef.current = false; setBusy(false) }
  }
  async function runCommand(command: ImmediateGovernanceCommand, success: string, catalogBinding = expectedCatalog, authoringRevision = revision) {
    if (!authoringRevision || commandPendingRef.current || unconfirmedRef.current) return false
    const boundCommand = structuredClone(command)
    const selectedCatalog = command.type === 'ADOPT_ROLE_CATALOG' ? publicationCatalog : catalogBinding
    const boundCatalog = selectedCatalog ? { ...selectedCatalog } : undefined
    const immediate = isImmediateGovernanceCommand(command)
    const send = () => immediate ? publishGovernanceChange(authoringRevision, boundCommand, currentOrganizationRevision ?? undefined, boundCatalog)
      : patchGovernanceDraft(authoringRevision, boundCommand as GovernanceCommandV2, currentOrganizationRevision ?? undefined, boundCatalog)
    const pending = { commandId: command.commandId, actorPrincipalId, operation: command.type, retrySend: send }
    commandPendingRef.current = true; setBusy(true); clearFeedback()
    try {
      const result = await send()
      if (currentActorRef.current !== pending.actorPrincipalId) return false
      if (!result.payload.document || !(result.revision || result.payload.revision)) throw new Error('INVALID_WRITE_RESPONSE')
      setSnapshot(current => current ? { ...current, document: result.payload.document } : current)
      setRevision(result.revision || result.payload.revision)
      setNotice(result.payload.status === 'noop' ? '內容沒有變更' : success); onChanged?.(); return true
    } catch (error) { return await handleWriteFailure(error, pending) }
    finally { commandPendingRef.current = false; setBusy(false) }
  }
  function assignmentValue(): GovernanceRoleAssignmentV2 | null {
    if (!assignmentEmployeeId || !assignmentRoleId || !draft) return null
    if (isRetiredAssignmentRole(assignmentApplicationId, assignmentRoleId)) return null
    if (assignmentApplicationId === 'erp-hcm') {
      const role = erpRoles.find(entry => entry.id === assignmentRoleId)
      if (!snapshot?.erpExpenseCatalogReady || !role) return null
      const original = roleAssignments.find(row => row.applicationId === 'erp-hcm' && row.roleId === role.id
        && row.employeeId === assignmentEmployeeId && row.status === 'active')
      return { id: original?.id ?? `assignment-${crypto.randomUUID()}`, employeeId: assignmentEmployeeId,
        applicationId: 'erp-hcm', roleId: role.id, roleCodeSnapshot: role.code, roleNameSnapshot: role.name,
        catalogVersion: erpRoleVersion(role.id), scope: { kind: 'global' }, status: 'active',
        validFrom: new Date(assignmentValidFrom).toISOString(),
        validTo: assignmentValidTo ? new Date(assignmentValidTo).toISOString() : null,
        effectState: 'not-synchronized' }
    }
    const selectedInternal = internalRoles.find((role) => role.id === assignmentRoleId)
    const selectedExternal = externalRoles.find((role) => role.stableRoleId === assignmentRoleId)
    if (assignmentApplicationId === 'orgmaster' && selectedInternal) return {
      id: roleAssignments.find((value) => value.employeeId === assignmentEmployeeId && value.applicationId === 'orgmaster' && value.roleId === assignmentRoleId)?.id ?? `assignment-${crypto.randomUUID()}`,
      employeeId: assignmentEmployeeId,
      applicationId: 'orgmaster',
      roleId: selectedInternal.id,
      roleCodeSnapshot: selectedInternal.code,
      roleNameSnapshot: selectedInternal.name,
      catalogVersion: null,
      scope: { kind: 'global' },
      status: 'active',
      validFrom: new Date(assignmentValidFrom).toISOString(),
      validTo: assignmentValidTo ? new Date(assignmentValidTo).toISOString() : null,
      effectState: 'orgmaster-enforced',
    }
    if (!selectedExternal || selectedExternal.allowedScopeKinds.length === 0) return null
    const effectiveScopeKind = (selectedExternal.allowedScopeKinds.includes(assignmentScopeKind)
      ? assignmentScopeKind
      : selectedExternal.allowedScopeKinds[0]) as typeof assignmentScopeKind
    const effectiveScope = effectiveScopeKind === 'global'
      ? { kind: 'global' as const }
      : { kind: effectiveScopeKind, value: assignmentScopeValue }
    const existingId = roleAssignments.find((value) => value.employeeId === assignmentEmployeeId && value.applicationId === 'ai-pdm' && value.roleId === assignmentRoleId && value.scope.kind === effectiveScope.kind && (effectiveScope.kind === 'global' || (value.scope.kind !== 'global' && value.scope.value === effectiveScope.value)))?.id
    return {
      id: existingId ?? `assignment-${crypto.randomUUID()}`,
      employeeId: assignmentEmployeeId,
      applicationId: 'ai-pdm',
      roleId: selectedExternal.stableRoleId,
      roleCodeSnapshot: selectedExternal.code,
      roleNameSnapshot: selectedExternal.displayName,
      catalogVersion: catalog?.catalogVersion ?? null,
      scope: effectiveScope,
      status: 'active',
      validFrom: new Date(assignmentValidFrom).toISOString(),
      validTo: assignmentValidTo ? new Date(assignmentValidTo).toISOString() : null,
      effectState: 'not-synchronized',
    }
  }
  async function submitAssignment() {
    const from = Date.parse(assignmentValidFrom)
    const to = assignmentValidTo ? Date.parse(assignmentValidTo) : null
    const needsExpiry = assignmentApplicationId === 'orgmaster' && requiresExpiry(assignmentRoleId)
    if (!Number.isFinite(from) || (to !== null && (!Number.isFinite(to) || to <= from)) || (needsExpiry && to === null)) {
      recordFailure({ code: 'GOVERNANCE_VALIDATION_FAILED', issues: [{ code: 'EFFECTIVE_PERIOD_INVALID', message: needsExpiry ? '此角色必須設定截止時間' : '有效期間設定不正確。' }] })
      return
    }
    const value = assignmentValue()
    if (!value) { recordFailure({ code: 'GOVERNANCE_VALIDATION_FAILED', issues: [{ code: 'EXTERNAL_ROLE_UNKNOWN', message: '請選擇有效角色。' }] }); return }
    await saveAssignment(value, '建立角色指派')
  }
  async function saveAssignment(value: GovernanceRoleAssignmentV2, reason: string) {
    if (!publishMutationAllowed || (value.applicationId === 'ai-pdm' && !catalogReady)) return
    setBusy(true); clearFeedback(); try { const checked = await validateGovernanceAssignment(value); if (checked.payload.status !== 'valid') { recordFailure({ code: 'GOVERNANCE_VALIDATION_FAILED', issues: checked.payload.issues }); return } const ok = await runCommand({ type: 'UPSERT_ROLE_ASSIGNMENT', commandId: crypto.randomUUID(), reason, value }, '角色指派已發布。'); if (ok) { setAssignmentDialog(null) } } catch (error) { recordFailure(error) } finally { setBusy(false) }
  }
  async function revokeAssignment(value: GovernanceRoleAssignmentV2) { if (!publishMutationAllowed || value.status !== 'active') return false; const ok = await runCommand({ type: 'REVOKE_ROLE_ASSIGNMENT', commandId: crypto.randomUUID(), reason: '撤銷角色指派', id: value.id }, '角色指派已撤銷。'); if (ok) setAssignmentDialog(null); return ok }
  function assignmentRestoreBlocked(assignment: GovernanceRoleAssignmentV2) {
    if (isRetiredAssignmentRole(assignment.applicationId, assignment.roleId)) return '此角色已停止指派'
    if(assignment.validTo!==null&&Date.parse(assignment.validTo)<=clockNow)return '指派已到期，請新增有效期間的指派'
    if(!employees.some(employee=>employee.id===assignment.employeeId&&employee.status==='active'))return '停用員工不能啟用角色指派'
    if(assignment.applicationId==='ai-pdm'){
      const role=catalog?.roles.find(value=>value.stableRoleId===assignment.roleId)
      if(!role||!aiPdmRoleSelectable(role))return '角色已停用或僅保留舊指派，不能恢復'
      if(assignment.catalogVersion!==catalog?.catalogVersion&&!historicalAiPdmRoleSnapshotMatches(assignment,role,catalogs))return '原指派歷史身份待驗證'
    }
    return ''
  }
  async function restoreAssignment(value: GovernanceRoleAssignmentV2) { if (!mutationAllowed || value.status !== 'revoked' || !assignmentLifecycleEditable(value) || assignmentRestoreBlocked(value)) return; const ok = await runCommand({ type: 'RESTORE_ROLE_ASSIGNMENT', commandId: crypto.randomUUID(), reason: '啟用角色指派', id: value.id }, '角色指派已啟用。'); if (ok) closeAssignmentDialog() }
  async function removeAssignment(value: GovernanceRoleAssignmentV2) { if (!publishMutationAllowed || value.status !== 'revoked' || !assignmentLifecycleEditable(value)) return; const ok = await runCommand({ type: 'REMOVE_ROLE_ASSIGNMENT', commandId: crypto.randomUUID(), reason: '刪除已撤銷角色指派', id: value.id }, '角色指派已刪除。'); if (ok) closeAssignmentDialog() }
  function openAssignmentAdd(role: MatrixRoleTarget) { if (!publishMutationAllowed || (role.applicationId === 'ai-pdm' && !catalogReady) || !role.assignable || (role.applicationId !== 'orgmaster' && role.applicationId !== 'ai-pdm' && role.applicationId !== 'erp-hcm')) return; const scopeKind = role.applicationId === 'orgmaster' ? 'global' : (role.allowedScopeKinds[0] as typeof assignmentScopeKind | undefined) ?? 'workspace'; setAssignmentApplicationId(role.applicationId); setAssignmentRoleId(role.id); setAssignmentEmployeeId(''); setAssignmentScopeKind(scopeKind); setAssignmentScopeValue(scopeKind === 'workspace' ? 'current' : ''); setAssignmentValidFrom(new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16)); setAssignmentValidTo(''); clearFeedback(); setAssignmentDialog({ kind: 'add', applicationId: role.applicationId, roleId: role.id, roleName: role.name }) }
  function openAssignmentDetails(role: MatrixRoleTarget, employeeId: string) { clearFeedback(); setExpiryEdit(null); setAssignmentRemovalId(null); setAssignmentDialog({ kind: 'details', applicationId: role.applicationId, roleId: role.id, roleName: role.name, employeeId }) }
  function closeAssignmentDialog() { assignmentDialogRef.current?.close(); setAssignmentDialog(null); setAssignmentRemovalId(null) }
  function submitDelegation() {
    const source = delegationSourceAssignments.find((value) => value.id === delegationSourceId)
    const recipient = delegationRecipients.find((value) => value.id === delegationToEmployeeId)
    const validTo = Date.parse(delegationValidTo)
    const sourceValidTo = source?.validTo ? Date.parse(source.validTo) : null
    if (!source || !recipient || !Number.isFinite(validTo) || validTo <= Date.now()
      || (sourceValidTo !== null && validTo > sourceValidTo) || !delegationReason.trim()) {
      recordFailure({ code: 'ROLE_DELEGATION_INVALID' }); return
    }
    const value: GovernanceRoleDelegationV2 = { id: `delegation-${crypto.randomUUID()}`, sourceAssignmentId: source.id, fromEmployeeId: source.employeeId, toEmployeeId: recipient.id, applicationId: 'ai-pdm', roleId: source.roleId, catalogVersion: source.catalogVersion!, scope: source.scope, status: 'active', validFrom: source.validFrom, validTo: new Date(validTo).toISOString(), reason: delegationReason.trim(), effectState: 'not-synchronized' }
    void runCommand({ type: 'UPSERT_ROLE_DELEGATION', commandId: crypto.randomUUID(), reason: '建立角色代理', value }, '角色代理已發布。')
  }
  function changeSection(next: SectionId) {
    setSection(next === 'identity' ? 'users' : next === 'audit' || next === 'versions' || next === 'catalog' || next === 'administrators' || next === 'check' ? 'assignments' : next)
    setAssignmentTab(next === 'audit' || next === 'versions' ? 'changes' : 'assignments')
    onSectionChange?.(next); clearFeedback()
  }
  async function createWorkspaceViewer() {
    if (!canCreateWorkspaceViewer) return
    await runCommand({ type: 'UPSERT_APPLICATION_ROLE', commandId: crypto.randomUUID(), reason: '新增可限期指派的工作區唯讀角色', value: ORGMASTER_WORKSPACE_VIEWER_ROLE }, '工作區唯讀角色已發布。')
  }
  async function adoptCatalog() {
    if (!publishMutationAllowed || !catalogReady || !catalogUpdatePending) return
    await runCommand({ type: 'ADOPT_ROLE_CATALOG', commandId: crypto.randomUUID(), reason: '採用應用角色目錄更新' }, '應用角色目錄已更新。')
  }

  const canAppointAdministrators = workspaceMutationAllowed && !mobileReadOnly && !unconfirmedCommand && management?.administrationAccess === true
  function renderAdministratorRow(applicationId: AdministratorTarget['applicationId']) {
    return <GovernanceAdministratorRow applicationId={applicationId} grants={publishedPolicy?.policy.administration?.grants ?? []}
      employeeName={id => employeeName(employees, id)} at={clockNow} canManage={canAppointAdministrators}
      unavailable={Boolean(document.activePolicyVersionId && !publishedPolicy)} onOpen={setAdministratorTarget} />
  }

  function renderAssignmentRow(targetRole: MatrixRoleTarget) {
    const financial = targetRole.applicationId === 'financial-management-system'
    const retired = isRetiredAssignmentRole(targetRole.applicationId, targetRole.id)
    const showAddAssignment = workspaceMutationAllowed && !retired && !mobileReadOnly && targetRole.assignable
    const canEdit = workspaceMutationAllowed && !mobileReadOnly && !unconfirmedCommand
      && (financial ? management?.financialAssignmentAccess === true : publishMutationAllowed && (targetRole.applicationId !== 'ai-pdm' || catalogReady))
    function openFinancial(employeeId?: string) {
      const query = new URLSearchParams({ from: 'assignments', role: targetRole.id })
      if (employeeId) query.set('employee', employeeId)
      window.location.assign('/fms/role-assignments?' + query)
    }
    const roleAssignmentsForCell = ordinaryRoleAssignments.filter((assignment) => assignment.applicationId === targetRole.applicationId && assignment.roleId === targetRole.id)
    const employeeIds = [...new Set(roleAssignmentsForCell.map((assignment) => assignment.employeeId))].sort((left, right) => employeeName(employees, left).localeCompare(employeeName(employees, right), 'zh-Hant'))
    return <tr key={targetRole.id}>
      <th scope="row">{targetRole.name}</th>
      <td className="governance-matrix__cell">
        {employeeIds.length ? <ul className="governance-matrix__people">{employeeIds.map((employeeId) => {
          const employeeAssignments = roleAssignmentsForCell.filter((assignment) => assignment.employeeId === employeeId)
          const statuses = [...new Set(employeeAssignments.map((assignment) => assignmentStatusColor(assignment, clockNow)))]
          return <li className="governance-matrix__person" key={employeeId}>
            <button type="button" className="governance-matrix__person-name" onClick={() => financial && canEdit ? openFinancial(employeeId) : openAssignmentDetails(targetRole, employeeId)}>{employeeName(employees, employeeId)}{employeeAssignments.length > 1 && <small>{employeeAssignments.length} 筆</small>}</button>
            <div className="governance-matrix__person-statuses">{statuses.map((status) => <AssignmentStatusBadge key={status} status={status} />)}</div>
          </li>
        })}</ul> : <span className="governance-matrix__no-assignments">尚無員工</span>}
        {showAddAssignment && <button type="button" className="governance-matrix__add" aria-label={`新增 ${targetRole.name} 指派`} disabled={busy || !canEdit} onClick={() => financial ? openFinancial() : openAssignmentAdd(targetRole)}><span aria-hidden="true">＋</span> 新增</button>}
      </td>
    </tr>
  }

  const content = <section className="governance-center governance-center--workspace" role="region" aria-labelledby="governance-title"><h1 className="governance-visually-hidden" id="governance-title">角色指派治理</h1><div className="governance-center__body"><nav className="governance-nav" aria-label="治理區段">{NAV.map((item) => <button type="button" key={item.id} className={section === item.id ? 'is-active' : ''} onClick={() => changeSection(item.id)}>{item.label}</button>)}</nav><main className="governance-main">{mobileReadOnly && <div className="governance-readonly" role="status">手機僅供閱讀</div>}{failure && <div className="governance-error" role="alert"><span>{failure.message}</span>{failure.canReload && <button type="button" className="button" onClick={() => void refresh()}>重新載入</button>}</div>}{busy && draft && <p role="status"><InlineSpinner />處理中…</p>}{notice && <div className="governance-notice" role="status">{notice}</div>}{unconfirmedCommand && <div className="governance-readonly" role="status"><span>上一筆操作結果尚未確認，暫停新的變更。</span><button type="button" className="button" disabled={busy} onClick={() => { const pending = unconfirmedRef.current; if (!pending) return; setBusy(true); void confirmCommandResult(pending).finally(() => setBusy(false)) }}>查詢操作結果</button>{unconfirmedCommand.canRetry && <button type="button" className="button" disabled={busy} onClick={() => void retryUnconfirmedCommand()}>重送原操作</button>}</div>}{!draft && !directory && !failure && <div className="governance-loading" role="status"><InlineSpinner />載入治理資料…</div>}
{section === 'users' && allows('orgmaster.governance.manage') && workspaceMutationAllowed &&
  <button className="users-link" onClick={async () => {
    try {
      const { payload } = await readDraftIssues()
      if (!payload.count) { setNotice('沒有失效的草稿指派。'); return }
      if (!window.confirm(`僅移除以下員工的 ${payload.count} 筆草稿指派，保留已發布政策與稽核歷史。\n${payload.employeeIds.join('\n')}`)) return
      await cleanDraftAssignments(payload.revision, payload.count, payload.employeeIds)
      setNotice('失效的草稿指派已清理。')
    } catch { window.alert('無法確認草稿狀態，請重新核對。') }
  }}>核對失效指派</button>}
{administratorTarget && <GovernanceAdministratorDialog key={administratorTarget.applicationId + ':' + administratorTarget.employeeId} target={administratorTarget} employees={employees} canManage={canAppointAdministrators} onChanged={() => void refresh(false)} onClose={() => setAdministratorTarget(null)} />}
{section === 'external' && <><button className="users-link" onClick={() => { setSection('users'); onSectionChange?.('users') }}>← 使用者管理</button><GovernanceProjedExternal canManage={workspaceMutationAllowed && !mobileReadOnly && !unconfirmedCommand} principalId={actorPrincipalId} /></>}
{section === 'users' && <GovernanceUsers projection={permissionState?.kind === 'ready' ? permissionState.projection : undefined} canManage={allows('orgmaster.governance.manage') && !mobileReadOnly && !unconfirmedCommand} principalId={actorPrincipalId} initialSystem={initialSection === 'projed-users' ? 'projed' : 'all'} identityLinks={userIdentityLinks} identityBusy={busy} onOpenEmployee={onOpenEmployee} onIdentityStatus={setIdentityStatus} onExternal={() => { setSection('external'); onSectionChange?.('external') }} onRoles={() => { setSection('assignments'); onSectionChange?.('assignments') }} />}
{draft && section === 'assignments' && <div className="governance-assignment-tabs" role="tablist" aria-label="角色指派分頁" onKeyDown={event => {
  if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return
  event.preventDefault()
  const tabs = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
  const index = tabs.indexOf(event.currentTarget.ownerDocument.activeElement as HTMLButtonElement)
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length-1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length
  tabs[next]?.focus(); tabs[next]?.click()
}}>
  <button id="assignment-settings-tab" role="tab" tabIndex={assignmentTab === 'assignments' ? 0 : -1} aria-selected={assignmentTab === 'assignments'} aria-controls="assignment-settings-panel" onClick={() => changeSection('assignments')}>指派設定</button>
  <button id="assignment-changes-tab" role="tab" tabIndex={assignmentTab === 'changes' ? 0 : -1} aria-selected={assignmentTab === 'changes'} aria-controls="assignment-changes-panel" onClick={() => changeSection('audit')}>變更紀錄</button>
</div>}


{draft && section === 'assignments' && assignmentTab === 'assignments' && <section id="assignment-settings-panel" role="tabpanel" aria-labelledby="assignment-settings-tab" className="governance-section">
    <div className="governance-matrix-toolbar"><SectionHeading title="各系統角色指派" /><div className="governance-matrix-toolbar__tools"><AssignmentStatusLegend /></div></div>
    <div className="governance-matrix-scroll" role="region" aria-label="各系統角色指派" tabIndex={0}>
      <table className="governance-matrix" aria-label="平台"><caption>平台</caption><thead><tr><th scope="col">角色</th><th scope="col">指派員工</th></tr></thead><tbody>{renderAdministratorRow('platform')}</tbody></table>
      {matrixApplications.map((application) => <table className="governance-matrix" key={application.id} aria-labelledby={`assignment-system-${application.id}`}>
        <caption><span className="governance-matrix__caption-content">
          <span id={`assignment-system-${application.id}`} className="governance-matrix__caption-title">{application.id === 'financial-management-system' ? 'JF-FMS' : application.name}</span>
          {application.id === 'orgmaster' && canCreateWorkspaceViewer && <button type="button" className="governance-matrix__caption-action" disabled={busy} onClick={() => void createWorkspaceViewer()}>新增工作區唯讀角色</button>}
          {application.id === 'orgmaster' && canCreateReader && <button type="button" className="governance-matrix__caption-action" disabled={busy}
            onClick={() => void runCommand({ type: 'UPSERT_APPLICATION_ROLE', commandId: crypto.randomUUID(), reason: '建立限期發布驗證角色，僅可查看員工登入帳號', value: RELEASE_READER }, '已建立發布驗證角色，尚未指派員工。')}>新增發布驗證角色（僅查看員工登入帳號）</button>}

          {application.id === 'ai-pdm' && catalogUpdatePending && publishMutationAllowed && <button type="button" className="governance-matrix__caption-action" disabled={busy || !catalogReady} onClick={() => void adoptCatalog()}>更新角色目錄</button>}
        </span></caption>
        <thead><tr><th scope="col">角色</th><th scope="col">指派員工</th></tr></thead>
        <tbody>{renderAdministratorRow(application.id)}{application.roles.map(renderAssignmentRow)}</tbody>
      </table>)}
      {(snapshot?.erpExpenseCatalogReady || ordinaryRoleAssignments.some(row => row.applicationId === 'erp-hcm')) &&
        <table className="governance-matrix" aria-label="ERP / HCM"><caption>ERP / HCM</caption>
          <thead><tr><th scope="col">角色</th><th scope="col">指派員工</th></tr></thead>
          <tbody>{erpRoles.map(role => renderAssignmentRow({ applicationId: 'erp-hcm',
            id: role.id, name: role.name, allowedScopeKinds: ['global'], assignable: Boolean(snapshot?.erpExpenseCatalogReady) }))}</tbody>
        </table>}
      <GovernanceGreaseTrap canManage={workspaceMutationAllowed && !mobileReadOnly && !unconfirmedCommand} principalId={actorPrincipalId} />
    </div>
    {matrixApplications.some(app => app.retiredRoles.length > 0) && <details>
      <summary>已停止指派的舊角色</summary>
      {matrixApplications.filter(app => app.retiredRoles.length > 0).map(app => <table className="governance-table" key={app.id}>
        <caption>{app.id === 'financial-management-system' ? 'JF-FMS' : app.name}</caption>
        <thead><tr><th>舊角色</th><th>既有指派</th></tr></thead>
        <tbody>{app.retiredRoles.map(role => renderAssignmentRow({ ...role, assignable: false }))}</tbody>
      </table>)}
    </details>}
  {assignmentDialog && <dialog ref={assignmentDialogRef} className="governance-assignment-dialog" aria-labelledby="governance-assignment-dialog-title" onClose={() => setAssignmentDialog(null)} onClick={(event) => { if (event.target === event.currentTarget) closeAssignmentDialog() }}>
    <div className="governance-assignment-dialog__content">
      <header className="governance-assignment-dialog__header"><div><small>{applicationName(assignmentDialog.applicationId, draft.applications)} · {assignmentDialog.roleName}</small><h2 id="governance-assignment-dialog-title">{assignmentDialog.kind === 'add' ? '新增員工指派' : `${employeeName(employees, assignmentDialog.employeeId)} 的指派明細`}</h2></div><button type="button" className="governance-assignment-dialog__close" aria-label="關閉明細" onClick={closeAssignmentDialog}>×</button></header>
      {failure && <div className="governance-error" role="alert"><span>{failure.message}</span></div>}
      {assignmentDialog.kind === 'add' ? <>

        {assignmentApplicationId === 'ai-pdm' && employeeRecommendationAllowed(recommendationRole) && <GovernanceEmployeeRecommendations request={recommendationRequest} selectedEmployeeId={assignmentEmployeeId} disabled={busy || !mutationAllowed || visibility === 'hidden' || section !== 'assignments'} onSelect={employeeId => { if (employees.some(employee => employee.id === employeeId && employee.status === 'active')) setAssignmentEmployeeId(employeeId); else recordFailure({ code: 'EMPLOYEE_NOT_ACTIVE' }) }} />}
        <AssignmentForm employees={employees} departments={departments} applicationId={assignmentApplicationId} onApplicationChange={(value) => { setAssignmentApplicationId(value); setAssignmentRoleId(''); setAssignmentScopeKind(value === 'orgmaster' ? 'global' : 'workspace'); setAssignmentScopeValue(value === 'orgmaster' ? '' : 'current') }} onRoleChange={setAssignmentRoleId} roleId={assignmentRoleId} roles={selectableRoles} employeeId={assignmentEmployeeId} onEmployeeChange={setAssignmentEmployeeId} scopeKind={assignmentScopeKind} scopeValue={assignmentScopeValue} onScopeKindChange={(value) => { setAssignmentScopeKind(value); setAssignmentScopeValue(value === 'workspace' ? 'current' : '') }} onScopeValueChange={setAssignmentScopeValue} validFrom={assignmentValidFrom} validTo={assignmentValidTo} onValidFrom={setAssignmentValidFrom} onValidTo={setAssignmentValidTo} onSubmit={() => void submitAssignment()} busy={busy} contextLocked />
      </> : <>
        <div className="governance-assignment-details">{ordinaryRoleAssignments.filter((assignment) => assignment.applicationId === assignmentDialog.applicationId && assignment.roleId === assignmentDialog.roleId && assignment.employeeId === assignmentDialog.employeeId).map((assignment) => {
          const status = assignmentStatusColor(assignment, clockNow)
          return <article className="governance-assignment-details__item" key={assignment.id}>
            <div className="governance-assignment-details__title"><strong>{assignment.roleNameSnapshot || assignment.roleCodeSnapshot}</strong><AssignmentStatusBadge status={status} /></div>
            <dl><div><dt>適用範圍</dt><dd>{assignmentScopeLabel(assignment.scope, departments)}</dd></div><div><dt>生效期間</dt><dd>{assignmentPeriod(assignment)}</dd></div><div><dt>目錄版本</dt><dd>{assignment.catalogVersion ?? 'OrgMaster 內部角色'}</dd></div></dl>
            {publishMutationAllowed && assignment.status === 'active' && assignmentLifecycleEditable(assignment)
              && (assignment.applicationId === 'erp-hcm' ? snapshot?.erpExpenseCatalogReady && erpRoles.some(role => role.id === assignment.roleId)
                : matrixApplications.find(app => app.id === assignment.applicationId)?.roles.some(role => role.id === assignment.roleId && role.assignable))
              && (assignment.applicationId !== 'ai-pdm' || assignment.catalogVersion === catalog?.catalogVersion
                || externalRoles.some(role => role.stableRoleId === assignment.roleId && historicalAiPdmRoleSnapshotMatches(assignment, role, catalogs)))
              && (expiryEdit?.id === assignment.id ? <form onSubmit={event => {
                event.preventDefault()
                const validTo = expiryEdit.value ? new Date(expiryEdit.value).toISOString() : null
                if (validTo && Date.parse(validTo) <= Date.parse(assignment.validFrom)) {
                  recordFailure({code: 'GOVERNANCE_VALIDATION_FAILED', issues: [{message: '到期時間必須晚於生效時間。'}]})
                  return
                }
                const { id, applicationId, employeeId, roleId, roleNameSnapshot, roleCodeSnapshot, scope, status, validFrom, effectState } = assignment
                const role = catalog?.roles.find(entry => entry.stableRoleId === roleId)
                void saveAssignment({id, applicationId, employeeId, roleId, scope, status, validFrom, validTo, effectState,
                  roleNameSnapshot: applicationId === 'ai-pdm' && role ? role.displayName : roleNameSnapshot,
                  roleCodeSnapshot: applicationId === 'ai-pdm' && role ? role.code : roleCodeSnapshot,
                  catalogVersion: applicationId === 'erp-hcm' ? erpRoleVersion(roleId) : applicationId === 'ai-pdm' ? catalog?.catalogVersion ?? null : null}, '調整角色指派期限')
              }}>
                <label>到期時間<input type="datetime-local" step="0.001" value={expiryEdit.value} required={requiresExpiry(assignment.roleId)} onChange={event => setExpiryEdit({id: assignment.id, value: event.target.value})} /></label>
                <button type="submit" disabled={busy}>確認並發布</button>
              </form> : <button type="button" className="button button--quiet" onClick={() => {
                const end = assignment.validTo && new Date(assignment.validTo)
                setExpiryEdit({id: assignment.id, value: end ? new Date(end.getTime() - end.getTimezoneOffset() * 60000).toISOString().slice(0, -1) : ''})
              }}>調整期限</button>)}
            {identityMutationAllowed && assignment.applicationId !== 'financial-management-system' && assignment.status === 'active' && <button type="button" className="button button--quiet" disabled={busy} onClick={() => void revokeAssignment(assignment)}>撤銷並發布</button>}
            {publishMutationAllowed && assignment.status === 'revoked' && assignmentLifecycleEditable(assignment) && <div className="governance-assignment-details__actions">
              {assignmentRemovalId === assignment.id ? <>
                <p>刪除此筆指派？發布歷史與稽核紀錄仍會保留。</p>
                <button type="button" className="button button--quiet" disabled={busy} onClick={() => setAssignmentRemovalId(null)}>取消刪除</button>
                <button type="button" className="button button--danger" disabled={busy} onClick={() => void removeAssignment(assignment)}>刪除此筆指派</button>
              </> : <>
                {!isRetiredAssignmentRole(assignment.applicationId, assignment.roleId) && <button type="button" className="button button--quiet" disabled={busy || !mutationAllowed || Boolean(assignmentRestoreBlocked(assignment))} title={assignmentRestoreBlocked(assignment)} onClick={() => void restoreAssignment(assignment)}>啟用此筆指派</button>}
                <button type="button" className="button button--quiet" disabled={busy} onClick={() => setAssignmentRemovalId(assignment.id)}>刪除</button>
              </>}
            </div>}
          </article>
        })}</div>
      </>}
      <footer className="governance-assignment-dialog__footer"><button type="button" className="button button--quiet" disabled={busy} onClick={closeAssignmentDialog}>{assignmentDialog.kind === 'add' ? '取消' : '關閉'}</button></footer>
    </div>
  </dialog>}
</section>}
{draft && section === 'delegation' && <section className="governance-section"><SectionHeading eyebrow="Role delegation" title="角色代理（開發中）" count={`${draft.roleDelegations.length} 筆`} />{mutationAllowed && <div className="governance-assignment-form"><label>來源指派<select value={delegationSourceId} onChange={(event) => { setDelegationSourceId(event.target.value); setDelegationToEmployeeId('') }} disabled={busy}><option value="">選擇外部角色指派</option>{delegationSourceAssignments.map((assignment) => <option key={assignment.id} value={assignment.id}>{employeeName(employees, assignment.employeeId)} · {roleLabel(catalogs, draft, assignment)}</option>)}</select></label><label>代理員工<select value={delegationToEmployeeId} onChange={(event) => setDelegationToEmployeeId(event.target.value)} disabled={busy || !delegationSource}><option value="">選擇員工</option>{delegationRecipients.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}</select></label><label>代理截止<input type="datetime-local" value={delegationValidTo} onChange={(event) => setDelegationValidTo(event.target.value)} disabled={busy || !delegationSource} /></label><label>原因<input value={delegationReason} onChange={(event) => setDelegationReason(event.target.value)} maxLength={240} disabled={busy || !delegationSource} /></label><button type="button" className="button button--primary" onClick={submitDelegation} disabled={busy || !delegationSource}>建立代理</button></div>}{draft.roleDelegations.length ? <div className="governance-card-grid">{draft.roleDelegations.map((delegation) => <article className="governance-card" key={delegation.id}><strong>{employeeName(employees, delegation.fromEmployeeId)} → {employeeName(employees, delegation.toEmployeeId)}</strong><small>{roleLabel(catalogs, draft, { ...delegation, roleCodeSnapshot: '', roleNameSnapshot: '', employeeId: delegation.fromEmployeeId, status: delegation.status } as GovernanceRoleAssignmentV2)} · {scopeLabel(delegation.scope)}</small><span>{delegation.validFrom.slice(0, 10)} ～ {delegation.validTo.slice(0, 10)} · 尚未同步</span></article>)}</div> : <p className="governance-empty">尚無角色代理</p>}</section>}
{draft && section === 'assignments' && assignmentTab === 'changes' && <div id="assignment-changes-panel" role="tabpanel" aria-labelledby="assignment-changes-tab"><GovernanceChanges snapshot={snapshot!} employees={employees} principalId={actorPrincipalId} /></div>}
            </main></div></section>
  return content
}

function SectionHeading({ eyebrow, title, count }: { eyebrow?: string; title: string; count?: string }) { return <div className="governance-section-heading"><div>{eyebrow && <small>{eyebrow}</small>}<h2>{title}</h2></div>{count && <span>{count}</span>}</div> }

function assignmentScopeLabel(scope: GovernanceRoleAssignmentV2['scope'], departments: Department[]) {
  if (scope.kind === 'global') return '全域'
  if (scope.kind === 'workspace') return scope.value === 'current' ? '目前工作區' : '工作區：' + scope.value
  if (scope.kind === 'department') return '部門：' + (departments.find((department) => department.id === scope.value)?.name ?? scope.value)
  return (scope.kind === 'project' ? '專案：' : '產品：') + scope.value
}
function assignmentPeriod(assignment: GovernanceRoleAssignmentV2) {
  return formatGovernanceDateTime(assignment.validFrom) + ' 起 ～ ' + (assignment.validTo ? formatGovernanceDateTime(assignment.validTo) : '無截止日')
}
function AssignmentStatusBadge({ status }: { status: AssignmentStatusColor }) { return <span className={`governance-assignment-status governance-assignment-status--${status}`}>{assignmentStatusLabel(status)}</span> }
function AssignmentStatusLegend() { const statuses: AssignmentStatusColor[] = ['effective', 'future', 'expired', 'revoked']; return <div className="governance-status-legend" role="group" aria-label="指派狀態顏色圖例">{statuses.map((status) => <span className="governance-status-legend__item" key={status}><span className={`governance-status-legend__swatch governance-status-legend__swatch--${status}`} aria-hidden="true" />{assignmentStatusLabel(status)}</span>)}</div> }
type AssignmentFormProps = { employees: Employee[]; departments: Department[]; applicationId: 'ai-pdm' | 'orgmaster' | 'erp-hcm'; onApplicationChange: (value: 'ai-pdm' | 'orgmaster' | 'erp-hcm') => void; onRoleChange: (value: string) => void; roles: Array<{ id: string; code: string; name: string; allowedScopeKinds: readonly string[] }>; roleId: string; employeeId: string; onEmployeeChange: (value: string) => void; scopeKind: 'global' | 'workspace' | 'department' | 'project' | 'product'; scopeValue: string; onScopeKindChange: (value: 'global' | 'workspace' | 'department' | 'project' | 'product') => void; onScopeValueChange: (value: string) => void; validFrom: string; validTo: string; onValidFrom: (value: string) => void; onValidTo: (value: string) => void; onSubmit: () => void; busy: boolean; contextLocked?: boolean }

function scopeKindLabel(kind: string) {
  if (kind === 'global') return '全域'
  if (kind === 'workspace') return '目前工作區'
  if (kind === 'department') return '部門'
  if (kind === 'project') return '專案'
  if (kind === 'product') return '產品'
  return kind
}

function AssignmentForm({ employees, departments, applicationId, onApplicationChange, onRoleChange, roles, roleId, employeeId, onEmployeeChange, scopeKind, scopeValue, onScopeKindChange, onScopeValueChange, validFrom, validTo, onValidFrom, onValidTo, onSubmit, busy, contextLocked = false }: AssignmentFormProps) {
  const selectedRole = roles.find((role) => role.id === roleId)
  const scopeKinds = selectedRole?.allowedScopeKinds ?? []
  const fixedScope = scopeKinds.length === 1
  const scopeValueLabel = scopeKind === 'project' ? '專案識別值' : scopeKind === 'product' ? '產品識別值' : scopeKindLabel(scopeKind) + '範圍值'

  return <form className="governance-assignment-form governance-role-assignment-form" onSubmit={(event) => { event.preventDefault(); onSubmit() }}>
    <label>員工
      <select value={employeeId} onChange={(event) => onEmployeeChange(event.target.value)} disabled={busy} required>
        <option value="">選擇員工</option>
        {employees.filter(employee => applicationId !== 'erp-hcm' || employee.status === 'active')
          .map(employee => <option key={employee.id} value={employee.id}>{employee.name}</option>)}
      </select>
    </label>
    {contextLocked ? <div className="governance-assignment-context"><span>系統</span><strong>{applicationId === 'erp-hcm' ? 'ERP / HCM' : applicationId === 'ai-pdm' ? 'AI-PDM' : 'OrgMaster'}</strong><span>角色</span><strong>{selectedRole?.name ?? roleId}</strong></div> : <>
      <label>應用
        <select value={applicationId} onChange={(event) => onApplicationChange(event.target.value as 'ai-pdm' | 'orgmaster' | 'erp-hcm')} disabled={busy}>
          <option value="ai-pdm">AI-PDM</option>
          <option value="orgmaster">OrgMaster</option>
          <option value="erp-hcm">ERP / HCM</option>
        </select>
      </label>
      <label>角色
        <select aria-label="指派角色" value={roleId} onChange={(event) => onRoleChange(event.target.value)} disabled={busy || roles.length === 0} required>
          <option value="">選擇角色</option>
          {roles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
        </select>
      </label>
    </>}
    {!selectedRole ? <label>適用範圍<span className="governance-scope-value">依角色設定</span></label> : fixedScope && scopeKinds[0] === 'department' ? <label>適用範圍
      <select aria-label="適用範圍" value={scopeValue} onChange={(event) => onScopeValueChange(event.target.value)} disabled={busy} required>
        <option value="">選擇部門</option>
        {departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
      </select>
    </label> : fixedScope ? <label>適用範圍<span className="governance-scope-value">{scopeKindLabel(scopeKinds[0])}</span></label> : <label>適用範圍
      <select aria-label="適用範圍" value={scopeKind} onChange={(event) => onScopeKindChange(event.target.value as AssignmentFormProps['scopeKind'])} disabled={busy}>
        {scopeKinds.map((kind) => <option key={kind} value={kind}>{scopeKindLabel(kind)}</option>)}
      </select>
    </label>}
    {selectedRole && !fixedScope && scopeKind === 'department' && <label>部門
      <select value={scopeValue} onChange={(event) => onScopeValueChange(event.target.value)} disabled={busy} required>
        <option value="">選擇部門</option>
        {departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
      </select>
    </label>}
    {selectedRole && !['global', 'workspace', 'department'].includes(scopeKind) && <label>{scopeValueLabel}
      <input value={scopeValue} onChange={(event) => onScopeValueChange(event.target.value)} disabled={busy} required />
    </label>}
    <label>生效時間<input type="datetime-local" value={validFrom} onChange={(event) => onValidFrom(event.target.value)} disabled={busy} required /></label>
    <label>{applicationId === 'orgmaster' && requiresExpiry(roleId) ? '截止時間（必填）' : '截止時間（可選）'}<input type="datetime-local" value={validTo} onChange={(event) => onValidTo(event.target.value)} disabled={busy} required={applicationId === 'orgmaster' && requiresExpiry(roleId)} /></label>
    <button type="submit" className="button button--primary" disabled={busy || !employeeId || !roleId}>確認並發布</button>
  </form>
}
