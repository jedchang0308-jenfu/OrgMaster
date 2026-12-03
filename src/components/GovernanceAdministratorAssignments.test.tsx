/** @vitest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { GovernanceAdministratorDialog, GovernanceAdministrationAssignments } from './GovernanceAdministratorAssignments'
import { administrationFixture } from '../governance/administration.fixtures'
import { GovernanceApiError } from '../governance/apiClient'

const api = vi.hoisted(() => ({ loadAdministrationWorkspace: vi.fn(), previewAdministration: vi.fn(), commitAdministration: vi.fn(), loadAdministrationCommand: vi.fn() }))
vi.mock('../governance/apiClient', async original => ({ ...await original<typeof import('../governance/apiClient')>(), ...api }))
;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
let host: HTMLElement, root: ReturnType<typeof createRoot>
const { policy } = administrationFixture()
const workspace = { initialized: true, administrationVersion: 1, governanceRevision: 'r1', organizationRevision: 'o1', catalogBindings: {},
  admission: { read: true, mutate: true }, grants: policy.administration!.grants,
  eligiblePrincipals: [{ principalId: 'p-a', employeeId: 'e-a', employeeName: '平台測試員工', accountType: 'human_personal' }] }
beforeEach(() => {
  vi.resetAllMocks(); window.sessionStorage.clear()
  host = document.createElement('div'); document.body.append(host); root = createRoot(host)
  api.loadAdministrationWorkspace.mockResolvedValue({ payload: workspace })
  api.previewAdministration.mockResolvedValue({ payload: { previewHash: 'h', diff: { employeeId: 'e-a', operation: 'grant_platform_administrator', result: 'applied' } } })
  api.commitAdministration.mockResolvedValue({ payload: { administrationVersion: 2, activation: 'acknowledged' } })
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }) })
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value() { this.open = true } })
  vi.stubGlobal('fetch', vi.fn())
})
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals() })
const button = (name: string) => [...host.querySelectorAll<HTMLButtonElement>('button')].find(node => node.textContent === name)!
async function fillReason() {
  const input = host.querySelector<HTMLInputElement>('form input')!
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '明示任免')
  await act(async () => input.dispatchEvent(new Event('input', { bubbles: true })))
}

it('keeps a root-only entry independent of organization and business reads', async () => {
  await act(async () => root.render(<GovernanceAdministrationAssignments />))
  expect([...host.querySelectorAll('caption')].map(node => node.textContent)).toEqual(['平台', 'OrgMaster', 'AI-PDM', 'JF-FMS', 'ProJED', '油脂截留器'])
  expect(host.querySelector('table')?.textContent).toContain('平台超級管理員')
  expect(host.querySelector('table')?.textContent).not.toContain('OrgMaster')
  expect(fetch).not.toHaveBeenCalled()
  await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="新增 平台超級管理員指派"]')!.click())
  expect(host.querySelector('dialog h2')?.textContent).toBe('平台超級管理員設定')
  const select = host.querySelector<HTMLSelectElement>('dialog form select')!
  await act(async () => { select.value = 'e-a'; select.dispatchEvent(new Event('change', { bubbles: true })) })
  await fillReason()
  await act(async () => host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
  expect(api.previewAdministration).toHaveBeenCalledWith(expect.objectContaining({ operation: 'grant_platform_administrator', target: expect.objectContaining({ principalId: 'p-a', applicationId: null }) }))
  expect(api.commitAdministration).not.toHaveBeenCalled()
})

it('shows only the selected system and preserves read-only appointment controls', async () => {
  await act(async () => root.render(<GovernanceAdministratorDialog target={{ applicationId: 'orgmaster' }} employees={[]} canManage={false} onChanged={vi.fn()} onClose={vi.fn()} />))
  expect(host.querySelector('tbody')?.textContent).toContain('OrgMaster 管理員')
  expect(host.querySelector('tbody')?.textContent).not.toContain('平台超級管理員')
  expect(host.querySelector('form')).toBeNull()
  expect(api.previewAdministration).not.toHaveBeenCalled()
})

it('retains the last platform administrator protection and does not commit a rejected preview', async () => {
  api.previewAdministration.mockRejectedValue(new GovernanceApiError('LAST_PLATFORM_ADMIN', 409))
  await act(async () => root.render(<GovernanceAdministratorDialog target={{ applicationId: 'platform', employeeId: 'e-a' }} employees={[]} canManage onChanged={vi.fn()} onClose={vi.fn()} />))
  await fillReason(); await act(async () => button('預覽撤銷').click())
  expect(host.querySelector('[role=alert]')?.textContent).toContain('不可撤銷最後一位平台超級管理員')
  expect(api.previewAdministration).toHaveBeenCalledWith(expect.objectContaining({ operation: 'revoke_platform_administrator', grantId: workspace.grants[0].id }))
  expect(api.commitAdministration).not.toHaveBeenCalled()
})

it('keeps an uncertain appointment in its dialog until the original command is queried', async () => {
  const close = vi.fn()
  api.commitAdministration.mockRejectedValue(new TypeError('connection lost'))
  api.loadAdministrationCommand.mockResolvedValue({ payload: { activation: 'acknowledged', administrationVersion: 2 } })
  await act(async () => root.render(<GovernanceAdministratorDialog target={{ applicationId: 'platform', employeeId: 'e-a' }} employees={[]} canManage onChanged={vi.fn()} onClose={close} />))
  await fillReason(); await act(async () => button('預覽撤銷').click()); await act(async () => button('確認並發布').click())
  const sent = api.commitAdministration.mock.calls[0][0]
  const closeButton = host.querySelector<HTMLButtonElement>('[aria-label="關閉管理員設定"]')!
  expect(closeButton.disabled).toBe(true)
  await act(async () => { host.querySelector('dialog')!.dispatchEvent(new Event('cancel', { cancelable: true })); closeButton.click() })
  expect(close).not.toHaveBeenCalled()
  await act(async () => button('查詢操作結果').click())
  expect(api.loadAdministrationCommand).toHaveBeenCalledWith(sent.commandId)
  expect(api.commitAdministration).toHaveBeenCalledTimes(1)
  expect(closeButton.disabled).toBe(false)
})

it('keeps the independent mobile entry read-only', async () => {
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }) })
  await act(async () => root.render(<GovernanceAdministrationAssignments />))
  expect(host.textContent).toContain('手機僅供閱讀')
  expect(host.querySelector('table button')).toBeNull()
})

it('does not restore an unrelated application preview into the platform dialog',async()=>{
 window.sessionStorage.setItem('orgmaster.governance.administration.reauth.v1',JSON.stringify({pending:{operation:'grant_application_administrator'},preview:{previewHash:'other',diff:{applicationId:'ai-pdm',employeeId:'e-a'}}}))
 await act(async()=>root.render(<GovernanceAdministratorDialog target={{applicationId:'platform'}} employees={[]} canManage onChanged={vi.fn()} onClose={vi.fn()}/>))
 expect(host.textContent).not.toContain('已恢復待確認')
 expect(button('確認並發布')).toBeUndefined()
 expect(api.commitAdministration).not.toHaveBeenCalled()
})

it('retries only the metadata read after an unavailable settings source',async()=>{
 api.loadAdministrationWorkspace.mockRejectedValueOnce(new GovernanceApiError('auth_server_not_configured',503)).mockResolvedValue({payload:workspace})
 await act(async()=>root.render(<GovernanceAdministratorDialog target={{applicationId:'platform'}} employees={[]} canManage onChanged={vi.fn()} onClose={vi.fn()}/>))
 expect(host.querySelector('form')).toBeNull()
 await act(async()=>button('重新載入').click())
 expect(host.querySelector('form')).not.toBeNull()
 expect(api.loadAdministrationWorkspace).toHaveBeenCalledTimes(2)
 expect(api.previewAdministration).not.toHaveBeenCalled();expect(api.commitAdministration).not.toHaveBeenCalled()
})
