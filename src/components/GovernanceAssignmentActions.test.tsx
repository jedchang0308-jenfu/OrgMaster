/** @vitest-environment jsdom */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { GovernanceCenter } from './GovernanceCenter'
import { createSeedDocumentV2 } from '../governance/migrateGovernanceV1ToV2'
import { readAiPdmRoleCatalog } from '../governance/aiPdmCatalog'
import type { GovernanceApiSnapshot } from '../governance/apiClient'
import type { GovernanceCommandV2 } from '../governance/types'

const mocks = vi.hoisted(() => ({ loadGovernance: vi.fn(), allows: vi.fn(), publishGovernanceChange: vi.fn() }))
vi.mock('../auth/OrgMasterPermissionProvider', () => ({ useOrgMasterPermissions: () => ({ state: { kind: 'ready', projection: { management: { crossAppOverride: false } } }, allows: mocks.allows }) }))
vi.mock('../auth/AuthGate', () => ({ useAuthSession: () => ({ session: { user: { principalId: 'operator', employeeId: 'employee-1' } } }) }))
vi.mock('../governance/apiClient', async original => ({ ...await original<typeof import('../governance/apiClient')>(), ...mocks }))
let host: HTMLDivElement, root: Root
const employee = { id: 'employee-1', name: '王小明', status: 'active' as const, departmentIds: [], primaryAssignmentId: null, administrativeApproverOverrideEmployeeId: null }
function fixture(count = 1): GovernanceApiSnapshot {
  const document = createSeedDocumentV2()
  document.draft.applicationRoles.push({ id: 'internal-reviewer', applicationId: 'orgmaster', code: 'reviewer', name: '內部審查', status: 'active', systemDefined: false })
  document.draft.roleAssignments = Array.from({ length: count }, (_, i) => ({ id: 'revoked-' + i, employeeId: employee.id, applicationId: 'orgmaster', roleId: 'internal-reviewer', roleCodeSnapshot: 'reviewer', roleNameSnapshot: '內部審查', catalogVersion: null, scope: { kind: 'global' }, status: 'revoked', validFrom: '2026-01-01T00:00:00Z', validTo: null, effectState: 'orgmaster-enforced' }))
  return { document: { ...document, draft: { ...document.draft, identityLinks: [] }, publishedVersions: [] }, revision: 'r1', activeVersionId: null, versions: [], catalogs: [readAiPdmRoleCatalog()] }
}
async function render(snapshot = fixture(), manage = true, mobile = false) {
  mocks.loadGovernance.mockResolvedValue({ payload: snapshot, revision: 'r1' })
  mocks.allows.mockReturnValue(manage)
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: () => ({ matches: mobile, addEventListener: vi.fn(), removeEventListener: vi.fn() }) })
  mocks.publishGovernanceChange.mockImplementation(async (_revision, command: GovernanceCommandV2) => {
    const document = structuredClone(snapshot.document)
    if (command.type === 'RESTORE_ROLE_ASSIGNMENT') document.draft.roleAssignments = document.draft.roleAssignments.map(v => v.id === command.id ? { ...v, status: 'active' } : v)
    if (command.type === 'REVOKE_ROLE_ASSIGNMENT') document.draft.roleAssignments = document.draft.roleAssignments.map(v => v.id === command.id ? { ...v, status: 'revoked' } : v)
    if (command.type === 'REMOVE_ROLE_ASSIGNMENT') document.draft.roleAssignments = document.draft.roleAssignments.filter(v => v.id !== command.id)
    return { revision: 'r2', payload: { document, revision: 'r2', status: 'applied' } }
  })
  await act(async () => root.render(<GovernanceCenter employees={[employee]} departments={[]} roles={[]} currentOrganizationVersionId="org-current" initialSection="assignments" />))
  await openDetails()
}
const openDetails = async () => { await act(async () => host.querySelector<HTMLButtonElement>('.governance-matrix__person-name')!.click()) }
const textButton = (text: string) => [...host.querySelectorAll('button')].find(v => v.textContent === text)!
const click = async (button: HTMLButtonElement) => { await act(async () => button.click()) }
beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({contractVersion:'orgmaster.grease-trap-qualifications.v1',users:[]})))
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
  host = document.createElement('div'); document.body.append(host); root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals() })

