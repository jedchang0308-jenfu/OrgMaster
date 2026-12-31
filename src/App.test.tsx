/** @vitest-environment jsdom */
import { act, type ComponentProps, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { ReactFlowProvider } from '@xyflow/react'
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest'
import App from './App'
import { GlobalOverlayHost } from './components/workspace/WorkspaceOverlayHosts'
import type { WorkspaceShell } from './components/workspace/WorkspaceShell'
import { createOrgDocumentFile } from './documentStorage'
import { buildDutyMapProjection } from './dutyMap'
import { dutyMapClient } from './dutyMapClient'
import { scenarioMethodsClient } from './scenarioMethods'
import * as storage from './serverWorkspaceStorage'
import { screenshotOrganizationState } from './screenshotData'
import type { OrgDirectoryState } from './types'
import type { OrgWorkspaceVersionSummary, WorkspaceDocumentResult } from './versionWorkspace'

vi.mock('./auth/AuthGate', () => ({ AuthGate: ({ children }: { children: ReactNode }) => children, useAuthSession: () => null }))
vi.mock('./auth/OrgMasterPermissionProvider', () => ({
  OrgMasterPermissionProvider: ({ children }: { children: ReactNode }) => children,
  useOrgMasterPermissions: () => ({
    state: { kind: 'ready', projection: { management: { workspaceAccess: true, administrationAccess: false } } },
    allows: (permission: string) => permission === 'orgmaster.governance.manage',
  }),
}))
vi.mock('./workspace/serverSynchronization', () => ({ startWorkspaceSynchronization: () => () => undefined }))
vi.mock('./workspace/workbenchPreferenceClient', () => ({ loadWorkbenchPreferences: async () => ({ listWidths: {} }), saveWorkbenchListWidth: vi.fn() }))
let panel: 'duties' | 'positions' = 'duties'
vi.mock('./components/workspace/WorkspaceShell', () => ({
  WorkspaceShell: ({ header, hydration, renderPanel }: ComponentProps<typeof WorkspaceShell>) =>
    <>{header}{hydration.kind === 'ready' && renderPanel(panel, 'active')}<GlobalOverlayHost /></>,
}))

const groupId = 'purchase'
function state(title: string): OrgDirectoryState {
  const org = structuredClone(screenshotOrganizationState)
  const departmentId = org.departments[0].id
  return { ...org, dutyMap: { schemaVersion: 1, companyName: '公司',
    groups: [{ id: groupId, departmentId, title, order: 0 }], memberships: [], chapterLinks: [], methodLinks: [],
    flywheels: [], relationships: [], sourceBindings: [], departmentLayout: [{ departmentId, side: 'right', order: 0 }],
  } }
}
function stored(kind: 'current' | 'draft', title: string): WorkspaceDocumentResult {
  const version: OrgWorkspaceVersionSummary = {
    id: kind, kind, name: kind === 'current' ? '現行版' : '採購試排', status: 'active', revision: kind + '-r1',
    basedOnVersionId: kind === 'draft' ? 'current' : null, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', archivedAt: null,
  }
  return { version, document: createOrgDocumentFile(state(title), kind === 'draft' ? 'draft' : 'document') }
}
let host: HTMLDivElement, root: Root
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Unexpected network access') }))
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: ['(hover: hover)', '(pointer: fine)'].includes(query),
    addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  localStorage.clear()
  sessionStorage.clear()
  window.history.replaceState({}, '', '/?panels=duties&focus=duties&dutyView=map')
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  panel = 'duties'
  host.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

async function mount(initialState?: OrgDirectoryState) {
  const records: Record<string, WorkspaceDocumentResult> = { current: stored('current', '現行採購'), draft: stored('draft', '方案採購') }
  if (initialState) records.current.document = createOrgDocumentFile(initialState, 'document')
  vi.spyOn(storage, 'loadWorkspaceIndex').mockResolvedValue({ status: 'loaded', value: {
    app: 'OrgMaster', workspaceVersion: 1, currentVersionId: 'current', manifestRevision: 'm1', versions: Object.values(records).map(r => r.version),
  } })
  const load = vi.spyOn(storage, 'loadWorkspaceVersion').mockImplementation(async id => ({ status: 'loaded', value: structuredClone(records[id]) }))
  const save = vi.spyOn(storage, 'saveWorkspaceDocument').mockImplementation(async (id, document) => {
    const version = { ...records[id].version, revision: records[id].version.revision + '-saved' }
    records[id] = { version, document: structuredClone(document) }
    return { status: 'loaded', value: structuredClone(records[id]) }
  })
  vi.spyOn(dutyMapClient, 'get').mockImplementation(async id => {
    const { document, version } = records[id!]
    return buildDutyMapProjection(document.state, {
      versionId: version.id, versionName: version.name, versionKind: version.kind, revision: version.revision,
    }, [], false)
  })
  const methods = vi.spyOn(scenarioMethodsClient, 'compare').mockResolvedValue({ current: records.current.document.state, view: {
    versionId: 'draft', versionName: '採購試排', revision: 's1', baselineAt: '2026-12-01T00:00:00Z',
    baselineStatus: 'fixed', orgBaseline: state('原始採購'), methods: [], canCreate: false, canInitialize: false,
  } })
  await act(async () => root.render(<ReactFlowProvider><App /></ReactFlowProvider>))
  return { save, load, methods, records }
}

function button(name: string, container: ParentNode = host) {
  const result = [...container.querySelectorAll('button')].find(b => (b.getAttribute('aria-label') ?? b.textContent) === name)
  if (!result) throw Error('找不到按鈕 ' + name)
  return result
}
async function click(name: string, container?: ParentNode) {
  await act(async () => button(name, container).click())
}
const group = () => host.querySelector<HTMLButtonElement>('[data-duty-map-node="group:purchase"] [role="treeitem"]')!
const versionPicker = () => host.querySelector<HTMLSelectElement>('select[aria-label="切換組織版本"]')!
async function selectDraft() {
  await act(async () => { const picker = versionPicker(); picker.value = 'draft'; picker.dispatchEvent(new Event('change', { bubbles: true })) })
}
async function rename(title: string) {
  await act(async () => group().dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
  const input = host.querySelector<HTMLInputElement>('input[aria-label="編輯職掌名稱"]')!
  await act(async () => {
    input.value = title
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  })
  expect(group().textContent).toBe(title)
}
const failure = { status: 'failed' as const, statusCode: 503, message: '暫時無法儲存' }

it('未選職位時，名錄只在可編輯狀態新增根職位，沿用首個部門與最高層級且不自動任用', async () => {
  panel = 'positions'
  window.history.replaceState({}, '', '/?panels=positions&focus=positions')
  const initial = { ...state('職位'), employees: [], assignments: [], positions: [], members: [] }
  const { records } = await mount(initial)
  expect(host.querySelector('[aria-label="新增職位"]')).toBeNull()
  await click('修改現行版：現行版')
  await click('新增職位')
  await click('完成編輯：現行版')
  const saved = records.current.document.state
  expect(saved.positions).toHaveLength(1)
  expect(saved.positions[0]).toMatchObject({
    parentPositionId: null, title: '新職位', departmentId: initial.departments[0].id,
    organizationLevelId: [...initial.organizationLevels].sort((a, b) => a.order - b.order)[0].id,
  })
  expect(saved.roles.find(role => role.id === saved.positions[0].roleId)?.name).toBe('新職位')
  expect(saved.assignments).toEqual([])
})

it('現行版完成編輯須等候保存，失敗保留輸入，重試成功後返回唯讀', async () => {
  const { save, records } = await mount()
  await click('修改現行版：現行版')
  await rename('現行採購核對')
  let fail!: () => void
  save.mockImplementationOnce(() => new Promise(resolve => { fail = () => resolve(failure) }))
  await click('完成編輯：現行版')
  expect(button('完成編輯：現行版').getAttribute('aria-pressed')).toBe('true')
  expect(save).toHaveBeenCalledExactlyOnceWith('current', expect.objectContaining({ kind: 'document' }), 'current-r1', 'current-maintenance')
  await act(async () => fail())
  expect(button('儲存與備份').textContent).toContain('儲存失敗')
  expect(group().textContent).toBe('現行採購核對')
  expect(records.current.document.state.dutyMap!.groups[0].title).toBe('現行採購')
  await click('儲存與備份')
  const retry = host.querySelector('[role="menu"]')!
  await act(async () => [...retry.querySelectorAll('button')].find(b => b.textContent?.includes('重試儲存'))!.click())
  expect(button('儲存與備份').textContent).toBe('已存至現行版')
  expect(records.current.document.state.dutyMap!.groups[0].title).toBe('現行採購核對')
  await rename('現行採購覆核')
  await click('完成編輯：現行版')
  expect(button('修改現行版：現行版').getAttribute('aria-pressed')).toBe('false')
  expect(save).toHaveBeenCalledTimes(3)
  expect(save).toHaveBeenLastCalledWith('current', expect.objectContaining({ kind: 'document' }), 'current-r1-saved', 'current-maintenance')
  expect(records.current.document.state.dutyMap!.groups[0].title).toBe('現行採購覆核')
  expect(records.draft.document.state.dutyMap!.groups[0].title).toBe('方案採購')
  expect(fetch).not.toHaveBeenCalled()
})

it('返回現行版時草稿儲存失敗會留在原地，成功後可重開三方比較並從圖返回原列', async () => {
  if (!HTMLDialogElement.prototype.showModal) {
    Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value() { this.open = true } })
    onTestFinished(() => { Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal') })
  }
  const { save, load, methods, records } = await mount()
  await selectDraft()
  await rename('草稿採購核對')
  const previousReads = load.mock.calls.length
  save.mockResolvedValueOnce(failure)
  await click('返回現行版')
  expect(load).toHaveBeenCalledTimes(previousReads)
  expect(versionPicker().value).toBe('draft')
  expect(button('儲存與備份').textContent).toContain('儲存失敗')
  expect(group().textContent).toBe('草稿採購核對')
  await click('返回現行版')
  expect(versionPicker().value).toBe('current')
  expect(group().textContent).toBe('現行採購')
  expect(records.current.version.revision).toBe('current-r1')
  expect(save.mock.calls.map(([id, doc, revision, mode]) => [id, doc.kind, revision, mode])).toEqual([
    ['draft', 'draft', 'draft-r1', 'draft-edit'], ['draft', 'draft', 'draft-r1', 'draft-edit'],
  ])
  await selectDraft()
  expect(group().textContent).toBe('草稿採購核對')
  await click('比較')
  const comparison = () => host.querySelector<HTMLDialogElement>('dialog[open][aria-label="比較組織草稿"]')!
  const row = comparison().querySelector<HTMLButtonElement>('button[aria-pressed="false"]')!
  expect(row.textContent).toContain('草稿採購核對')
  const values = row.closest('li')!.querySelectorAll('dd')
  expect([...values].map(dd => dd.textContent)).toEqual(['大項名稱：原始採購', '大項名稱：草稿採購核對', '大項名稱：現行採購'])
  await act(async () => row.click())
  expect(comparison()).toBeNull()
  expect(group().getAttribute('aria-selected')).toBe('true')
  await click('返回差異清單')
  expect(comparison().querySelector('[aria-pressed="true"]')?.textContent).toBe(row.textContent)
  await click('關閉', comparison())
  expect(comparison()).toBeNull()
  expect(methods.mock.calls.map(([id]) => id)).toEqual(['draft', 'draft'])
  expect(save).toHaveBeenCalledTimes(2)
  expect(fetch).not.toHaveBeenCalled()
})
