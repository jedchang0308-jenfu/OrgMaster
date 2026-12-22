/** @vitest-environment jsdom */
import { act, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthGate, useAuthSession } from './AuthGate'
import { AuthApiError } from './authApiClient'

const api = vi.hoisted(() => ({
  getCurrentSession: vi.fn(), getAuthMode: vi.fn(), getDevelopmentAuthMode: vi.fn(), loginDevelopmentProfile: vi.fn(), exchangeFirebaseToken: vi.fn(), logoutCurrentSession: vi.fn(),
}))
const firebase = vi.hoisted(() => ({ getFirebaseIdToken: vi.fn(), getFirebaseGoogleIdToken: vi.fn(), clearFirebaseClientSession: vi.fn() }))
vi.mock('./authApiClient', async (importOriginal) => ({ ...(await importOriginal<typeof import('./authApiClient')>()), ...api }))
vi.mock('./firebaseClient', () => firebase)

function EmployeeNumberCapabilityProbe() {
  const authSession = useAuthSession()
  const enabled = (authSession as (typeof authSession & { employeeNumberManagementEnabled?: boolean }) | null)?.employeeNumberManagementEnabled
  return <span>employee-numbers:{String(Boolean(enabled))}</span>
}

function SessionProbe() {
  const authSession = useAuthSession()
  return <>{authSession ? <><span>{`員工 ${authSession.session.user.employeeId}`}</span><span>{`managed:${authSession.managedIdentityEnabled}`}</span><button type="button" onClick={() => { void authSession.logout() }}>session logout</button></> : <span>尚未登入</span>}</>
}

let root: Root
let container: HTMLDivElement
beforeEach(() => {
  vi.resetAllMocks()
  ;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  window.history.replaceState({}, '', '/')
  api.getDevelopmentAuthMode.mockRejectedValue(new AuthApiError(404, 'auth_request_invalid'))
  api.getAuthMode.mockResolvedValue({ managedLoginEnabled: false })
  api.getCurrentSession.mockRejectedValue(new AuthApiError(401, 'auth_session_invalid'))
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.clearAllMocks()
})