it('restores the exact revoked row with a status-only ID command', async () => {
  await render()
  await click(textButton('啟用此筆指派'))
  expect(mocks.publishGovernanceChange).toHaveBeenCalledWith('r1', expect.objectContaining({ type: 'RESTORE_ROLE_ASSIGNMENT', id: 'revoked-0' }), undefined, undefined)
  expect(host.querySelector('.governance-matrix__person-statuses')?.textContent).toBe('有效')
  expect(host.textContent).not.toContain('尚未發布')
})
it('keeps withdrawal and removal available while an unavailable catalog still disables new/restore grants', async () => {
  const snapshot = fixture()
  snapshot.catalogs[0].validationState = 'unavailable'
  const assignment = snapshot.document.draft.roleAssignments[0]
  assignment.applicationId = 'ai-pdm'; assignment.roleId = 'role-rd'; assignment.roleCodeSnapshot = 'rd'
  assignment.roleNameSnapshot = '研發人員'; assignment.catalogVersion = snapshot.catalogs[0].catalogVersion
  assignment.scope = { kind: 'workspace', value: 'company-test' }; assignment.effectState = 'not-synchronized'
  assignment.status = 'active'
  await render(snapshot)
  const remove = textButton('撤銷並發布')
  expect(remove).not.toBeNull()
  expect(remove.disabled).toBe(false)
  await click(remove)
  expect(mocks.publishGovernanceChange).toHaveBeenCalledWith('r1', expect.objectContaining({ type: 'REVOKE_ROLE_ASSIGNMENT', id: assignment.id }), undefined, undefined)
  await openDetails()
  expect(textButton('啟用此筆指派').disabled).toBe(true)
  expect(textButton('刪除').disabled).toBe(false)
  expect([...host.querySelectorAll<HTMLButtonElement>('table[aria-labelledby="assignment-system-ai-pdm"] .governance-matrix__add')].every(button => button.disabled)).toBe(true)
})
it('requires confirmation, supports cancellation, then removes exactly one row', async () => {
  await render()
  await click(textButton('刪除'))
  expect(host.querySelector('dialog')?.textContent).toContain('發布歷史與稽核紀錄仍會保留')
  expect(mocks.publishGovernanceChange).not.toHaveBeenCalled()
  await click(textButton('取消刪除'))
  expect(mocks.publishGovernanceChange).not.toHaveBeenCalled()
  await click([...host.querySelectorAll('dialog button')].find(v => v.textContent === '刪除')! as HTMLButtonElement)
  await click(textButton('刪除此筆指派'))
  expect(mocks.publishGovernanceChange).toHaveBeenCalledWith('r1', expect.objectContaining({ type: 'REMOVE_ROLE_ASSIGNMENT', id: 'revoked-0' }), undefined, undefined)
  expect(host.querySelector('.governance-matrix__person')).toBeNull()
})
it('opens per-assignment details for multiple records and never sends a bulk restore', async () => {
  await render(fixture(2))
  expect(host.querySelectorAll('.governance-assignment-details__item')).toHaveLength(2)
  expect(mocks.publishGovernanceChange).not.toHaveBeenCalled()
  await click(textButton('啟用此筆指派'))
  expect(mocks.publishGovernanceChange).toHaveBeenCalledTimes(1)
  expect(mocks.publishGovernanceChange.mock.calls[0][1].id).toBe('revoked-0')
})
it.each([[false, false], [true, true]])('keeps actions absent when manage=%s mobile=%s', async (manage, mobile) => {
  await render(fixture(), manage, mobile)
  expect([...host.querySelectorAll('button')].some(v => ['啟用', '刪除'].includes(v.textContent ?? ''))).toBe(false)
})
it('disables expired restore while allowing confirmed deletion', async () => {
  const snapshot = fixture(); snapshot.document.draft.roleAssignments[0].validTo = '2026-02-01T00:00:00Z'
  await render(snapshot)
  expect(textButton('啟用此筆指派').disabled).toBe(true)
  expect(textButton('刪除').disabled).toBe(false)
})
it('retains the revoked record after a failure and allows retry', async () => {
  await render()
  mocks.publishGovernanceChange.mockRejectedValueOnce({ code: 'REVISION_CONFLICT' })
  await click(textButton('啟用此筆指派'))
  expect(host.querySelector('[role=alert]')?.textContent).toContain('重新載入')
  expect(host.querySelector('.governance-matrix__person-statuses')?.textContent).toBe('已撤銷')
  await click(textButton('啟用此筆指派'))
  expect(mocks.publishGovernanceChange).toHaveBeenCalledTimes(2)
  expect(host.querySelector('.governance-matrix__person-statuses')?.textContent).toBe('有效')
})
it('serializes duplicate clicks while the mutation is pending', async () => {
  await render()
  let resolve!: (value: unknown) => void
  mocks.publishGovernanceChange.mockImplementation(() => new Promise(r => { resolve = r }))
  await act(async () => { textButton('啟用此筆指派').click(); textButton('啟用此筆指派').click() })
  expect(mocks.publishGovernanceChange).toHaveBeenCalledTimes(1)
  expect(textButton('刪除').disabled).toBe(true)
  await act(async () => resolve({ revision: 'r2', payload: { document: fixture().document, status: 'noop' } }))
})
