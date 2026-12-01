/** @vitest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const access = vi.hoisted(() => ({ administrationAccess: true, workspaceAccess: false }))
vi.mock('./auth/AuthGate', () => ({ AuthGate: ({ children }: { children: React.ReactNode }) => children, useAuthSession: () => ({ session: { user: { principalId: 'principal-root', employeeId: 'employee-root' } }, phase: 'active', logout: vi.fn() }) }))
vi.mock('./auth/OrgMasterPermissionProvider', () => ({ OrgMasterPermissionProvider: ({ children }: { children: React.ReactNode }) => children,
  useOrgMasterPermissions: () => ({ state: { kind: 'ready', projection: { management: { crossAppOverride: false, ...access } } }, allows: () => false }) }))
vi.mock('./components/AdministrationPage', () => ({ AdministrationPage: () => <main>獨立平台任免入口</main> }))
vi.mock('./components/FmsRoleAssignmentWorkspace', () => ({ FmsRoleAssignmentWorkspace: () => <main>FMS 角色入口</main> }))
import App from './App'

let host: HTMLDivElement
let root: ReturnType<typeof createRoot>
beforeEach(() => { (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true; window.history.replaceState({}, '', '/'); host = document.createElement('div'); document.body.append(host); root = createRoot(host) })
afterEach(() => { act(() => root.unmount()); host.remove() })

it('routes a root-only session away from workspace hydration', async () => {
  const fetcher = vi.fn()
  vi.stubGlobal('fetch', fetcher)
  await act(async () => root.render(<App />))
  expect(host.textContent).toContain('獨立平台任免入口')
  expect(fetcher).not.toHaveBeenCalled()
  vi.unstubAllGlobals()
})

it('preserves an independently authorized FMS route for the same root Principal', async () => {
  window.history.replaceState({}, '', '/fms/role-assignments')
  const fetcher = vi.fn()
  vi.stubGlobal('fetch', fetcher)
  await act(async () => root.render(<App />))
  expect(host.textContent).toContain('FMS 角色入口')
  expect(host.textContent).not.toContain('獨立平台任免入口')
  expect(fetcher).not.toHaveBeenCalled()
  vi.unstubAllGlobals()
})