describe('AuthGate', () => {
  it('stops a failed SSO transaction on the local login screen and strips unsafe paths', async () => {
    window.history.replaceState({}, '', '/login?auth_error=sso_transaction_expired&returnTo=' + encodeURIComponent('/positions/../api/auth/jenfu-sso/start'))
    api.getAuthMode.mockResolvedValue({ ssoHandoffEnabled: true })
    await act(async () => root.render(<StrictMode><AuthGate><div>protected data</div></AuthGate></StrictMode>))
    expect(container.textContent).toContain('登入連結已失效')
    expect(container.textContent).not.toContain('protected data')
    expect(new URL(container.querySelector('a')!.href).searchParams.get('returnTo')).toBe('/')
    expect(api.getCurrentSession).toHaveBeenCalledTimes(1)
  })

  it.each([true, false])('only notifies other tabs of denied login after a server 401 (session active: %s)', async active => {
    const post = vi.fn()
    vi.stubGlobal('BroadcastChannel', class { postMessage = post; close() {} })
    try {
      window.history.replaceState({}, '', '/login?auth_error=sso_access_denied')
      api.getAuthMode.mockResolvedValue({ ssoHandoffEnabled: true })
      if (active) api.getCurrentSession.mockResolvedValue({ user: { principalId: 'fresh', employeeId: 'new' }, session: { expiresAt: '2099-01-01T00:00:00Z' }, assuranceLevel: 'aal1' })
      await act(async () => root.render(<AuthGate><div>protected data</div></AuthGate>))
      expect(container.textContent?.includes('protected data')).toBe(active)
      expect(api.logoutCurrentSession).not.toHaveBeenCalled()
      if (active) expect(post).not.toHaveBeenCalled()
      else expect(post).toHaveBeenCalledWith('session-ended')
    } finally { vi.unstubAllGlobals() }
  })

  it('keeps the refused login on the app and preserves the original destination for changing account', async () => {
    window.history.replaceState({}, '', '/login?auth_error=sso_access_denied&returnTo=%2Fpeople%3Ftab%3Dactive')
    api.getAuthMode.mockResolvedValue({ ssoHandoffEnabled: true })
    await act(async () => root.render(<StrictMode><AuthGate><div>protected data</div></AuthGate></StrictMode>))
    expect(api.getCurrentSession).toHaveBeenCalledTimes(1)
    expect(container.textContent).toContain('登入未完成')
    expect(container.textContent).toContain('登入 OrgMaster')
    expect(container.querySelector('button')?.textContent).toBe('使用 Google 登入')
    expect(container.textContent).not.toContain('protected data')
    const link = container.querySelector('a')!
    expect(link.textContent).toBe('改用其他 Google 帳號')
    const start = new URL(link.href)
    expect(start.searchParams.get('reauth')).toBe('1')
    expect(start.searchParams.get('returnTo')).toBe('/people?tab=active')
  })

  it('resumes a real local SSO Principal before an empty development role chooser can intercept it', async () => {
    api.getCurrentSession.mockResolvedValue({ user: { principalId: 'principal-dev021-p5-a', employeeId: 'employee-a' }, session: { expiresAt: '2099-01-01T00:00:00Z' }, assuranceLevel: 'aal1', correlationId: 'real-local-session' })
    api.getAuthMode.mockResolvedValue({ ssoHandoffEnabled: true, managedLoginEnabled: false })
    api.getDevelopmentAuthMode.mockResolvedValue({ authMode: 'local_development', profiles: [], session: null })
    await act(async () => root.render(<AuthGate><SessionProbe /></AuthGate>))
    expect(container.textContent).toContain('員工 employee-a')
    expect(container.textContent).not.toContain('選擇測試角色')
    expect(api.loginDevelopmentProfile).not.toHaveBeenCalled()
  })
  it('does not mount protected content before session verification completes', async () => {
    api.getCurrentSession.mockReturnValue(new Promise(() => undefined))
    await act(async () => root.render(<AuthGate><div>protected organization data</div></AuthGate>))
    expect(container.textContent).toContain('正在確認登入狀態')
    expect(container.textContent).not.toContain('protected organization data')
  })

  it('mounts protected content only after a verified session', async () => {
    api.getCurrentSession.mockResolvedValue({ user: { principalId: 'p1', employeeId: 'e1' }, session: { expiresAt: new Date(Date.now() + 60_000).toISOString() }, assuranceLevel: 'aal1', correlationId: 'correlation-1' })
    await act(async () => {
      root.render(<AuthGate><><div>protected organization data</div><SessionProbe /><EmployeeNumberCapabilityProbe /></></AuthGate>)
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(container.textContent).toContain('protected organization data')
    expect(container.textContent).toContain('員工 e1')
    expect(container.textContent).toContain('managed:false')
  })

  it('shows a fail-closed unavailable state without protected content', async () => {
    api.getCurrentSession.mockRejectedValue(new AuthApiError(503, 'auth_server_not_configured', 'correlation-2'))
    await act(async () => {
      root.render(<AuthGate><div>protected organization data</div></AuthGate>)
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(container.textContent).toContain('登入服務暫時無法使用')
    expect(container.textContent).toContain('correlation-2')
    expect(container.textContent).not.toContain('protected organization data')
  })

  it('restores managed capabilities from the server when resuming a session', async () => {
    api.getCurrentSession.mockResolvedValue({ user: { principalId: 'p1', employeeId: 'e1' } })
    api.getAuthMode.mockResolvedValue({ managedLoginEnabled: true, employeeNumberManagementEnabled: false })
    await act(async () => root.render(<AuthGate><><SessionProbe /><EmployeeNumberCapabilityProbe /></></AuthGate>))
    expect(container.textContent).toContain('managed:true')
    expect(container.textContent).toContain('employee-numbers:false')
  })

  it('keeps employee-number entry available when DWD-backed managed login is off', async () => {
    api.getCurrentSession.mockResolvedValue({ user: { principalId: 'p1', employeeId: 'e1' } })
    api.getAuthMode.mockResolvedValue({ managedLoginEnabled: false, employeeNumberManagementEnabled: true })
    await act(async () => root.render(<AuthGate><><SessionProbe /><EmployeeNumberCapabilityProbe /></></AuthGate>))
    expect(container.textContent).toContain('managed:false')
    expect(container.textContent).toContain('employee-numbers:true')
  })

  it('keeps a verified Principal session usable with new capabilities off when discovery fails', async () => {
    api.getCurrentSession.mockResolvedValue({ user: { principalId: 'p1', employeeId: 'e1' } })
    api.getAuthMode.mockRejectedValue(new AuthApiError(503, 'auth_server_not_configured'))
    await act(async () => root.render(<AuthGate><><SessionProbe /><EmployeeNumberCapabilityProbe /></></AuthGate>))
    expect(container.textContent).toContain('員工 e1')
    expect(container.textContent).toContain('managed:false')
  })

  it('fails closed when Platform SSO is not enabled instead of offering retired login forms', async () => {
    api.getCurrentSession.mockRejectedValue(new AuthApiError(401, 'auth_session_invalid'))
    api.getAuthMode.mockResolvedValue({ managedLoginEnabled: true, ssoHandoffEnabled: false, firebase: { apiKey: 'k', authDomain: 'a', projectId: 'p', appId: 'i' } })
    await act(async () => {
      root.render(<AuthGate><div>protected organization data</div></AuthGate>)
      await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
    })
    expect(container.textContent).toContain('Platform 單一登入尚未啟用')
    expect(container.querySelector('form')).toBeNull()
    expect(container.textContent).not.toContain('protected organization data')
    expect(api.exchangeFirebaseToken).not.toHaveBeenCalled()
  })

  it('offers only the native local principal sandbox entry when the server reports local mode', async () => {
    api.getCurrentSession.mockRejectedValue(new AuthApiError(401, 'auth_session_invalid'))
    api.getAuthMode.mockResolvedValue({ authMode: 'local_principal_sandbox', localSandboxEnabled: true, correlationId: 'local-mode' })
    await act(async () => {
      root.render(<AuthGate><div>protected organization data</div></AuthGate>)
      await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
    })
    expect(container.textContent).toContain('使用本機測試身分登入')
    expect(container.querySelector('button')?.textContent).toBe('使用本機測試身分登入')
    expect(container.querySelector('form')).toBeNull()
    expect(container.textContent).not.toContain('protected organization data')
    expect(api.loginDevelopmentProfile).not.toHaveBeenCalled()
    expect(api.exchangeFirebaseToken).not.toHaveBeenCalled()
  })

  it('ignores the retired bridge parameter and offers only Platform SSO', async () => {
    window.history.replaceState({}, '', '/login?bridge=1')
    api.getCurrentSession.mockRejectedValue(new AuthApiError(401, 'auth_session_invalid'))
    api.getAuthMode.mockResolvedValue({ managedLoginEnabled: true, ssoHandoffEnabled: true, firebase: { apiKey: 'k', authDomain: 'a', projectId: 'p', appId: 'i' } })
    await act(async () => {
      root.render(<AuthGate><div>protected organization data</div></AuthGate>)
      await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
    })
    expect(container.textContent).toContain('使用 Google 登入')
    expect(container.textContent).not.toContain('首次連結公司身分')
    expect(container.querySelector('form')).toBeNull()
  })

  it('offers server-defined development profiles and enters with one click', async () => {
    const profile = { id: 'governance-manager', roleCode: 'orgmaster_governance_manager', roleName: '人員治理者', employeeId: 'employee-youhao', employeeName: '張祐豪', description: '管理身分與角色；不可發布治理政策' }
    api.getDevelopmentAuthMode.mockResolvedValue({ authMode: 'local_development', employeeNumberManagementEnabled: true, profiles: [profile], session: null, correlationId: 'correlation-dev-mode' })
    api.loginDevelopmentProfile.mockResolvedValue({ user: { principalId: 'dev-principal-governance-manager', employeeId: profile.employeeId }, session: { expiresAt: new Date(Date.now() + 60_000).toISOString() }, assuranceLevel: 'aal1', developmentProfile: profile, correlationId: 'correlation-dev-session' })
    await act(async () => {
      root.render(<AuthGate><><div>protected organization data</div><SessionProbe /><EmployeeNumberCapabilityProbe /></></AuthGate>)
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(container.textContent).toContain('選擇測試角色')
    expect(container.textContent).toContain('人員治理者')
    expect(container.textContent).toContain('張祐豪')
    expect(container.textContent).not.toContain('protected organization data')
    const button = [...container.querySelectorAll('button')].find((candidate) => candidate.textContent?.includes('人員治理者')) as HTMLButtonElement
    await act(async () => {
      button.click()
      await Promise.resolve()
    })
    expect(api.loginDevelopmentProfile).toHaveBeenCalledWith('governance-manager')
    expect(container.textContent).toContain('protected organization data')
    expect(container.textContent).toContain('員工 employee-youhao')
    expect(container.textContent).toContain('managed:true')
    expect(container.textContent).toContain('employee-numbers:true')
  })

  it('returns a development session directly to the role chooser after logout', async () => {
    const profile = { id: 'employee', roleCode: 'orgmaster_employee', roleName: '一般員工', employeeId: 'employee-1', employeeName: '一般員工', description: '僅閱讀' }
    api.getCurrentSession.mockResolvedValue({ user: { principalId: 'dev-principal-employee', employeeId: profile.employeeId }, session: { expiresAt: new Date(Date.now() + 60_000).toISOString() }, assuranceLevel: 'aal1', developmentProfile: profile, correlationId: 'correlation-dev-session' })
    api.logoutCurrentSession.mockResolvedValue({ status: 'completed', correlationId: 'correlation-logout' })
    api.getDevelopmentAuthMode.mockResolvedValueOnce({ authMode: 'local_development', profiles: [profile], session: { user: { principalId: 'dev-principal-employee', employeeId: profile.employeeId }, session: { expiresAt: new Date(Date.now() + 60_000).toISOString() }, assuranceLevel: 'aal1', developmentProfile: profile, correlationId: 'correlation-dev-session' }, correlationId: 'correlation-dev-mode' })
      .mockResolvedValueOnce({ authMode: 'local_development', profiles: [profile], session: null, correlationId: 'correlation-dev-mode' })
    await act(async () => {
      root.render(<AuthGate><><SessionProbe /><EmployeeNumberCapabilityProbe /></></AuthGate>)
      await Promise.resolve()
    })
    expect(container.textContent).toContain('employee-numbers:false')
    const logout = [...container.querySelectorAll('button')].find((candidate) => candidate.textContent === 'session logout') as HTMLButtonElement
    await act(async () => {
      logout.click()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(api.logoutCurrentSession).toHaveBeenCalledTimes(1)
    expect(container.textContent).toContain('選擇測試角色')
    expect(container.textContent).not.toContain('已安全登出')
  })
})
