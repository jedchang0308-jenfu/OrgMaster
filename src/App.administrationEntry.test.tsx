/** @vitest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const access = vi.hoisted(() => ({ ready: true }))
vi.mock('./auth/AuthGate', () => ({ useAuthSession: () => ({ session: { user: { principalId: 'principal-root', employeeId: 'employee-root' } }, phase: 'active', logout: vi.fn() }) }))
vi.mock('./auth/OrgMasterPermissionProvider', () => ({
  useOrgMasterPermissions: () => ({ state: access.ready ? { kind: 'ready', projection: { management: { crossAppOverride: false, administrationAccess: true, workspaceAccess: false } } } : { kind: 'unavailable' }, allows: () => false }) }))
vi.mock('./components/AdministrationPage', () => ({ AdministrationPage: () => <main>獨立平台任免入口</main> }))
vi.mock('./components/FmsRoleAssignmentWorkspace', () => ({ FmsRoleAssignmentWorkspace: () => <main>FMS 角色入口</main> }))
import App from './App'

let host: HTMLDivElement
let root: ReturnType<typeof createRoot>
beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn())
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  window.history.replaceState({}, '', '/'); host = document.createElement('div'); document.body.append(host); root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove(); access.ready = true; vi.unstubAllGlobals() })

it('routes a root-only session without workspace hydration and hides it when permission verification fails', async () => {
  await act(async () => root.render(<App />))
  expect(host.textContent).toContain('獨立平台任免入口')
  expect(fetch).not.toHaveBeenCalled()
  access.ready = false
  await act(async () => root.render(<App />))
  expect(host.textContent).toBe('')
  expect(fetch).not.toHaveBeenCalled()
})

it('preserves an independently authorized FMS route for the same root Principal', async () => {
  window.history.replaceState({}, '', '/fms/role-assignments')
  await act(async () => root.render(<App />))
  expect(host.textContent).toContain('FMS 角色入口')
  expect(host.textContent).not.toContain('獨立平台任免入口')
  expect(fetch).not.toHaveBeenCalled()
})
