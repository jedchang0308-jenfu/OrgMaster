// @vitest-environment jsdom
import { act, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ORGMASTER_PERMISSIONS } from '../governance/aiPdmCatalog'
const identity = vi.hoisted(() => ({ principalId: 'principal-a', phase: 'active' }))
vi.mock('./AuthGate', () => ({ useAuthSession: () => ({ phase: identity.phase, session: { user: { principalId: identity.principalId, employeeId: 'employee-a' } } }) }))
import { OrgMasterPermissionProvider, useOrgMasterPermissions } from './OrgMasterPermissionProvider'
import { invalidateOrgMasterPermissions, orgMasterPermissionFetch } from './permissionInvalidation'
import { isOrgMasterPermissionProjection } from './permissionContract'
import { patchGovernanceDraft, publishGovernancePolicy, setActiveGovernanceVersion } from '../governance/apiClient'

const projection = (principalId = identity.principalId, allow = true) => ({
  contractVersion: 'orgmaster.frontend-permission-projection.v1', applicationId: 'orgmaster',
  principalId, generatedAt: new Date().toISOString(), governanceRevision: 'revision-1',
  permissions: Object.fromEntries(ORGMASTER_PERMISSIONS.map(({ code }) => [code, allow])),
  management: { crossAppOverride: false, administrationAccess: false, workspaceAccess: true }
})
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
let root: Root, container: HTMLDivElement
beforeEach(() => {
  identity.principalId = 'principal-a'
  identity.phase = 'active'
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  container = document.createElement('div'); document.body.append(container); root = createRoot(container)
})
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); vi.useRealTimers() })
function Probe({ page }: { page: string }) {
  const { state, allows } = useOrgMasterPermissions()
  return <button data-state={state.kind} data-revision={state.kind === 'ready' ? state.projection.governanceRevision : undefined} disabled={!allows('orgmaster.governance.manage')}>{page}</button>
}
async function render(page = 'governance') {
  await act(async () => root.render(<StrictMode><OrgMasterPermissionProvider><Probe page={page} /><Probe page="action" /></OrgMasterPermissionProvider></StrictMode>))
}
describe('OrgMaster app permission shell', () => {
  it('requires the exact frozen native v1 keys and boolean values', () => {
    const native = projection()
    expect(isOrgMasterPermissionProjection(native, identity.principalId)).toBe(true)
    const missing = { ...native, permissions: { ...native.permissions } }
    delete missing.permissions['orgmaster.governance.manage']
    expect(isOrgMasterPermissionProjection(missing, identity.principalId)).toBe(false)
    expect(isOrgMasterPermissionProjection({ ...native, permissions: { ...native.permissions, unexpected: true } }, identity.principalId)).toBe(false)
    expect(isOrgMasterPermissionProjection({ ...native, permissions: { ...native.permissions, 'orgmaster.governance.manage': 'true' } }, identity.principalId)).toBe(false)
    expect(isOrgMasterPermissionProjection(projection(identity.principalId, false), identity.principalId)).toBe(true)
  })
  it('accepts the existing v1 session shape and validates new routing fields when present', () => {
    const oldProjection = { ...projection(), management: { crossAppOverride: false } }
    expect(isOrgMasterPermissionProjection(oldProjection, identity.principalId)).toBe(true)
    expect(isOrgMasterPermissionProjection({ ...oldProjection, management: { crossAppOverride: false, administrationAccess: 'true' } }, identity.principalId)).toBe(false)
    expect(isOrgMasterPermissionProjection({ ...oldProjection, management: { crossAppOverride: false, workspaceAccess: 1 } }, identity.principalId)).toBe(false)
  })
  it.each(['resource-401', 'resource-403', 'governance-401', 'governance-403', 'publish', 'activation'])('ignores A late %s notification after B is ready', async operation => {
    let finish!: (response: Response) => void
    const fetcher = vi.fn((url: string) => url.endsWith('/session')
      ? Promise.resolve(json(projection(identity.principalId)))
      : new Promise<Response>(resolve => { finish = resolve }))
    vi.stubGlobal('fetch', fetcher); await render()
    const command = operation === 'publish' ? publishGovernancePolicy('r1', 'late-a', 'fixture', 'workspace-a')
      : operation === 'activation' ? setActiveGovernanceVersion('r1', 'late-a', 'fixture', 'version-a')
        : operation.startsWith('governance') ? patchGovernanceDraft('r1', { type: 'SET_PERMISSION_STATUS', commandId: 'late-a', reason: 'fixture', id: 'fixture', status: 'inactive' })
          : orgMasterPermissionFetch('/api/orgmaster/employees/employee-a/identity', { method: 'POST' })
    const handled = command.catch(() => undefined)
    identity.principalId = 'principal-b'; await render()
    await act(async () => { finish(json({}, operation.endsWith('401') ? 401 : operation.endsWith('403') ? 403 : 200)); await handled })
    expect(container.querySelector('button[data-state]')?.getAttribute('data-state')).toBe('ready')
    expect(container.querySelector<HTMLButtonElement>('button[data-state]')?.disabled).toBe(false)
    expect(fetcher.mock.calls.filter(([url]) => url.endsWith('/session'))).toHaveLength(2)
    expect(fetcher.mock.calls.filter(([url]) => !url.endsWith('/session'))).toHaveLength(1)
  })
  it('fetches once across concurrent consumers, StrictMode, and three module switches', async () => {
    const fetcher = vi.fn(async () => json(projection())); vi.stubGlobal('fetch', fetcher)
    await render(); await render('employees'); await render('management-methods')
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(container.querySelectorAll('button:disabled')).toHaveLength(0)
  })
  it('ignores an old request after logout recovery for the same Principal', async () => {
    let finish!: (response: Response) => void
    const fetcher = vi.fn((url: string) => url.endsWith('/session')
      ? Promise.resolve(json(projection())) : new Promise<Response>(resolve => { finish = resolve }))
    vi.stubGlobal('fetch', fetcher); await render()
    const pending = orgMasterPermissionFetch('/api/orgmaster/employees/employee-a/identity')
    identity.phase = 'processing'; await render()
    identity.phase = 'active'; await render()
    await act(async () => { finish(json({}, 401)); await pending })
    expect(container.querySelector('[data-state]')?.getAttribute('data-state')).toBe('ready')
    expect(fetcher.mock.calls.filter(([url]) => url.endsWith('/session'))).toHaveLength(2)
  })
  it.each([401, 503])('keeps HTTP %i distinct from a normal denied projection', async status => {
    vi.stubGlobal('fetch', vi.fn(async () => json({}, status))); await render()
    expect(container.querySelector('button')?.dataset.state).toBeUndefined()
    expect(container.textContent).toContain(status === 401 ? '登入已失效' : '無法確認操作權限')
    if (status === 401) expect(container.querySelector('button[data-state]')).toBeNull()
    else expect(container.querySelector('button[data-state]')?.getAttribute('data-state')).toBe('unavailable')
  })
  it('allows 200 false without showing a dependency failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(projection(identity.principalId, false)))); await render()
    expect(container.querySelector('[role="alert"]')).toBeNull()
    expect(container.querySelector('button')?.disabled).toBe(true)
    expect(container.querySelector('button')?.getAttribute('data-state')).toBe('ready')
  })
  it('clears A on principal switch and ignores A late response', async () => {
    let finish!: (response: Response) => void
    const fetcher = vi.fn().mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve }))
      .mockImplementationOnce(async () => json(projection('principal-b', false)))
    vi.stubGlobal('fetch', fetcher); await render()
    identity.principalId = 'principal-b'; await render()
    await act(async () => finish(json(projection('principal-a', true))))
    expect(container.querySelector('button')?.disabled).toBe(true)
    expect(container.querySelector('button')?.getAttribute('data-state')).toBe('ready')
    expect(fetcher).toHaveBeenCalledTimes(2)
  })
  it('refreshes once after a permission mutation or forbidden operation', async () => {
    const fetcher = vi.fn(async () => json(projection())); vi.stubGlobal('fetch', fetcher); await render()
    await act(async () => { invalidateOrgMasterPermissions('forbidden'); invalidateOrgMasterPermissions('forbidden') })
    expect(fetcher).toHaveBeenCalledTimes(2)
    await act(async () => invalidateOrgMasterPermissions('permissions-changed'))
    expect(fetcher).toHaveBeenCalledTimes(3)
  })
  it.each([200, 503])('rechecks only the changed session once and keeps controls denied until verified (%i)', async status => {
    vi.useFakeTimers()
    const unavailable = () => json({ error: 'ORGMASTER_SOURCE_UNAVAILABLE' }, 503)
    const fetcher = vi.fn().mockResolvedValueOnce(json(projection())).mockResolvedValueOnce(unavailable())
      .mockResolvedValueOnce(status === 200 ? json(projection()) : unavailable())
    vi.stubGlobal('fetch', fetcher); await render()
    await act(async () => invalidateOrgMasterPermissions('permissions-changed'))
    expect(container.querySelector('button[data-state="ready"]')).toBeNull()
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(fetcher).toHaveBeenCalledTimes(3)
    expect(container.querySelector('button[data-state]')?.getAttribute('data-state')).toBe(status === 200 ? 'ready' : 'unavailable')
  })
  it.each([401, 403, 503])('does not repeat a denial or invalidated read (%i)', async status => {
    vi.useFakeTimers()
    const fetcher = vi.fn().mockResolvedValueOnce(json(projection()))
      .mockResolvedValueOnce(json({ error: 'ORGMASTER_SOURCE_UNAVAILABLE' }, status))
    vi.stubGlobal('fetch', fetcher); await render()
    await act(async () => invalidateOrgMasterPermissions('permissions-changed'))
    if (status === 503) await act(async () => invalidateOrgMasterPermissions('unauthenticated'))
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(container.querySelector('button[data-state="ready"]')).toBeNull()
  })
  it('rejects a projection from a different principal', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(projection('other-principal')))); await render()
    expect(container.textContent).toContain('無法確認操作權限')
  })
  it('times out, ignores the late response, and supports explicit retry', async () => {
    vi.useFakeTimers()
    let finish!: (response: Response) => void
    const fetcher = vi.fn().mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve }))
      .mockImplementationOnce(async () => json(projection()))
    vi.stubGlobal('fetch', fetcher); await render()
    expect(container.textContent).toContain('正在確認操作權限')
    await act(async () => { vi.advanceTimersByTime(30000) })
    expect(container.textContent).toContain('無法確認操作權限')
    await act(async () => finish(json(projection())))
    expect(container.textContent).toContain('無法確認操作權限')
    await act(async () => (container.querySelector('button') as HTMLButtonElement).click())
    expect(container.querySelector('[data-state]')?.getAttribute('data-state')).toBe('ready')
    expect(fetcher).toHaveBeenCalledTimes(2)
  })
  it('waits for a valid 17-second projection while keeping every action denied before it arrives', async () => {
    vi.useFakeTimers()
    let finish!: (response: Response) => void
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => { finish = resolve })))
    await render()
    await act(async () => { vi.advanceTimersByTime(17000) })
    expect(container.querySelector('[data-state]')?.getAttribute('data-state')).toBe('loading')
    expect(container.querySelector<HTMLButtonElement>('[data-state]')?.disabled).toBe(true)
    await act(async () => finish(json(projection())))
    expect(container.querySelector('[data-state]')?.getAttribute('data-state')).toBe('ready')
    expect(container.querySelector<HTMLButtonElement>('[data-state]')?.disabled).toBe(false)
    expect(container.querySelector('[role="alert"]')).toBeNull()
  })
  it('discards a ready projection as soon as logout starts and reloads if logout fails', async () => {
    const fetcher = vi.fn(async () => json(projection())); vi.stubGlobal('fetch', fetcher); await render()
    identity.phase = 'processing'; await render()
    expect(container.querySelector('button')?.disabled).toBe(true)
    expect(container.querySelector('[data-state]')?.getAttribute('data-state')).toBe('loading')
    identity.phase = 'active'; await render()
    expect(fetcher).toHaveBeenCalledTimes(2)
  })
  it('aborts its request on unmount and cannot reuse a late projection in a new shell', async () => {
    let finish!: (response: Response) => void
    const fetcher = vi.fn().mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve }))
      .mockImplementationOnce(async () => json(projection(identity.principalId, false)))
    vi.stubGlobal('fetch', fetcher); await render()
    const signal = fetcher.mock.calls[0][1].signal as AbortSignal
    await act(async () => root.render(null))
    expect(signal.aborted).toBe(true)
    await render()
    await act(async () => finish(json(projection())))
    expect(container.querySelector('button')?.disabled).toBe(true)
    expect(fetcher).toHaveBeenCalledTimes(2)
  })
  it('rejects an additional capability owned by another application', async () => {
    const body = projection(); body.permissions['ai-pdm.admin'] = true
    vi.stubGlobal('fetch', vi.fn(async () => json(body))); await render()
    expect(container.textContent).toContain('無法確認操作權限')
  })
  it('invalidates once for publish/activation, fetches the new revision, and never replays a denied resource write', async () => {
    let revision = 'revision-1'
    let allowed = true
    const fetcher = vi.fn(async (url: string) => url.endsWith('/session')
      ? json({ ...projection(identity.principalId, allowed), governanceRevision: revision })
      : url.includes('/employees/') ? json({ code: 'FORBIDDEN' }, 403) : json({}))
    vi.stubGlobal('fetch', fetcher); await render()
    revision = 'revision-2'
    await act(async () => { await publishGovernancePolicy('revision-1', 'publish-1', 'fixture', 'workspace-1') })
    expect(fetcher.mock.calls.filter(([url]) => url.endsWith('/session'))).toHaveLength(2)
    expect(container.querySelector('button[data-revision]')?.getAttribute('data-revision')).toBe('revision-2')
    revision = 'revision-3'
    await act(async () => { await setActiveGovernanceVersion('revision-2', 'activate-1', 'fixture', 'version-2') })
    expect(fetcher.mock.calls.filter(([url]) => url.endsWith('/session'))).toHaveLength(3)
    expect(container.querySelector('button[data-revision]')?.getAttribute('data-revision')).toBe('revision-3')
    allowed = false
    await act(async () => { await orgMasterPermissionFetch('/api/orgmaster/employees/employee-a/identity', { method: 'POST', body: '{}' }) })
    expect(fetcher.mock.calls.filter(([url]) => url.includes('/employees/'))).toHaveLength(1)
    expect(fetcher.mock.calls.filter(([url]) => url.endsWith('/session'))).toHaveLength(4)
    expect(container.textContent).toContain('操作權限可能已變更')
    expect(container.querySelector<HTMLButtonElement>('button[data-state]')?.disabled).toBe(true)
  })
})
