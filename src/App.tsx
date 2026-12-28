import { isolatePanel } from './components/workspace/isolatePanel'
import { prepareDutyAudit, rememberAudit } from './dutyPlanningPresentation'
import { ScenarioComparisonDialog } from './components/ScenarioComparisonDialog'
import { InlineSpinner } from './components/InlineSpinner'
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type DragEvent, type ReactNode } from 'react'
import {
  applyNodeChanges,
  getViewportForBounds,
  Background,
  BackgroundVariant,
  Controls,
  ReactFlow,
  ViewportPortal,
  useReactFlow,
  useStoreApi,
  type NodeChange,
  type NodeTypes,
  type OnNodeDrag,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { AlertTriangle, Check, MousePointerClick, Trash2, UserRoundPlus } from 'lucide-react'
import { AuthGate, useAuthSession } from './auth/AuthGate'
import { OrgMasterPermissionProvider, useOrgMasterPermissions } from './auth/OrgMasterPermissionProvider'
import { appEntryRoute } from './auth/appEntryRoute'
import { createUuidV7 } from './employeeIdentity'
import { screenshotOrganizationState } from './screenshotData'
import { removeEmployeeFromDirectory, updateDepartmentInDirectory, updateEmployeeInDirectory } from './directories'
import { checkManagedIdentityActivation } from './managedIdentity/apiClient'
import {
  layoutOrganization,
  ORG_NODE_HEIGHT,
  ORG_NODE_WIDTH,
  getOrgNodeHeight,
} from './layout'
import { Inspector as InspectorView, type OrganizationUiIssue } from './components/Inspector'
import { DepartmentGroupLayer } from './components/DepartmentGroupLayer'
import { OrganizationLevelGuideLayer } from './components/OrganizationLevelGuideLayer'
import { PositionYSnapGuide } from './components/PositionYSnapGuide'
import { RoleRiskRelationLayer } from './components/RoleRiskRelationLayer'
import { DirectoryDock as DirectoryDockView, type DirectoryKind, type DirectorySelection } from './components/DirectoryDock'
import { DirectoryDetailPanel as DirectoryDetailPanelView } from './components/DirectoryDetailPanel'
import {
  AddDepartmentDialog,
  AddEmployeeDialog,
  DeleteDepartmentDialog,
  DeleteEmployeeDialog,
  EditDepartmentDialog,
  EditEmployeeDialog,
} from './components/DirectoryDialogs'
import { PositionContextMenu } from './components/PositionContextMenu'
import { OrgNode, type OrgFlowNode } from './components/OrgNode'
import { OrgChartLayers } from './components/OrthogonalEdge'
import {
  findDropCandidate,
  getDropCandidateDistance,
  sameDropCandidate,
  type DropCandidate,
} from './drag'
import {
  calculateDragOffset,
  canCommitPositionDrag,
  clearPositionDragCandidate,
  createPositionDragState,
  POSITION_DRAG_THRESHOLD,
  isVerticalPositionDrag,
  resetPositionDrag,
  sameOptionalPoint,
  setPendingPositionDragCandidate,
  setPreviewedPositionDragCandidate,
  shouldRetainDropPreview,
  snapPositionY,
  startPositionDrag,
  updatePositionDragPointer,
  type PositionDragState,
} from './positionDragInteraction'
import { Toolbar } from './components/Toolbar'
import { DutyCenter } from './components/DutyCenter'
import { DutyMindMap as DutyMindMapView } from './components/DutyMindMap'
import { DutyPlanningTabs, type DutyWorkspaceView } from './components/DutyPlanningTabs'
import { DEFAULT_DUTY_MAP_VIEW, type DutyMapNodeRef, type DutyMapViewState } from './dutyMap'
import { dutyMapNavigationContext } from './workspace/dutyNavigation'
import { editDutyMap } from './dutyMapEditing'
import { initializeDutyMapDraft } from './dutyMapDraft'
import { DutyDetailDrawer } from './components/DutyDetailDrawer'
import { DutyDeleteDialog, DutyEditDialog } from './components/DutyDialogs'
import { startOpeningDirectory } from './components/GovernanceUsers'
import { VersionWorkspacePanel } from './components/VersionWorkspacePanel'
import {
  RoleCombinationRiskPanel,
  RoleRiskDetail,
  type RoleCombinationRiskDraft,
} from './components/RoleCombinationRiskPanel'
import { buildPositionViews, TODAY } from './organization'
import { getNextOrganizationLevelId } from './organizationLevels'
import { buildHierarchyNodes, buildHierarchyNodesFromParts, getHierarchyDepth } from './organizationHierarchy'
import { buildDepartmentGroups } from './departmentGroups'
import { resolveEscapeDismissAction, type WorkspacePanelId } from './panelDismissal'
import { executeOrganizationCommand, type OrganizationCommand, type OrganizationCommandResult } from './organizationCommands'
import {
  createDownloadFilename,
  createOrgDocumentFile,
  createSnapshotSigner,
  workspaceSaveDocument,
  downloadOrgDocument,
  orgStateSignature,
  type OrgDocumentKind,
} from './documentStorage'
import { initialCharts, type Opening } from './workspace/opening'
import { loadWorkspaceIndex, loadWorkspaceVersion, saveWorkspaceDocument, stopSaveTracking, checkPendingWorkspaceSave, workspaceSaveTracking, createWorkspaceDraft as createWorkspaceDraftRequest, updateWorkspaceEntryClient } from './serverWorkspaceStorage'
import { startWorkspaceSynchronization } from './workspace/serverSynchronization'
import { readDutyConfigurationLocation, type DutyConfigurationExactLane, type DutyConfigurationLocation } from './dutyConfigurationRoute'
import { canMutateDutyConfiguration } from './dutyConfigurationCapability'
import { buildProcessPlanningUrl, readProcessPlanningLocation, type ProcessPlanningLocation } from './processPlanningRoute'
import { resolvePositionRole } from './rolePositionMapping'
import {
  assignEmployeeWithResponsibilities,
  setPrimaryAssignment,
  unassignEmployeeWithResponsibilities,
} from './employeeResponsibilities'
import {
  buildPositionRiskVisualStates,
  deriveRoleCombinationRiskMatches,
  removeRoleCombinationRiskRule,
  selectVisibleRoleRiskRelations,
  setRoleCombinationRiskRuleEnabled,
  upsertRoleCombinationRiskRule,
} from './roleCombinationRisks'
import type { ChildrenAxis, Employee, HierarchyNode, OrganizationLevel, OrgDirectoryState, OrgMember, Point, PositionView, Role } from './types'
import { currentWorkspaceVersion, type OrgWorkspaceIndex, type WorkspaceDocumentResult, type OrgWorkspaceVersionSummary, type WorkspaceMode } from './versionWorkspace'
import { WorkspaceShell } from './components/workspace/WorkspaceShell'
import { WorkspaceOverlayProvider, WorkspacePortal } from './components/workspace/WorkspaceOverlayHosts'
import { WorkspaceLauncher } from './components/workspace/WorkspaceLauncher'
import { useRelationCanvasAutoPan } from './components/workspace/useRelationCanvasAutoPan'
import { createRelationDropTargetProps } from './components/workspace/relationPlacementBindings'
import { OrganizationPanel } from './components/workspace/OrganizationPanel'
import { renderWorkspacePanel, type WorkspacePanelRenderer } from './components/workspace/WorkspaceModuleSurfaces'
import { MasterDataModuleAdapter, type MasterDataModuleId } from './components/workspace/adapters/MasterDataModuleAdapter'
import { DutyModuleAdapter } from './components/workspace/adapters/DutyModuleAdapter'
import { ProcessModuleAdapter } from './components/workspace/adapters/ProcessModuleAdapter'
import { ManagementMethodModuleAdapter } from './components/workspace/adapters/ManagementMethodModuleAdapter'
import { RoleRiskModuleAdapter } from './components/workspace/adapters/RoleRiskModuleAdapter'
import { GovernanceModuleAdapter } from './components/workspace/adapters/GovernanceModuleAdapter'
import { useWorkspaceController } from './workspace/useWorkspaceController'
import { sameRelationPlacementTarget, type RelationPlacementOutcome } from './workspace/relationDragInteraction'
import { classifyIndexFailure, classifyVersionFailure } from './workspace/hydration'
import { loadWorkbenchPreferences, saveWorkbenchDetailWidth, saveWorkbenchListWidth } from './workspace/workbenchPreferenceClient'
import type { WorkbenchModuleId } from './workspace/workbenchWidthPolicy'
import { isDesktopMutationEnvironment, observeWorkspaceEnvironment, resolveModuleCapability, resolveWorkspaceCompositionCapability } from './workspace/capability'
import { describeRegisteredDropEffect, readWorkspaceEntityDrag, resolveRegisteredDrop, type DomainMutationIntent, type RegisteredDropTarget, type WorkspaceEntityDragPayloadV1 } from './workspace/entityDrag'
import {
  createRelationPlacementSession,
  reduceRelationPlacementSession,
  resolveRelationPlacementCapability,
  sameRelationPlacementPayload,
  type RelationPlacementCandidate,
  type RelationPlacementInputMode,
} from './workspace/relationPlacement'
import { getWorkspaceModule } from './workspace/moduleRegistry'
import type { WorkspaceEnvironment, WorkspaceHydrationState, WorkspaceModuleContextMap, WorkspaceModuleId } from './workspace/types'

const AdministrationPage = lazy(() => import('./components/AdministrationPage').then(m => ({ default: m.AdministrationPage })))
const FmsRoleAssignmentWorkspace = lazy(() => import('./components/FmsRoleAssignmentWorkspace').then(m => ({ default: m.FmsRoleAssignmentWorkspace })))
const FmsCatalogActivationWorkspace = lazy(() => import('./components/FmsCatalogActivationWorkspace').then(m => ({ default: m.FmsCatalogActivationWorkspace })))

const ManagementMethodListPage = lazy(() => import('./components/managementMethods/ManagementMethodListPage').then(m => ({ default: m.ManagementMethodListPage })))
const ProcessPlanningList = lazy(() => import('./components/ProcessPlanningWorkbench').then(m => ({ default: m.ProcessPlanningList })))
const ProcessPlanningWorkbench = lazy(() => import('./components/ProcessPlanningWorkbench').then(m => ({ default: m.ProcessPlanningWorkbench })))
const GovernanceCenter = lazy(() => import('./components/GovernanceCenter').then(m => ({ default: m.GovernanceCenter })))
const ManagementMethodDocumentPage = lazy(() => import('./components/managementMethods/ManagementMethodDocumentPage').then(m => ({ default: m.ManagementMethodDocumentPage })))
const ScenarioMethodsPanel = lazy(() => import('./components/ScenarioMethodsPanel').then(m => ({ default: m.ScenarioMethodsPanel })))
function indexById<T extends { id: string }>(items: T[]) {
  const index = new Map<string, T>()
  for (const item of items) index.set(item.id, item)
  return index
}

function sameNodeData(a: OrgFlowNode['data'], b: OrgFlowNode['data']) {
  for (const key in b) if (a[key] !== b[key]) return false
  return true
}

const fitOptions = { padding: 0.04, maxZoom: 1.15 }
const flowOptions = { hideAttribution: true }
const nodeTypes: NodeTypes = { org: OrgNode }
interface HistoryState<T> {
  signature?: string
  past: T[]
  present: T
  future: T[]
}

type MemberUpdater = OrgMember[] | ((members: OrgMember[]) => OrgMember[])
type OrgStateUpdater = OrgDirectoryState | ((state: OrgDirectoryState) => OrgDirectoryState)

interface DragPreview {
  movingId: string
  candidate: DropCandidate
}

interface PositionDragGeometry {
  nodes: Array<{ id: string; position: Point }>
  hierarchyNodes: HierarchyNode[]
}

interface PositionContextMenuState {
  positionId: string
  x: number
  y: number
}

type DirectoryDialogState =
  | { type: 'add-employee' }
  | { type: 'add-department' }
  | { type: 'edit-employee'; employeeId: string }
  | { type: 'edit-department'; departmentId: string }
  | { type: 'delete-employee'; employeeId: string }
  | { type: 'delete-department'; departmentId: string }

const PREVIEW_STABLE_MS = 120
const CANDIDATE_SWITCH_MARGIN = 10
const AUTO_SAVE_DELAY_MS = 500

function newPositionRoleInput(roles: Role[]) {
  return resolvePositionRole(roles, '新職位', () => crypto.randomUUID())
}

function moveCommandFromCandidate(
  movingId: string,
  candidate: DropCandidate,
  hierarchyNodes: Array<{ id: string; parentId: string | null }>,
): OrganizationCommand {
  return candidate.type === 'child'
    ? {
        type: 'MOVE_POSITION',
        positionId: movingId,
        parentPositionId: candidate.targetId,
        insertIndex: hierarchyNodes.filter((node) => node.parentId === candidate.targetId && node.id !== movingId).length,
      }
    : {
        type: 'MOVE_POSITION',
        positionId: movingId,
        parentPositionId: candidate.parentId,
        insertIndex: candidate.insertIndex,
      }
}

type RejectedOrganizationIssue = Extract<OrganizationCommandResult, { status: 'rejected' }>['issue']

function organizationIssueMessage(issue: RejectedOrganizationIssue, departments: OrgDirectoryState['departments']) {
  const departmentName = issue.departmentIds
    .map((id) => departments.find((department) => department.id === id)?.name)
    .filter(Boolean)
    .join('、')
  return issue.code === 'READ_ONLY'
    ? '目前裝置僅提供唯讀，未變更資料'
    : issue.code === 'DEPARTMENT_DISCONNECTED'
    ? `${departmentName || '此部門'} 會分裂成多個區塊`
    : issue.code === 'HIERARCHY_CYCLE'
      ? '不能將職位放到自己的下層'
      : issue.code === 'MISSING_PARENT'
        ? '指定的上級職位已不存在'
        : issue.code === 'DEPARTMENT_NOT_FOUND'
          ? '指定的部門已不存在'
          : issue.code === 'INVALID_DEPARTMENT_REPLACEMENT'
            ? '替代部門不能是目前部門的下層部門'
            : issue.code === 'INVALID_PARENT_LEVEL_ORDER'
              ? '上級職位必須位於更高的組織層級'
              : issue.code === 'INCOMPLETE_LEVEL_ASSIGNMENT'
                ? '尚有使用中職位未設定層級'
                : issue.code === 'ORGANIZATION_LEVEL_IN_USE'
                  ? `此層級仍有 ${issue.positionIds.length} 個職位使用，請先逐一改派`
                  : issue.code === 'NO_LOWER_ORGANIZATION_LEVEL'
                    ? '此職位已在最低層；請先新增較低層級或調整層級'
                    : issue.code === 'DUPLICATE_LEVEL_NAME'
                      ? '層級名稱不可空白或重複'
                      : issue.code === 'INVALID_LEVEL_SEQUENCE'
                      ? '層級排序資料不完整，未變更'
                      : issue.code === 'INVALID_POSITION_Y'
                        ? 'Y 軸位置無效，未變更'
                        : issue.code === 'DUTY_PLAN_INCOMPLETE'
                          ? '請先完成職掌修復選擇'
                          : issue.code === 'DUTY_PLAN_STALE'
                            ? '職掌資料已更新，請重試'
                            : issue.code === 'DUTY_PLAN_TARGET_INVALID'
                              ? '目標職位不存在或已失效'
                              : issue.code === 'DUTY_PLAN_PRIMARY_CONFLICT'
                                ? '此工作執掌已有其他主執行職位'
                                : issue.code === 'DUTY_PLAN_DOMAIN_INVALID'
                                  ? '職掌關係資料無效，未變更'
                                  : '無法完成這個組織調整'
}

function resolveOrganizationIssueTarget(command: OrganizationCommand, issue: RejectedOrganizationIssue): OrganizationUiIssue['target'] {
  return issue.code === 'READ_ONLY'
    ? 'document'
    : command.type === 'DELETE_POSITION' || command.type === 'DELETE_DEPARTMENT'
    ? 'delete'
    : command.type === 'ADD_ORGANIZATION_LEVEL'
      || command.type === 'RENAME_ORGANIZATION_LEVEL'
      || command.type === 'DELETE_ORGANIZATION_LEVEL'
      || command.type === 'REORDER_ORGANIZATION_LEVELS'
      || command.type === 'SET_ORGANIZATION_LAYOUT'
      || (command.type === 'PATCH_POSITION' && command.organizationLevelId !== undefined)
      || (command.type === 'ADD_POSITION' && issue.code === 'NO_LOWER_ORGANIZATION_LEVEL')
      ? 'level'
    : command.type === 'SET_POSITION_Y_OVERRIDE'
      ? 'drag'
    : command.type === 'CHANGE_POSITION_DEPARTMENT'
      || (command.type === 'PATCH_POSITION' && command.departmentId !== undefined)
      ? 'department'
      : 'parent'
}

function useOrgHistory(initial: OrgDirectoryState) {
  const [sign] = useState(createSnapshotSigner)
  const [history, setHistory] = useState<HistoryState<OrgDirectoryState>>({
    past: [],
    present: initial,
    future: [],
  })

  const commitState = useCallback((updater: OrgStateUpdater) => {
    setHistory((current) => {
      const next = typeof updater === 'function' ? updater(current.present) : updater
      if (next === current.present) return current
      const signature = sign(next)
      if (signature === (current.signature ?? sign(current.present))) return current
      return {
        past: [...current.past, current.present].slice(-80),
        present: next, signature,
        future: [],
      }
    })
  }, [sign])

  const commit = useCallback((updater: MemberUpdater) => {
    commitState((current) => {
      const members = typeof updater === 'function' ? updater(current.members) : updater
      return members === current.members ? current : { ...current, members }
    })
  }, [commitState])

  const undo = useCallback(() => {
    setHistory((current) => {
      const previous = current.past.at(-1)
      if (!previous) return current
      return {
        past: current.past.slice(0, -1),
        present: previous,
        future: [current.present, ...current.future],
      }
    })
  }, [])

  const redo = useCallback(() => {
    setHistory((current) => {
      const next = current.future[0]
      if (!next) return current
      return {
        past: [...current.past, current.present],
        present: next,
        future: current.future.slice(1),
      }
    })
  }, [])

  const replaceState = useCallback((next: OrgDirectoryState, signature: string, lengths?: number[]) => {
    if (lengths) sign(next, { signature, lengths })
    setHistory({ past: [], present: next, signature, future: [] })
  }, [sign])

  const currentSignature = useMemo(() => history.signature ?? sign(history.present), [history, sign])
  return { currentState: history.present, currentSignature, commit, commitState, undo, redo, replaceState }
}

function isTextEditor(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false
  return Boolean(target.closest('input, textarea, select, [contenteditable="true"], [data-org-editor]'))
}

function workspacePanelFromTarget(target: EventTarget | null): WorkspacePanelId | null {
  if (!(target instanceof Element)) return null
  const panel = target.closest<HTMLElement>('[data-workspace-panel]')?.dataset.workspacePanel
  return panel === 'directory' || panel === 'inspector' || panel === 'role-risk' ? panel : null
}

function findDataElement(attribute: string, value: string, scope = '') {
  if ((globalThis.CSS as Partial<typeof CSS> | undefined)?.escape) return document.querySelector<HTMLElement>(`${scope}[${attribute}="${CSS.escape(value)}"]`)
  for (const element of document.querySelectorAll<HTMLElement>(`${scope}[${attribute}]`)) {
    if (element.getAttribute(attribute) === value) return element
  }
  return null
}

const directoryEntity = { employees: 'employee', positions: 'position', departments: 'department', levels: 'level', duties: 'duty' } as const
const directoryRow = { employees: 'data-employee-id', positions: 'data-directory-position-id', departments: 'data-department-id', levels: 'data-level-id', duties: 'data-duty-id' }

function findDirectoryDataElement(attribute: string, value: string) {
  return findDataElement(attribute, value, '[data-workspace-panel="directory"] ')
}

const DirectoryDock = isolatePanel(DirectoryDockView, props => props.activeDirectory)
const DirectoryDetailPanel = isolatePanel(DirectoryDetailPanelView, props => props.selection.kind + '/' + props.selection.id)
const Inspector = isolatePanel(InspectorView, props => props.member?.id ?? null)
// The command has its own version and revocation guard. Even previously
// captured handlers must retain its explicit null refusal result.
const DutyMindMap = isolatePanel(DutyMindMapView, props => props.versionId, ['onPositionCommand'])

function ProtectedApp() {
  const { allows: permissionAllows, state: permissionState } = useOrgMasterPermissions()
  const workspaceWriteAllowed = permissionAllows('orgmaster.governance.manage')
  const managedIdentityEnabled = useAuthSession()?.managedIdentityEnabled === true
  const initialState = screenshotOrganizationState
  const [serverReady, setServerReady] = useState(false)
  const [serverRevision, setServerRevision] = useState<string | null>(null)
  const [workspaceIndex, setWorkspaceIndex] = useState<OrgWorkspaceIndex | null>(null)
  const [activeVersionId, setActiveVersionId] = useState<string | null>(null)
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>('current-view')
  const [workspaceDrawer, setWorkspaceDrawer] = useState<'versions' | 'draft' | null>(null)
  const [scenarioPanel, setScenarioPanel] = useState<{ versionId: string; methodId?: string; compare?: boolean } | null>(null)
  const [methodRefresh, setMethodRefresh] = useState(0)
  const [comparisonSelection, setComparisonSelection] = useState<{ versionId: string; row: string; target?: DutyMapNodeRef } | null>(null)
  const [workspaceBusy, setWorkspaceBusy] = useState(false)
  const workspaceBusyRef = useRef(workspaceBusy)
  workspaceBusyRef.current = workspaceBusy
  const pendingDraftDutyRef = useRef<WorkspaceModuleContextMap['duties'] | null>(null)
  const [draftDutyNavigation, setDraftDutyNavigation] = useState<{ versionId: string; context: WorkspaceModuleContextMap['duties'] } | null>(null)
  const [workspaceHydration, setWorkspaceHydration] = useState<WorkspaceHydrationState>({ kind: 'loading' })
  const projection = permissionState?.kind === 'ready' ? permissionState.projection : null
  const openingWorkspace = useRef(true)
  useEffect(() => {
    if (!openingWorkspace.current || !projection || !workspaceWriteAllowed) return
    const params = new URLSearchParams(window.location.search)
    if (!params.get('panels')?.split(',').includes('governance')
      || !['identity', 'users'].includes(params.get('governanceSection') ?? 'users')) return
    return startOpeningDirectory(projection)
  }, [projection, workspaceWriteAllowed])
  useEffect(() => { if (workspaceHydration.kind !== 'loading') openingWorkspace.current = false }, [workspaceHydration.kind])
  const [workspaceHydrationRetry, setWorkspaceHydrationRetry] = useState(0)
  const { currentState, currentSignature, commit: commitHistory, commitState: commitStateHistory, undo, redo, replaceState } = useOrgHistory(initialState)
  const {
    members, employees, departments, roles, positions, assignments, roleCombinationRiskRules, organizationLevels,
    organizationLayout, duties, dutyPositionRelations, processes, processNodes, processEdges, processNodeDutyLinks,
  } = currentState
  const [workspaceLayoutNotice, setWorkspaceLayoutNotice] = useState('')
  const reportWorkspaceLayoutPersistenceFailure = useCallback(() => {
    setWorkspaceLayoutNotice('工作台排列無法保存；本次仍可繼續使用')
  }, [])
  const workspaceController = useWorkspaceController({
    organizationState: currentState,
    enabled: workspaceHydration.kind === 'ready',
    onLayoutPersistenceFailure: reportWorkspaceLayoutPersistenceFailure,
  })
  const [workbenchListWidths, setWorkbenchListWidths] = useState<Partial<Record<'employees' | 'positions' | 'departments' | 'levels' | 'duties' | 'processes' | 'management-methods' | 'role-risks', number>>>({})
  const [dutyDetailWidth, setDutyDetailWidth] = useState(310)
  const workbenchPreferenceFailureRef = useRef(false)
  useEffect(() => {
    if (workspaceHydration.kind !== 'ready') return
    let cancelled = false
    void loadWorkbenchPreferences().then((document) => {
      if (cancelled) return
      const values: typeof workbenchListWidths = {}
      for (const [moduleId, projection] of Object.entries(document.listWidths)) {
        if (projection && Number.isInteger(projection.preferredPx)) values[moduleId as keyof typeof values] = projection.preferredPx
      }
      setWorkbenchListWidths(values)
      if (document.detailWidths?.duties?.preferredPx) setDutyDetailWidth(document.detailWidths.duties.preferredPx)
    }).catch(() => {
      if (!cancelled && !workbenchPreferenceFailureRef.current) {
        workbenchPreferenceFailureRef.current = true
        setWorkspaceLayoutNotice('清單寬度偏好暫時無法載入；本次仍可調整')
      }
    })
    return () => { cancelled = true }
  }, [workspaceHydration.kind])
  const updateWorkbenchListWidth = useCallback((moduleId: keyof typeof workbenchListWidths, width: number) => {
    setWorkbenchListWidths((current) => ({ ...current, [moduleId]: width }))
  }, [])
  const commitWorkbenchListWidth = useCallback((moduleId: keyof typeof workbenchListWidths, width: number) => {
    updateWorkbenchListWidth(moduleId, width)
    void saveWorkbenchListWidth(moduleId, width).catch(() => {
      if (!workbenchPreferenceFailureRef.current) {
        workbenchPreferenceFailureRef.current = true
        setWorkspaceLayoutNotice('清單寬度偏好尚未保存；本次寬度仍會保留')
      }
    })
  }, [updateWorkbenchListWidth])
  const commitDutyDetailWidth = useCallback((width: number) => {
    setDutyDetailWidth(width)
    void saveWorkbenchDetailWidth('duties', width).catch(() => setWorkspaceLayoutNotice('職掌明細寬度偏好尚未保存；本次寬度仍會保留'))
  }, [])
  const [workspaceModuleQueries, setWorkspaceModuleQueries] = useState({ employees: '', positions: '', duties: '', managementMethods: '' })
  const [governanceRefreshToken, setGovernanceRefreshToken] = useState(0)
  const [organizationIssue, setOrganizationIssue] = useState<string | null>(null)
  const [organizationIssueTarget, setOrganizationIssueTarget] = useState<OrganizationUiIssue['target'] | null>(null)
  const [levelOrderPreview, setLevelOrderPreview] = useState<OrganizationLevel[] | null>(null)
  const [savedSignature, setSavedSignature] = useState<string | null>(currentSignature)
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const recoveryOpen = workspaceHydration.kind !== 'ready'
  const [persistenceKind, setPersistenceKind] = useState<OrgDocumentKind | null>(null)
  const [autoSavePending, setAutoSavePending] = useState(false)
  const [autoSaveError, setAutoSaveError] = useState(false)
  const serverReadyRef = useRef(serverReady)
  const serverHydrationPendingRef = useRef(false)
  const serverHydrationSignatureRef = useRef<string | null>(null)
  const currentStateRef = useRef(currentState)
  const currentSignatureRef = useRef(currentSignature)
  const recoveryOpenRef = useRef(recoveryOpen)
  const savedSignatureRef = useRef(savedSignature)
  const serverRevisionRef = useRef(serverRevision)
  currentStateRef.current = currentState
  currentSignatureRef.current = currentSignature
  recoveryOpenRef.current = recoveryOpen
  savedSignatureRef.current = savedSignature
  serverReadyRef.current = serverReady
  serverRevisionRef.current = serverRevision
  const isDirty = savedSignature !== currentSignature
  useEffect(() => {
    if (!isDirty && !autoSavePending && !autoSaveError) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [isDirty, autoSavePending, autoSaveError])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [riskInteractionPositionId, setRiskInteractionPositionId] = useState<string | null>(null)
  const [directorySelection, setDirectorySelection] = useState<DirectorySelection | null>(null)
  const [inspectorOpen, setInspectorOpen] = useState(false)
  const [dutyConfigurationLocation, setDutyConfigurationLocation] = useState<DutyConfigurationLocation>(() => readDutyConfigurationLocation(window.location))
  const [dutyConfigurationExpandedDutyId, setDutyConfigurationExpandedDutyId] = useState<string | null>(() => readDutyConfigurationLocation(window.location).dutyId)
  const [dutyConfigurationError, setDutyConfigurationError] = useState<string | null>(null)
  const [relationPlacement, dispatchRelationPlacement] = useReducer(
    reduceRelationPlacementSession,
    undefined,
    createRelationPlacementSession,
  )
  const relationPlacementSourceFocusRef = useRef<HTMLElement | null>(null)
  const relationPlacementSourcePayloadRef = useRef<WorkspaceEntityDragPayloadV1 | null>(null)
  const relationPlacementCommitLockRef = useRef(false)
  const relationPlacementBeginTimerRef = useRef<number | null>(null)
  const [relationPlacementOutcome, setRelationPlacementOutcome] = useState<RelationPlacementOutcome | null>(null)
  const relationPlacementOutcomeTimerRef = useRef<number | null>(null)
  const clearRelationPlacementBeginTimer = useCallback(() => {
    if (relationPlacementBeginTimerRef.current === null) return
    window.clearTimeout(relationPlacementBeginTimerRef.current)
    relationPlacementBeginTimerRef.current = null
  }, [])
  const clearRelationPlacementOutcome = useCallback(() => {
    if (relationPlacementOutcomeTimerRef.current !== null) window.clearTimeout(relationPlacementOutcomeTimerRef.current)
    relationPlacementOutcomeTimerRef.current = null
    setRelationPlacementOutcome(null)
  }, [])
  const publishRelationPlacementOutcome = useCallback((outcome: RelationPlacementOutcome) => {
    if (relationPlacementOutcomeTimerRef.current !== null) window.clearTimeout(relationPlacementOutcomeTimerRef.current)
    setRelationPlacementOutcome(outcome)
    relationPlacementOutcomeTimerRef.current = window.setTimeout(() => {
      relationPlacementOutcomeTimerRef.current = null
      setRelationPlacementOutcome(null)
    }, 900)
  }, [])
  useEffect(() => () => clearRelationPlacementBeginTimer(), [clearRelationPlacementBeginTimer])
  useEffect(() => () => {
    if (relationPlacementOutcomeTimerRef.current !== null) window.clearTimeout(relationPlacementOutcomeTimerRef.current)
  }, [])
  const [dutyEditDialog, setDutyEditDialog] = useState<'create' | null>(null)
  const [dutyDeleteDialog, setDutyDeleteDialog] = useState(false)
  const [workspaceEnvironment, setWorkspaceEnvironment] = useState<WorkspaceEnvironment>(() => ({
    viewportWidth: window.innerWidth,
    hoverCapable: window.matchMedia('(hover: hover)').matches,
    finePointer: window.matchMedia('(pointer: fine)').matches,
    mobileReadOnly: window.matchMedia('(max-width: 1023px), (hover: none), (pointer: coarse)').matches,
    serverReady: false,
    recoveryState: 'blocked',
    workspaceMode: 'current-view',
  }))
  const mobileReadOnly = workspaceEnvironment.mobileReadOnly
  const lastInteractedPanelRef = useRef<WorkspacePanelId | null>(null)

  useEffect(() => observeWorkspaceEnvironment({
    serverReady,
    recoveryState: workspaceHydration.kind === 'ready' ? 'none' : 'blocked',
    workspaceMode,
  }, setWorkspaceEnvironment), [serverReady, workspaceHydration.kind, workspaceMode])

  useEffect(() => {
    if (!mobileReadOnly || workspaceMode === 'current-view') return
    setWorkspaceMode('current-view')
    setAssignmentNotice('目前裝置僅提供唯讀；已切換為唯讀模式，未儲存內容仍保留')
  }, [mobileReadOnly, workspaceMode])

  useEffect(() => {
    const focused = workspaceController.state.session.focusedPanel
    document.title = focused ? `${getWorkspaceModule(focused).label}｜OrgMaster` : 'OrgMaster 工作台'
  }, [workspaceController.state.session.focusedPanel])

  const openProcessPlanningPage = useCallback((processId?: string | null, view: 'mindmap' | 'flow' = 'mindmap') => {
    const context = { view, processId: processId ?? null, processNodeId: null, dutyId: null }
    workspaceController.openOrFocus('processes', context, 'cross-panel')
  }, [workspaceController.openOrFocus])

  const openDutyMapPage = useCallback((dutyId?: string | null, focusPositionId?: string | null) => {
    const existing = workspaceController.state.session.panels.duties?.context
    const next = dutyMapNavigationContext(currentState, {
      ...existing, dutyId: dutyId ?? null, focusPositionId: focusPositionId ?? null,
    })
    const position = !dutyId && currentState.positions.find(position => position.id === focusPositionId && position.status === 'active')
    if (position && position.departmentId) next.mapState = {
      ...next.mapState!, departmentIds: [position.departmentId],
      selectedNode: { kind: 'department', id: position.departmentId },
    }
    workspaceController.openOrFocus('duties', next, 'cross-panel')
  }, [currentState, workspaceController.openOrFocus, workspaceController.state.session.panels.duties?.context])

  const navigateProcessPlanning = useCallback((url: string) => {
    const target = new URL(url, window.location.origin)
    const next = readProcessPlanningLocation({ pathname: target.pathname, search: target.search } as Location)
    if (!next.active) return
    workspaceController.updatePanelContext('processes', { view: next.view, processId: next.processId, processNodeId: next.processNodeId, dutyId: next.dutyId })
  }, [workspaceController.updatePanelContext])

  const openDutyConfiguration = useCallback((focusPositionId?: string | null, dutyId?: string | null) => {
    const next = { active: true, attentionOnly: false, dutyId: dutyId ?? null, lane: null, focusPositionId: focusPositionId ?? null, sourceRelationId: null, legacySurface: null } satisfies DutyConfigurationLocation
    setDutyConfigurationLocation(next)
    openDutyMapPage(dutyId, focusPositionId)
    setDutyConfigurationExpandedDutyId(null)
    setDutyConfigurationError(null)
    setDirectorySelection(null)
    setInspectorOpen(false)
    clearRelationPlacementBeginTimer()
    dispatchRelationPlacement({ type: 'CANCEL' })
    relationPlacementSourceFocusRef.current = null
    relationPlacementSourcePayloadRef.current = null
    relationPlacementCommitLockRef.current = false
  }, [clearRelationPlacementBeginTimer, openDutyMapPage])

  const focusAfterClose = useCallback((resolveTarget: () => HTMLElement | null) => {
    window.requestAnimationFrame(() => {
      const target = resolveTarget()
      if (target && target.isConnected && !target.hasAttribute('disabled')) {
        target.focus()
        return
      }
      document.querySelector<HTMLElement>('[data-workspace-focus-fallback]')?.focus()
    })
  }, [])

  const requestWorkbenchDetailForWidth = useCallback((moduleId: WorkbenchModuleId, visible: boolean) => (
    workspaceController.requestWorkspaceDetailTransition(moduleId, { visible }).then((result) => result.kind === 'allow')
  ), [workspaceController.requestWorkspaceDetailTransition])

  const closeInspectorPanel = useCallback(() => {
    const selection = directorySelection
    const positionId = selectedId
    setInspectorOpen(false)
    setSelectedId(null)
    setDirectorySelection(null)
    focusAfterClose(() => {
      if (selection?.kind === 'employees') return findDataElement('data-employee-id', selection.id)
      if (selection?.kind === 'departments') return findDataElement('data-department-id', selection.id)
      if (selection?.kind === 'positions') return findDataElement('data-directory-position-id', selection.id)
      if (positionId) return findDataElement('data-id', positionId)
      return null
    })
  }, [directorySelection, focusAfterClose, selectedId])

  const selectPosition = useCallback((id: string) => {
    setSelectedId(id)
    setDirectorySelection({ kind: 'positions', id })
    setInspectorOpen(true)
    lastInteractedPanelRef.current = 'inspector'
  }, [])
  const selectEntity = useCallback((selection: DirectorySelection) => {
    setDirectorySelection(selection)
    setInspectorOpen(true)
    lastInteractedPanelRef.current = 'inspector'
  }, [])
  const selectEmployee = useCallback((employeeId: string) => {
    selectEntity({ kind: 'employees', id: employeeId })
  }, [selectEntity])
  const selectDepartment = useCallback((departmentId: string) => {
    selectEntity({ kind: 'departments', id: departmentId })
  }, [selectEntity])
  const sharedWorkspaceSelection = workspaceController.state.session.sharedSelection
  useEffect(() => {
    const ref = sharedWorkspaceSelection.ref
    if (!ref) {
      setSelectedId(null)
      setDirectorySelection(null)
      setInspectorOpen(false)
      return
    }
    if (ref.kind === 'position') {
      setSelectedId(ref.id)
      setDirectorySelection(current => current?.kind === 'positions' && current.id === ref.id ? current : { kind: 'positions', id: ref.id })
    } else if (ref.kind === 'employee') setDirectorySelection({ kind: 'employees', id: ref.id })
    else if (ref.kind === 'department') setDirectorySelection({ kind: 'departments', id: ref.id })
    else if (ref.kind === 'level') setDirectorySelection({ kind: 'levels', id: ref.id })
    else if (ref.kind === 'duty') setDirectorySelection({ kind: 'duties', id: ref.id })
    setInspectorOpen(sharedWorkspaceSelection.sourcePanelId === 'organization')
  }, [sharedWorkspaceSelection.ref, sharedWorkspaceSelection.revision, sharedWorkspaceSelection.sourcePanelId])
  const recordPanelInteraction = useCallback((event: { target: EventTarget | null }) => {
    const panel = workspacePanelFromTarget(event.target)
    if (panel) lastInteractedPanelRef.current = panel
  }, [])
  const setRiskInteraction = useCallback((positionId: string | null) => {
    setRiskInteractionPositionId(positionId)
  }, [])
  useEffect(() => {
    if (serverReady) return prepareDutyAudit(currentState.duties, currentState.dutyPositionRelations)
  }, [serverReady, currentState.duties, currentState.dutyPositionRelations])

  const [nodes, setNodes] = useState<OrgFlowNode[]>([])
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [focusTitleToken, setFocusTitleToken] = useState(0)
  const [searchFocusToken, setSearchFocusToken] = useState(0)
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [dragPreview, setDragPreview] = useState<DragPreview | null>(null)
  const [dragVisualOffset, setDragVisualOffset] = useState<Point | null>(null)
  const [dragSnapTargetId, setDragSnapTargetId] = useState<string | null>(null)
  const [assignmentNotice, setAssignmentNotice] = useState('')
  const activeVersionIdRef = useRef(activeVersionId)
  const workspaceModeRef = useRef(workspaceMode)
  const workspaceIndexRef = useRef(workspaceIndex)
  const editingEnabledRef = useRef(false)
  const workspaceMutationAllowedRef = useRef(false)
  const versionMutationAllowedRef = useRef(false)
  const mobileReadOnlyRef = useRef(mobileReadOnly)
  activeVersionIdRef.current = activeVersionId
  workspaceModeRef.current = workspaceMode
  workspaceIndexRef.current = workspaceIndex
  const versionEditingEnabled = workspaceWriteAllowed
    && (workspaceMode === 'draft-edit' || workspaceMode === 'current-maintenance')
    && serverReady
    && workspaceHydration.kind === 'ready'
  editingEnabledRef.current = versionEditingEnabled
  const editingEnabled = versionEditingEnabled && !mobileReadOnly
  const dutyPanelContext = workspaceController.state.session.panels.duties?.context
  const dutyPanelContextRef = useRef(dutyPanelContext)
  dutyPanelContextRef.current = dutyPanelContext
  const effectiveDutyConfigurationLocation = useMemo<DutyConfigurationLocation>(() => dutyPanelContext?.view === 'configuration'
    ? {
        active: true,
        attentionOnly: dutyPanelContext.attentionOnly,
        dutyId: dutyPanelContext.dutyId,
        lane: dutyPanelContext.lane,
        focusPositionId: dutyPanelContext.focusPositionId,
        sourceRelationId: dutyPanelContext.sourceRelationId,
        legacySurface: null,
      }
    : { ...dutyConfigurationLocation, active: false }, [dutyConfigurationLocation, dutyPanelContext])
  const dutyConfigurationActive = effectiveDutyConfigurationLocation.active
  const dutyEditingEnvironmentAllowed = canMutateDutyConfiguration({
    editingEnabled,
    serverReady,
    recoveryOpen,
    mobileReadOnly,
    viewportWidth: window.innerWidth,
    hoverCapable: window.matchMedia('(hover: hover)').matches,
    finePointer: window.matchMedia('(pointer: fine)').matches,
  })
  const dutyConfigurationWritable = dutyConfigurationActive && dutyEditingEnvironmentAllowed
  const dutyMapWritable = dutyPanelContext?.view === 'map' && dutyEditingEnvironmentAllowed
  const masterDataEditingEnabled = editingEnabled
  const organizationEditingEnabled = masterDataEditingEnabled && !dutyConfigurationActive
  const workspaceMutationAllowed = resolveModuleCapability('organization', workspaceEnvironment, { canRead: true, canMutate: workspaceWriteAllowed }).canMutate
  const versionMutationAllowed = workspaceWriteAllowed && isDesktopMutationEnvironment(workspaceEnvironment)
  const accountMutationEnvironmentAllowed = isDesktopMutationEnvironment(workspaceEnvironment)
  const workspaceCompositionCapability = resolveWorkspaceCompositionCapability(workspaceEnvironment)
  workspaceMutationAllowedRef.current = workspaceMutationAllowed
  versionMutationAllowedRef.current = versionMutationAllowed
  mobileReadOnlyRef.current = mobileReadOnly
  const relationPlacementCapabilities = useMemo(() => ({
    organizationAssignment: resolveModuleCapability('organization', workspaceEnvironment, {
      canRead: true,
      canMutate: organizationEditingEnabled,
    }),
    dutyConfiguration: {
      canRead: true,
      canMutate: dutyConfigurationWritable,
      reason: dutyConfigurationWritable ? undefined : '工作執掌配置目前為唯讀',
    },
    processPlanning: resolveModuleCapability('processes', workspaceEnvironment, {
      canRead: true,
      canMutate: editingEnabled,
    }),
  }), [dutyConfigurationWritable, editingEnabled, organizationEditingEnabled, workspaceEnvironment])
  const commitState = useCallback((updater: OrgStateUpdater) => {
    if (!workspaceMutationAllowedRef.current) {
      setAssignmentNotice(mobileReadOnlyRef.current
        ? '目前裝置僅提供唯讀；請使用桌面環境進行修改'
        : '目前版本為唯讀；請選擇草稿或進入現行版維護')
      return false
    }
    commitStateHistory(updater)
    return true
  }, [commitStateHistory])
  const commit = useCallback((updater: MemberUpdater) => {
    if (!workspaceMutationAllowedRef.current) {
      setAssignmentNotice(mobileReadOnlyRef.current
        ? '目前裝置僅提供唯讀；請使用桌面環境進行修改'
        : '目前版本為唯讀；請選擇草稿或進入現行版維護')
      return false
    }
    commitHistory(updater)
    return true
  }, [commitHistory])

  const finishRelationPlacement = useCallback(() => {
    clearRelationPlacementBeginTimer()
    dispatchRelationPlacement({ type: 'FINISH' })
    relationPlacementSourceFocusRef.current = null
    relationPlacementSourcePayloadRef.current = null
    relationPlacementCommitLockRef.current = false
  }, [clearRelationPlacementBeginTimer])

  const beginRelationPlacement = useCallback((payload: WorkspaceEntityDragPayloadV1, inputMode: RelationPlacementInputMode, source?: HTMLElement | null) => {
    if (!editingEnabledRef.current || mobileReadOnly) {
      setAssignmentNotice('目前版本為唯讀；請先進入草稿編輯或現行版維護')
      return false
    }
    clearRelationPlacementOutcome()
    if (inputMode === 'keyboard') {
      relationPlacementSourceFocusRef.current = source ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null)
      relationPlacementSourcePayloadRef.current = payload
    }
    clearRelationPlacementBeginTimer()
    // React state updates during native dragstart can cancel the browser drag
    // before the first dragover. Defer the single session transition to the
    // next task; the existing owner/resolver remains unchanged.
    relationPlacementBeginTimerRef.current = window.setTimeout(() => {
      relationPlacementBeginTimerRef.current = null
      dispatchRelationPlacement({ type: 'BEGIN', inputMode, payload })
      setAssignmentNotice(inputMode === 'keyboard'
        ? '已抓取關係；請移至可用落點，Enter 放置，Escape 取消'
        : '已抓取關係；請移至可用落點放置')
    }, 0)
    return true
  }, [clearRelationPlacementBeginTimer, clearRelationPlacementOutcome, mobileReadOnly])

  const cancelRelationPlacement = useCallback(() => {
    // Native dragend can arrive immediately after a successful drop. The
    // commit already returned the session to idle; keep its short-lived
    // outcome visible instead of treating that terminal dragend as a second
    // user cancellation.
    if (relationPlacement.phase === 'idle' && relationPlacementOutcome) return
    clearRelationPlacementBeginTimer()
    const source = relationPlacementSourceFocusRef.current
    const payload = relationPlacementSourcePayloadRef.current
    relationPlacementSourceFocusRef.current = null
    relationPlacementSourcePayloadRef.current = null
    relationPlacementCommitLockRef.current = false
    dispatchRelationPlacement({ type: 'CANCEL' })
    clearRelationPlacementOutcome()
    if (source || payload) window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      let fallback: HTMLElement | null = null
      if (payload?.kind === 'process-node') {
        const node = Array.from(document.querySelectorAll<HTMLElement>('.process-canvas-node[data-process-node-id]'))
          .find((element) => element.dataset.processNodeId === payload.processNodeId) ?? null
        fallback = node?.querySelector<HTMLElement>('.process-canvas-node__relation-handle') ?? node
      } else if (payload?.kind === 'duty') {
        fallback = Array.from(document.querySelectorAll<HTMLElement>('[data-relation-placement-source-kind="duty"]'))
          .find((element) => element.dataset.dutyId === payload.dutyId && element.dataset.dutyLane === payload.lane) ?? null
      } else if (payload?.kind === 'employee') {
        fallback = Array.from(document.querySelectorAll<HTMLElement>('[data-relation-placement-source-kind="employee"]'))
          .find((element) => element.dataset.employeeId === payload.employeeId && element.dataset.sourcePositionId === (payload.sourcePositionId ?? undefined)) ?? null
      }
      if (fallback?.isConnected) {
        fallback.focus()
        return
      }
      if (source?.isConnected) source.focus()
    }))
  }, [clearRelationPlacementBeginTimer, clearRelationPlacementOutcome, relationPlacement.phase, relationPlacementOutcome])

  useEffect(() => {
    if (relationPlacement.phase !== 'placing') return
    if (!editingEnabled || mobileReadOnly) {
      cancelRelationPlacement()
      return
    }
    const candidate = relationPlacement.candidate
    const target = candidate?.target
    if (candidate?.status === 'intent' && target && !resolveRelationPlacementCapability(relationPlacement.payload, target, relationPlacementCapabilities).canMutate) {
      cancelRelationPlacement()
    }
  }, [cancelRelationPlacement, editingEnabled, mobileReadOnly, relationPlacement, relationPlacementCapabilities])

  // A placement session is owned by the surfaces that rendered its source and
  // (after preview) its target. Closing either surface must tear down the
  // session so the document-level keyboard listener cannot outlive its UI.
  useEffect(() => {
    if (relationPlacement.phase !== 'placing') return
    const requiredModules = new Set<WorkspaceModuleId>([relationPlacement.payload.sourceModuleId])
    const target = relationPlacement.candidate?.target
    if (target) {
      // Position and employee-unassign targets are rendered by the
      // organization canvas. Duty and process-node targets are rendered by
      // the process planning panel (the duty bridge lives there too).
      requiredModules.add(target.kind === 'position' || target.kind === 'employee-unassign' ? 'organization' : 'processes')
    }
    const openPanels = workspaceController.state.route.openPanels
    const surfaceClosed = [...requiredModules].some((moduleId) => !openPanels.includes(moduleId))
    if (surfaceClosed) cancelRelationPlacement()
  }, [cancelRelationPlacement, relationPlacement, workspaceController.state.route.openPanels])

  const relationPlacementCandidate = useCallback((payload: WorkspaceEntityDragPayloadV1, target: RegisteredDropTarget): RelationPlacementCandidate => {
    const capability = resolveRelationPlacementCapability(payload, target, relationPlacementCapabilities)
    const resolution = resolveRegisteredDrop(currentStateRef.current, capability, payload, target)
    return {
      target,
      status: resolution.status,
      effect: describeRegisteredDropEffect(currentStateRef.current, payload, target, resolution),
      code: resolution.status === 'intent' ? null : resolution.code,
    }
  }, [relationPlacementCapabilities])

  const commitDomainMutationIntent = useCallback((intent: DomainMutationIntent) => {
    const base = currentStateRef.current
    if (!workspaceMutationAllowedRef.current) {
      setAssignmentNotice(mobileReadOnlyRef.current
        ? '目前裝置僅提供唯讀；無法建立關係'
        : '目前版本為唯讀；請先進入草稿編輯或現行版維護')
      return false
    }
    if (intent.kind === 'employee-assignment') {
      let next: OrgDirectoryState
      if (intent.targetPositionId === null) {
        if (!intent.sourcePositionId) return false
        next = unassignEmployeeWithResponsibilities(base, intent.sourcePositionId, intent.employeeId, TODAY)
      } else {
        const target = base.positions.find((position) => position.id === intent.targetPositionId && position.status === 'active')
        if (!target) return false
        next = assignEmployeeWithResponsibilities(base, intent.employeeId, intent.targetPositionId, intent.sourcePositionId, {
          asOf: TODAY,
          allowMultipleAssignees: target.allowMultipleAssignees,
        })
      }
      if (next === base) return false
      if (!commitState(next)) return false
      setAssignmentNotice(intent.targetPositionId ? '已建立員工任職關係' : '已解除員工任職關係')
      return true
    }
    const result = executeOrganizationCommand(base, intent.command)
    if (result.status === 'applied') {
      if (!commitState(result.state)) return false
      setOrganizationIssue(null)
      setOrganizationIssueTarget(null)
      setAssignmentNotice('已建立跨面板關係')
      return true
    }
    if (result.status === 'rejected') {
      setOrganizationIssue(organizationIssueMessage(result.issue, departments))
      setOrganizationIssueTarget(resolveOrganizationIssueTarget(intent.command, result.issue))
    }
    return false
  }, [commitState, departments])

  const commitRelationPlacementTarget = useCallback((target: RegisteredDropTarget, dataTransfer?: DataTransfer) => {
    if (relationPlacement.phase !== 'placing' || relationPlacementCommitLockRef.current) return false
    if (!workspaceMutationAllowedRef.current) {
      setAssignmentNotice(mobileReadOnlyRef.current
        ? '目前裝置僅提供唯讀；無法建立關係'
        : '目前版本為唯讀；請先進入草稿編輯或現行版維護')
      cancelRelationPlacement()
      return false
    }
    const activePayload = relationPlacement.phase === 'placing' ? relationPlacement.payload : null
    const nativePayload = dataTransfer ? readWorkspaceEntityDrag(dataTransfer) : null
    const payload = dataTransfer ? nativePayload : activePayload
    if (!sameRelationPlacementPayload(activePayload, payload)) {
      setAssignmentNotice('拖曳資料已失效，未建立關係')
      cancelRelationPlacement()
      return false
    }
    const capability = resolveRelationPlacementCapability(payload, target, relationPlacementCapabilities)
    const resolution = resolveRegisteredDrop(currentStateRef.current, capability, payload, target)
    const candidate: RelationPlacementCandidate = {
      target,
      status: resolution.status,
      effect: describeRegisteredDropEffect(currentStateRef.current, payload, target, resolution),
      code: resolution.status === 'intent' ? null : resolution.code,
    }
    dispatchRelationPlacement({ type: 'PREVIEW', candidate })
    if (resolution.status !== 'intent') {
      cancelRelationPlacement()
      publishRelationPlacementOutcome({
        target,
        state: resolution.status === 'noop' ? 'noop' : 'rejected',
        message: resolution.status === 'noop'
          ? '關係已存在，未重複建立'
          : resolution.code === 'READ_ONLY' ? '目前為唯讀，無法建立關係' : '此資料無法放到該落點',
        token: Date.now(),
      })
      return false
    }
    relationPlacementCommitLockRef.current = true
    dispatchRelationPlacement({ type: 'BEGIN_COMMIT', target })
    try {
      const committed = commitDomainMutationIntent(resolution.intent)
      if (committed) publishRelationPlacementOutcome({ target, state: 'valid', message: '已建立關係', token: Date.now() })
      else publishRelationPlacementOutcome({ target, state: 'rejected', message: '關係建立失敗，資料未變更', token: Date.now() })
      return committed
    } finally {
      finishRelationPlacement()
    }
  }, [cancelRelationPlacement, commitDomainMutationIntent, finishRelationPlacement, publishRelationPlacementOutcome, relationPlacement, relationPlacementCapabilities])
  const [positionContextMenu, setPositionContextMenu] = useState<PositionContextMenuState | null>(null)
  const [directoryDialog, setDirectoryDialog] = useState<DirectoryDialogState | null>(null)
  const positionDragRef = useRef<PositionDragState>(createPositionDragState())
  const positionDragGeometryRef = useRef<PositionDragGeometry | null>(null)
  const dragPreviewTimerRef = useRef<number | null>(null)
  const dragOriginRef = useRef<Point | null>(null)
  const dragGrabOffsetRef = useRef<Point | null>(null)

  const upsertRoleRiskRule = useCallback((draft: RoleCombinationRiskDraft) => {
    if (!workspaceMutationAllowedRef.current) {
      setAssignmentNotice(mobileReadOnlyRef.current ? '目前裝置僅提供唯讀；未變更風險規則' : '目前版本為唯讀；未變更風險規則')
      return upsertRoleCombinationRiskRule(roleCombinationRiskRules, roles, {
        id: draft.id ?? crypto.randomUUID(),
        roleAId: draft.roleAId,
        roleBId: draft.roleBId,
        level: draft.level,
        reason: draft.reason,
        enabled: draft.enabled,
      })
    }
    const result = upsertRoleCombinationRiskRule(roleCombinationRiskRules, roles, {
      id: draft.id ?? crypto.randomUUID(),
      roleAId: draft.roleAId,
      roleBId: draft.roleBId,
      level: draft.level,
      reason: draft.reason,
      enabled: draft.enabled,
    })
    if (result.ok) {
      commitState((state) => ({ ...state, roleCombinationRiskRules: result.rules }))
    }
    return result
  }, [commitState, roleCombinationRiskRules, roles])

  const setRoleRiskRuleEnabled = useCallback((ruleId: string, enabled: boolean) => {
    commitState((state) => ({
      ...state,
      roleCombinationRiskRules: setRoleCombinationRiskRuleEnabled(state.roleCombinationRiskRules, ruleId, enabled),
    }))
  }, [commitState])

  const deleteRoleRiskRule = useCallback((ruleId: string) => {
    commitState((state) => ({
      ...state,
      roleCombinationRiskRules: removeRoleCombinationRiskRule(state.roleCombinationRiskRules, ruleId),
    }))
  }, [commitState])
  const contextMenuTriggerRef = useRef<HTMLElement | null>(null)
  const {
    fitView,
    getZoom,
    getNode,
    getViewport,
    setViewport,
    setCenter,
    screenToFlowPosition,
  } = useReactFlow<OrgFlowNode>()

  const flowStore = useStoreApi()
  useEffect(() => flowStore.subscribe(({ width, height, transform }, prev) => {
    if (!prev.width || !prev.height || !width || !height || (width === prev.width && height === prev.height)) return
    const [x, y, zoom] = transform
    void setViewport({ x: x + (width - prev.width) / 2, y: y + (height - prev.height) / 2, zoom })
  }), [flowStore, setViewport])

  const organizationRelationAutoPan = useRelationCanvasAutoPan({
    active: relationPlacement.phase === 'placing',
    getViewport,
    setViewport,
  })

  const previewRelationPlacementTarget = useCallback((target: RegisteredDropTarget) => {
    if (relationPlacement.phase !== 'placing') return null
    const candidate = relationPlacementCandidate(relationPlacement.payload, target)
    const previous = relationPlacement.candidate
    const changed = !previous
      || !sameRelationPlacementTarget(previous.target, candidate.target)
      || previous.status !== candidate.status
      || previous.effect !== candidate.effect
      || previous.code !== candidate.code
    if (changed) {
      dispatchRelationPlacement({ type: 'PREVIEW', candidate })
    }
    return candidate
  }, [relationPlacement, relationPlacementCandidate])

  const runOrganizationCommand = useCallback((command: OrganizationCommand) => {
    const base = currentStateRef.current
    if (!workspaceMutationAllowedRef.current) {
      const result: OrganizationCommandResult = {
        status: 'rejected',
        state: base,
        issue: {
          code: 'READ_ONLY',
          positionIds: [],
          departmentIds: [],
          dutyIds: [],
          processIds: [],
          processNodeIds: [],
        },
      }
      setOrganizationIssue(organizationIssueMessage(result.issue, departments))
      setOrganizationIssueTarget('document')
      setAssignmentNotice(mobileReadOnlyRef.current
        ? '目前裝置僅提供唯讀；未變更資料'
        : '目前版本為唯讀；請先進入草稿編輯或現行版維護')
      return result
    }
    const result = executeOrganizationCommand(base, command)
    if (result.status === 'applied') {
      commitState(result.state)
      setOrganizationIssue(null)
      setOrganizationIssueTarget(null)
    } else if (result.status === 'rejected') {
      setOrganizationIssue(organizationIssueMessage(result.issue, departments))
      setOrganizationIssueTarget(resolveOrganizationIssueTarget(command, result.issue))
    }
    return result
  }, [commitState, currentState, departments])

  const selectDutyFromPicker = useCallback((dutyId: string) => {
    const nextDutyId = dutyConfigurationExpandedDutyId === dutyId ? null : dutyId
    const next = { ...effectiveDutyConfigurationLocation, active: true, dutyId: nextDutyId, lane: nextDutyId ? effectiveDutyConfigurationLocation.lane : null }
    const current = workspaceController.state.session.panels.duties?.context
    const apply = () => {
      setDutyConfigurationLocation(next)
      setDutyConfigurationExpandedDutyId(nextDutyId)
      setDutyConfigurationError(null)
    }
    if (current) {
      void workspaceController.requestWorkspaceDetailTransition('duties', { visible: Boolean(nextDutyId), context: { ...current, view: 'configuration', dutyId: nextDutyId, lane: next.lane } }).then((result) => { if (result.kind === 'allow') apply() })
    } else apply()
  }, [dutyConfigurationExpandedDutyId, effectiveDutyConfigurationLocation, workspaceController.state.session.panels.duties?.context, workspaceController.requestWorkspaceDetailTransition])

  const openDutyConfigurationDetail = useCallback((dutyId: string) => {
    openDutyMapPage(dutyId)
  }, [openDutyMapPage])

  const selectDutyLane = useCallback((lane: DutyConfigurationExactLane) => {
    if (!effectiveDutyConfigurationLocation.dutyId) return
    setDutyConfigurationLocation((current) => ({ ...current, lane }))
    const current = workspaceController.state.session.panels.duties?.context
    if (current) workspaceController.updatePanelContext('duties', { ...current, view: 'configuration', dutyId: effectiveDutyConfigurationLocation.dutyId, lane })
    setDutyConfigurationError(null)
  }, [effectiveDutyConfigurationLocation.dutyId, workspaceController.state.session.panels.duties?.context, workspaceController.updatePanelContext])

  const positionViews = useMemo(
    () => buildPositionViews(members, positions, assignments, TODAY),
    [assignments, members, positions],
  )
  const riskMatches = useMemo(() => deriveRoleCombinationRiskMatches({
    rules: roleCombinationRiskRules,
    roles,
    positions,
    assignments,
    asOf: TODAY,
  }), [assignments, positions, roleCombinationRiskRules, roles])
  const positionRiskStates = useMemo(() => buildPositionRiskVisualStates(riskMatches), [riskMatches])
  const positionRiskById = useMemo(
    () => new Map(positionRiskStates.map((state) => [state.positionId, state])),
    [positionRiskStates],
  )
  const activeRiskPositionId = riskInteractionPositionId && positionRiskById.has(riskInteractionPositionId)
    ? riskInteractionPositionId
    : selectedId && positionRiskById.has(selectedId)
      ? selectedId
      : null
  const hierarchyNodes = useMemo(() => buildHierarchyNodesFromParts(positions, members), [positions, members])
  const memberById = useMemo(() => indexById(hierarchyNodes), [hierarchyNodes])
  const positionViewById = useMemo(() => indexById(positionViews), [positionViews])
  const employeeById = useMemo(() => indexById(employees), [employees])
  const selected = selectedId ? positionViewById.get(selectedId) ?? null : null
  const selectedEmployeeId = directorySelection?.kind === 'employees' ? directorySelection.id : null
  const departmentById = useMemo(() => indexById(departments), [departments])
  const contextPosition = positionContextMenu ? positionViewById.get(positionContextMenu.positionId) ?? null : null
  const inspectorIssue: OrganizationUiIssue | null = organizationIssue && organizationIssueTarget
    ? { target: organizationIssueTarget, code: 'organization', message: organizationIssue }
    : null
  const childCount = useMemo(() => {
    const counts = new Map<string, number>()
    for (const member of hierarchyNodes) {
      if (member.parentId) counts.set(member.parentId, (counts.get(member.parentId) ?? 0) + 1)
    }
    return counts
  }, [hierarchyNodes])
  const dialogEmployee = directoryDialog?.type === 'delete-employee' || directoryDialog?.type === 'edit-employee'
    ? employeeById.get(directoryDialog.employeeId) ?? null
    : null
  const dialogDepartment = directoryDialog?.type === 'delete-department' || directoryDialog?.type === 'edit-department'
    ? departmentById.get(directoryDialog.departmentId) ?? null
    : null
  const nodeHeights = useMemo(
    () => {
      const heights: Record<string, number> = Object.create(null)
      for (const member of positionViews) heights[member.id] = getOrgNodeHeight(member.activeAssignments.length)
      return heights
    },
    [positionViews],
  )
  const mode = levelOrderPreview ? 'levels' : organizationLayout.mode
  const overrides = mode === 'levels' ? undefined : organizationLayout.positionYOverrides
  const initialChart = levelOrderPreview ? undefined : initialCharts.get(currentState)
  const layout = useMemo(() => initialChart?.layout ?? layoutOrganization(hierarchyNodes, nodeHeights, {
    mode, levels: levelOrderPreview ?? organizationLevels, positionYOverrides: overrides,
  }), [initialChart, hierarchyNodes, nodeHeights, mode, levelOrderPreview, organizationLevels, overrides])
  const previewState = useMemo(() => {
    if (!dragPreview) return currentState
    const candidate = dragPreview.candidate
    const previewCommand = moveCommandFromCandidate(dragPreview.movingId, candidate, hierarchyNodes)
    const result = executeOrganizationCommand(currentState, previewCommand)
    return result.status === 'applied' ? result.state : currentState
  }, [currentState, dragPreview, hierarchyNodes])
  const previewMembers = useMemo(() => previewState === currentState ? hierarchyNodes : buildHierarchyNodes(previewState),
    [currentState, previewState, hierarchyNodes])
  const previewPositionViews = useMemo(() => previewState === currentState ? positionViews
    : buildPositionViews(previewState.members, previewState.positions, previewState.assignments, TODAY),
    [currentState, previewState, positionViews])
  const previewPositionViewById = useMemo(() => previewPositionViews === positionViews ? positionViewById
    : indexById(previewPositionViews), [previewPositionViews, positionViews, positionViewById])
  const previewEmployeesByPositionId = useMemo(() => {
    const result = new Map<string, Employee[]>()
    for (const member of previewPositionViews) {
      const people: Employee[] = []
      for (const assignment of member.activeAssignments) {
        const person = employeeById.get(assignment.employeeId)
        if (person) people.push(person)
      }
      result.set(member.id, people)
    }
    return result
  }, [employeeById, previewPositionViews])
  const previewNodeHeights = useMemo(
    () => previewPositionViews === positionViews ? nodeHeights : Object.fromEntries(previewPositionViews.map((member) => [member.id, getOrgNodeHeight(member.activeAssignments.length)])),
    [previewPositionViews, positionViews, nodeHeights],
  )
  const previewLayout = useMemo(() => previewState === currentState ? layout : layoutOrganization(previewMembers, previewNodeHeights, {
    mode, levels: levelOrderPreview ?? previewState.organizationLevels, positionYOverrides: overrides,
  }), [currentState, previewState, layout, levelOrderPreview, mode, overrides, previewMembers, previewNodeHeights])
  const positionYSnapGuide = useMemo(() => {
    if (!draggingId || !dragSnapTargetId || levelOrderPreview || organizationLayout.mode !== 'tree') return null
    const movingPosition = previewLayout.positions[draggingId]
    const targetPosition = previewLayout.positions[dragSnapTargetId]
    if (!movingPosition || !targetPosition) return null
    return { movingPosition, targetPosition }
  }, [dragSnapTargetId, draggingId, levelOrderPreview, organizationLayout.mode, previewLayout.positions])
  const visibleRiskRelations = useMemo(
    () => selectVisibleRoleRiskRelations(riskMatches, activeRiskPositionId, previewLayout.visibleIds),
    [activeRiskPositionId, previewLayout.visibleIds, riskMatches],
  )
  const relatedRiskPositionIds = useMemo(() => {
    const ids = new Set<string>()
    for (const relation of visibleRiskRelations) {
      for (const positionId of relation.positionIds) {
        if (positionId !== activeRiskPositionId) ids.add(positionId)
      }
    }
    return ids
  }, [activeRiskPositionId, visibleRiskRelations])
  const departmentGroups = useMemo(
    () => initialChart && previewLayout === initialChart.layout ? initialChart.groups : buildDepartmentGroups({
      nodes: previewMembers,
      layout: previewLayout,
      departments,
      nodeHeights: previewNodeHeights,
      getDepartmentName: id => departmentById.get(id ?? '')?.name ?? '未設定部門',
    }),
    [initialChart, departmentById, departments, previewLayout, previewMembers, previewNodeHeights],
  )

  const activeWorkspaceVersion = useMemo(
    () => workspaceIndex?.versions.find((version) => version.id === activeVersionId) ?? null,
    [activeVersionId, workspaceIndex],
  )
  const dutyPositionCommandAllowed = dutyMapWritable && !workspaceBusy
    && ((workspaceMode === 'draft-edit' && activeWorkspaceVersion?.kind === 'draft' && activeWorkspaceVersion.status === 'active')
      || (workspaceMode === 'current-maintenance' && activeWorkspaceVersion?.kind === 'current'))
  const dutyPositionCommandAllowedRef = useRef(dutyPositionCommandAllowed)
  dutyPositionCommandAllowedRef.current = dutyPositionCommandAllowed
  const runDutyPositionCommand = useCallback((command: OrganizationCommand): OrganizationCommandResult | null => {
    if (!dutyPositionCommandAllowedRef.current || workspaceBusyRef.current || activeVersionIdRef.current !== activeVersionId) return null
    return runOrganizationCommand(command)
  }, [activeVersionId, runOrganizationCommand])
  const resumeDraftDutyNavigation = useCallback((versionId: string) => {
    const context = pendingDraftDutyRef.current
    if (!context) return
    pendingDraftDutyRef.current = null
    setDraftDutyNavigation({ versionId, context })
  }, [])
  useEffect(() => {
    if (!draftDutyNavigation || workspaceBusy || activeVersionId !== draftDutyNavigation.versionId) return
    // The controller now holds the newly loaded version. Sanitizing before
    // hydration would discard draft-only IDs against the previous document.
    workspaceController.openOrFocus('duties', dutyMapNavigationContext(currentState, draftDutyNavigation.context), 'cross-panel')
    if (draftDutyNavigation.context.dutyId && !currentState.duties.some(duty => duty.id === draftDutyNavigation.context.dutyId)) {
      setAssignmentNotice('此版本沒有該職掌，已開啟關係圖')
    }
    setDraftDutyNavigation(null)
  }, [activeVersionId, currentState, draftDutyNavigation, workspaceBusy, workspaceController.openOrFocus])
  const updateWorkspaceVersionSummary = useCallback((version: OrgWorkspaceVersionSummary) => {
    setWorkspaceIndex((current) => current ? {
      ...current,
      versions: current.versions.map((candidate) => candidate.id === version.id ? version : candidate),
    } : current)
  }, [])

  // Acknowledged, immutable server state only. Never use unsaved edits as a delta base.
  const sectionBase = useRef<WorkspaceDocumentResult | undefined>(undefined)
  const hydrateWorkspaceVersion = useCallback(async (versionId: string, opening?: Opening) => {
    const initial = opening?.version.id === versionId ? opening : undefined
    const result = initial ? { status: 'loaded' as const, value: initial } : await loadWorkspaceVersion(versionId)
    if (result.status !== 'loaded') return result
    const { version, document } = result.value
    sectionBase.current = result.value.sectionTags ? { version, document, sectionTags: result.value.sectionTags } : undefined
    setActiveVersionId(version.id)
    setServerRevision(version.revision)
    const signature = initial?.signature ?? orgStateSignature(document.state)
    if (initial?.audit) rememberAudit(document.state, initial.audit)
    if (initial?.chart) initialCharts.set(document.state, initial.chart)
    replaceState(document.state, signature, initial?.lengths)
    setSavedSignature(signature)
    setSavedAt(document.savedAt)
    setPersistenceKind(document.kind)
    updateWorkspaceVersionSummary(version)
    return { ...result, signature }
  }, [replaceState, updateWorkspaceVersionSummary])

  useEffect(() => {
    let active = true
    serverHydrationPendingRef.current = true
    setServerReady(false)
    setWorkspaceHydration({ kind: 'loading' })
    const controller = new AbortController()
    let preferredVersionId: string | null = null
    try { preferredVersionId = window.sessionStorage.getItem('orgmaster.workspace.active-version.v1') } catch { /* best effort */ }
    void loadWorkspaceIndex(controller.signal, preferredVersionId).then(async (result) => {
      if (!active) return
      const indexHydration = classifyIndexFailure(result)
      if (indexHydration.kind !== 'ready' || result.status !== 'loaded') {
        serverHydrationPendingRef.current = false
        setWorkspaceHydration(indexHydration)
        return
      }
      setWorkspaceIndex(result.value)
      const currentVersionId = result.value.versions.some((version) => version.id === preferredVersionId)
        ? preferredVersionId!
        : result.value.currentVersionId
      const loaded = await hydrateWorkspaceVersion(currentVersionId, result.opening)
      if (!active) return
      if (loaded.status !== 'loaded') {
        serverHydrationPendingRef.current = false
        setWorkspaceHydration(classifyVersionFailure(loaded, currentVersionId, currentVersionId === result.value.currentVersionId))
      } else {
        serverHydrationSignatureRef.current = loaded.signature
        // Restore edit capability for an active draft selected in this browser
        // session. Without this, a deep link can load the draft data while the
        // UI remains read-only, preventing process-planning changes from ever
        // reaching the autosave path after reload.
        setWorkspaceMode(loaded.value.version.kind === 'draft' && loaded.value.version.status === 'active' ? 'draft-edit' : 'current-view')
        serverHydrationPendingRef.current = false
        setWorkspaceHydration({ kind: 'ready' })
        setServerReady(true)
      }
    })
    return () => {
      active = false
      controller.abort()
    }
  }, [hydrateWorkspaceVersion, workspaceHydrationRetry])

  useEffect(() => {
    if (!serverReady) return
    return startWorkspaceSynchronization({
      current: () => ({
        versionId: activeVersionIdRef.current,
        actorPrincipalId: workspaceIndexRef.current?.actorPrincipalId,
        revision: serverRevisionRef.current,
        signature: currentSignatureRef.current,
        savedSignature: savedSignatureRef.current,
      }),
      base: () => sectionBase.current,
      onIndex: next => setWorkspaceIndex(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next),
      onIncoming: (incoming, signature, shouldReplace) => {
        sectionBase.current = incoming.sectionTags ? incoming : undefined
        if (shouldReplace) replaceState(incoming.document.state, signature)
        setSavedSignature(signature)
        setSavedAt(incoming.document.savedAt)
        setPersistenceKind(incoming.document.kind)
        setServerRevision(incoming.version.revision)
        if (shouldReplace) setAssignmentNotice('已同步另一個版本工作區視窗的更新')
      },
      onConflict: () => {
        setAssignmentNotice('另一個視窗已有較新版本；目前視窗有未儲存變更，未覆蓋目前編輯。')
      },
    })
  }, [replaceState, serverReady])

  const pendingWorkspaceSave = useRef<Promise<boolean> | null>(null)

  const [saveTracking, setSaveTracking] = useState('')
  const tracking = useRef('')
  const reviewedSignature = useRef<string | null>(null)
  async function stopPendingTracking() {
    const id = activeVersionIdRef.current
    const revision = serverRevisionRef.current
    const clean = () => activeVersionIdRef.current === id && serverRevisionRef.current === revision &&
      workspaceIndexRef.current?.actorPrincipalId === actorId && serverReadyRef.current &&
      workspaceMutationAllowedRef.current && !serverHydrationPendingRef.current && !recoveryOpenRef.current &&
      !pendingWorkspaceSave.current && tracking.current === saveTracking && currentSignatureRef.current === savedSignatureRef.current
    if (!id || !actorId || !revision || !clean() ||
      !window.confirm('已重新核對伺服器版本，確定停止追蹤這筆儲存？原請求仍可能完成。這不會重送或取消原請求，請勿重複操作。')) return
    if (await stopSaveTracking(id, actorId, revision, saveTracking, clean) && clean()) {
      setSaveTracking(tracking.current = '')
      setAutoSaveError(false)
      setAssignmentNotice('已停止追蹤，原儲存結果仍未知。')
    } else setAssignmentNotice('無法停止追蹤，請重新查詢儲存結果。')
  }

  const actorId = workspaceIndex?.actorPrincipalId
  useEffect(() => {
    let active = true
    reviewedSignature.current = null
    setSaveTracking(tracking.current = '')
    if (serverReady && activeVersionId && actorId) {
      void workspaceSaveTracking(activeVersionId, actorId).then(message => {
        if (active && !pendingWorkspaceSave.current) setSaveTracking(tracking.current = message)
      })
    }
    return () => { active = false }
  }, [activeVersionId, actorId, serverReady])

  const persistDraft = useCallback(async () => {
    const targetId = activeVersionIdRef.current
    while (targetId && activeVersionIdRef.current === targetId) {
      if (pendingWorkspaceSave.current) {
        if (!await pendingWorkspaceSave.current) return false
        continue
      }
      const version = workspaceIndexRef.current?.versions.find(candidate => candidate.id === targetId)
      if (!version || !serverReadyRef.current || recoveryOpenRef.current || serverHydrationPendingRef.current || !workspaceMutationAllowedRef.current) return false
      if (!tracking.current && currentSignatureRef.current === savedSignatureRef.current) return true
      const submittedSignature = currentSignatureRef.current
      const submittedRevision = serverRevisionRef.current ?? version.revision
      const document = workspaceSaveDocument(currentStateRef.current, version.kind === 'current' ? 'document' : 'draft')
      const actor = workspaceIndexRef.current?.actorPrincipalId
      const options: [WorkspaceDocumentResult?, string?] = actor
        ? [sectionBase.current, actor] : sectionBase.current ? [sectionBase.current] : []
      const operation = (tracking.current && actor ? checkPendingWorkspaceSave(targetId, actor) : saveWorkspaceDocument(
        targetId, document, submittedRevision,
        version.kind === 'current' ? 'current-maintenance' : 'draft-edit',
        ...options,
      )).then(saved => {
        if (activeVersionIdRef.current !== targetId || actor !== workspaceIndexRef.current?.actorPrincipalId) return false
        if (!saved) {
          setAssignmentNotice('待查紀錄已變更，請先保留輸入並重新載入。')
          return false
        }
        setSaveTracking(tracking.current = saved.status === 'failed' && saved.code === 'SAVE_PENDING' ? saved.message : '')
        setAutoSavePending(false)
        if (saved.status !== 'loaded') {
          setAutoSaveError(true)
          if (saved.code === 'SAVE_PENDING' || saved.code === 'WRITE_PAUSED' || saved.code === 'SAVE_BUSY' || saved.code === 'SAVE_STORAGE') {
            setAssignmentNotice(saved.message)
          } else if (saved.statusCode === 409) {
            const message = saved.code === 'SAVE_SUPERSEDED' ? saved.message : '版本已被其他視窗更新，請先保留目前輸入再重新載入'
            setWorkspaceHydration({ kind: 'conflict', message })
            setAssignmentNotice(message)
            setServerReady(false)
          } else if (String(saved.code) === 'EMPLOYEE_GOVERNANCE_REFERENCE_EXISTS') {
            setAssignmentNotice('未儲存刪除。員工仍有帳號、角色或代理關聯，請先在權限管理核對，或改為停用。')
          } else if (saved.code === 'WORKSPACE_FILE_REPLACE_BLOCKED') {
            setAssignmentNotice('無法替換本機版本檔，請確認檔案未被占用且有寫入權限，再從儲存選單重試。')
          } else setAssignmentNotice('儲存失敗，可從儲存選單重試')
          return false
        }
        const signature = orgStateSignature(saved.value.document.state)
        if ((serverRevisionRef.current && serverRevisionRef.current !== submittedRevision &&
          serverRevisionRef.current !== saved.value.version.revision) ||
          (saved.recovered && currentSignatureRef.current === savedSignatureRef.current && signature !== currentSignatureRef.current)) {
          setAssignmentNotice('已確認上一筆儲存，目前版本已有差異。請先保留輸入並重新載入。')
          return false
        }
        savedSignatureRef.current = signature
        sectionBase.current = saved.value.sectionTags ? saved.value : undefined
        serverRevisionRef.current = saved.value.version.revision
        setSavedSignature(signature)
        setServerRevision(saved.value.version.revision)
        setSavedAt(saved.value.document.savedAt)
        setPersistenceKind(saved.value.document.kind)
        updateWorkspaceVersionSummary(saved.value.version)
        setAutoSaveError(false)
        if (saved.recovered && signature !== currentSignatureRef.current) {
          reviewedSignature.current = currentSignatureRef.current
          setAssignmentNotice('已確認上一筆儲存，目前的新輸入尚未儲存，請確認後再儲存。')
          return false
        }
        return true
      })
      pendingWorkspaceSave.current = operation
      try {
        if (!await operation) return false
      } finally {
        pendingWorkspaceSave.current = null
      }
      if (currentSignatureRef.current === submittedSignature) return true
    }
    return false
  }, [updateWorkspaceVersionSummary])

  const saveDocument = useCallback(async () => {
    if (await persistDraft()) setAssignmentNotice(workspaceModeRef.current === 'current-maintenance' ? '已存至現行版' : '已存至草稿')
  }, [persistDraft])

  const switchWorkspaceVersion = useCallback(async (versionId: string) => {
    if (workspaceBusyRef.current) return
    const target = workspaceIndexRef.current?.versions.find((version) => version.id === versionId)
    if (!target) return
    setWorkspaceBusy(true)
    workspaceBusyRef.current = true
    if (isDirty && workspaceModeRef.current !== 'current-view' && !(await persistDraft())) {
      setWorkspaceBusy(false)
      workspaceBusyRef.current = false
      return
    }
    if (target.id === activeVersionIdRef.current) {
      setWorkspaceMode(target.kind === 'draft' && target.status === 'active' ? 'draft-edit' : 'current-view')
      resumeDraftDutyNavigation(target.id)
      setWorkspaceDrawer(null)
      setWorkspaceBusy(false)
      workspaceBusyRef.current = false
      return
    }
    const result = await hydrateWorkspaceVersion(versionId)
    setWorkspaceBusy(false)
    workspaceBusyRef.current = false
    if (result.status !== 'loaded') {
      setAssignmentNotice(result.message)
      return
    }
    setWorkspaceMode(result.value.version.kind === 'draft' && result.value.version.status === 'active' ? 'draft-edit' : 'current-view')
    setWorkspaceDrawer(null)
    resumeDraftDutyNavigation(result.value.version.id)
    setAssignmentNotice(`已切換至「${result.value.version.name}」`)
    try { window.sessionStorage.setItem('orgmaster.workspace.active-version.v1', versionId) } catch { /* best effort */ }
  }, [hydrateWorkspaceVersion, isDirty, persistDraft, resumeDraftDutyNavigation])

  const enterCurrentMaintenance = useCallback(() => {
    if (activeWorkspaceVersion?.kind !== 'current') return
    if (!versionMutationAllowedRef.current) {
      setAssignmentNotice(mobileReadOnlyRef.current
        ? '目前裝置僅提供唯讀；無法進入現行版維護'
        : '目前版本工作區尚未可安全編輯')
      return
    }
    setWorkspaceMode('current-maintenance')
    setAssignmentNotice('已進入現行版維護；儲存前仍會檢查其他視窗的版本修訂')
  }, [activeWorkspaceVersion])

  const toggleCurrentMaintenance = useCallback(async () => {
    if (activeWorkspaceVersion?.kind !== 'current') return
    if (workspaceModeRef.current === 'current-view') {
      if (!versionMutationAllowedRef.current) {
        setAssignmentNotice(mobileReadOnlyRef.current
          ? '目前裝置僅提供唯讀；無法進入現行版維護'
          : '目前版本工作區尚未可安全編輯')
        return
      }
      enterCurrentMaintenance()
      return
    }
    if (workspaceModeRef.current !== 'current-maintenance') return
    if (isDirty && !(await persistDraft())) return
    setWorkspaceMode('current-view')
    setAssignmentNotice('已切換為唯讀；目前版本不會寫入變更')
  }, [activeWorkspaceVersion, enterCurrentMaintenance, isDirty, persistDraft])

  const createDraft = useCallback(async (sourceVersionId: string, name: string) => {
    if (workspaceBusyRef.current) return
    const index = workspaceIndexRef.current
    if (!index) return
    if (!versionMutationAllowedRef.current) {
      setAssignmentNotice(mobileReadOnlyRef.current ? '目前裝置僅提供唯讀；無法建立草稿' : '目前版本工作區尚未可安全編輯')
      return
    }
    setWorkspaceBusy(true)
    workspaceBusyRef.current = true
    if (isDirty && workspaceModeRef.current !== 'current-view' && !(await persistDraft())) {
      setWorkspaceBusy(false)
      workspaceBusyRef.current = false
      return
    }
    const result = await createWorkspaceDraftRequest(sourceVersionId, name, index.manifestRevision)
    if (result.status !== 'loaded') {
      setWorkspaceBusy(false)
      workspaceBusyRef.current = false
      setAssignmentNotice(result.statusCode === 409 ? '版本清單已被其他視窗更新，請重新開啟工作區後再建立草稿' : result.message)
      return
    }
    setWorkspaceIndex({ ...result.value.workspace, actorPrincipalId: index.actorPrincipalId })
    const loaded = await hydrateWorkspaceVersion(result.value.createdVersionId)
    setWorkspaceBusy(false)
    workspaceBusyRef.current = false
    if (loaded.status === 'loaded') {
      setWorkspaceMode('draft-edit')
      setWorkspaceDrawer(null)
      resumeDraftDutyNavigation(loaded.value.version.id)
      try { window.sessionStorage.setItem('orgmaster.workspace.active-version.v1', loaded.value.version.id) } catch { /* best effort */ }
      setAssignmentNotice(`已建立草稿「${loaded.value.version.name}」`)
    } else {
      setAssignmentNotice(loaded.message)
    }
  }, [hydrateWorkspaceVersion, isDirty, persistDraft, resumeDraftDutyNavigation])

  const updateWorkspaceEntry = useCallback(async (versionId: string, action: 'rename' | 'archive' | 'restore', name?: string) => {
    const index = workspaceIndexRef.current
    if (!index || workspaceBusyRef.current) return
    if (!versionMutationAllowedRef.current) {
      setAssignmentNotice(mobileReadOnlyRef.current ? '目前裝置僅提供唯讀；無法變更版本工作區' : '目前版本工作區尚未可安全編輯')
      return
    }
    setWorkspaceBusy(true)
    workspaceBusyRef.current = true
    if (action === 'archive' && versionId === activeVersionIdRef.current && isDirty && !(await persistDraft())) {
      setWorkspaceBusy(false)
      workspaceBusyRef.current = false
      return
    }
    const result = await updateWorkspaceEntryClient(versionId, action, index.manifestRevision, name)
    if (result.status !== 'loaded') {
      setWorkspaceBusy(false)
      workspaceBusyRef.current = false
      setAssignmentNotice(result.statusCode === 409 ? '版本清單已被其他視窗更新，請重新開啟工作區後再操作' : result.message)
      return
    }
    setWorkspaceIndex({ ...result.value, actorPrincipalId: index.actorPrincipalId })
    if (action === 'archive' && versionId === activeVersionIdRef.current) {
      const loaded = await hydrateWorkspaceVersion(result.value.currentVersionId)
      if (loaded.status === 'loaded') setWorkspaceMode('current-view')
    }
    setWorkspaceBusy(false)
    workspaceBusyRef.current = false
  }, [hydrateWorkspaceVersion, isDirty, persistDraft])

  useEffect(() => {
    if (recoveryOpen || !serverReady || !editingEnabled || !workspaceMutationAllowed || !isDirty) {
      setAutoSavePending(false)
      return
    }
    if (serverHydrationPendingRef.current) {
      if (serverHydrationSignatureRef.current !== currentSignature) return
      serverHydrationPendingRef.current = false
      setAutoSavePending(false)
      return
    }
    setAutoSavePending(true)
    const timer = window.setTimeout(() => {
      if (reviewedSignature.current === currentSignatureRef.current) setAutoSavePending(false)
      else void persistDraft()
    }, AUTO_SAVE_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [currentSignature, editingEnabled, isDirty, persistDraft, recoveryOpen, serverReady, workspaceMutationAllowed])

  useEffect(() => {
    const flushDraft = () => {
      if (reviewedSignature.current !== currentSignatureRef.current) void persistDraft()
    }
    const flushWhenHidden = () => {
      if (document.visibilityState === 'hidden') flushDraft()
    }
    window.addEventListener('pagehide', flushDraft)
    document.addEventListener('visibilitychange', flushWhenHidden)
    return () => {
      window.removeEventListener('pagehide', flushDraft)
      document.removeEventListener('visibilitychange', flushWhenHidden)
    }
  }, [persistDraft])

  const saveDocumentCopy = useCallback(() => {
    const document = createOrgDocumentFile(currentState, 'copy')
    const downloaded = downloadOrgDocument(document, createDownloadFilename('copy'))
    setAssignmentNotice(downloaded ? '已下載可編輯副本' : '副本下載失敗，請確認瀏覽器下載權限')
  }, [currentState])

  const backupDocument = useCallback(() => {
    const document = createOrgDocumentFile(currentState, 'backup')
    const downloaded = downloadOrgDocument(document, createDownloadFilename('backup'))
    setAssignmentNotice(downloaded ? '已下載完整備份檔' : '備份下載失敗，請確認瀏覽器下載權限')
  }, [currentState])

  const collapseAnchor = useRef<{ id: string; position: Point } | null>(null)
  const toggleCollapse = useCallback((id: string) => {
    const node = getNode(id)
    if (node && workspaceMutationAllowedRef.current) collapseAnchor.current = { id, position: node.position }
    commit((current) => current.map((member) => (
      member.id === id ? { ...member, collapsed: !member.collapsed } : member
    )))
  }, [commit, getNode])

  const lastLayout = useRef({ members: currentState.members, positions: layout.positions })
  // Keep the clicked branch under the pointer even when a wide subtree
  // disappears. Otherwise the new layout can move it outside the viewport.
  useLayoutEffect(() => {
    let anchor = collapseAnchor.current
    collapseAnchor.current = null
    const previous = lastLayout.current
    const members = currentState.members
    lastLayout.current = { members, positions: layout.positions }
    // Undo/redo restores immutable member arrays without a click. Anchor only
    // a single branch change whose card is still on screen.
    if (!anchor && members !== previous.members && members.length === previous.members.length) {
      const i = members.findIndex((member, index) => member !== previous.members[index])
      const changed = members[i]
      if (changed && changed.id === previous.members[i].id && changed.collapsed !== previous.members[i].collapsed &&
          members.every((member, index) => index === i || member === previous.members[index]) &&
          previous.positions[changed.id] && findDataElement('data-position-id', changed.id)) {
        anchor = { id: changed.id, position: previous.positions[changed.id] }
      }
    }
    if (!anchor) return
    const next = layout.positions[anchor.id]
    if (!next) return
    const { x, y, zoom } = getViewport()
    void setViewport({ x: x + (anchor.position.x - next.x) * zoom, y: y + (anchor.position.y - next.y) * zoom, zoom })
  }, [currentState.members, layout.positions, getViewport, setViewport])

  const changeAssignment = useCallback((
    employeeId: string,
    targetPositionId: string,
    sourcePositionId: string | null = null,
  ) => {
    if (!workspaceMutationAllowedRef.current) {
      setAssignmentNotice(mobileReadOnlyRef.current
        ? '目前裝置僅提供唯讀；未變更員工任職'
        : '目前版本為唯讀；請先進入草稿編輯或現行版維護')
      return
    }
    const target = positionViewById.get(targetPositionId)
    const employee = employeeById.get(employeeId)
    if (!target || !employee || sourcePositionId === targetPositionId) {
      return
    }
    const replaced = !target.allowMultipleAssignees
      && target.activeAssignments.some((assignment) => assignment.employeeId !== employeeId)
    if (!commitState((current) => assignEmployeeWithResponsibilities(current, employeeId, targetPositionId, sourcePositionId, {
        asOf: TODAY,
        allowMultipleAssignees: target.allowMultipleAssignees,
      }))) return
    setAssignmentNotice(
      `${sourcePositionId ? '已移動' : '已指派'} ${employee.name} 至「${target.title}」${replaced ? '，原指派已解除' : ''}`,
    )
  }, [commitState, employeeById, positionViewById])

  const removeAssignment = useCallback((positionId: string, employeeId: string) => {
    if (!workspaceMutationAllowedRef.current) {
      setAssignmentNotice(mobileReadOnlyRef.current
        ? '目前裝置僅提供唯讀；未變更員工任職'
        : '目前版本為唯讀；請先進入草稿編輯或現行版維護')
      return
    }
    const position = positionViewById.get(positionId)
    const employee = employeeById.get(employeeId) ?? null
    if (!position || !employee) return
    if (!commitState((current) => unassignEmployeeWithResponsibilities(current, positionId, employeeId, TODAY))) return
    setAssignmentNotice(`已將 ${employee.name} 移出「${position.title}」`)
  }, [commitState, employeeById, positionViewById])

  useEffect(() => {
    if (!assignmentNotice) return
    const timer = window.setTimeout(() => setAssignmentNotice(''), 2600)
    return () => window.clearTimeout(timer)
  }, [assignmentNotice])

  useEffect(() => {
    if (!positionContextMenu) return
    const closeMenu = () => setPositionContextMenu(null)
    window.addEventListener('resize', closeMenu)
    window.addEventListener('blur', closeMenu)
    window.addEventListener('wheel', closeMenu, { capture: true, passive: true })
    return () => {
      window.removeEventListener('resize', closeMenu)
      window.removeEventListener('blur', closeMenu)
      window.removeEventListener('wheel', closeMenu, true)
    }
  }, [positionContextMenu])

  const windowedChart = previewLayout.visibleIds.size > 200 && relationPlacement.phase !== 'placing'
  // Selecting a directory row changes only selection and employee highlights.
  // All other inputs, including callbacks and drag state, invalidate this fast path.
  const nodeInputs = useMemo(() => ({}), [
    serverReady, childCount, dragPreview, dragVisualOffset, draggingId, beginRelationPlacement, cancelRelationPlacement,
    commitRelationPlacementTarget, relationPlacement, relationPlacementOutcome, previewRelationPlacementTarget,
    previewLayout, previewNodeHeights, previewMembers, previewPositionViewById,
    previewEmployeesByPositionId, positionRiskById, relatedRiskPositionIds, positionViewById,
    selectEmployee, selectPosition, setRiskInteraction, toggleCollapse, organizationEditingEnabled, workspaceMutationAllowed,
  ])
  const appliedInputs = useRef<object | null>(null)
  useLayoutEffect(() => {
    const selectionOnly = appliedInputs.current === nodeInputs
    appliedInputs.current = nodeInputs
    if (!serverReady) {
      setNodes(current => current.length ? [] : current)
      return
    }
    setNodes((current) => {
      let byId: Map<string, OrgFlowNode> | undefined
      let changed = false
      const placing = relationPlacement.phase === 'placing'
        && (relationPlacement.payload.kind === 'employee' || relationPlacement.payload.kind === 'duty')
      const candidate = placing ? relationPlacement.candidate : null
      const outcome = relationPlacementOutcome
      const next: OrgFlowNode[] = []
      for (const { id } of previewMembers) {
        if (!previewLayout.visibleIds.has(id)) continue
        const member = previewPositionViewById.get(id)
        if (!member) continue
        let previous: OrgFlowNode | undefined = current[next.length]
        if (current.length && previous?.id !== id) {
          byId ??= indexById(current)
          previous = byId.get(id)
          changed = true
        }
        const showDragPlaceholder = id === draggingId && !dragPreview
        const position = showDragPlaceholder && previous ? previous.position : previewLayout.positions[id]
        const selected = id === selectedId
        const employeeHighlighted = !!selectedEmployeeId && !!positionViewById.get(id)?.activeAssignments.some(a => a.employeeId === selectedEmployeeId)
        if (selectionOnly && previous && previous.selected === selected &&
          previous.data.employeeHighlighted === employeeHighlighted && sameOptionalPoint(previous.position, position)) {
          next.push(previous)
          continue
        }
        const data: OrgFlowNode['data'] = {
          member, employees: previewEmployeesByPositionId.get(id) ?? [], childCount: childCount.get(id) ?? 0,
          onToggle: toggleCollapse, onSelectPosition: selectPosition, onSelectEmployee: selectEmployee,
          onRelationBegin: beginRelationPlacement, onRelationCommit: commitRelationPlacementTarget,
          onRelationCancel: cancelRelationPlacement, onRelationPreview: previewRelationPlacementTarget,
          relationPlacementActive: placing,
          relationPlacementCandidate: candidate?.target.kind === 'position' && candidate.target.positionId === id ? candidate : null,
          relationPlacementOutcome: outcome?.target.kind === 'position' && outcome.target.positionId === id ? outcome : null,
          showDragPlaceholder, dragOffset: showDragPlaceholder ? dragVisualOffset ?? { x: 0, y: 0 } : undefined,
          employeeHighlighted,
          riskLevel: positionRiskById.get(id)?.level, riskRelated: relatedRiskPositionIds.has(id),
          onRiskInteraction: setRiskInteraction, editingEnabled: organizationEditingEnabled && workspaceMutationAllowed,
        }
        if (previous && previous.selected === selected && sameOptionalPoint(previous.position, position)
          && sameNodeData(previous.data, data)) {
          next.push(previous)
          continue
        }
        changed = true
        // Known sizes let React Flow skip offscreen cards without mounting connection handles.
        const measured = previous?.measured ?? { width: ORG_NODE_WIDTH, height: previewNodeHeights[id] }
        next.push({ ...previous, id, type: 'org', width: ORG_NODE_WIDTH, handles: [], measured, position, selected, data })
      }
      return changed || next.length !== current.length ? next : current
    })
  }, [nodeInputs, selectedId, selectedEmployeeId])

  useEffect(() => {
    if (selectedId && !memberById.has(selectedId)) {
      const fallbackId = hierarchyNodes.find((member) => member.parentId === null)?.id ?? hierarchyNodes[0]?.id
      if (fallbackId) selectPosition(fallbackId)
      else {
        setDirectorySelection(null)
        setInspectorOpen(false)
      }
    }
  }, [hierarchyNodes, memberById, selectPosition, selectedId])

  const onNodesChange = useCallback((changes: NodeChange<OrgFlowNode>[]) => {
    const changesToApply = changes.filter((change) => !(change.type === 'position' && change.id === positionDragRef.current.movingId))
    if (changesToApply.length) setNodes(current => applyNodeChanges(changesToApply, current))
  }, [])

  const queueTitleEdit = useCallback(() => {
    setFocusTitleToken((token) => token + 1)
  }, [])

  const centerNodeInCanvas = useCallback((id: string) => {
    window.setTimeout(() => {
      const node = getNode(id)
      if (!node) return
      void setCenter(
        node.position.x + ORG_NODE_WIDTH / 2,
        node.position.y + ORG_NODE_HEIGHT / 2,
        { zoom: getZoom(), duration: 280 },
      )
    }, 80)
  }, [getNode, getZoom, setCenter])

  const addRoot = useCallback(() => {
    const id = crypto.randomUUID()
    const departmentId = departments[0]?.id
    if (!departmentId) return
    const roleInput = newPositionRoleInput(roles)
    const result = runOrganizationCommand({
      type: 'ADD_POSITION',
      position: { id, parentPositionId: null, organizationLevelId: [...organizationLevels].sort((first, second) => first.order - second.order)[0]?.id ?? null, roleId: roleInput.roleId, departmentId, title: '新職位' },
      role: roleInput.role,
      order: hierarchyNodes.filter((node) => node.parentId === null).length,
    })
    if (result.status !== 'applied') return
    selectPosition(id)
    queueTitleEdit()
    centerNodeInCanvas(id)
  }, [centerNodeInCanvas, departments, hierarchyNodes, organizationLevels, queueTitleEdit, roles, runOrganizationCommand])

  const addChild = useCallback((sourceId = selectedId) => {
    const source = positionViews.find((member) => member.id === sourceId)
    if (!source) return
    const id = crypto.randomUUID()
    const order = hierarchyNodes.filter((member) => member.parentId === source.id).length
    const departmentId = source.departmentId ?? departments[0]?.id
    if (!departmentId) return
    const organizationLevelId = getNextOrganizationLevelId(organizationLevels, source.organizationLevelId)
    if (source.organizationLevelId && !organizationLevelId) {
      setOrganizationIssue('此職位已在最低層；請先新增較低層級或調整層級')
      setOrganizationIssueTarget('level')
      setAssignmentNotice('無法新增子職位：目前職位已在最低組織層級')
      return
    }
    const roleInput = newPositionRoleInput(roles)
    const result = runOrganizationCommand({
      type: 'ADD_POSITION',
      position: { id, parentPositionId: source.id, organizationLevelId, roleId: roleInput.roleId, departmentId, title: '新職位' },
      role: roleInput.role,
      order,
    })
    if (result.status !== 'applied') return
    selectPosition(id)
    queueTitleEdit()
    centerNodeInCanvas(id)
  }, [centerNodeInCanvas, departments, hierarchyNodes, organizationLevels, positionViews, queueTitleEdit, roles, runOrganizationCommand, selectedId])

  const addSibling = useCallback((sourceId = selectedId) => {
    const source = positionViews.find((member) => member.id === sourceId)
    if (!source) return
    const id = crypto.randomUUID()
    const roleInput = newPositionRoleInput(roles)

    // A sibling under a different-department parent would create a second
    // disconnected block if it inherited the source department. Keep V1's
    // single-continuous-department rule by leaving that new position
    // unassigned; the inspector can assign the department explicitly later.
    const parent = source.parentPositionId
      ? hierarchyNodes.find((node) => node.id === source.parentPositionId)
      : null
    const departmentId = source.departmentId && parent?.departmentId === source.departmentId
      ? source.departmentId
      : null
    const result = runOrganizationCommand({
      type: 'ADD_POSITION',
      position: { id, parentPositionId: source.parentPositionId, organizationLevelId: source.organizationLevelId, roleId: roleInput.roleId, departmentId, title: '新職位' },
      role: roleInput.role,
      order: source.order + 1,
    })
    if (result.status !== 'applied') return
    if (source.departmentId && departmentId === null) {
      setAssignmentNotice('已新增同階職位；為避免部門分裂，請在右側確認所屬部門')
    }
    selectPosition(id)
    queueTitleEdit()
    centerNodeInCanvas(id)
  }, [centerNodeInCanvas, hierarchyNodes, positionViews, queueTitleEdit, roles, runOrganizationCommand, selectedId])

  const addPositionFromDirectory = useCallback(() => {
    if (!workspaceMutationAllowedRef.current) {
      setAssignmentNotice(mobileReadOnlyRef.current
        ? '目前裝置僅提供唯讀；未新增職位'
        : '目前版本為唯讀；請先進入草稿編輯或現行版維護')
      return
    }
    if (selected) {
      addSibling(selectedId)
      return
    }

    const id = crypto.randomUUID()
    const departmentId = departments[0]?.id
    if (!departmentId) return
    const roleInput = newPositionRoleInput(roles)
    const result = runOrganizationCommand({
      type: 'ADD_POSITION',
      position: { id, parentPositionId: null, organizationLevelId: [...organizationLevels].sort((first, second) => first.order - second.order)[0]?.id ?? null, roleId: roleInput.roleId, departmentId, title: '新職位' },
      role: roleInput.role,
      order: hierarchyNodes.filter((node) => node.parentId === null).length,
    })
    if (result.status !== 'applied') return
    selectPosition(id)
    queueTitleEdit()
    centerNodeInCanvas(id)
  }, [addSibling, centerNodeInCanvas, departments, hierarchyNodes, organizationLevels, queueTitleEdit, roles, runOrganizationCommand, selected, selectedId])

  const createEmployee = useCallback((name: string, departmentIds: string[]) => {
    if (!workspaceMutationAllowedRef.current) {
      setAssignmentNotice(mobileReadOnlyRef.current ? '目前裝置僅提供唯讀；未新增員工' : '目前版本為唯讀；未新增員工')
      return
    }
    if (!departmentIds.every((id) => departments.some((item) => item.id === id))) return
    if (!commitState((current) => ({
      ...current,
      employees: [...current.employees, {
        id: createUuidV7(),
        name,
        status: 'inactive',
        departmentIds,
        primaryAssignmentId: null,
        administrativeApproverOverrideEmployeeId: null,
      }],
    }))) return
    setDirectoryDialog(null)
    setAssignmentNotice(`已新增員工 ${name}`)
  }, [commitState, departments])

  const createDepartment = useCallback((name: string, parentId: string | null) => {
    if (!workspaceMutationAllowedRef.current) {
      setAssignmentNotice(mobileReadOnlyRef.current ? '目前裝置僅提供唯讀；未新增部門' : '目前版本為唯讀；未新增部門')
      return
    }
    if (!commitState((current) => ({
      ...current,
      departments: [...current.departments, { id: crypto.randomUUID(), name, parentId }],
    }))) return
    setDirectoryDialog(null)
    setAssignmentNotice(`已新增部門 ${name}`)
  }, [commitState])

  const updateEmployee = useCallback(async (employeeId: string, name: string, departmentIds: string[], status: Employee['status']) => {
    if (!workspaceMutationAllowedRef.current) {
      setAssignmentNotice(mobileReadOnlyRef.current ? '目前裝置僅提供唯讀；未更新員工' : '目前版本為唯讀；未更新員工')
      return
    }
    const employee = employees.find((item) => item.id === employeeId)
    if (!employee) return
    if (managedIdentityEnabled && status === 'active' && employee.status !== 'active') {
      try {
        const check = await checkManagedIdentityActivation(employeeId, serverRevision ?? activeWorkspaceVersion?.revision ?? '')
        if (!check.allowed) { setAssignmentNotice(check.correctionRequired ? '員工身分尚未完成補正，無法轉為在職。' : '目前無法啟用此員工。'); return }
      } catch { setAssignmentNotice('目前無法確認員工身分狀態，未儲存變更。'); return }
    }
    if (!commitState((current) => updateEmployeeInDirectory(current, employeeId, name, departmentIds, status))) return
    setDirectoryDialog(null)
    setAssignmentNotice(`已更新員工 ${name}`)
  }, [activeWorkspaceVersion?.revision, commitState, employees, managedIdentityEnabled, serverRevision])

  const updateDepartment = useCallback((departmentId: string, name: string, parentId: string | null) => {
    if (!workspaceMutationAllowedRef.current) {
      setAssignmentNotice(mobileReadOnlyRef.current ? '目前裝置僅提供唯讀；未更新部門' : '目前版本為唯讀；未更新部門')
      return
    }
    const department = departments.find((item) => item.id === departmentId)
    if (!department) return
    if (!commitState((current) => updateDepartmentInDirectory(current, departmentId, name, parentId))) return
    setDirectoryDialog(null)
    setAssignmentNotice(`已更新部門 ${name}`)
  }, [commitState, departments])

  const changePrimaryAssignment = useCallback((employeeId: string, assignmentId: string) => {
    if (!workspaceMutationAllowedRef.current) {
      setAssignmentNotice(mobileReadOnlyRef.current ? '目前裝置僅提供唯讀；未變更主職' : '目前版本為唯讀；未變更主職')
      return
    }
    const result = setPrimaryAssignment(currentState, employeeId, assignmentId, TODAY)
    if (result.status === 'rejected') {
      setAssignmentNotice('主職只能選擇本人目前有效的一般任職')
      return
    }
    if (!commitState(result.state)) return
    setAssignmentNotice('已更新主職；直屬主管路徑會依新的主職重新判定')
  }, [commitState, currentState])

  const deleteEmployee = useCallback((employeeId: string) => {
    if (!workspaceMutationAllowedRef.current) {
      setAssignmentNotice(mobileReadOnlyRef.current ? '目前裝置僅提供唯讀；未刪除員工' : '目前版本為唯讀；未刪除員工')
      return
    }
    const employee = employees.find((item) => item.id === employeeId)
    if (!employee) return
    if (!commitState((current) => removeEmployeeFromDirectory(current, employeeId))) return
    setDirectoryDialog(null)
    setAssignmentNotice(`已刪除員工 ${employee.name}，並解除其職位指派`)
  }, [commitState, employees])

  const deleteDepartment = useCallback((departmentId: string, replacementDepartmentId?: string) => {
    const department = departments.find((item) => item.id === departmentId)
    if (!department) return
    const affectedEmployeeCount = employees.filter((employee) => employee.departmentIds.includes(departmentId)).length
    const affectedPositionCount = positions.filter((position) => position.status === 'active' && position.departmentId === departmentId).length
    const result = runOrganizationCommand({ type: 'DELETE_DEPARTMENT', departmentId, replacementDepartmentId })
    if (result.status === 'rejected') return
    setDirectoryDialog(null)
    setAssignmentNotice(
      replacementDepartmentId
        ? `已刪除部門 ${department.name}，${affectedEmployeeCount} 位員工與 ${affectedPositionCount} 個職位已轉移`
        : affectedEmployeeCount > 0 || affectedPositionCount > 0
          ? `已刪除部門 ${department.name}；相關員工與職位暫列為未設定部門`
          : `已刪除部門 ${department.name}`,
    )
  }, [departments, employees, positions, runOrganizationCommand])

  const requestDeletePosition = useCallback((positionId: string) => {
    if (!workspaceMutationAllowedRef.current) {
      setAssignmentNotice(mobileReadOnlyRef.current
        ? '目前裝置僅提供唯讀；未開啟刪除操作'
        : '目前版本為唯讀；請先進入草稿編輯或現行版維護')
      return
    }
    setPositionContextMenu(null)
    selectPosition(positionId)
    setDeleteOpen(true)
  }, [])

  const duplicateSelected = useCallback(() => {
    if (!selected) return
    const id = crypto.randomUUID()
    const result = runOrganizationCommand({ type: 'DUPLICATE_POSITION', sourcePositionId: selected.id, newPositionId: id })
    if (result.status !== 'applied') return
    setPositionContextMenu(null)
    selectPosition(id)
    setAssignmentNotice(`已複製「${selected.title}」；員工與下屬未複製`)
    queueTitleEdit()
    centerNodeInCanvas(id)
  }, [centerNodeInCanvas, queueTitleEdit, runOrganizationCommand, selected])

  const patchPosition = useCallback((positionId: string, patch: Partial<Pick<PositionView, 'title' | 'departmentId' | 'organizationLevelId' | 'childrenAxis' | 'allowMultipleAssignees'>>) => {
    const roleInput = patch.title !== undefined
      ? resolvePositionRole(roles, patch.title, () => crypto.randomUUID())
      : null
    runOrganizationCommand({
      type: 'PATCH_POSITION',
      positionId,
      title: patch.title,
      roleId: roleInput?.roleId,
      role: roleInput?.role,
      departmentId: patch.departmentId,
      organizationLevelId: patch.organizationLevelId,
      allowMultipleAssignees: patch.allowMultipleAssignees,
      childrenAxis: patch.childrenAxis,
    })
  }, [roles, runOrganizationCommand])
  const patchSelected = useCallback((patch: Partial<Pick<PositionView, 'title' | 'departmentId' | 'organizationLevelId' | 'childrenAxis' | 'allowMultipleAssignees'>>) => {
    if (selectedId) patchPosition(selectedId, patch)
  }, [patchPosition, selectedId])

  const addOrganizationLevel = useCallback((name: string) => {
    const result = runOrganizationCommand({
      type: 'ADD_ORGANIZATION_LEVEL',
      level: { id: crypto.randomUUID(), name },
    })
    if (result.status === 'applied') setAssignmentNotice(`已新增組織層級「${name.trim()}」`)
    return result.status === 'applied' || result.status === 'noop'
  }, [runOrganizationCommand])

  const renameOrganizationLevel = useCallback((levelId: string, name: string) => {
    const result = runOrganizationCommand({ type: 'RENAME_ORGANIZATION_LEVEL', levelId, name })
    if (result.status === 'applied') setAssignmentNotice(`已更新組織層級為「${name.trim()}」`)
    return result.status === 'applied' || result.status === 'noop'
  }, [runOrganizationCommand])

  const deleteOrganizationLevel = useCallback((levelId: string) => {
    const level = organizationLevels.find((candidate) => candidate.id === levelId)
    const result = runOrganizationCommand({ type: 'DELETE_ORGANIZATION_LEVEL', levelId })
    if (result.status === 'applied') setAssignmentNotice(`已刪除組織層級「${level?.name ?? ''}」`)
    return result.status === 'applied' || result.status === 'noop'
  }, [organizationLevels, runOrganizationCommand])

  const reorderOrganizationLevels = useCallback((levelIds: string[]) => {
    const result = runOrganizationCommand({ type: 'REORDER_ORGANIZATION_LEVELS', levelIds })
    if (result.status === 'applied') setAssignmentNotice('已套用新的組織層級順序')
    return result.status === 'applied' || result.status === 'noop'
  }, [runOrganizationCommand])

  const setChildrenAxis = useCallback((childrenAxis: ChildrenAxis) => {
    patchSelected({ childrenAxis })
  }, [patchSelected])

  const reorderSelected = useCallback((delta: -1 | 1) => {
    if (!selected) return
    runOrganizationCommand({ type: 'REORDER_POSITION', positionId: selected.id, delta })
  }, [runOrganizationCommand, selected])

  const clearDragPreviewTimer = useCallback(() => {
    if (dragPreviewTimerRef.current === null) return
    window.clearTimeout(dragPreviewTimerRef.current)
    dragPreviewTimerRef.current = null
  }, [])

  const previewPositionCandidate = useCallback((movingId: string, candidate: DropCandidate) => {
    if (!workspaceMutationAllowedRef.current) return
    const interaction = positionDragRef.current
    if (interaction.movingId !== movingId
      || interaction.phase !== 'candidate-pending'
      || !sameDropCandidate(interaction.candidate, candidate)) return

    const currentHierarchyNodes = buildHierarchyNodes(currentStateRef.current)
    const previewCommand = moveCommandFromCandidate(movingId, candidate, currentHierarchyNodes)
    const previewResult = executeOrganizationCommand(currentStateRef.current, previewCommand)
    if (previewResult.status !== 'applied') {
      positionDragRef.current = clearPositionDragCandidate(interaction)
      setDragPreview(null)
      if (previewResult.status === 'rejected') {
        setAssignmentNotice(organizationIssueMessage(previewResult.issue, departments))
      }
      return
    }

    positionDragRef.current = setPreviewedPositionDragCandidate(interaction, candidate)
    setDragPreview({ movingId, candidate })
    setAssignmentNotice('')
    setDragVisualOffset({ x: 0, y: 0 })
  }, [departments])

  const onNodeDragStart: OnNodeDrag<OrgFlowNode> = useCallback((event, draggedNode) => {
    if (!workspaceMutationAllowedRef.current) return
    clearDragPreviewTimer()
    positionDragGeometryRef.current = {
      nodes: nodes.map((node) => ({ id: node.id, position: { ...node.position } })),
      hierarchyNodes: hierarchyNodes.map((node) => ({ ...node })),
    }
    setPositionContextMenu(null)
    const origin = layout.positions[draggedNode.id] ?? draggedNode.position
    const point = 'clientX' in event
      ? screenToFlowPosition({ x: event.clientX, y: event.clientY })
      : { x: origin.x + ORG_NODE_WIDTH / 2, y: origin.y + ORG_NODE_HEIGHT / 2 }
    positionDragRef.current = startPositionDrag(draggedNode.id, point)
    dragOriginRef.current = origin
    dragGrabOffsetRef.current = { x: point.x - origin.x, y: point.y - origin.y }
    setOrganizationIssue(null)
    setOrganizationIssueTarget(null)
    setAssignmentNotice('')
    setDraggingId(draggedNode.id)
    setDragPreview(null)
    setDragVisualOffset({ x: 0, y: 0 })
    setDragSnapTargetId(null)
  }, [clearDragPreviewTimer, hierarchyNodes, layout.positions, nodes, screenToFlowPosition])

  const openPositionContextMenu = useCallback((event: React.MouseEvent, node: OrgFlowNode) => {
    event.preventDefault()
    if (!workspaceMutationAllowedRef.current) return
    const menuWidth = 216
    const menuHeight = 238
    const viewportMargin = 8
    const x = Math.max(viewportMargin, Math.min(event.clientX, window.innerWidth - menuWidth - viewportMargin))
    const y = Math.max(viewportMargin, Math.min(event.clientY, window.innerHeight - menuHeight - viewportMargin))
    contextMenuTriggerRef.current = (event.target as HTMLElement).closest<HTMLElement>('.react-flow__node')
    selectPosition(node.id)
    setPositionContextMenu({ positionId: node.id, x, y })
  }, [])

  const closePositionContextMenu = useCallback(() => {
    setPositionContextMenu(null)
    window.requestAnimationFrame(() => contextMenuTriggerRef.current?.focus())
  }, [])

  const onNodeDrag: OnNodeDrag<OrgFlowNode> = useCallback((event, draggedNode) => {
    if (!workspaceMutationAllowedRef.current) return
    const interaction = positionDragRef.current
    if (interaction.movingId !== draggedNode.id) return
    const geometry = positionDragGeometryRef.current ?? { nodes, hierarchyNodes }
    const origin = dragOriginRef.current ?? draggedNode.position
    const grabOffset = dragGrabOffsetRef.current ?? { x: ORG_NODE_WIDTH / 2, y: ORG_NODE_HEIGHT / 2 }
    const point = 'clientX' in event
      ? screenToFlowPosition({ x: event.clientX, y: event.clientY })
      : {
        x: draggedNode.position.x + grabOffset.x,
          y: draggedNode.position.y + grabOffset.y,
        }
    const nextOffset = calculateDragOffset(point, origin, grabOffset)
    positionDragRef.current = updatePositionDragPointer(interaction, point)
    const isTreeYDrag = !levelOrderPreview
      && organizationLayout.mode === 'tree'
      && isVerticalPositionDrag(nextOffset)
    const match = isTreeYDrag
      ? null
      : findDropCandidate(point, draggedNode.id, geometry.nodes, geometry.hierarchyNodes)
    if (!match) {
      clearDragPreviewTimer()
      const activeCandidate = positionDragRef.current.candidate
      const activeDistance = activeCandidate
        ? getDropCandidateDistance(point, activeCandidate, draggedNode.id, geometry.nodes, geometry.hierarchyNodes)
        : null
      if (!isTreeYDrag
        && positionDragRef.current.phase === 'previewed'
        && activeCandidate
        && shouldRetainDropPreview(activeDistance)) return
      positionDragRef.current = clearPositionDragCandidate(positionDragRef.current)
      setDragPreview(null)
      setAssignmentNotice('')
      if (!levelOrderPreview && organizationLayout.mode === 'tree') {
        const snapped = snapPositionY(origin.y + nextOffset.y, geometry.nodes, draggedNode.id)
        setDragVisualOffset((current) => {
          const adjusted = { x: 0, y: snapped.y - origin.y }
          return sameOptionalPoint(current ?? undefined, adjusted) ? current : adjusted
        })
        setDragSnapTargetId(snapped.targetId)
      } else {
        setDragVisualOffset((current) => sameOptionalPoint(current ?? undefined, nextOffset) ? current : nextOffset)
        setDragSnapTargetId(null)
      }
      return
    }

    setDragVisualOffset((current) => sameOptionalPoint(current ?? undefined, nextOffset) ? current : nextOffset)
    setDragSnapTargetId(null)

    const activeCandidate = positionDragRef.current.candidate
    if (activeCandidate && !sameDropCandidate(activeCandidate, match.candidate)) {
      const activeDistance = getDropCandidateDistance(
        point,
        activeCandidate,
        draggedNode.id,
        geometry.nodes,
        geometry.hierarchyNodes,
      )
      if (activeDistance !== null && match.distance + CANDIDATE_SWITCH_MARGIN >= activeDistance) return
    }

    if (positionDragRef.current.phase === 'previewed'
      && sameDropCandidate(positionDragRef.current.candidate, match.candidate)) return

    const now = performance.now()
    if (positionDragRef.current.phase === 'candidate-pending'
      && sameDropCandidate(positionDragRef.current.candidate, match.candidate)) {
      if (now - (positionDragRef.current.stableSince ?? now) < PREVIEW_STABLE_MS) return
      clearDragPreviewTimer()
      previewPositionCandidate(draggedNode.id, match.candidate)
      return
    } else {
      clearDragPreviewTimer()
      positionDragRef.current = setPendingPositionDragCandidate(positionDragRef.current, match.candidate, now)
      setDragPreview(null)
      setAssignmentNotice('')
      dragPreviewTimerRef.current = window.setTimeout(() => {
        dragPreviewTimerRef.current = null
        previewPositionCandidate(draggedNode.id, match.candidate)
      }, PREVIEW_STABLE_MS)
      return
    }
  }, [clearDragPreviewTimer, hierarchyNodes, levelOrderPreview, nodes, organizationLayout.mode, previewPositionCandidate, screenToFlowPosition])

  const onNodeDragStop: OnNodeDrag<OrgFlowNode> = useCallback((event, draggedNode) => {
    clearDragPreviewTimer()
    if (!workspaceMutationAllowedRef.current) {
      positionDragRef.current = resetPositionDrag()
      positionDragGeometryRef.current = null
      dragOriginRef.current = null
      dragGrabOffsetRef.current = null
      setDraggingId(null)
      setDragVisualOffset(null)
      setDragSnapTargetId(null)
      setDragPreview(null)
      return
    }
    const interaction = positionDragRef.current
    const origin = dragOriginRef.current ?? draggedNode.position
    const grabOffset = dragGrabOffsetRef.current ?? { x: ORG_NODE_WIDTH / 2, y: ORG_NODE_HEIGHT / 2 }
    const releasePoint = 'clientX' in event
      ? screenToFlowPosition({ x: event.clientX, y: event.clientY })
      : {
          x: draggedNode.position.x + grabOffset.x,
          y: draggedNode.position.y + grabOffset.y,
        }
    const geometry = positionDragGeometryRef.current ?? { nodes, hierarchyNodes }
    const releaseOffset = calculateDragOffset(releasePoint, origin, grabOffset)
    const isTreeYDrag = !levelOrderPreview
      && organizationLayout.mode === 'tree'
      && isVerticalPositionDrag(releaseOffset)
    const currentHierarchyNodes = buildHierarchyNodes(currentStateRef.current)
    const releaseMatch = isTreeYDrag
      ? null
      : findDropCandidate(releasePoint, draggedNode.id, geometry.nodes, currentHierarchyNodes)
    const releaseDistance = interaction.candidate
      ? getDropCandidateDistance(releasePoint, interaction.candidate, draggedNode.id, geometry.nodes, currentHierarchyNodes)
      : null
    const canCommit = canCommitPositionDrag(interaction, releaseMatch?.candidate ?? null)
    const candidate = canCommit ? releaseMatch?.candidate ?? null : null
    const moveCommand = candidate ? moveCommandFromCandidate(draggedNode.id, candidate, currentHierarchyNodes) : null
    const result = moveCommand ? executeOrganizationCommand(currentStateRef.current, moveCommand) : null
    const yOverride = isTreeYDrag && !result
      ? snapPositionY(releasePoint.y - grabOffset.y, geometry.nodes, draggedNode.id)
      : null
    positionDragRef.current = resetPositionDrag()
    positionDragGeometryRef.current = null
    dragOriginRef.current = null
    dragGrabOffsetRef.current = null
    setDraggingId(null)
    setDragVisualOffset(null)
    setDragSnapTargetId(null)
    setDragPreview(null)
    setAssignmentNotice('')
    if (result?.status === 'applied') {
      setOrganizationIssue(null)
      setOrganizationIssueTarget(null)
      commitState(result.state)
      selectPosition(draggedNode.id)
      return
    }

    if (result?.status === 'rejected') {
      setOrganizationIssue(organizationIssueMessage(result.issue, departments))
      setOrganizationIssueTarget(resolveOrganizationIssueTarget(moveCommand!, result.issue))
    }

    if (yOverride && Math.abs(yOverride.y - origin.y) >= POSITION_DRAG_THRESHOLD) {
      const yResult = executeOrganizationCommand(currentStateRef.current, {
        type: 'SET_POSITION_Y_OVERRIDE',
        positionId: draggedNode.id,
        y: yOverride.y,
      })
      if (yResult.status === 'applied') {
        commitState(yResult.state)
        setAssignmentNotice(yOverride.targetId
          ? `已磁吸對齊「${memberById.get(yOverride.targetId)?.title ?? '鄰近職位'}」，並固定 Y 軸位置`
          : `已固定「${memberById.get(draggedNode.id)?.title ?? '此職位'}」的 Y 軸位置`)
      } else if (yResult.status === 'rejected') {
        setOrganizationIssue(organizationIssueMessage(yResult.issue, departments))
        setOrganizationIssueTarget('drag')
      }
    }

    setNodes((current) => current.map((node) => ({
      ...node,
      position: layout.positions[node.id] ?? node.position,
    })))
  }, [clearDragPreviewTimer, commitState, departments, hierarchyNodes, layout.positions, levelOrderPreview, memberById, nodes, organizationLayout.mode, screenToFlowPosition, selectPosition])

  const showSelected = useCallback((id: string, openInspector = true) => {
    const ancestors = new Set<string>()
    let cursor = memberById.get(id)
    while (cursor?.parentId) {
      cursor = memberById.get(cursor.parentId)
      if (cursor?.collapsed) ancestors.add(cursor.id)
    }
    const needsReveal = ancestors.size > 0
    if (needsReveal) {
      commit((current) => current.map((member) => ancestors.has(member.id) ? { ...member, collapsed: false } : member))
    }
    // The global search publishes its own shared selection without a detail
    // panel. Mounting and immediately closing the inspector would resize twice.
    if (openInspector) selectPosition(id)
    const focus = () => {
      const node = getNode(id)
      if (!node) return
      if (!windowedChart) {
        void fitView({ nodes: [node], duration: 320, padding: 1.2, maxZoom: 1.15 })
        return
      }
      // The layout already knows this rectangle, including offscreen cards.
      const { width, height, minZoom, maxZoom } = flowStore.getState()
      const bounds = { ...node.position, width: ORG_NODE_WIDTH, height: node.measured?.height ?? ORG_NODE_HEIGHT }
      void setViewport(getViewportForBounds(bounds, width, height, minZoom, Math.min(1.15, maxZoom), 1.2))
    }
    if (needsReveal) window.setTimeout(focus, 80)
    else focus()
  }, [commit, fitView, flowStore, getNode, memberById, setViewport, windowedChart, selectPosition])

  const confirmDelete = useCallback((mode: 'branch' | 'promote') => {
    if (!selected) return
    const result = runOrganizationCommand({ type: 'DELETE_POSITION', positionId: selected.id, mode, asOf: TODAY })
    if (result.status === 'rejected') return

    setDeleteOpen(false)
    const nextId = selected.parentPositionId ?? hierarchyNodes.find((member) => member.id !== selected.id && member.parentId === null)?.id
    if (nextId) selectPosition(nextId)
    else {
      setSelectedId(null)
      setDirectorySelection(null)
      setInspectorOpen(false)
    }
  }, [hierarchyNodes, runOrganizationCommand, selectPosition, selected])

  const fitOrganization = useCallback(() => {
    void fitView({ ...fitOptions, duration: windowedChart ? 0 : 320 })
  }, [fitView, windowedChart])

  const selectNode = useCallback((id: string) => {
    selectPosition(id)
    if (window.innerWidth <= 1100) centerNodeInCanvas(id)
  }, [centerNodeInCanvas, selectPosition])

  useEffect(() => {
    const relationKeyboardActive = relationPlacement.phase === 'placing' && relationPlacement.inputMode === 'keyboard'
    if (!relationKeyboardActive) return

    const onKeyboardPlacementKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        cancelRelationPlacement()
        return
      }
      if (event.key === 'Enter' || event.key === ' ') {
        const active = document.activeElement instanceof HTMLElement
          ? document.activeElement.closest<HTMLElement>('[data-relation-placement-target]')
          : null
        if (active) {
          const target: RegisteredDropTarget | null = active.dataset.relationPlacementTarget === 'position' && active.dataset.positionId
            ? { kind: 'position', positionId: active.dataset.positionId }
            : active.dataset.relationPlacementTarget === 'process-node' && active.dataset.processNodeId
              ? { kind: 'process-node', processNodeId: active.dataset.processNodeId }
              : active.dataset.relationPlacementTarget === 'duty' && active.dataset.dutyId
                ? { kind: 'duty', dutyId: active.dataset.dutyId }
                : active.dataset.relationPlacementTarget === 'employee-unassign'
                  ? { kind: 'employee-unassign' }
                  : null
          if (target) {
            event.preventDefault()
            event.stopPropagation()
            commitRelationPlacementTarget(target)
            return
          }
        }
      }
      if (event.key === 'Tab') {
        event.preventDefault()
        event.stopPropagation()
        const targets = Array.from(document.querySelectorAll<HTMLElement>('[data-relation-placement-target][tabindex="0"], [data-relation-placement-target="employee-unassign"]'))
        const current = document.activeElement?.closest<HTMLElement>('[data-relation-placement-target]')
        const currentIndex = current ? targets.indexOf(current) : -1
        const nextIndex = event.shiftKey
          ? (currentIndex <= 0 ? targets.length - 1 : currentIndex - 1)
          : (currentIndex + 1) % Math.max(targets.length, 1)
        targets[nextIndex]?.focus()
      }
    }

    // Keyboard relation placement owns Escape/Tab before the global dismiss
    // handler so cancellation can restore focus to the original grab control.
    document.addEventListener('keydown', onKeyboardPlacementKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyboardPlacementKeyDown, true)
  }, [
    commitRelationPlacementTarget,
    cancelRelationPlacement,
    relationPlacement,
  ])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // A failed document is a recovery gate: keyboard shortcuts must not
      // mutate, save, undo, or dismiss the empty fallback workspace.
      if (recoveryOpen) return
      if (relationPlacement.phase === 'placing' && relationPlacement.inputMode === 'keyboard') {
        return
      }
      if (event.key === 'Escape') {
        if (event.defaultPrevented) return
        const focusedWorkbenchPanel = workspaceController.state.session.focusedPanel
        const detailSlot = focusedWorkbenchPanel
          ? document.querySelector<HTMLElement>(`[data-workspace-surface][data-module="${focusedWorkbenchPanel}"] [data-workspace-slot="detail"]`)
          : null
        if (detailSlot && focusedWorkbenchPanel && workspaceController.state.session.openDetails.includes(focusedWorkbenchPanel) && !isTextEditor(event.target)) {
          event.preventDefault()
          void workspaceController.requestWorkspaceDetailTransition(focusedWorkbenchPanel, { visible: false }).then((result) => {
            if (result.kind !== 'allow') return
            const context = workspaceController.state.session.panels[focusedWorkbenchPanel]?.context as Record<string, unknown> | undefined
            const directory = focusedWorkbenchPanel in directoryEntity ? focusedWorkbenchPanel as DirectoryKind : null
            const selectedId = directory ? context?.[`${directoryEntity[directory]}Id`]
              : focusedWorkbenchPanel === 'processes' ? context?.processId
                : focusedWorkbenchPanel === 'role-risks' ? context?.ruleId
                  : focusedWorkbenchPanel === 'management-methods' ? context?.methodId : null
            focusAfterClose(() => selectedId
              ? (directory
                ? findDirectoryDataElement(directoryRow[directory], String(selectedId))
                : detailSlot.parentElement?.querySelector<HTMLElement>(`[data-workspace-slot="list"] [data-workbench-row-id="${String(selectedId)}"]`) ?? null)
              : detailSlot.parentElement?.querySelector<HTMLElement>('[data-workspace-slot="list"] [tabindex="0"]') ?? null)
          })
          return
        }
        if (positionContextMenu) {
          event.preventDefault()
          closePositionContextMenu()
          return
        }
        const action = resolveEscapeDismissAction({
          recoveryOpen,
          deleteOpen,
          directoryDialogOpen: Boolean(directoryDialog),
          roleRiskOpen: false,
          editorBoundaryActive: isTextEditor(event.target),
          focusedPanel: workspacePanelFromTarget(event.target) ?? workspacePanelFromTarget(document.activeElement),
          lastInteractedPanel: lastInteractedPanelRef.current,
          inspectorOpen,
          directoryOpen: false,
        })
        if (action === 'none') return
        event.preventDefault()
        if (action === 'close-delete-dialog') setDeleteOpen(false)
        else if (action === 'close-directory-dialog') setDirectoryDialog(null)
        else if (action === 'close-inspector') closeInspectorPanel()
        return
      }

      if (deleteOpen || directoryDialog) return

      if (isTextEditor(event.target)) return

      if (positionContextMenu) return

      const command = event.ctrlKey || event.metaKey
      if (command && event.key.toLowerCase() === 's') {
        event.preventDefault()
        if (event.shiftKey) {
          if (!workspaceMutationAllowed) setAssignmentNotice(mobileReadOnlyRef.current ? '目前裝置僅提供唯讀；未下載可編輯副本' : '目前版本為唯讀；未下載可編輯副本')
          else saveDocumentCopy()
        }
        else saveDocument()
        return
      }
      if (command && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        if (!editingEnabled) return
        if (event.shiftKey) redo()
        else undo()
        return
      }
      if (command && event.key.toLowerCase() === 'y') {
        event.preventDefault()
        if (!editingEnabled) return
        redo()
        return
      }
      if (command && event.key === '0') {
        event.preventDefault()
        fitOrganization()
        return
      }
      if (event.key === '/') {
        event.preventDefault()
        setSearchFocusToken((token) => token + 1)
        return
      }
      if (!workspaceMutationAllowed) {
        if ((event.key === 'Delete' || event.key === 'Backspace') && selected) event.preventDefault()
        return
      }
      if ((event.key === 'Delete' || event.key === 'Backspace') && selected) {
        event.preventDefault()
        return
      }
      if (!selected) return
      if (event.key === 'Enter') {
        event.preventDefault()
        addSibling()
      } else if (event.key === 'Tab') {
        event.preventDefault()
        addChild()
      } else if (event.key === 'F2' || event.key === ' ') {
        event.preventDefault()
        queueTitleEdit()
      } else if (event.altKey && event.key === 'ArrowUp') {
        event.preventDefault()
        reorderSelected(-1)
      } else if (event.altKey && event.key === 'ArrowDown') {
        event.preventDefault()
        reorderSelected(1)
      } else if (event.altKey && event.key.toLowerCase() === 'v') {
        event.preventDefault()
        setChildrenAxis('horizontal')
      } else if (event.altKey && event.key.toLowerCase() === 'h') {
        event.preventDefault()
        setChildrenAxis('vertical')
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    addChild,
    addSibling,
    cancelRelationPlacement,
    closeInspectorPanel,
    closePositionContextMenu,
    focusAfterClose,
    deleteOpen,
    relationPlacement,
    directoryDialog,
    fitOrganization,
    editingEnabled,
    queueTitleEdit,
    redo,
    recoveryOpen,
    reorderSelected,
    positionContextMenu,
    saveDocument,
    saveDocumentCopy,
    selected,
    inspectorOpen,
    workspaceMutationAllowed,
    workspaceController,
    setChildrenAxis,
    undo,
  ])

  const selectedChildCount = selected ? childCount.get(selected.id) ?? 0 : 0
  const selectedDutyForConfiguration = effectiveDutyConfigurationLocation.dutyId
    ? duties.find((duty) => duty.id === effectiveDutyConfigurationLocation.dutyId) ?? null
    : null
  const runDutyConfigurationCommand = useCallback((command: OrganizationCommand) => {
    if (!dutyConfigurationWritable) {
      setDutyConfigurationError('目前版本為唯讀；請先進入草稿編輯或現行版維護')
      return null
    }
    const result = executeOrganizationCommand(currentStateRef.current, command)
    if (result.status === 'applied') {
      commitState(result.state)
      setDutyConfigurationError(null)
    } else if (result.status === 'rejected') {
      setDutyConfigurationError(organizationIssueMessage(result.issue, departments))
    }
    return result
  }, [commitState, departments, dutyConfigurationWritable])
  const saveNewDuty = useCallback((title: string, description: string | null) => {
    const id = `duty-${crypto.randomUUID()}`
    const result = runDutyConfigurationCommand({ type: 'CREATE_DUTY', duty: { id, title, description } })
    if (result?.status === 'applied') {
      setDutyEditDialog(null)
      selectDutyFromPicker(id)
    }
  }, [runDutyConfigurationCommand, selectDutyFromPicker])
  const renderDirectorySurface = (kind: DirectoryKind) => {
    const panelContext = workspaceController.state.session.panels[kind]?.context as Record<string, unknown> | undefined
    const id = panelContext?.[`${directoryEntity[kind]}Id`]
    const panelSelection = typeof id === 'string' ? { kind, id } : null
    const panelSelected = kind === 'positions' && typeof id === 'string' ? positionViewById.get(id) ?? null : null
    const selectPanelEntity = ({ kind: target, id }: DirectorySelection) => {
      const entity = directoryEntity[target]
      workspaceController.setSharedSelection({ kind: entity, id }, kind)
      if (target === 'duties') return selectDutyFromPicker(id)
      if (target === 'positions') setSelectedId(id)
      const session = workspaceController.state.session
      const context = session.panels[target]?.context
      if (!context) return
      const selected = target === 'employees' ? session.panels.employees?.context.employeeId === id
        : panelSelection?.kind === target && panelSelection.id === id
      if (selected && session.openDetails.includes(target)) {
        void workspaceController.requestWorkspaceDetailTransition(target, { visible: false }).then(result => {
          if (result.kind === 'allow') focusAfterClose(() => findDirectoryDataElement(directoryRow[target], id))
        })
      } else {
        void workspaceController.requestWorkspaceDetailTransition(target, { visible: true, context: { ...context, [`${entity}Id`]: id } })
      }
    }
    return (
    <DirectoryDock
      presentation="surface"
      employees={employees}
      departments={departments}
      members={positionViews}
      positions={positions}
      organizationLevels={organizationLevels}
      levelIssue={organizationIssueTarget === 'level' ? organizationIssue : null}
      editingEnabled={kind === 'duties' ? dutyConfigurationWritable : masterDataEditingEnabled}
      selected={panelSelected}
      directorySelection={panelSelection}
      activeDirectory={kind}
      onActiveDirectoryChange={() => undefined}
      onRelationBegin={beginRelationPlacement}
      onRelationPreview={previewRelationPlacementTarget}
      onRelationCancel={cancelRelationPlacement}
      onAssignEmployee={(employeeId, targetPositionId) => changeAssignment(employeeId, targetPositionId)}
      onSelectPosition={(positionId) => selectPanelEntity({ kind: 'positions', id: positionId })}
      onSelectEntity={selectPanelEntity}
      onAddEmployee={() => {
        if (!masterDataEditingEnabled) { setAssignmentNotice('目前版本為唯讀，無法修改員工資料'); return }
        setDirectoryDialog({ type: 'add-employee' })
      }}
      onAddPosition={addPositionFromDirectory}
      onAddDepartment={() => {
        if (!masterDataEditingEnabled) { setAssignmentNotice('目前版本為唯讀，無法修改部門資料'); return }
        setDirectoryDialog({ type: 'add-department' })
      }}
      onDeleteEmployee={(employeeId) => {
        if (!masterDataEditingEnabled) { setAssignmentNotice('目前版本為唯讀，無法修改員工資料'); return }
        setDirectoryDialog({ type: 'delete-employee', employeeId })
      }}
      onDeletePosition={requestDeletePosition}
      onDeleteDepartment={(departmentId) => {
        if (!masterDataEditingEnabled) { setAssignmentNotice('目前版本為唯讀，無法修改部門資料'); return }
        setDirectoryDialog({ type: 'delete-department', departmentId })
      }}
      onEditEmployee={(employeeId) => {
        if (!masterDataEditingEnabled) { setAssignmentNotice('目前版本為唯讀，無法修改員工資料'); return }
        setDirectoryDialog({ type: 'edit-employee', employeeId })
      }}
       onEditPosition={(positionId) => {
         if (!masterDataEditingEnabled) {
           setAssignmentNotice(mobileReadOnlyRef.current ? '目前裝置僅提供唯讀；未開啟編輯操作' : '目前版本為唯讀；請先進入草稿編輯或現行版維護')
           return
         }
         showSelected(positionId)
         queueTitleEdit()
       }}
      onEditDepartment={(departmentId) => {
        if (!masterDataEditingEnabled) { setAssignmentNotice('目前版本為唯讀，無法修改部門資料'); return }
        setDirectoryDialog({ type: 'edit-department', departmentId })
      }}
      onAddOrganizationLevel={addOrganizationLevel}
      onRenameOrganizationLevel={renameOrganizationLevel}
      onDeleteOrganizationLevel={deleteOrganizationLevel}
      onReorderOrganizationLevels={reorderOrganizationLevels}
      onPreviewOrganizationLevels={setLevelOrderPreview}
      duties={duties}
      dutyPositionRelations={dutyPositionRelations}
      dutyConfigurationLocation={effectiveDutyConfigurationLocation}
      dutyConfigurationExpandedDutyId={dutyConfigurationExpandedDutyId}
      dutyConfigurationWritable={dutyConfigurationWritable}
      dutyConfigurationError={dutyConfigurationError}
      onSelectDuty={selectDutyFromPicker}
      onSelectDutyLane={selectDutyLane}
      onOpenDutyConfigurationDetail={openDutyConfigurationDetail}
      workspaceEntityDragSource={kind === 'duties' ? 'duties' : kind === 'employees' ? 'employees' : undefined}
      onRelationCommit={kind === 'duties' ? commitRelationPlacementTarget : undefined}
      initialQuery={kind === 'employees'
        ? workspaceController.state.session.panels.employees?.context.query ?? workspaceModuleQueries.employees
        : kind === 'positions'
          ? workspaceController.state.session.panels.positions?.context.query ?? workspaceModuleQueries.positions
          : kind === 'duties'
            ? workspaceController.state.session.panels.duties?.context.query ?? workspaceModuleQueries.duties
            : ''}
      onQueryChange={(query) => {
        if (kind === 'employees') {
          setWorkspaceModuleQueries((current) => ({ ...current, employees: query }))
          const context = workspaceController.state.session.panels.employees?.context
          if (context) workspaceController.updatePanelContext('employees', { ...context, query })
        } else if (kind === 'positions') {
          setWorkspaceModuleQueries((current) => ({ ...current, positions: query }))
          const context = workspaceController.state.session.panels.positions?.context
          if (context) workspaceController.updatePanelContext('positions', { ...context, query })
        } else if (kind === 'duties') {
          setWorkspaceModuleQueries((current) => ({ ...current, duties: query }))
          const context = workspaceController.state.session.panels.duties?.context
          if (context) workspaceController.updatePanelContext('duties', { ...context, query })
        }
      }}
      onCreateDuty={() => {
        if (!dutyConfigurationWritable) {
          setDutyConfigurationError('目前版本為唯讀；請先進入草稿編輯或現行版維護')
          return
        }
        setDutyEditDialog('create')
      }}
    />
    )
  }
  const selectPositionFromMasterDetail = (positionId: string) => {
    workspaceController.openOrFocus('positions', { positionId, query: workspaceModuleQueries.positions }, 'cross-panel')
    workspaceController.setSharedSelection({ kind: 'position', id: positionId }, 'positions')
    setSelectedId(positionId)
  }
  const selectEntityFromMasterDetail = (selection: DirectorySelection) => {
    if (selection.kind === 'duties') {
      openDutyMapPage(selection.id)
      workspaceController.setSharedSelection({ kind: 'duty', id: selection.id }, 'duties')
      return
    }
    const targetModule = selection.kind
    const kind = selection.kind === 'employees' ? 'employee'
      : selection.kind === 'positions' ? 'position'
        : selection.kind === 'departments' ? 'department'
          : selection.kind === 'levels' ? 'level' : 'duty'
    const context = targetModule === 'employees'
      ? { employeeId: selection.id, query: workspaceModuleQueries.employees }
      : targetModule === 'positions'
        ? { positionId: selection.id, query: workspaceModuleQueries.positions }
        : targetModule === 'departments'
          ? { departmentId: selection.id }
          : { levelId: selection.id }
    workspaceController.openOrFocus(targetModule, context as never, 'cross-panel')
    workspaceController.setSharedSelection({ kind, id: selection.id }, targetModule)
  }
  const openEmployeeFromGovernance = (employeeId: string) => {
    const context = { employeeId, query: workspaceModuleQueries.employees }
    workspaceController.openOrFocus('employees', context, 'cross-panel')
    workspaceController.updatePanelContext('employees', context, { openDetail: true })
    workspaceController.setSharedSelection({ kind: 'employee', id: employeeId }, 'governance')
  }
  const renderOrganizationInspector = () => {
    if (!directorySelection || directorySelection.kind !== 'positions') return null
    return renderPositionInspector(directorySelection.id, closeInspectorPanel)
  }
  const renderPositionInspector = (positionId: string, onClose: () => void) => {
    const member = positionViewById.get(positionId) ?? null
    if (!member) return null
    const memberEmployees = member.activeAssignments
      .map((assignment) => employeeById.get(assignment.employeeId))
      .filter((employee): employee is NonNullable<typeof employee> => Boolean(employee))
    return (
      <Inspector
      member={member}
      employees={memberEmployees}
      departments={departments}
      organizationLevels={organizationLevels}
      activeAssignments={member.activeAssignments}
      focusTitleToken={focusTitleToken}
      issue={inspectorIssue}
      onPatch={(patch) => patchPosition(member.id, patch)}
      onUnassignEmployee={(employeeId) => removeAssignment(member.id, employeeId)}
      onDelete={() => { setSelectedId(member.id); setDeleteOpen(true) }}
      onOpenLevelDirectory={() => workspaceController.openOrFocus('levels', { levelId: null }, 'cross-panel')}
      onClose={onClose}
      editingEnabled={masterDataEditingEnabled}
      duties={duties}
      dutyRelations={dutyPositionRelations.filter((relation) => relation.target.kind === 'position' && relation.target.positionId === member.id)}
      onOpenDutyConfiguration={(positionId) => openDutyConfiguration(positionId)}
      />
    )
  }
  const renderPanelMasterDataDetail = (moduleId: MasterDataModuleId) => {
    const context = workspaceController.state.session.panels[moduleId]?.context
    const closePanelDetail = (selection: DirectorySelection | null) => {
      void workspaceController.requestWorkspaceDetailTransition(moduleId, { visible: false }).then((result) => {
        if (result.kind !== 'allow') return
        focusAfterClose(() => selection ? findDirectoryDataElement(directoryRow[selection.kind], selection.id) : null)
      })
    }
    if (moduleId === 'employees' && (context as WorkspaceModuleContextMap['employees'] | undefined)?.employeeId) return (
      <DirectoryDetailPanel
        selection={{ kind: 'employees', id: (context as WorkspaceModuleContextMap['employees']).employeeId! }}
        employees={employees}
        departments={departments}
        organizationLevels={organizationLevels}
        members={positionViews}
        onSetPrimaryAssignment={changePrimaryAssignment}
        editingEnabled={masterDataEditingEnabled}
        identityMutationAllowed={workspaceMutationAllowed}
        accountMutationEnvironmentAllowed={accountMutationEnvironmentAllowed}
        governanceRefreshToken={governanceRefreshToken}
        onGovernanceChanged={() => setGovernanceRefreshToken((value) => value + 1)}
        onSelectPosition={selectPositionFromMasterDetail}
        onSelectEntity={selectEntityFromMasterDetail}
        onClose={() => closePanelDetail({ kind: 'employees', id: (context as WorkspaceModuleContextMap['employees']).employeeId! })}
      />
    )
    if (moduleId === 'departments' && (context as WorkspaceModuleContextMap['departments'] | undefined)?.departmentId) return (
      <DirectoryDetailPanel
        selection={{ kind: 'departments', id: (context as WorkspaceModuleContextMap['departments']).departmentId! }}
        employees={employees}
        departments={departments}
        organizationLevels={organizationLevels}
        members={positionViews}
        onSetPrimaryAssignment={changePrimaryAssignment}
        editingEnabled={masterDataEditingEnabled}
        onSelectPosition={selectPositionFromMasterDetail}
        onSelectEntity={selectEntityFromMasterDetail}
        onClose={() => closePanelDetail({ kind: 'departments', id: (context as WorkspaceModuleContextMap['departments']).departmentId! })}
      />
    )
    if (moduleId === 'positions' && (context as WorkspaceModuleContextMap['positions'] | undefined)?.positionId) {
      const positionId = (context as WorkspaceModuleContextMap['positions']).positionId!
      return renderPositionInspector(positionId, () => closePanelDetail({ kind: 'positions', id: positionId }))
    }
    return null
  }
  const closeDutyConfigurationDetail = () => {
    const dutyId = selectedDutyForConfiguration?.id ?? null
    void workspaceController.requestWorkspaceDetailTransition('duties', { visible: false }).then((result) => {
      if (result.kind === 'allow') focusAfterClose(() => dutyId ? findDirectoryDataElement('data-duty-id', dutyId) : null)
    })
  }
  const organizationInspector = renderOrganizationInspector()
  const dutyConfigurationDetail = dutyConfigurationActive && workspaceController.state.session.openDetails.includes('duties') ? (
    <DutyDetailDrawer
      duty={selectedDutyForConfiguration}
      state={currentState}
      editingEnabled={dutyConfigurationWritable}
      placementMode="organization-chart"
      displayMode="panel"
       onClose={closeDutyConfigurationDetail}
      onPatchDuty={(patch) => {
        if (!selectedDutyForConfiguration) return
        runDutyConfigurationCommand({ type: 'PATCH_DUTY', dutyId: selectedDutyForConfiguration.id, ...patch })
      }}
      onRemoveRelation={(relationId) => runDutyConfigurationCommand({ type: 'REMOVE_DUTY_RELATION', relationId })}
      onDeleteDuty={() => setDutyDeleteDialog(true)}
      onSelectPendingRelation={(relationId) => {
        const relation = currentState.dutyPositionRelations.find((item) => item.id === relationId)
        if (!relation) return
        const lane = relation.relationType === 'execute' ? (relation.isPrimaryExecutor ? 'primary-execute' : 'collaborate') : relation.relationType
        setDutyConfigurationLocation((current) => ({ ...current, active: true, dutyId: relation.dutyId, lane, sourceRelationId: relation.id }))
        const current = workspaceController.state.session.panels.duties?.context
        if (current) workspaceController.updatePanelContext('duties', { ...current, view: 'configuration', dutyId: relation.dutyId, lane, sourceRelationId: relation.id })
        workspaceController.setDetailVisibility('duties', false)
        setDutyConfigurationError(null)
      }}
    />
  ) : undefined
  // Panel input, filtering and navigation do not change the underlying canvas.
  const shareChartSelection = workspaceController.setSharedSelection
  const chart = useMemo(() => (
    <ReactFlow<OrgFlowNode>
      className={draggingId ? 'is-dragging' : undefined}
      nodes={nodes}
      onlyRenderVisibleElements={windowedChart}
      nodeTypes={nodeTypes}
      onNodesChange={onNodesChange}
      deleteKeyCode={null}
      onNodeClick={(_event, node) => {
        selectNode(node.id)
        shareChartSelection({ kind: 'position', id: node.id }, 'organization')
      }}
      onNodeDoubleClick={(_event, node) => {
        setPositionContextMenu(null)
        selectNode(node.id)
        shareChartSelection({ kind: 'position', id: node.id }, 'organization')
        if (organizationEditingEnabled) queueTitleEdit()
      }}
      onNodeContextMenu={dutyConfigurationActive ? undefined : openPositionContextMenu}
      onNodeDragStart={onNodeDragStart}
      onNodeDrag={onNodeDrag}
      onNodeDragStop={onNodeDragStop}
      nodeDragThreshold={POSITION_DRAG_THRESHOLD}
      nodeClickDistance={POSITION_DRAG_THRESHOLD}
      onPaneClick={() => {
        setPositionContextMenu(null)
        setSelectedId(null)
        setDirectorySelection(null)
        setInspectorOpen(false)
        shareChartSelection(null, 'organization')
      }}
      nodesConnectable={false}
      nodesDraggable={organizationEditingEnabled}
      elementsSelectable
      selectionOnDrag
      panOnScroll
      minZoom={0.2}
      maxZoom={1.8}
      fitView
      fitViewOptions={fitOptions}
      proOptions={flowOptions}
      aria-label="組織架構圖編輯畫布"
    >
      <Background variant={BackgroundVariant.Dots} gap={18} size={1} color="#cfd5dd" />
      <ViewportPortal>
        {(organizationLayout.mode === 'levels' || Boolean(levelOrderPreview))
          && organizationLayout.showLevelGuides
          && previewLayout.levelBands
          && <OrganizationLevelGuideLayer bands={previewLayout.levelBands} width={previewLayout.width} />}
        {positionYSnapGuide && <PositionYSnapGuide {...positionYSnapGuide} />}
        <DepartmentGroupLayer groups={departmentGroups} onSelectDepartment={selectDepartment} />
        <RoleRiskRelationLayer relations={visibleRiskRelations} positions={previewLayout.positions} nodeHeights={previewNodeHeights} />
      </ViewportPortal>
      <Controls position="bottom-left" showInteractive={false} />
      <OrgChartLayers nodes={nodes} prepared={previewLayout === initialChart?.layout ? initialChart : undefined} />
    </ReactFlow>
  ), [
    draggingId, nodes, windowedChart, onNodesChange, selectNode, shareChartSelection,
    organizationEditingEnabled, queueTitleEdit, dutyConfigurationActive, openPositionContextMenu,
    onNodeDragStart, onNodeDrag, onNodeDragStop, organizationLayout.mode, levelOrderPreview,
    organizationLayout.showLevelGuides, previewLayout, positionYSnapGuide, departmentGroups,
    selectDepartment, visibleRiskRelations, previewNodeHeights,
  ])
  const organizationSurface = !nodes.length && previewLayout.visibleIds.size ? null : (
    <OrganizationPanel
      hasInspector={inspectorOpen && directorySelection?.kind === 'positions'}
      dutyConfigurationActive={dutyConfigurationActive}
      onPointerDownCapture={recordPanelInteraction}
      onFocusCapture={recordPanelInteraction}
    >
      <div
        className="canvas-wrap"
        tabIndex={-1}
        data-workspace-focus-fallback
        onDragOver={organizationRelationAutoPan.onCanvasDragOver}
      >
        {relationPlacement.phase === 'placing'
          && relationPlacement.payload.kind === 'employee'
          && relationPlacement.payload.sourcePositionId
            && <button
            type="button"
            className="relation-placement-unassign"
            {...createRelationDropTargetProps({
              active: relationPlacement.phase === 'placing',
              available: organizationEditingEnabled,
              target: { kind: 'employee-unassign' },
              onPreview: previewRelationPlacementTarget,
              onCommit: commitRelationPlacementTarget,
            })}
          >解除目前任職</button>}
        {chart}

        {assignmentNotice && <div className="assignment-notice" role="status">{assignmentNotice}</div>}
        {members.length === 0 && (
          <div className="canvas-empty">
            <div><UserRoundPlus size={24} /></div>
            <strong>建立第一個職位</strong>
            <span>從根職位開始，接著用 Tab 快速新增子職位。</span>
            <button type="button" onClick={addRoot}>新增根職位</button>
          </div>
        )}
      </div>

      {inspectorOpen && directorySelection?.kind === 'positions' && organizationInspector}
      {positionContextMenu && contextPosition && <PositionContextMenu
        x={positionContextMenu.x}
        y={positionContextMenu.y}
        title={contextPosition.title}
        onAddChild={() => {
          const sourceId = positionContextMenu.positionId
          setPositionContextMenu(null)
          addChild(sourceId)
        }}
        onAddSibling={() => {
          const sourceId = positionContextMenu.positionId
          setPositionContextMenu(null)
          addSibling(sourceId)
        }}
        onDuplicate={duplicateSelected}
        onEdit={() => {
          setPositionContextMenu(null)
          queueTitleEdit()
        }}
        onDelete={() => {
          setPositionContextMenu(null)
          setDeleteOpen(true)
        }}
        onClose={closePositionContextMenu}
      />}
    </OrganizationPanel>
  )
  const registerRiskCloseGuard = useCallback((guard: Parameters<typeof workspaceController.registerWorkspacePanelCloseGuard>[1]) => {
    workspaceController.registerWorkspacePanelCloseGuard('role-risks', guard)
  }, [workspaceController.registerWorkspacePanelCloseGuard])
  const registerManagementMethodCloseGuard = useCallback((guard: Parameters<typeof workspaceController.registerWorkspacePanelCloseGuard>[1]) => {
    workspaceController.registerWorkspacePanelCloseGuard('management-methods', guard)
  }, [workspaceController.registerWorkspacePanelCloseGuard])

  const renderMasterDataPanel = (moduleId: MasterDataModuleId, visibility: 'active' | 'hidden') => (
    <MasterDataModuleAdapter
      moduleId={moduleId}
      visibility={visibility}
      list={renderDirectorySurface(moduleId)}
      detail={workspaceController.state.session.openDetails.includes(moduleId) ? renderPanelMasterDataDetail(moduleId) : undefined}
      detailVisible={workspaceController.state.session.openDetails.includes(moduleId)}
      listWidthPx={workbenchListWidths[moduleId] ?? null}
      onDetailWidthTransition={(visible) => requestWorkbenchDetailForWidth(moduleId, visible)}
      onListWidthChange={(width) => updateWorkbenchListWidth(moduleId, width)}
      onListWidthCommit={(width) => commitWorkbenchListWidth(moduleId, width)}
    />
  )

  const panelRenderers: Partial<Record<WorkspaceModuleId, WorkspacePanelRenderer>> = {
    organization: () => organizationSurface,
    employees: (visibility) => renderMasterDataPanel('employees', visibility),
    positions: (visibility) => renderMasterDataPanel('positions', visibility),
    departments: (visibility) => renderMasterDataPanel('departments', visibility),
    levels: (visibility) => renderMasterDataPanel('levels', visibility),
    duties: (visibility) => {
      const context = workspaceController.state.session.panels.duties?.context
      const storedView = context?.view as string | undefined
      const view: 'map' | 'audit' = storedView === 'distribution' || storedView === 'audit' ? 'audit' : 'map'
      const planningContext = context ? { ...context, view } : null
      const updateDutyView = (view: DutyWorkspaceView) => {
        if (view === 'map' || view === 'configuration') { openDutyMapPage(); return }
        const current = workspaceController.state.session.panels.duties?.context
        if (current) workspaceController.updatePanelContext('duties', { ...current, view })
        else workspaceController.openOrFocus('duties', { dutyId: null, lane: null, view, query: '', statusFilters: [], focusPositionId: null, sourceRelationId: null, attentionOnly: false }, 'cross-panel')
      }
      if (!context) return null
      const requestedDutyId = !workspaceBusy && !draftDutyNavigation && serverReady && !recoveryOpen ? context.dutyId : null
      const dutyMapNavigationProps = {
        positionState: currentState,
        onPositionCommand: dutyPositionCommandAllowed ? runDutyPositionCommand : undefined,
        requestedDutyId,
        onRequestedDutyHandled: (mapState?: DutyMapViewState) => {
          const latest = dutyPanelContextRef.current
          if (!requestedDutyId || activeVersionIdRef.current !== activeVersionId || latest?.view !== 'map' || latest.dutyId !== requestedDutyId) return
          workspaceController.updatePanelContext('duties', { ...latest, dutyId: null, lane: null, sourceRelationId: null, ...(mapState ? { mapState } : {}) }, { openDetail: false })
        },
      }
      if (view === 'map') return <section className="duty-planning-workspace" data-visibility={visibility}>
        <DutyMindMap
          detailWidthPx={dutyDetailWidth}
          onDetailWidthCommit={commitDutyDetailWidth}
          key={activeVersionId}
          {...dutyMapNavigationProps}
          versionId={activeVersionId}
          revision={serverRevision}
          methodRefresh={methodRefresh}
          comparisonTarget={comparisonSelection?.versionId === activeVersionId ? comparisonSelection?.target : undefined}
          onCompare={activeWorkspaceVersion?.kind === 'draft'
            ? () => setScenarioPanel({ versionId: activeWorkspaceVersion.id, compare: true }) : undefined}
          onReturnToComparison={comparisonSelection?.versionId === activeVersionId && activeVersionId
            ? () => setScenarioPanel({ versionId: activeVersionId, compare: true }) : undefined}
          editableState={dutyMapWritable ? currentState : undefined}
          onEdit={dutyMapWritable ? edit => commitState(editDutyMap(currentState, edit)) : undefined}
          hasUnsavedChanges={isDirty}
          onSave={() => { void saveDocument() }}
          onOpenDraftWorkspace={versionMutationAllowed && serverReady && !recoveryOpen && !workspaceBusy && activeWorkspaceVersion && workspaceMode === 'current-view'
            ? (dutyId?: string) => {
              const latest = dutyPanelContextRef.current ?? context
              pendingDraftDutyRef.current = { ...latest, dutyId: dutyId ?? (latest.mapState?.selectedNode?.kind === 'duty' ? latest.mapState.selectedNode.id : latest.dutyId), view: 'map' }
              setWorkspaceDrawer('draft')
            }
            : undefined}
          onNavigate={updateDutyView}
          context={planningContext!.mapState ?? DEFAULT_DUTY_MAP_VIEW}
          onContextChange={mapState => {
            if (activeVersionIdRef.current !== activeVersionId) return
            workspaceController.updatePanelContext('duties', { ...(dutyPanelContextRef.current ?? planningContext!), mapState })
          }}
          onOpenMethod={methodId => {
            if (activeWorkspaceVersion?.kind === 'draft') {
              setScenarioPanel({ versionId: activeWorkspaceVersion.id, methodId })
              return
            }
            workspaceController.openOrFocus('management-methods', { methodId, view: 'readable', query: '', chapter: null }, 'cross-panel')
            void workspaceController.requestWorkspaceDetailTransition('management-methods', { visible: true })
          }}
          onCreateDraft={versionMutationAllowed ? async () => {
            if (!activeVersionId || workspaceBusy) return
            if (isDirty && !await persistDraft()) throw new Error('請先完成目前版本的保存')
            setWorkspaceBusy(true)
            try {
              const initialized = await initializeDutyMapDraft(activeVersionId)
              const nextIndex = await loadWorkspaceIndex()
              if (nextIndex.status === 'loaded') setWorkspaceIndex(nextIndex.value)
              const hydrated = await hydrateWorkspaceVersion(initialized.version.id)
              if (hydrated.status !== 'loaded') throw new Error(hydrated.message)
              setWorkspaceMode('draft-edit')
              try { window.sessionStorage.setItem('orgmaster.workspace.active-version.v1', hydrated.value.version.id) } catch { /* best effort */ }
            } finally {
              setWorkspaceBusy(false)
            }
          } : undefined}
        />
      </section>
      const planningView = 'audit'
      const selectPlanningDuty = (dutyId: string | null) => {
        void workspaceController.requestWorkspaceDetailTransition('duties', { visible: Boolean(dutyId), context: { ...planningContext!, dutyId, lane: null } })
      }
      const planningSlot = (slot: 'list' | 'detail') => <DutyCenter
        state={currentState}
        view={planningView}
        query={context.query}
        anomalyTypes={context.statusFilters}
        onQueryChange={(query) => workspaceController.updatePanelContext('duties', { ...planningContext!, query })}
        onAnomalyTypesChange={(statusFilters) => workspaceController.updatePanelContext('duties', { ...planningContext!, statusFilters })}
        onClearFilters={() => workspaceController.updatePanelContext('duties', { ...planningContext!, query: '', statusFilters: [] })}
        onOpenDutyConfiguration={(dutyId) => openDutyMapPage(dutyId)}
        onOpenDutyMap={(dutyId) => openDutyMapPage(dutyId)}
        displayMode="panel"
        selectedDutyId={context.dutyId}
        onSelectDutyId={selectPlanningDuty}
        slot={slot}
      />
      return <section className="duty-planning-workspace" data-visibility={visibility}>
        <DutyPlanningTabs view={view} onNavigate={updateDutyView} />
        <div className="duty-planning-workspace__content"><DutyModuleAdapter mode={planningView} visibility={visibility} detail={planningSlot('detail')} detailVisible={workspaceController.state.session.openDetails.includes('duties')} onDetailWidthTransition={(visible) => requestWorkbenchDetailForWidth('duties', visible)} onListRowNavigate={(rowId) => selectPlanningDuty(rowId)} listWidthPx={workbenchListWidths.duties ?? null} onListWidthChange={(width) => updateWorkbenchListWidth('duties', width)} onListWidthCommit={(width) => commitWorkbenchListWidth('duties', width)} list={planningSlot('list')} /></div>
      </section>
    },
    processes: (visibility) => {
      const context = workspaceController.state.session.panels.processes?.context
      if (!context) return null
      const location: ProcessPlanningLocation = { active: true, ...context }
      const createProcessFromList = () => {
        if (!editingEnabled) return
        const id = `process-${crypto.randomUUID()}`
        const result = runOrganizationCommand({ type: 'CREATE_PROCESS', process: { id, title: '新流程', description: null, order: processes.length } })
        if (result.status === 'applied') navigateProcessPlanning(buildProcessPlanningUrl({ view: location.view, processId: id, processNodeId: null, dutyId: null }))
      }
      const selectProcessFromList = (processId: string) => {
        const nextContext = { ...context, processId, processNodeId: null, dutyId: null }
        if (context.processId === processId && workspaceController.state.session.openDetails.includes('processes')) {
          return workspaceController.requestWorkspaceDetailTransition('processes', { visible: false })
        }
        return workspaceController.requestWorkspaceDetailTransition('processes', { visible: true, context: nextContext })
      }
      const processList = <Suspense fallback={<InlineSpinner />}><ProcessPlanningList state={currentState} location={location} editingEnabled={editingEnabled} onNavigate={navigateProcessPlanning} onSelectProcess={selectProcessFromList} onCreateProcess={createProcessFromList} /></Suspense>
      const processDetail = <Suspense fallback={<InlineSpinner />}><ProcessPlanningWorkbench
        detailOnly
        state={currentState}
        location={location}
        editingEnabled={editingEnabled}
        serverReady={serverReady}
        recoveryOpen={workspaceHydration.kind !== 'ready'}
        mobileReadOnly={mobileReadOnly}
        onCommand={runOrganizationCommand}
        onNavigate={navigateProcessPlanning}
        onRelationBegin={beginRelationPlacement}
        onRelationPreview={previewRelationPlacementTarget}
        onRelationCommit={commitRelationPlacementTarget}
        onRelationCancel={cancelRelationPlacement}
        relationPlacementActive={relationPlacement.phase === 'placing'}
        relationPlacementCandidate={relationPlacement.phase === 'placing' ? relationPlacement.candidate : null}
        relationPlacementOutcome={relationPlacementOutcome}
      /></Suspense>
      return (
        <ProcessModuleAdapter visibility={visibility} list={processList} detail={processDetail} detailVisible={workspaceController.state.session.openDetails.includes('processes')} onDetailWidthTransition={(visible) => requestWorkbenchDetailForWidth('processes', visible)} onListRowNavigate={(rowId) => selectProcessFromList(rowId)} listWidthPx={workbenchListWidths.processes ?? null} onListWidthChange={(width) => updateWorkbenchListWidth('processes', width)} onListWidthCommit={(width) => commitWorkbenchListWidth('processes', width)} />
      )
    },
    'management-methods': (visibility) => {
      if (activeWorkspaceVersion?.kind === 'draft') return <section className="scenario-methods-entry">
        <h2>草稿・{activeWorkspaceVersion.name}</h2>
        <button onClick={() => setScenarioPanel({ versionId: activeWorkspaceVersion.id })}>開啟草稿管理辦法</button>
        <button onClick={() => setScenarioPanel({ versionId: activeWorkspaceVersion.id, compare: true })}>比較</button>
      </section>
      const context = workspaceController.state.session.panels['management-methods']?.context
      const detailVisible = workspaceController.state.session.openDetails.includes('management-methods')
      const selectManagementMethod = (methodId: string, view?: 'draft' | 'readable') => {
        const nextContext = { ...(context ?? { methodId: null, view: 'list' as const, query: '', chapter: null }), methodId, view: view ?? 'draft', chapter: null }
        if (context?.methodId === methodId && detailVisible) return workspaceController.requestWorkspaceDetailTransition('management-methods', { visible: false })
        return workspaceController.requestWorkspaceDetailTransition('management-methods', { visible: true, context: nextContext })
      }
      const list = <Suspense fallback={<InlineSpinner />}><ManagementMethodListPage
        visibility={visibility}
        workspaceMutationAllowed={workspaceMutationAllowed}
        initialQuery={context?.query ?? workspaceModuleQueries.managementMethods}
        onQueryChange={(query) => {
          setWorkspaceModuleQueries((current) => ({ ...current, managementMethods: query }))
          workspaceController.updatePanelContext('management-methods', { ...(context ?? { methodId: null, view: 'list' as const, query: '', chapter: null }), query })
        }}
        onOpen={(methodId, view) => { void selectManagementMethod(methodId, view) }}
        onSelectMethod={selectManagementMethod}
      /></Suspense>
      const detail = context?.methodId && context.view !== 'list' ? <Suspense fallback={<InlineSpinner />}><ManagementMethodDocumentPage
        methodId={context.methodId}
        initialView={context.view}
        initialChapter={context.chapter}
        state={currentState}
        organizationVersionId={activeVersionId}
        onClose={() => { void workspaceController.requestWorkspaceDetailTransition('management-methods', { visible: false }) }}
        visibility={visibility}
        workspaceMutationAllowed={workspaceMutationAllowed}
        requestCloseGuardRegistration={registerManagementMethodCloseGuard}
        onViewChange={(view) => workspaceController.updatePanelContext('management-methods', { ...context, view })}
        onChapterChange={(chapter) => workspaceController.updatePanelContext('management-methods', { ...context, chapter })}
      /></Suspense> : null
      return <ManagementMethodModuleAdapter mode={context?.view ?? 'list'} visibility={visibility} list={list} detail={detail} detailVisible={detailVisible} onDetailWidthTransition={(visible) => requestWorkbenchDetailForWidth('management-methods', visible)} onListRowNavigate={(rowId) => selectManagementMethod(rowId, context?.view === 'readable' ? 'readable' : 'draft')} listWidthPx={workbenchListWidths['management-methods'] ?? null} onListWidthChange={(width) => updateWorkbenchListWidth('management-methods', width)} onListWidthCommit={(width) => commitWorkbenchListWidth('management-methods', width)} />
    },
    'role-risks': (visibility) => {
      const context = workspaceController.state.session.panels['role-risks']?.context
      const detailVisible = workspaceController.state.session.openDetails.includes('role-risks')
      const selectedRule = context?.ruleId ? roleCombinationRiskRules.find((rule) => rule.id === context.ruleId) ?? null : null
      const selectRule = (ruleId: string) => {
        const nextContext = { ...(context ?? { ruleId: null, employeeId: null }), ruleId }
        if (context?.ruleId === ruleId && detailVisible) return workspaceController.requestWorkspaceDetailTransition('role-risks', { visible: false })
        return workspaceController.requestWorkspaceDetailTransition('role-risks', { visible: true, context: nextContext })
      }
      const detail = <RoleRiskDetail rule={selectedRule} roles={roles} onClose={() => { void workspaceController.requestWorkspaceDetailTransition('role-risks', { visible: false }) }} />
      const list = <RoleCombinationRiskPanel
        roles={roles}
        rules={roleCombinationRiskRules}
        selectedRuleId={context?.ruleId ?? null}
        onSelectRule={selectRule}
        onUpsert={upsertRoleRiskRule}
        onSetEnabled={setRoleRiskRuleEnabled}
        onDelete={deleteRoleRiskRule}
        editingEnabled={workspaceMutationAllowed}
        requestCloseGuardRegistration={registerRiskCloseGuard}
      />
      return <RoleRiskModuleAdapter visibility={visibility} list={list} detail={detail} detailVisible={detailVisible} onDetailWidthTransition={(visible) => requestWorkbenchDetailForWidth('role-risks', visible)} onListRowNavigate={(rowId) => selectRule(rowId)} listWidthPx={workbenchListWidths['role-risks'] ?? null} onListWidthChange={(width) => updateWorkbenchListWidth('role-risks', width)} onListWidthCommit={(width) => commitWorkbenchListWidth('role-risks', width)} />
    },
    governance: (visibility) => <GovernanceModuleAdapter visibility={visibility}><Suspense fallback={<InlineSpinner />}><GovernanceCenter
        employees={employees}
        departments={departments}
        roles={roles}
        currentOrganizationVersionId={workspaceIndex?.currentVersionId ?? null}
        currentOrganizationRevision={isDirty ? null : currentWorkspaceVersion(workspaceIndex)?.revision ?? null}
        visibility={visibility}
        workspaceMutationAllowed={workspaceMutationAllowed}
        refreshToken={governanceRefreshToken}
        onChanged={() => setGovernanceRefreshToken((value) => value + 1)}
        onOpenEmployee={openEmployeeFromGovernance}
        initialSection={workspaceController.state.session.panels.governance?.context.section ?? 'identity'}
        onSectionChange={(section) => workspaceController.updatePanelContext('governance', { section })}
      /></Suspense></GovernanceModuleAdapter>,
  }

  const openPanels = workspaceController.state.route.openPanels
  const workspaceNavigation = <WorkspaceLauncher
    moduleAllowed={moduleId => moduleId === 'governance'
      ? permissionAllows('orgmaster.governance.manage') || permissionAllows('orgmaster.governance.publish') || permissionAllows('orgmaster.governance.simulate')
      : moduleId !== 'management-methods' || permissionAllows('orgmaster.management_method.read_readable') || permissionAllows('orgmaster.management_method.read_draft') || permissionAllows('orgmaster.management_method.create')}
    openPanels={openPanels}
    closePendingModuleId={workspaceController.state.session.closePendingModuleId}
    onOpenModule={(moduleId) => {
      if (openPanels.includes(moduleId)) {
        void workspaceController.requestWorkspacePanelClose(moduleId)
        return
      }
      workspaceController.openOrFocus(moduleId)
    }}
    disabled={workspaceHydration.kind !== 'ready'}
  />
  const renderGlobalOverlay = (node: ReactNode) => <WorkspacePortal scope="global">{node}</WorkspacePortal>

  return (
    <WorkspaceOverlayProvider>
      <div className={`app-shell${dutyConfigurationActive ? ' is-duty-configuration' : ''}${dutyConfigurationActive && !dutyConfigurationWritable ? ' is-duty-configuration-readonly' : ''}`}>
      <WorkspaceShell
        controller={workspaceController}
        hydration={workspaceHydration}
        mobileSingleSurface={!workspaceCompositionCapability.canCompose}
        workspaceNavigation={workspaceNavigation}
        onRetry={() => {
          if (workspaceHydration.kind === 'conflict' && isDirty && !window.confirm('重新載入會捨棄目前尚未儲存的內容，確定繼續？')) return
          setWorkspaceHydrationRetry((value) => value + 1)
        }}
        onDownloadRecoveryCopy={saveDocumentCopy}
        onSwitchToCurrent={() => {
          const currentVersionId = workspaceIndex?.currentVersionId
          if (currentVersionId) void switchWorkspaceVersion(currentVersionId)
        }}
        header={<Toolbar
          employeeById={employeeById}
          members={positionViews}
          employees={employees}
          departments={departments}
          organizationLevels={organizationLevels}
          searchFocusToken={searchFocusToken}
          onSearchSelect={(positionId) => {
            workspaceController.openOrFocus('organization')
            workspaceController.setSharedSelection({ kind: 'position', id: positionId }, 'global-search')
            showSelected(positionId, false)
          }}
          isDirty={isDirty}
          savedAt={savedAt}
          persistenceKind={persistenceKind}
          autoSavePending={autoSavePending}
          autoSaveError={autoSaveError}
          saveTracking={saveTracking}
          onStopTracking={stopPendingTracking}
           onSave={saveDocument}
           onSaveCopy={saveDocumentCopy}
           onBackup={backupDocument}
           workspaceMutationAllowed={workspaceMutationAllowed}
           versionMutationAllowed={versionMutationAllowed}
          workspaceBusy={workspaceBusy}
          versions={workspaceIndex?.versions ?? []}
          activeVersionId={activeVersionId}
          workspaceMode={workspaceMode}
          onSelectVersion={(versionId) => { void switchWorkspaceVersion(versionId) }}
           onOpenWorkspace={() => setWorkspaceDrawer('versions')}
          onToggleCurrentMaintenance={() => { void toggleCurrentMaintenance() }}
        />}
        renderPanel={(moduleId, visibility) => renderWorkspacePanel(moduleId, visibility, panelRenderers)}
      />
      {workspaceLayoutNotice && renderGlobalOverlay(<div className="workspace-layout-notice" role="status">{workspaceLayoutNotice}</div>)}

      {dutyEditDialog === 'create' && renderGlobalOverlay(<DutyEditDialog onCancel={() => setDutyEditDialog(null)} onSave={saveNewDuty} />)}
      {dutyDeleteDialog && selectedDutyForConfiguration && renderGlobalOverlay(<DutyDeleteDialog dutyTitle={selectedDutyForConfiguration.title} relationCount={currentState.dutyPositionRelations.filter((relation) => relation.dutyId === selectedDutyForConfiguration.id).length} onCancel={() => setDutyDeleteDialog(false)} onConfirm={() => {
        const result = runDutyConfigurationCommand({ type: 'DELETE_DUTY', dutyId: selectedDutyForConfiguration.id })
        if (result?.status === 'applied') {
          setDutyDeleteDialog(false)
           workspaceController.setDetailVisibility('duties', false)
          const next = { ...effectiveDutyConfigurationLocation, active: dutyConfigurationActive, dutyId: null, lane: null, focusPositionId: null, sourceRelationId: null }
          setDutyConfigurationLocation(next)
          const current = workspaceController.state.session.panels.duties?.context
          if (current) workspaceController.updatePanelContext('duties', { ...current, dutyId: null, lane: null, focusPositionId: null, sourceRelationId: null })
        }
      }} />)}

      {directoryDialog?.type === 'add-employee' && (
        renderGlobalOverlay(<AddEmployeeDialog
          departments={departments}
          onClose={() => setDirectoryDialog(null)}
          onSubmit={createEmployee}
        />)
      )}

      {directoryDialog?.type === 'add-department' && (
        renderGlobalOverlay(<AddDepartmentDialog
          departments={departments}
          onClose={() => setDirectoryDialog(null)}
          onSubmit={createDepartment}
        />)
      )}

      {directoryDialog?.type === 'edit-employee' && dialogEmployee && (
        renderGlobalOverlay(<EditEmployeeDialog
          employee={dialogEmployee}
          departments={departments}
          onClose={() => setDirectoryDialog(null)}
          onSubmit={(name, departmentIds, status) => { void updateEmployee(dialogEmployee.id, name, departmentIds, status) }}
        />)
      )}

      {directoryDialog?.type === 'edit-department' && dialogDepartment && (
        renderGlobalOverlay(<EditDepartmentDialog
          department={dialogDepartment}
          departments={departments}
          onClose={() => setDirectoryDialog(null)}
          onSubmit={(name, parentId) => updateDepartment(dialogDepartment.id, name, parentId)}
        />)
      )}

      {directoryDialog?.type === 'delete-employee' && dialogEmployee && (
        renderGlobalOverlay(<DeleteEmployeeDialog
          employee={dialogEmployee}
          assignmentCount={positionViews.filter((member) => (
            member.activeAssignments.some((assignment) => assignment.employeeId === dialogEmployee.id)
          )).length}
          onClose={() => setDirectoryDialog(null)}
          onConfirm={() => deleteEmployee(dialogEmployee.id)}
        />)
      )}

      {directoryDialog?.type === 'delete-department' && dialogDepartment && (
        renderGlobalOverlay(<DeleteDepartmentDialog
          department={dialogDepartment}
          departments={departments}
          employeeCount={employees.filter((employee) => employee.departmentIds.includes(dialogDepartment.id)).length}
          positionCount={positions.filter((position) => position.status === 'active' && position.departmentId === dialogDepartment.id).length}
          issue={inspectorIssue?.target === 'delete' ? inspectorIssue : null}
          onClose={() => setDirectoryDialog(null)}
          onConfirm={(replacementDepartmentId) => deleteDepartment(dialogDepartment.id, replacementDepartmentId)}
        />)
      )}

      {deleteOpen && selected && (
        renderGlobalOverlay(<div className="dialog-backdrop" role="presentation" onMouseDown={() => setDeleteOpen(false)}>
          <section className="dialog" role="dialog" aria-modal="true" aria-labelledby="delete-title" onMouseDown={(event) => event.stopPropagation()}>
            <div className="dialog__icon dialog__icon--danger"><AlertTriangle size={22} /></div>
            <div className="dialog__content">
              <h2 id="delete-title">刪除「{selected.title}」？</h2>
              {inspectorIssue?.target === 'delete' && <p className="dialog-field__help is-error" role="alert">{inspectorIssue.message}</p>}
              {selectedChildCount > 0 ? (
                <p>此職位有 {selectedChildCount} 個直接子職位。請選擇要保留子職位，還是刪除整個分支。</p>
              ) : (
                <p>此操作會移除職位；員工仍保留在清單，可使用 Ctrl+Z 復原。</p>
              )}
            </div>
            <div className="dialog__actions">
              <button type="button" className="button-secondary" onClick={() => setDeleteOpen(false)}>取消</button>
              {selectedChildCount > 0 && (
                <button type="button" className="button-secondary" onClick={() => confirmDelete('promote')}>只刪職位，子職位上移</button>
              )}
              <button type="button" className="button-danger" onClick={() => confirmDelete('branch')}>
                <Trash2 size={16} />
                {selectedChildCount > 0 ? '刪除整個分支' : '刪除職位'}
              </button>
            </div>
          </section>
        </div>)
      )}

      {workspaceDrawer && workspaceIndex && (
        renderGlobalOverlay(<VersionWorkspacePanel
          versions={workspaceIndex.versions}
          activeVersionId={activeVersionId}
          onSelect={(versionId) => { void switchWorkspaceVersion(versionId) }}
          onCreate={(sourceVersionId, name) => { void createDraft(sourceVersionId, name) }}
          onRename={(versionId, name) => { void updateWorkspaceEntry(versionId, 'rename', name) }}
          onArchive={(versionId) => { void updateWorkspaceEntry(versionId, 'archive') }}
          onRestore={(versionId) => { void updateWorkspaceEntry(versionId, 'restore') }}
          onEnterCurrentMaintenance={enterCurrentMaintenance}
          onCompare={activeWorkspaceVersion?.kind === 'draft' ? () => {
            setWorkspaceDrawer(null)
            setScenarioPanel({ versionId: activeWorkspaceVersion.id, compare: true })
          } : undefined}
          onClose={() => { pendingDraftDutyRef.current = null; setWorkspaceDrawer(null) }}
          focusDraftName={workspaceDrawer === 'draft'}
          busy={workspaceBusy}
          mutationAllowed={versionMutationAllowed}
        />)
      )}

      {scenarioPanel && scenarioPanel.versionId === activeWorkspaceVersion?.id && !scenarioPanel.compare && (
        <Suspense fallback={<InlineSpinner />}><ScenarioMethodsPanel key={scenarioPanel.versionId} versionId={scenarioPanel.versionId} name={activeWorkspaceVersion.name}
          initialMethodId={scenarioPanel.methodId} state={currentState} editable={workspaceMutationAllowed}
          onChanged={() => setMethodRefresh(n => n + 1)} onClose={() => setScenarioPanel(null)} /></Suspense>
      )}
      {scenarioPanel?.compare && scenarioPanel.versionId === activeWorkspaceVersion?.id && workspaceIndex && (
        <ScenarioComparisonDialog versionId={scenarioPanel.versionId} versionName={activeWorkspaceVersion.name}
          draft={currentState}
          selectedId={comparisonSelection?.versionId === scenarioPanel.versionId ? comparisonSelection.row : null}
          onSelect={row => setComparisonSelection({ versionId: scenarioPanel.versionId, row })}
          onLocate={(target, row) => {
            setComparisonSelection({ versionId: scenarioPanel.versionId, row, target })
            openDutyMapPage()
            setScenarioPanel(null)
          }}
          onClose={() => { setScenarioPanel(null); setComparisonSelection(null) }} />
      )}

      </div>
    </WorkspaceOverlayProvider>
  )
}

export function AppEntry() {
  const { state } = useOrgMasterPermissions()
  // The provider hides and disables the existing tree during revalidation.
  // Retain only its route, never a projection or a grant from the previous check.
  const pathname = typeof window !== 'undefined' ? window.location.pathname : '/'
  const current = state.kind === 'ready' ? appEntryRoute(pathname, state.projection.management) : null
  const [mountedRoute, setMountedRoute] = useState(current)
  if (current && current !== mountedRoute) setMountedRoute(current)
  if (state.kind === 'unauthenticated') return null
  const route = current ?? mountedRoute
  if (!route) return null
  if (route === 'administration') return <Suspense fallback={<InlineSpinner />}><AdministrationPage /></Suspense>
  if (route === 'fms-role-assignments') return <Suspense fallback={<InlineSpinner />}><FmsRoleAssignmentWorkspace /></Suspense>
  if (route === 'fms-catalog-activation') return <Suspense fallback={<InlineSpinner />}><FmsCatalogActivationWorkspace /></Suspense>
  return <ProtectedApp />
}

export default function App() {
  return <AuthGate><OrgMasterPermissionProvider><AppEntry /></OrgMasterPermissionProvider></AuthGate>
}
