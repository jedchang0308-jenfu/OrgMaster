// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as portal from './platformLogout'
import { writesBlocked } from '../continuity'
import { AuthGate, useAuthSession } from './AuthGate'
import { OrgMasterPermissionProvider, useOrgMasterPermissions } from './OrgMasterPermissionProvider'
import { AuthApiError } from './authApiClient'
import { ORGMASTER_PERMISSIONS } from '../governance/aiPdmCatalog'

const api = vi.hoisted(() => ({ getCurrentSession: vi.fn(), getAuthMode: vi.fn(), getDevelopmentAuthMode: vi.fn(), logoutCurrentSession: vi.fn() }))
vi.mock('./authApiClient', async original => ({ ...await original<typeof import('./authApiClient')>(), ...api }))
const session = { user: { principalId: 'principal-a', employeeId: 'employee-a' }, session: { expiresAt: '2099-01-01T00:00:00Z' }, assuranceLevel: 'aal1' as const, correlationId: 'fixture' }
let root: Root, host: HTMLDivElement, fetcher: ReturnType<typeof vi.fn>
function Probe() {
  const auth = useAuthSession()!
  const { state, allows } = useOrgMasterPermissions()
  return <><button data-phase={auth.phase} onClick={() => { void auth.logout() }}>logout</button><button data-state={state.kind} disabled={!allows('orgmaster.governance.manage')}>action</button></>
}
beforeEach(() => {
  vi.resetAllMocks(); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  api.getDevelopmentAuthMode.mockRejectedValue(new AuthApiError(404, 'auth_request_invalid'))
  api.getAuthMode.mockResolvedValue({ ssoHandoffEnabled: true })
  api.logoutCurrentSession.mockRejectedValue(new AuthApiError(503, 'auth_server_not_configured'))
  fetcher = vi.fn(async () => new Response(JSON.stringify({ contractVersion: 'orgmaster.frontend-permission-projection.v1', applicationId: 'orgmaster', principalId: 'principal-a', generatedAt: new Date().toISOString(), governanceRevision: 'revision-a', management: { crossAppOverride: false, administrationAccess: false, workspaceAccess: true }, permissions: Object.fromEntries(ORGMASTER_PERMISSIONS.map(({ code }) => [code, true])) })))
  vi.stubGlobal('fetch', fetcher)
  host = document.createElement('div'); document.body.append(host); root = createRoot(host)
})
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals() })
async function mount() { await act(async () => root.render(<AuthGate><OrgMasterPermissionProvider><Probe /></OrgMasterPermissionProvider></AuthGate>)) }
async function logout() { await act(async () => host.querySelector<HTMLButtonElement>('[data-phase]')!.click()) }
describe('real AuthGate logout failure permission recovery', () => {
  it('rechecks the authoritative session and permission after logout 503', async () => {
    let finish!: (value: typeof session) => void
    api.getCurrentSession.mockResolvedValueOnce(session).mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    await mount(); await logout()
    expect(api.getCurrentSession).toHaveBeenCalledTimes(2)
    expect(host.querySelector('[data-phase]')?.getAttribute('data-phase')).toBe('failed')
    expect(host.querySelector('[data-state]')?.getAttribute('data-state')).toBe('unavailable')
    expect(host.querySelector<HTMLButtonElement>('[data-state]')?.disabled).toBe(true)
    await act(async () => finish(session))
    expect(host.querySelector('[data-phase]')?.getAttribute('data-phase')).toBe('active')
    expect(host.querySelector('[data-state]')?.getAttribute('data-state')).toBe('ready')
    expect(fetcher).toHaveBeenCalledTimes(2)
  })
  it('offers session recovery retry after dependency failure without replaying logout', async () => {
    api.getCurrentSession.mockResolvedValueOnce(session).mockRejectedValueOnce(new AuthApiError(503, 'auth_server_not_configured')).mockResolvedValueOnce(session)
    await mount(); await logout()
    expect(host.querySelector('[data-state]')?.getAttribute('data-state')).toBe('unavailable')
    await act(async () => [...host.querySelectorAll('button')].find(button => button.textContent === '重試權限')!.click())
    expect(api.getCurrentSession).toHaveBeenCalledTimes(3)
    expect(api.logoutCurrentSession).toHaveBeenCalledTimes(1)
    expect(host.querySelector('[data-state]')?.getAttribute('data-state')).toBe('ready')
    expect(fetcher).toHaveBeenCalledTimes(2)
  })
  it('fails closed when the authoritative session is 401 after a failed logout', async () => {
    api.getCurrentSession.mockResolvedValueOnce(session).mockRejectedValueOnce(new AuthApiError(401, 'auth_session_invalid'))
    await mount(); await logout()
    expect(host.querySelector('[data-state]')).toBeNull()
    expect(host.textContent).toContain('登入 OrgMaster')
    expect(host.querySelector('button')?.textContent).toBe('使用 Google 登入')
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
})

it('keeps a known hold beyond 90 seconds through 404, expired signals and schedule until same-user readiness', async () => {
  vi.useFakeTimers()
  try {
    api.getCurrentSession.mockResolvedValue(session)
    const permissions = globalThis.fetch
    let state = 'maintenance'
    vi.stubGlobal('fetch', (path: string) => {
      if (path !== '/api/service-status') return permissions(path)
      if (state === 'missing') return new Response(null, { status: 404 })
      const now = Date.now()
      return Response.json({ version: 1, eventId: 'event', scope: 'all', code: 'SERVICE_MAINTENANCE',
        updatedAt: new Date(now + (state === 'future' ? 2001 : state === 'ready' ? 2000 : state === 'expired' ? -1000 : 40)),
        expiresAt: new Date(now + (state === 'expired' ? 0 : state === 'invalid' ? 40 : 90000)),
        startsAt: new Date(now + 10000), state: ['expired','future','invalid'].includes(state) ? 'ready' : state,
      }, { status: state === 'maintenance' ? 503 : 200 })
    })
    await mount()
    const advance = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms) }) }
    await advance(1010)
    expect(writesBlocked()).toBe(true)
    for (state of ['missing','expired','scheduled','future','invalid']) {
      await advance(100000)
      expect(writesBlocked()).toBe(true)
    }
    expect(api.getCurrentSession).toHaveBeenCalledTimes(1)
    state = 'ready'
    await advance(21000)
    expect(api.getCurrentSession).toHaveBeenCalledTimes(2)
    expect(writesBlocked()).toBe(false)
  } finally { vi.useRealTimers() }
})
it('shows a rescheduled update after dismissal and removes cancellation without blocking work', async () => {
  vi.useFakeTimers()
  try {
    api.getCurrentSession.mockResolvedValue(session)
    const permissions = globalThis.fetch
    const now = Date.now()
    let state = 'scheduled', start = now + 600000
    vi.stubGlobal('fetch', (path: string) => path !== '/api/service-status' ? permissions(path) :
      Response.json({ version: 1, eventId: 'event', scope: 'writes', updatedAt: new Date(now),
        expiresAt: new Date(now + 1800000), startsAt: new Date(start), state }))
    await mount()
    const poll = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(31000) }) }
    await poll()
    expect(host.textContent).toContain('暫停儲存，請先儲存目前工作')
    await act(async () => host.querySelector<HTMLButtonElement>('[role="status"] button')!.click())
    await poll()
    expect(host.textContent).not.toContain('請先儲存')
    start += 300000
    await poll()
    expect(host.textContent).toContain(new Date(start).toLocaleString())
    expect(writesBlocked()).toBe(false)
    state = 'ready'
    await poll()
    expect(host.textContent).not.toContain('請先儲存')
    expect(api.getCurrentSession).toHaveBeenCalledTimes(1)
  } finally { vi.useRealTimers() }
})

