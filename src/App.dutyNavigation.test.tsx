/** @vitest-environment jsdom */
import { act, type ComponentProps, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { ReactFlowProvider } from '@xyflow/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DutyMindMapProps } from './components/DutyMindMap'
import type { Toolbar } from './components/Toolbar'
import type { VersionWorkspacePanel } from './components/VersionWorkspacePanel'
import type { DirectoryDetailPanel } from './components/DirectoryDetailPanel'
import type { OrganizationCommand, OrganizationCommandResult } from './organizationCommands'
import type { OrgDirectoryState } from './types'
import type { WorkspaceController } from './workspace/useWorkspaceController'
import type { WorkspaceModuleId } from './workspace/types'
import { createOrgDocumentFile } from './documentStorage'
import { screenshotOrganizationState } from './screenshotData'
import { DEFAULT_DUTY_MAP_VIEW } from './dutyMap'
import type { DutyMapViewState } from './dutyMap'
import type { OrgWorkspaceIndex, OrgWorkspaceVersionSummary } from './versionWorkspace'

type MapProps = Omit<DutyMindMapProps, 'onOpenDraftWorkspace' | 'onRequestedDutyHandled'> & {
  positionState: OrgDirectoryState
  onPositionCommand?: (command: OrganizationCommand) => OrganizationCommandResult | null
  requestedDutyId?: string | null
  onRequestedDutyHandled?: (state?: DutyMapViewState) => void
  onOpenDraftWorkspace?: (dutyId?: string) => void
}
const capture = vi.hoisted(() => ({
  map: null as MapProps | null,
  maps: [] as MapProps[],
  toolbar: null as ComponentProps<typeof Toolbar> | null,
  versions: null as ComponentProps<typeof VersionWorkspacePanel> | null,
  controller: null as WorkspaceController | null,
  masterDetail: null as ComponentProps<typeof DirectoryDetailPanel> | null,
  canWrite: true,
}))
const storage = vi.hoisted(() => ({ index: vi.fn(), load: vi.fn(), create: vi.fn(), save: vi.fn(), check: vi.fn(), tracking: vi.fn() }))
vi.mock('./auth/AuthGate', () => ({ AuthGate: ({ children }: { children: ReactNode }) => children, useAuthSession: () => null }))
vi.mock('./auth/OrgMasterPermissionProvider', () => ({
  OrgMasterPermissionProvider: ({ children }: { children: ReactNode }) => children,
  useOrgMasterPermissions: () => ({
    state: { kind: 'ready', projection: { management: { crossAppOverride: false, administrationAccess: false, workspaceAccess: true } } },
    allows: () => capture.canWrite,
  }),
}))
vi.mock('./serverWorkspaceStorage', () => ({
  workspaceSaveTracking: storage.tracking, checkPendingWorkspaceSave: storage.check,
  loadWorkspaceIndex: storage.index, loadWorkspaceVersion: storage.load,
  createWorkspaceDraft: storage.create, saveWorkspaceDocument: storage.save, updateWorkspaceEntryClient: vi.fn(),
}))
vi.mock('./workspace/serverSynchronization', () => ({ startWorkspaceSynchronization: () => () => undefined }))
vi.mock('./workspace/workbenchPreferenceClient', () => ({ loadWorkbenchPreferences: async () => ({ listWidths: {} }), saveWorkbenchListWidth: vi.fn() }))
vi.mock('./components/DutyMindMap', () => ({ DutyMindMap: (props: MapProps) => { capture.map = props; capture.maps.push(props); return <div data-map-version={props.versionId} /> } }))
vi.mock('./components/Toolbar', () => ({ Toolbar: (props: ComponentProps<typeof Toolbar>) => { capture.toolbar = props; return null } }))
vi.mock('./components/VersionWorkspacePanel', () => ({ VersionWorkspacePanel: (props: ComponentProps<typeof VersionWorkspacePanel>) => { capture.versions = props; return null } }))
vi.mock('./components/DirectoryDetailPanel', () => ({ DirectoryDetailPanel: (props: ComponentProps<typeof DirectoryDetailPanel>) => { capture.masterDetail = props; return null } }))
vi.mock('./components/workspace/adapters/MasterDataModuleAdapter', () => ({ MasterDataModuleAdapter: ({ detail }: { detail: ReactNode }) => detail }))
vi.mock('./components/workspace/WorkspaceOverlayHosts', () => ({ WorkspaceOverlayProvider: ({ children }: { children: ReactNode }) => children, WorkspacePortal: ({ children }: { children: ReactNode }) => children }))
vi.mock('./components/workspace/WorkspaceShell', () => ({ WorkspaceShell: ({ controller, hydration, header, renderPanel }: {
  controller: WorkspaceController; hydration: { kind: string }; header: ReactNode; renderPanel: (id: WorkspaceModuleId, visibility: 'active') => ReactNode
}) => { capture.controller = controller; return <>{header}{hydration.kind === 'ready' && controller.state.route.openPanels.filter(id => id !== 'organization').map(id => <div key={id}>{renderPanel(id, 'active')}</div>)}</> } }))

import App from './App'

const summary = (id: string, kind: 'current' | 'draft', status: 'active' | 'archived' = 'active'): OrgWorkspaceVersionSummary => ({
  id, kind, status, name: kind === 'current' ? '現行版' : id, basedOnVersionId: kind === 'draft' ? 'current' : null,
  createdAt: '2026-11-30T00:00:00Z', updatedAt: '2026-11-30T00:00:00Z', archivedAt: status === 'archived' ? '2026-11-30T00:00:00Z' : null, revision: id + '-r1',
})
const current = summary('current', 'current'), draft = summary('draft', 'draft'), archived = summary('archived', 'draft', 'archived')
const index: OrgWorkspaceIndex = { app: 'OrgMaster', workspaceVersion: 1, currentVersionId: current.id, manifestRevision: 'm1', versions: [current, draft, archived] }
const state = (title: string): OrgDirectoryState => ({ ...screenshotOrganizationState, duties: [{ id: 'shared', title, description: null }], dutyPositionRelations: [] })
const loaded = (version: OrgWorkspaceVersionSummary, documentState = state(version.id)) => ({ status: 'loaded' as const, value: { version, document: createOrgDocumentFile(documentState, version.kind === 'current' ? 'document' : 'draft') } })
let root: Root, host: HTMLDivElement
async function render(url = '/?panels=duties&dutyView=map&duty=shared') {
  window.history.replaceState({}, '', url)
  host = document.createElement('div'); document.body.append(host); root = createRoot(host)
  await act(async () => root.render(<ReactFlowProvider><App /></ReactFlowProvider>))
}
async function selectVersion(id: string) { await act(async () => capture.toolbar!.onSelectVersion!(id)) }
beforeEach(() => {
  vi.clearAllMocks(); localStorage.clear(); sessionStorage.clear()
  capture.map = null; capture.maps = []; capture.versions = null; capture.canWrite = true
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(hover: hover)' || query === '(pointer: fine)', addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  Object.defineProperty(window, 'innerWidth', { value: 1440, configurable: true })
  storage.tracking.mockResolvedValue('')
  storage.index.mockResolvedValue({ status: 'loaded', value: index })
  storage.load.mockImplementation(async (id: string) => loaded(index.versions.find(version => version.id === id)!))
  storage.create.mockResolvedValue({ status: 'loaded', value: { workspace: index, createdVersionId: draft.id } })
})
afterEach(async () => { if (root) await act(async () => root.unmount()); host?.remove(); vi.unstubAllGlobals() })

describe('App duty navigation handoff', () => {
  it('hydrates the selected version before delivering the duty, consumes once and permits the same ID again', async () => {
    sessionStorage.setItem('orgmaster.workspace.active-version.v1', draft.id)
    await render('/?mode=duty-config&duty=shared&lane=review')
    expect(capture.maps.every(props => props.versionId === draft.id && props.positionState.duties[0].title === 'draft')).toBe(true)
    expect(capture.map!.requestedDutyId).toBe('shared')
    const oldContextChange = capture.map!.onContextChange
    await act(async () => capture.map!.onRequestedDutyHandled!())
    expect(capture.map!.requestedDutyId).toBeNull()
    expect(new URLSearchParams(location.search).has('duty')).toBe(false)
    await act(async () => oldContextChange({ ...DEFAULT_DUTY_MAP_VIEW, showMethods: false }))
    expect(capture.map!.requestedDutyId).toBeNull()
    await act(async () => capture.controller!.openOrFocus('duties', { ...capture.controller!.state.session.panels.duties!.context, dutyId: 'shared' }, 'cross-panel'))
    expect(capture.map!.requestedDutyId).toBe('shared')
    const revealed = { ...capture.map!.context, selectedNode: { kind: 'duty' as const, id: 'shared' }, showMethods: false }
    await act(async () => capture.map!.onRequestedDutyHandled!(revealed))
    expect(capture.map!.requestedDutyId).toBeNull()
    expect(capture.map!.context).toMatchObject(revealed)
    expect(capture.controller!.state.route.openPanels).toEqual(['organization', 'duties'])
  })

  it.each(['select', 'create'] as const)('continues the same duty after %s loads a draft, with target data and mapState', async action => {
    await render()
    const mapState = { ...DEFAULT_DUTY_MAP_VIEW, showMethods: false, level: 'duties' as const }
    await act(async () => capture.map!.onContextChange(mapState))
    await act(async () => capture.map!.onRequestedDutyHandled!())
    await act(async () => capture.map!.onOpenDraftWorkspace!('shared'))
    let resolve!: (value: ReturnType<typeof loaded>) => void
    storage.load.mockImplementationOnce(() => new Promise(done => { resolve = done }))
    await act(async () => action === 'select' ? capture.versions!.onSelect(draft.id) : capture.versions!.onCreate(current.id, 'new draft'))
    expect(capture.map!.requestedDutyId).toBeNull()
    expect(capture.map!.onPositionCommand).toBeUndefined()
    await act(async () => resolve(loaded(draft)))
    expect(capture.map!.versionId).toBe(draft.id)
    expect(capture.map!.positionState.duties[0].title).toBe('draft')
    expect(capture.map!.requestedDutyId).toBe('shared')
    expect(capture.map!.context).toMatchObject(mapState)
    expect(capture.map!.onPositionCommand).toBeTypeOf('function')
    expect(capture.maps.filter(props => props.versionId === draft.id).every(props => props.positionState.duties[0].title === 'draft')).toBe(true)
  })

  it('retains the request on load failure, supports retry, and cancellation drops continuation', async () => {
    await render()
    await act(async () => capture.map!.onRequestedDutyHandled!())
    await act(async () => capture.map!.onOpenDraftWorkspace!('shared'))
    storage.load.mockResolvedValueOnce({ status: 'failed', message: 'load failed' })
    await act(async () => capture.versions!.onSelect(draft.id))
    expect(capture.map!.versionId).toBe(current.id)
    expect(capture.map!.requestedDutyId).toBeNull()
    await act(async () => capture.versions!.onSelect(draft.id))
    expect(capture.map!.requestedDutyId).toBe('shared')
    await selectVersion(current.id)
    await act(async () => capture.map!.onRequestedDutyHandled!())
    await act(async () => capture.map!.onOpenDraftWorkspace!('shared'))
    await act(async () => capture.versions!.onClose())
    await selectVersion(draft.id)
    expect(capture.map!.requestedDutyId).toBeNull()
  })

  it('does not deliver a duty missing from the target version or reuse old version callbacks', async () => {
    await render()
    const oldHandled = capture.map!.onRequestedDutyHandled!
    await act(async () => capture.map!.onOpenDraftWorkspace!('shared'))
    storage.load.mockResolvedValueOnce(loaded(draft, { ...state('draft'), duties: [{ id: 'draft-only', title: 'draft only', description: null }] }))
    await act(async () => capture.versions!.onSelect(draft.id))
    expect(capture.map!.requestedDutyId).toBeNull()
    await act(async () => capture.controller!.openOrFocus('duties', { ...capture.controller!.state.session.panels.duties!.context, dutyId: 'draft-only' }, 'cross-panel'))
    await act(async () => oldHandled())
    expect(capture.map!.requestedDutyId).toBe('draft-only')
  })

  it('coalesces Save clicks and checks the receipt without replacing later duty edits', async () => {
    storage.index.mockResolvedValue({ status: 'loaded', value: { ...index, actorPrincipalId: 'writer' } })
    await render()
    await selectVersion(draft.id)
    const edit = async (title: string) => act(async () => {
      expect(capture.map!.onPositionCommand!({ type: 'PATCH_DUTY', dutyId: 'shared', title })?.status).toBe('applied')
    })
    await edit('submitted')
    const saved = loaded(draft, capture.map!.positionState)
    storage.save.mockResolvedValueOnce({ status: 'failed', code: 'SAVE_PENDING', message: '待查 123' })
    await act(async () => { await Promise.all([capture.toolbar!.onSave(), capture.toolbar!.onSave()]) })
    expect(storage.save).toHaveBeenCalledTimes(1)
    expect(storage.save.mock.calls[0].at(-1)).toBe('writer')
    expect(capture.toolbar!.saveTracking).toBe('待查 123')
    await edit('new input')
    storage.check.mockResolvedValueOnce({ ...saved, recovered: true })
    await act(async () => capture.toolbar!.onSave())
    expect(storage.check).toHaveBeenCalledWith(draft.id, 'writer')
    expect(storage.save).toHaveBeenCalledTimes(1)
    await act(async () => { window.dispatchEvent(new Event('pagehide')) })
    expect(storage.save).toHaveBeenCalledTimes(1)
    expect(capture.map!.positionState.duties[0].title).toBe('new input')
    expect(capture.toolbar!.isDirty).toBe(true)
    expect(capture.toolbar!.saveTracking).toBe('')
  })

  it('keeps a read-only recovery action after reopening an unchanged draft', async () => {
    storage.index.mockResolvedValue({ status: 'loaded', value: { ...index, actorPrincipalId: 'writer' } })
    storage.tracking.mockImplementation(async id => id === draft.id ? '待查 456' : '')
    await render()
    await selectVersion(draft.id)
    expect(capture.toolbar!.saveTracking).toBe('待查 456')
    storage.check.mockResolvedValueOnce({ ...loaded(draft), recovered: true })
    await act(async () => capture.toolbar!.onSave())
    expect(storage.check).toHaveBeenCalledWith(draft.id, 'writer')
    expect(storage.save).not.toHaveBeenCalled()
    expect(capture.toolbar!.saveTracking).toBe('')
  })

  it('only grants position commands in an authorized active draft and reuses command history', async () => {
    await render()
    expect(capture.map!.onPositionCommand).toBeUndefined()
    await selectVersion(draft.id)
    const command: OrganizationCommand = { type: 'PATCH_DUTY', dutyId: 'shared', title: 'updated' }
    const staleCommand = capture.map!.onPositionCommand!
    await act(async () => { expect(staleCommand(command)?.status).toBe('applied') })
    expect(capture.map!.positionState.duties[0].title).toBe('updated')
    // Use the App's existing keyboard history path.
    await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true })))
    expect(capture.map!.positionState.duties[0].title).toBe('draft')
    await selectVersion(current.id)
    await act(async () => { expect(staleCommand(command)).toBeNull() })
    expect(capture.map!.positionState.duties[0].title).toBe('current')
    await selectVersion(archived.id)
    expect(capture.map!.onPositionCommand).toBeUndefined()
  })

  it('withholds position mutation and draft creation for a reader', async () => {
    capture.canWrite = false
    sessionStorage.setItem('orgmaster.workspace.active-version.v1', draft.id)
    await render()
    expect(capture.map!.onPositionCommand).toBeUndefined()
    expect(capture.map!.onOpenDraftWorkspace).toBeUndefined()
    expect(capture.map!.onCreateDraft).toBeUndefined()
  })

  it('enables position commands during authorized current maintenance and revokes them on exit or touch devices', async () => {
    await render()
    await act(async () => capture.toolbar!.onToggleCurrentMaintenance())
    expect(capture.toolbar!.workspaceMode).toBe('current-maintenance')
    const maintenanceCommand = capture.map!.onPositionCommand
    expect(maintenanceCommand).toBeTypeOf('function')
    await act(async () => capture.toolbar!.onToggleCurrentMaintenance())
    expect(capture.map!.onPositionCommand).toBeUndefined()
    expect(maintenanceCommand!({ type: 'PATCH_DUTY', dutyId: 'shared', title: 'blocked' })).toBeNull()
    expect(capture.map!.onOpenDraftWorkspace).toBeTypeOf('function')
    await selectVersion(draft.id)
    const command = capture.map!.onPositionCommand!
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    await act(async () => window.dispatchEvent(new Event('resize')))
    // The existing observer retains its MediaQueryList objects: resizing to
    // mobile width exercises the actual environment guard.
    Object.defineProperty(window, 'innerWidth', { value: 800, configurable: true })
    await act(async () => window.dispatchEvent(new Event('resize')))
    expect(capture.map!.onPositionCommand).toBeUndefined()
    expect(command({ type: 'PATCH_DUTY', dutyId: 'shared', title: 'blocked' })).toBeNull()
  })

  it('routes audit row clicks directly to a repeatable map request while keeping mapState', async () => {
    await render()
    await act(async () => capture.map!.onContextChange({ ...DEFAULT_DUTY_MAP_VIEW, showMethods: false }))
    await act(async () => capture.map!.onRequestedDutyHandled!())
    await act(async () => capture.map!.onNavigate!('audit'))
    const row = [...host.querySelectorAll('button')].find(button => button.textContent === 'current')!
    expect(row).toBeDefined()
    await act(async () => row.click())
    expect(capture.map!.requestedDutyId).toBe('shared')
    expect(capture.map!.context.showMethods).toBe(false)
    expect(capture.controller!.state.route.openPanels).toEqual(['duties'])
  })

  it('preserves mapState when another module opens a duty from its detail', async () => {
    await render()
    await act(async () => capture.map!.onContextChange({ ...DEFAULT_DUTY_MAP_VIEW, showMethods: false, level: 'details' }))
    await act(async () => capture.map!.onRequestedDutyHandled!())
    await act(async () => capture.controller!.openOrFocus('employees', { employeeId: screenshotOrganizationState.employees[0].id, query: '' }, 'cross-panel'))
    expect(capture.masterDetail).not.toBeNull()
    await act(async () => capture.masterDetail!.onSelectEntity!({ kind: 'duties', id: 'shared' }))
    expect(capture.map!.requestedDutyId).toBe('shared')
    expect(capture.map!.context).toMatchObject({ showMethods: false, level: 'details' })
    expect(capture.controller!.state.route.openPanels).not.toContain('organization')
  })
})
