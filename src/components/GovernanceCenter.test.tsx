/** @vitest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSeedDocumentV2 } from '../governance/migrateGovernanceV1ToV2'
import { readAiPdmRoleCatalog } from '../governance/aiPdmCatalog'
import type { GovernanceApiSnapshot, GovernanceVersionSummary } from '../governance/apiClient'
import { administrationFixture } from '../governance/administration.fixtures'
import { fullAccessDefinitionBindings } from '../governance/administrativeDefinitions'
import { GovernanceCenter } from './GovernanceCenter'

;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
const mocks = vi.hoisted(() => ({ loadGovernance: vi.fn(), allows: vi.fn(), validateGovernanceAssignment: vi.fn(), patchGovernanceDraft: vi.fn(), publishGovernanceChange: vi.fn(), loadGovernanceAudit: vi.fn(), setActiveGovernanceVersion: vi.fn() }))
vi.mock('../auth/OrgMasterPermissionProvider', () => ({ useOrgMasterPermissions: () => ({ state: { kind: 'ready', projection: { management: { crossAppOverride: false } } }, allows: mocks.allows }) }))
vi.mock('../auth/AuthGate', () => ({ useAuthSession: () => ({ session: { user: { principalId: 'principal-operator', employeeId: 'employee-operator' } } }) }))
vi.mock('../governance/apiClient', async (importOriginal) => ({ ...await importOriginal<typeof import('../governance/apiClient')>(), ...mocks }))

function version(number: number, kind: GovernanceVersionSummary['kind'] = 'assignment-governance-v3'): GovernanceVersionSummary {
  return { id: 'version-' + number, kind, versionNumber: number, publishedAt: '2026-10-04T23:06:30.062Z', publishedByPrincipalId: 'principal-operator', publishReason: '第' + number + '次角色調整', snapshotHash: 'hash-' + number, organizationVersionId: 'current-unreadable-machine-id', effectState: 'not-synchronized' }
}
function fixture(activeId: string | null = 'version-7'): GovernanceApiSnapshot {
  const document = createSeedDocumentV2('2026-10-06T08:05:02.615Z')
  document.activePolicyVersionId = activeId
  document.draft.roleAssignments.push({ id: 'operator-admin', applicationId: 'orgmaster', employeeId: 'employee-operator', roleId: 'role-orgmaster-admin', roleCodeSnapshot: 'orgmaster_admin', roleNameSnapshot: '管理者', catalogVersion: null, scope: { kind: 'global' }, status: 'active', validFrom: '2026-01-01T00:00:00.000Z', validTo: null, effectState: 'orgmaster-enforced' })
  return { document: { ...document, draft: { ...document.draft, identityLinks: [] }, publishedVersions: [] }, catalogs: [readAiPdmRoleCatalog()], revision: 'governance-revision', activeVersionId: activeId, versions: [version(6, 'assignment-governance-v2'), version(7), version(9), version(8)] }
}
function withPublishedCatalog(snapshot: GovernanceApiSnapshot, catalog = readAiPdmRoleCatalog()) {
  snapshot.document.publishedVersions = [{
    kind: 'assignment-governance-v2', id: 'version-7', versionNumber: 7,
    publishedAt: '2026-10-04T23:06:30.062Z', publishedByPrincipalId: 'principal-operator',
    publishReason: '既有發布', snapshotHash: 'published-snapshot', effectState: 'not-synchronized',
    policy: snapshot.document.draft, externalRoleCatalogs: [catalog], organizationSnapshot: {
      workspaceVersionId: 'organization-current', workspaceRevision: 'organization-revision',
      capturedAt: '2026-10-04T23:06:30.062Z', employees: [], departments: [], organizationRoles: [], positions: [], assignments: [],
    },
  } as unknown as GovernanceApiSnapshot['document']['publishedVersions'][number]]
  return snapshot
}
const mounted: Array<{ host: HTMLElement; root: ReturnType<typeof createRoot> }> = []

async function render(snapshot: GovernanceApiSnapshot, canPublish = false, _runtimeMode = 'verified-session') {
  mocks.loadGovernance.mockResolvedValue({ payload: snapshot, revision: snapshot.revision })
  mocks.allows.mockReturnValue(canPublish)
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  mounted.push({ host, root })
  await act(async () => { root.render(<GovernanceCenter employees={[]} departments={[]} roles={[]} currentOrganizationVersionId="organization-current" initialSection="versions" />) })
  return host
}
beforeEach(() => {
  vi.clearAllMocks()
  mocks.loadGovernanceAudit.mockResolvedValue({payload:{items:[],nextCursor:null}})
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({contractVersion:'orgmaster.grease-trap-changes.v1',users:[],items:[],nextCursor:null})))
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }) })
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value() { this.open = true } })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value() { this.open = false } })
})
afterEach(() => { for (const { root, host } of mounted.splice(0)) { act(() => root.unmount()); host.remove() } vi.unstubAllGlobals() })

describe('ProJED users management in a read-only organization workspace', () => {
  async function renderUsers(manage = true, mobile = false) {
    const snapshot = fixture()
    mocks.loadGovernance.mockResolvedValue({ payload: snapshot, revision: snapshot.revision })
    mocks.allows.mockImplementation((permission: string) => manage && permission === 'orgmaster.governance.manage')
    Object.defineProperty(window, 'matchMedia', { configurable: true, value: () => ({ matches: mobile, addEventListener: vi.fn(), removeEventListener: vi.fn() }) })
    const user = { googleSubject: 'fixture-google-subject', accountId: 'fixture-account', principalId: 'fixture-principal', email: 'fixture@example.invalid', displayName: '測試使用者', kind: 'personal', enabled: true, revision: '3:7', identityStatus: 'ACTIVE', loginEligible: true, externalStatus: 'NONE' }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ contractVersion: 'orgmaster.users.v1', systems: ['orgmaster','ai-pdm','financial-management-system','projed'].map(applicationId=>({applicationId,state:'READY'})), users: [user, { ...user, googleSubject: 'fixture-disabled-subject', enabled: false, loginEligible: false }].map(account=>({id:account.googleSubject,principalId:account.principalId,displayName:account.displayName,email:account.email,kind:'nonemployee',systems:[{applicationId:'projed',status:account.enabled?'ELIGIBLE':'DISABLED',projed:account}]})) })))
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    mounted.push({ host, root })
    await act(async () => { root.render(<GovernanceCenter employees={[]} departments={[]} roles={[]} currentOrganizationVersionId="organization-current" workspaceMutationAllowed={false} initialSection="projed-users" />) })
    return host
  }

  it('keeps ProJED account disable and restore available to a governance manager while the organization is read-only', async () => {
    const host = await renderUsers()
    await act(async () => host.querySelector<HTMLButtonElement>('tbody button')!.click())
    expect([...host.querySelectorAll('dialog button')].some(button => button.textContent === '停用')).toBe(true)
    expect([...host.querySelectorAll<HTMLButtonElement>('dialog button')].every(button => !button.disabled)).toBe(true)
    expect(mocks.allows).toHaveBeenCalledWith('orgmaster.governance.manage')
  })

  it('keeps account metadata read-only without governance manage permission', async () => {
    const host = await renderUsers(false)
    expect(host.querySelectorAll('tbody tr')).toHaveLength(2)
    await act(async () => host.querySelector<HTMLButtonElement>('tbody button')!.click())
    expect([...host.querySelectorAll('dialog button')].some(button => /^(停用|恢復)$/.test(button.textContent ?? ''))).toBe(false)
  })

  it('keeps the mobile account directory read-only even with governance manage permission', async () => {
    const host = await renderUsers(true, true)
    expect(host.textContent).toContain('手機僅供閱讀')
    expect(host.querySelectorAll('tbody tr')).toHaveLength(2)
    await act(async () => host.querySelector<HTMLButtonElement>('tbody button')!.click())
    expect([...host.querySelectorAll('dialog button')].some(button => /^(停用|恢復)$/.test(button.textContent ?? ''))).toBe(false)
  })
})

describe('governance version presentation', () => {
  it('opens old version links inside assignment change history without publishing or switching versions', async () => {
    const snapshot = fixture()
    const host = await render(snapshot, true)
    expect(host.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe('變更紀錄')
    expect(host.querySelector('nav')?.textContent).not.toContain('發布版本')
    expect(host.querySelector('nav')?.textContent).not.toContain('稽核')
    expect(host.textContent).toContain('第7次角色調整')
    expect(host.textContent).toContain('2026/10/05 07:06')
    expect(snapshot.versions.map(version=>version.versionNumber)).toEqual([6,7,9,8])
    expect([...host.querySelectorAll('button')].some(button=>/改用第|發布新版本|查看待發布/.test(button.textContent??''))).toBe(false)
    expect(host.querySelector('.governance-publish-box')).toBeNull()
  })
  it('offers catalog adoption only in the catalog section and never publishes assignment drafts from history', async () => {
    const old = structuredClone(readAiPdmRoleCatalog()); old.catalogVersion='old';old.payloadHash='1'.repeat(64)
    const host = await render(withPublishedCatalog(fixture(),old),true)
    expect(host.textContent).not.toContain('套用角色目錄更新')
    const catalog=[...host.querySelectorAll('nav button')].find(button=>button.textContent==='應用角色目錄') as HTMLButtonElement
    await act(async()=>catalog.click())
    expect(host.textContent).toContain('套用角色目錄更新')
    expect(host.querySelector('[aria-label="待發布變更"]')).toBeNull()
  })
  it('shows an empty history only after its sources return successfully', async () => {
    const host=await render({...fixture(null),versions:[]})
    expect(host.textContent).toContain('尚無變更紀錄')
    expect(host.querySelector('[role="alert"]')).toBeNull()
  })

  it('omits the removed governance heading in a local development session', async () => {
    const host = await render(fixture(), false, 'local-development')
    expect(host.textContent).not.toContain('本機治理沙盒')
  })

  it('pins the required administrator row and warns only for systems without a current direct appointment', async () => {
    const snapshot = withPublishedCatalog(fixture())
    const { grant, policy } = administrationFixture()
    const active = grant('p-admin', '已指派員工', false, 'current')
    const fms = { ...active, applicationId: 'financial-management-system' as const, employeeId: '財務測試員工' }
    snapshot.document.publishedVersions[0].policy = {
      ...snapshot.document.publishedVersions[0].policy,
      administration: { ...policy.administration!, grants: [
        active, grant('p-root', '平台測試員工', true, 'root'),
        { ...fms, id: 'future', validFrom: '2099-01-01T00:00:00Z' },
        { ...fms, id: 'expired', validTo: '2026-01-01T00:00:00Z' },
        { ...fms, id: 'revoked', status: 'revoked' },
      ] },
    }
    const host = await render(snapshot, true)
    const assignments = [...host.querySelectorAll<HTMLButtonElement>('nav button')].find(button => button.textContent === '角色指派')!
    await act(async () => assignments.click())
    const rows = [...host.querySelectorAll<HTMLTableRowElement>('table.governance-matrix tbody tr:first-child')]
    expect(rows.map(row => row.cells[0].textContent)).toEqual(['管理員', '管理員', '管理員', '管理員'])
    expect(rows[0].textContent).toContain('已指派員工')
    expect(rows[0].querySelector('[role="status"]')).toBeNull()
    for (const row of rows.slice(1, 3)) expect(row.querySelector('[role="status"]')?.textContent).toContain('請指定人選')
    expect(rows.every(row => !row.querySelector('button[aria-label^="刪除"]'))).toBe(true)
    expect(host.querySelector('button[aria-label="新增 OrgMaster 管理者 指派"]')).toBeNull()
    expect(host.querySelector('details')?.textContent).toContain('OrgMaster 管理者')
  })

  it('keeps matching role IDs in their own system table and opens the corresponding add dialog', async () => {
    const snapshot = fixture()
    snapshot.document.draft.applications = [
      ...snapshot.document.draft.applications.filter(application => application.id !== 'financial-management-system'),
      { id: 'financial-management-system', name: 'Financial Management System', status: 'active' },
    ]
    const pdmRole = snapshot.catalogs[0].roles.find(role => role.code === 'pdm_admin')!
    snapshot.document.draft.applicationRoles.push({
      id: pdmRole.stableRoleId, applicationId: 'orgmaster', code: 'internal_reviewer',
      name: '內部覆核', status: 'active', systemDefined: false,
    })
    snapshot.document.draft.roleAssignments.push({ ...snapshot.document.draft.roleAssignments[0], id: 'old-financial-owner',
      applicationId: 'financial-management-system', roleId: 'role-owner', roleNameSnapshot: '負責人' })
    const host = await render(snapshot, true)
    const assignments = [...host.querySelectorAll<HTMLButtonElement>('nav button')].find(button => button.textContent === '角色指派')!
    await act(async () => assignments.click())
    const tables = [...host.querySelectorAll<HTMLTableElement>('table.governance-matrix')]
    expect(tables.map(table => table.caption?.textContent)).toEqual(['OrgMaster', 'AI-PDM', 'JF-FMS', '油脂截留器'])
    const pdm = tables.find(table => table.caption?.textContent === 'AI-PDM')!
    const org = tables.find(table => table.caption?.textContent === 'OrgMaster')!
    expect(tables[2].textContent).not.toContain('負責人')
    expect(host.querySelector('details')?.textContent).toContain('負責人')
    expect(pdm.textContent).not.toContain(pdmRole.presentationName ?? pdmRole.displayName)
    expect(pdm.textContent).not.toContain('內部覆核')
    expect(org.textContent).not.toContain(pdmRole.presentationName ?? pdmRole.displayName)
    const add = org.querySelector<HTMLButtonElement>('button[aria-label="新增 內部覆核 指派"]')!
    await act(async () => add.click())
    expect(host.querySelector('dialog header small')?.textContent).toBe('OrgMaster · 內部覆核')
  })

  it('publishes the selected appointment expiry immediately without changing its subject', async () => {
    const snapshot = fixture()
    const role = {id: 'internal-review', applicationId: 'orgmaster' as const, name: '內部覆核', code: 'reviewer', status: 'active' as const, systemDefined: false}
    snapshot.document.draft.applicationRoles.push(role)
    const grant = {...snapshot.document.draft.roleAssignments[0], id: 'manual-review', roleId: role.id,
      roleNameSnapshot: role.name, roleCodeSnapshot: role.code, basis: 'manual', subjectKind: 'employee', targetPrincipalId: null}
    snapshot.document.draft.roleAssignments.push(grant)
    mocks.validateGovernanceAssignment.mockResolvedValue({payload: {status: 'valid'}})
    mocks.publishGovernanceChange.mockResolvedValue({payload: {document: snapshot.document}, revision: 'updated'})
    const host = await render(snapshot, true)
    const button = (label: string) => [...host.querySelectorAll('button')].find(node => node.textContent === label)!
    await act(async () => button('角色指派').click())
    await act(async () => host.querySelector<HTMLButtonElement>('.governance-matrix__person-name')!.click())
    await act(async () => button('調整期限').click())
    const field = host.querySelector<HTMLInputElement>('dialog input[type="datetime-local"]')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(field,'2030-06-15T12:00')
      field.dispatchEvent(new Event('input',{bubbles:true}))
    })
    await act(async () => button('確認並發布').click())
    const saved = mocks.publishGovernanceChange.mock.calls[0][1].value
    expect(mocks.patchGovernanceDraft).not.toHaveBeenCalled()
    expect(saved).toMatchObject({id: grant.id, roleId: role.id, employeeId: grant.employeeId, scope: grant.scope,
      validFrom: grant.validFrom, validTo: new Date('2030-06-15T12:00').toISOString()})
    expect(saved).not.toHaveProperty('basis')
  })

  it('keeps manual publication controls removed even when administrator seats are vacant', async () => {
    const host=await render(withPublishedCatalog(fixture()),true)
    expect(host.querySelector('.governance-publish-box')).toBeNull()
    expect(mocks.setActiveGovernanceVersion).not.toHaveBeenCalled()
  })

  it('shows a visible initial network failure without an assignment matrix, then reloads on refresh', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ contractVersion: 'orgmaster.grease-trap-qualifications.v1', users: [] })))
    const networkFailure = new TypeError('Failed to fetch')
    mocks.loadGovernance.mockRejectedValueOnce(networkFailure).mockResolvedValueOnce({ payload: fixture('version-7'), revision: 'governance-revision' })
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    mounted.push({ host, root })

    await act(async () => { root.render(<GovernanceCenter employees={[]} departments={[]} roles={[]} currentOrganizationVersionId="organization-current" initialSection="assignments" refreshToken={0} />) })
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('治理操作未完成')
    expect(host.querySelector('.governance-matrix')).toBeNull()
    expect(host.textContent).not.toContain('各系統角色指派')

    await act(async () => { root.render(<GovernanceCenter employees={[]} departments={[]} roles={[]} currentOrganizationVersionId="organization-current" initialSection="assignments" refreshToken={1} />) })
    expect(host.querySelector('[role="alert"]')).toBeNull()
    expect(host.querySelector('.governance-matrix')).not.toBeNull()
    expect(mocks.loadGovernance).toHaveBeenCalledTimes(2)
  })
})