describe('foreground and reconnect checks', () => {
  function deferred<T>() {
    let resolve!: (value: T) => void, reject!: (error: unknown) => void
    const promise = new Promise<T>((accept, deny) => { resolve = accept; reject = deny })
    return { promise, resolve, reject }
  }
  let hidden = false
  let online = true
  const visibility = async (value: boolean) => act(async () => {
    hidden = value
    document.dispatchEvent(new Event('visibilitychange'))
  })
  const network = async (value: boolean) => act(async () => {
    online = value
    window.dispatchEvent(new Event(value ? 'online' : 'offline'))
  })
  const status = (state = 'ready') => Response.json({
    version: 1, state, scope: 'all', eventId: 'event', code: 'SERVICE_MAINTENANCE',
    startsAt: new Date(Date.now() + 600000), expiresAt: new Date(Date.now() + 1200000), updatedAt: new Date(),
  }, { status: state === 'maintenance' ? 503 : 200 })
  const probe = vi.fn(async () => status())
  beforeEach(() => {
    hidden = false
    online = true
    vi.useFakeTimers()
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
    vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online)
    api.getCurrentSession.mockResolvedValue(session)
    const permissions = globalThis.fetch
    vi.stubGlobal('fetch', (path: string) => path === '/api/service-status' ? probe() : permissions(path))
  })
  afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers() })

  it('discards a delayed maintenance reply after a newer foreground schedule', async () => {
    const stale = deferred<Response>()
    probe.mockReturnValueOnce(stale.promise).mockResolvedValueOnce(status('scheduled'))
    await mount()
    await act(async () => { await vi.advanceTimersByTimeAsync(1100) })
    await visibility(true)
    await visibility(false)
    await act(async () => stale.resolve(status('maintenance')))
    expect(api.getCurrentSession.mock.calls[0]?.[1]).toBe(false)
    expect(api.getCurrentSession.mock.calls[1]?.[1]).toBe(true)
    expect(host.textContent).toContain('請先儲存')
    expect(probe).toHaveBeenCalledTimes(2)
    expect(writesBlocked()).toBe(false)
    expect(api.getCurrentSession).toHaveBeenCalledTimes(2)
  })
  it.each(['same', 'changed', 'downgraded', 'cancelled', 'revoked'] as const)('A06 protects the live editor through expiry and %s login', async outcome => {
    const original = { ...session, assuranceLevel: 'aal2', session: { expiresAt: new Date(Date.now() + 1500).toISOString() } }
    api.getCurrentSession.mockResolvedValueOnce(original).mockRejectedValueOnce(new AuthApiError(401,
      outcome === 'revoked' ? 'auth_epoch_stale' : 'auth_session_invalid'))
    await act(async () => root.render(<AuthGate><OrgMasterPermissionProvider><input defaultValue="舊工作" /></OrgMasterPermissionProvider></AuthGate>))
    const input = host.querySelector('input')!
    await act(async () => { await vi.advanceTimersByTimeAsync(1600) })
    if (outcome === 'revoked') {
      expect(host.querySelector('input')).toBeNull()
      expect(host.querySelector('a')).toBeNull()
      return
    }
    expect(input.closest('[hidden]')).not.toBeNull()
    expect(writesBlocked()).toBe(true)
    const link = host.querySelector('a')!
    expect(link.target).toBe('_blank')
    expect(link.rel).toContain('noopener')
    expect(new URL(link.href).pathname).toBe('/api/auth/jenfu-sso/start')
    await act(async () => { await vi.advanceTimersByTimeAsync(95000) })
    expect(api.getCurrentSession).toHaveBeenCalledTimes(2)
    if (outcome === 'cancelled') api.getCurrentSession.mockRejectedValueOnce(new AuthApiError(401, 'auth_session_invalid'))
    else api.getCurrentSession.mockResolvedValueOnce({ ...session, assuranceLevel: outcome === 'downgraded' ? 'aal1' : 'aal2',
      user: { ...session.user, principalId: outcome === 'changed' ? 'principal-b' : 'principal-a' } })
    await visibility(true)
    await visibility(false)
    if (outcome === 'cancelled') {
      expect(host.querySelector('a')).not.toBeNull()
      expect(input.closest('[hidden]')).not.toBeNull()
      expect(writesBlocked()).toBe(true)
    } else if (outcome !== 'same') {
      expect(host.querySelector('input')).toBeNull()
      expect(host.textContent).toContain('登入已失效')
    } else {
      expect(host.querySelector('input')).toBe(input)
      expect(input.value).toBe('舊工作')
      expect(input.closest('[hidden]')).toBeNull()
      expect(writesBlocked()).toBe(false)
      expect(fetcher).toHaveBeenCalledTimes(2)
    }
  })

  it('A07 coalesces ambiguous business 401s, keeps 403 local and never replays a request', async () => {
    const { orgMasterPermissionFetch } = await import('./permissionInvalidation')
    await mount()
    const editor = host.querySelector('[data-phase]')!
    fetcher.mockResolvedValueOnce(Response.json({error:'FORBIDDEN'},{status:403}))
    await act(async () => { await orgMasterPermissionFetch('/api/limited',{method:'POST'}) })
    expect(host.querySelector('[data-phase]')).toBe(editor)
    expect(api.getCurrentSession).toHaveBeenCalledTimes(1)
    const verification = deferred<typeof session>()
    api.getCurrentSession.mockReturnValueOnce(verification.promise)
    for (let i=0;i<2;i++) fetcher.mockResolvedValueOnce(Response.json({error:'UNAUTHORIZED'},{status:401}))
    await act(async () => { await Promise.all([orgMasterPermissionFetch('/api/a'),orgMasterPermissionFetch('/api/b')]) })
    expect(api.getCurrentSession).toHaveBeenCalledTimes(2)
    expect(writesBlocked()).toBe(true)
    expect(editor.closest('[hidden]')).not.toBeNull()
    await act(async () => verification.resolve(session))
    expect(host.querySelector('[data-phase]')).toBe(editor)
    expect(writesBlocked()).toBe(false)
    expect(fetcher.mock.calls.filter(([url])=>!url.endsWith('/session'))).toHaveLength(3)
    expect(api.logoutCurrentSession).not.toHaveBeenCalled()
  })
  it.each(['late-success','late-401'] as const)('A07 another tab fences %s and only the new native result applies', async late => {
    const channels = new Set<Channel>()
    class Channel {
      onmessage: ((event: {data: string}) => void) | null = null
      constructor() { channels.add(this) }
      postMessage(data:string) { for (const peer of channels) if (peer !== this) peer.onmessage?.({data}) }
      close() { channels.delete(this) }
    }
    vi.stubGlobal('BroadcastChannel',Channel)
    const peer = new Channel()
    vi.spyOn(portal,'isLinkedPortal').mockReturnValue(true)
    const old = deferred<typeof session>()
    api.getCurrentSession.mockResolvedValueOnce(session).mockReturnValueOnce(old.promise)
    await mount()
    await act(async () => { await vi.advanceTimersByTimeAsync(65000) })
    expect(api.getCurrentSession).toHaveBeenCalledTimes(2)
    if (late === 'late-success') api.getCurrentSession.mockRejectedValueOnce(new AuthApiError(401,'auth_session_invalid'))
    await act(async () => peer.postMessage('session-ended'))
    expect(api.getCurrentSession).toHaveBeenCalledTimes(3)
    await act(async () => {
      if (late === 'late-success') old.resolve(session)
      else old.reject(new AuthApiError(401,'auth_session_invalid'))
    })
    expect(host.querySelector('[data-phase]') !== null).toBe(late === 'late-401')
    expect(api.logoutCurrentSession).not.toHaveBeenCalled()
    peer.close()
  })

  it('A07 discovers a remote revocation while visible without a foreground transition or a business request', async () => {
    vi.spyOn(portal,'isLinkedPortal').mockReturnValue(true)
    await mount()
    api.getCurrentSession.mockRejectedValueOnce(new AuthApiError(401,'auth_epoch_stale'))
    await act(async () => { await vi.advanceTimersByTimeAsync(65000) })
    expect(host.textContent).toContain('登入已失效')
    expect(api.getCurrentSession).toHaveBeenLastCalledWith(expect.any(AbortSignal),true)
    expect(host.querySelector('[data-phase]')).toBeNull()
  })

  it('ignores an obsolete 401 after reconnect but honors a fresh revocation', async () => {
    const stale = deferred<typeof session>()
    api.getCurrentSession.mockResolvedValueOnce(session).mockReturnValueOnce(stale.promise)
    await mount()
    await visibility(true)
    await visibility(false)
    expect(api.getCurrentSession).toHaveBeenCalledTimes(2)
    await network(false)
    await network(true)
    await act(async () => stale.reject(new AuthApiError(401,'auth_session_invalid')))
    expect(host.querySelector('[data-phase]')).not.toBeNull()
    expect(writesBlocked()).toBe(false)
    expect(api.getCurrentSession).toHaveBeenCalledTimes(3)
    api.getCurrentSession.mockRejectedValueOnce(new AuthApiError(401,'auth_session_invalid'))
    await visibility(true)
    await visibility(false)
    expect(host.textContent).toContain('登入已失效')
  })
  it('blocks while offline, waits for visibility and refuses an old ready after maintenance', async () => {
    const stale = deferred<Response>()
    probe.mockReturnValueOnce(stale.promise).mockResolvedValueOnce(status('maintenance'))
    await mount()
    await act(async () => { await vi.advanceTimersByTimeAsync(1100) })
    await network(false)
    expect(writesBlocked()).toBe(true)
    await visibility(true)
    await network(true)
    expect(probe).toHaveBeenCalledTimes(1)
    await visibility(false)
    await act(async () => stale.resolve(status()))
    expect(probe).toHaveBeenCalledTimes(2)
    expect(host.textContent).toContain('維護中')
    expect(writesBlocked()).toBe(true)
    expect(api.getCurrentSession).toHaveBeenCalledTimes(1)
  })
  it('does not reopen writes on stale login success after bfcache restore', async () => {
    const stale = deferred<typeof session>()
    api.getCurrentSession.mockResolvedValueOnce(session).mockReturnValueOnce(stale.promise)
    probe.mockResolvedValueOnce(status()).mockResolvedValueOnce(status('maintenance'))
    await mount()
    await visibility(true)
    await visibility(false)
    await act(async () => {
      window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
    })
    await act(async () => stale.resolve(session))
    expect(host.textContent).toContain('維護中')
    expect(writesBlocked()).toBe(true)
    await network(false)
    expect(host.textContent).toContain('離線')
    await network(true)
    expect(probe).toHaveBeenCalledTimes(2)
    await act(async () => { await vi.advanceTimersByTimeAsync(60011) })
    expect(probe).toHaveBeenCalledTimes(3)
    expect(api.getCurrentSession).toHaveBeenCalledTimes(3)
    expect(writesBlocked()).toBe(false)
  })
  it('rechecks after interrupted logout recovery without replaying logout or accepting its old 401', async () => {
    const stale = deferred<typeof session>()
    api.getCurrentSession.mockResolvedValueOnce(session).mockReturnValueOnce(stale.promise)
    await mount()
    await logout()
    await network(false)
    await network(true)
    await act(async () => stale.reject(new AuthApiError(401, 'auth_session_invalid')))
    expect(host.querySelector('[data-phase]')?.getAttribute('data-phase')).toBe('active')
    expect(api.getCurrentSession).toHaveBeenCalledTimes(3)
    expect(api.logoutCurrentSession).toHaveBeenCalledTimes(1)
  })
  it.each([
    ['auth_server_not_configured', 'principal-a'],
    ['principal_directory_unavailable', 'principal-a'],
    ['auth_epoch_unavailable', 'principal-b'],
  ])('A05 protects edits on %s until the original person is confirmed (returning %s)', async (code, returning) => {
    const { dutyMapClient } = await import('../dutyMapClient')
    const { orgMasterPermissionFetch } = await import('./permissionInvalidation')
    await act(async () => root.render(<AuthGate><input defaultValue="保留職掌" /></AuthGate>))
    const input = host.querySelector('input')!
    const native = await vi.importActual<typeof import('./authApiClient')>('./authApiClient')
    api.getCurrentSession.mockImplementation(native.getCurrentSession)
    fetcher.mockResolvedValueOnce(Response.json({ code }, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ code }, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ ...session, user: { ...session.user, principalId: returning } }))
    await act(async () => { await expect(dutyMapClient.get('v1')).rejects.toBeDefined() })
    expect(writesBlocked()).toBe(true)
    expect(input.closest('[hidden]')).not.toBeNull()
    expect((await orgMasterPermissionFetch('/api/example',{method:'PUT'})).status).toBe(503)
    await act(async () => { await vi.advanceTimersByTimeAsync(21000) })
    expect(writesBlocked()).toBe(true)
    expect(host.textContent).toContain('目前無法確認身分')
    await act(async () => { await vi.advanceTimersByTimeAsync(21000) })
    expect(fetcher.mock.calls.map(call => call[0])).toEqual([expect.stringContaining('/api/orgmaster/duty-map'), '/api/auth/me', '/api/auth/me'])
    expect(api.logoutCurrentSession).not.toHaveBeenCalled()
    if (returning !== session.user.principalId) {
      expect(host.textContent).toContain('登入已失效或帳號已變更')
      expect(host.querySelector('input')).toBeNull()
      return
    }
    expect(writesBlocked()).toBe(false)
    expect(host.querySelector('input')).toBe(input)
    expect(input.closest('[hidden]')).toBeNull()
    expect(input.value).toBe('保留職掌')
  })

  it('requires fresh readiness through the identity check after a duty map hold and read-only recovery', async () => {
    const { dutyMapClient } = await import('../dutyMapClient')
    const { orgMasterPermissionFetch } = await import('./permissionInvalidation')
    const { DocumentMenu } = await import('../components/DocumentMenu')
    const sessionCheck = deferred<typeof session>()
    const partial = async () => Response.json({ version:1,state:'degraded',scope:'writes',eventId:'pause',
      updatedAt:new Date(Date.now()),expiresAt:new Date(Date.now()+90000),retryAfterSeconds:1 })
    probe.mockImplementationOnce(partial)
    api.getCurrentSession.mockResolvedValueOnce(session).mockResolvedValueOnce(session).mockReturnValueOnce(sessionCheck.promise)
    await act(async () => root.render(<AuthGate><input defaultValue="保留職掌" /><DocumentMenu isDirty savedAt={null}
      persistenceKind="draft" autoSaveError={false} autoSavePending={false} onSave={vi.fn()} onSaveCopy={vi.fn()} onBackup={vi.fn()} /></AuthGate>))
    fetcher.mockResolvedValueOnce(new Response('系統維護中，請稍後重新整理。\n',{status:503,headers:{'retry-after':'1'}}))
    await act(async () => { await expect(dutyMapClient.get('v1')).rejects.toMatchObject({code:'SERVICE_MAINTENANCE'}) })
    expect(writesBlocked()).toBe(true)
    const advance = async (ms:number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms) }) }
    await advance(1020)
    expect(host.textContent).toContain('暫停儲存')
    const input = host.querySelector('input')!
    expect(input.closest('[hidden]')).toBeNull()
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="儲存與備份"]')!.click())
    expect(host.querySelector<HTMLButtonElement>('[role="menuitem"]')!.disabled).toBe(true)
    expect((await orgMasterPermissionFetch('/api/example',{method:'PUT'})).status).toBe(503)
    expect(fetcher).toHaveBeenCalledTimes(1)
    probe.mockImplementationOnce(async () => Response.json({version:1,state:'ready',scope:'all',eventId:'ok',
      updatedAt:new Date(Date.now()),expiresAt:new Date(Date.now()+50)}))
    await advance(31000)
    expect(api.getCurrentSession).toHaveBeenCalledTimes(3)
    expect(writesBlocked()).toBe(true)
    await advance(60)
    await act(async () => sessionCheck.resolve(session))
    expect(writesBlocked()).toBe(true)
    expect(input.value).toBe('保留職掌')
    expect(fetcher).toHaveBeenCalledTimes(1)
    await advance(31000)
    expect(writesBlocked()).toBe(false)
    expect(input.value).toBe('保留職掌')
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
  it('cannot show drafts after failed identity even if the next signal permits reads', async () => {
    api.getCurrentSession.mockResolvedValueOnce(session)
      .mockRejectedValueOnce(new AuthApiError(503,'SERVICE_MAINTENANCE'))
      .mockRejectedValueOnce(new AuthApiError(503,'auth_server_not_configured'))
    const partial = async () => Response.json({version:1,state:'degraded',scope:'writes',eventId:'pause',
      updatedAt:new Date(Date.now()),expiresAt:new Date(Date.now()+90000),retryAfterSeconds:1})
    probe.mockImplementationOnce(partial).mockImplementationOnce(async () => status()).mockImplementation(partial)
    await mount()
    const advance = async (ms:number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms) }) }
    await advance(1010)
    await visibility(true)
    await visibility(false)
    await advance(1100)
    expect(host.textContent).toContain('維護中')
    await advance(60010)
    expect(host.querySelector('[data-phase]')?.closest('[hidden]')).not.toBeNull()
    expect(writesBlocked()).toBe(true)
    await advance(21000)
    expect(host.querySelector('[data-phase]')?.closest('[hidden]')).toBeNull()
    expect(writesBlocked()).toBe(true)
  })
  it('drops a suspended initial login and loads the current session when visible again', async () => {
    const stale = deferred<typeof session>()
    api.getCurrentSession.mockReturnValueOnce(stale.promise)
    await mount()
    await visibility(true)
    await visibility(false)
    await act(async () => stale.reject(new AuthApiError(401,'auth_session_invalid')))
    expect(host.querySelector('[data-phase]')).not.toBeNull()
    expect(api.getCurrentSession).toHaveBeenCalledTimes(2)
  })
})

it('A12 sends no credentials on service checks and labels passive session probes only', async () => {
  const actual = await vi.importActual<typeof import('./authApiClient')>('./authApiClient')
  const { readStatus } = await import('../continuity')
  const signal = new AbortController().signal
  const transport = vi.fn(async (_path: string, _options: RequestInit) => Response.json(session))
  transport.mockResolvedValueOnce(Response.json({ version:1, state:'ready', scope:'all', eventId:'site',
    updatedAt:new Date(), expiresAt:new Date(Date.now()+90000) }))
  vi.stubGlobal('fetch',transport)
  await readStatus(signal)
  await actual.getCurrentSession(signal,true)
  await actual.getCurrentSession(signal)
  expect(transport.mock.calls[0]).toMatchObject(['/api/service-status',{credentials:'omit',cache:'no-store'}])
  expect(transport.mock.calls[1]).toMatchObject(['/api/auth/me',{credentials:'same-origin',headers:{'x-jenfu-session-probe':'v1'}}])
  expect(transport.mock.calls[2][1].headers).toBeUndefined()
})
