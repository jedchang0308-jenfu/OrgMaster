/** @vitest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSeedDocumentV2 } from '../governance/migrateGovernanceV1ToV2'
import { RELEASE_READER, ORGMASTER_WORKSPACE_VIEWER_ROLE, readAiPdmRoleCatalog } from '../governance/aiPdmCatalog'
import type { GovernanceApiSnapshot, GovernanceVersionSummary } from '../governance/apiClient'
import { administrationFixture } from '../governance/administration.fixtures'
import { fullAccessDefinitionBindings } from '../governance/administrativeDefinitions'
import { GovernanceCenter } from './GovernanceCenter'

;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
const mocks = vi.hoisted(() => ({ loadGovernance: vi.fn(), loadGovernanceUserLinks: vi.fn(), allows: vi.fn(), validateGovernanceAssignment: vi.fn(), patchGovernanceDraft: vi.fn(), publishGovernanceChange: vi.fn(), loadGovernanceAudit: vi.fn(), setActiveGovernanceVersion: vi.fn() }))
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

async function render(snapshot: GovernanceApiSnapshot, canPublish = false, _runtimeMode = 'verified-session', initialSection: 'versions' | 'catalog' | 'assignments' | 'identity' | 'administrators' | 'check' = 'versions') {
  mocks.loadGovernance.mockResolvedValue({ payload: snapshot, revision: snapshot.revision })
  mocks.loadGovernanceUserLinks.mockResolvedValue({ payload: { contractVersion: 'orgmaster.governance-user-links.v1',
    links: snapshot.document.draft.identityLinks.map(link => ({ ...link, accountType: null })), revision: snapshot.revision }, revision: snapshot.revision })
  mocks.allows.mockReturnValue(canPublish)
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  mounted.push({ host, root })
  await act(async () => { root.render(<GovernanceCenter employees={[]} departments={[]} roles={[]} currentOrganizationVersionId="organization-current" initialSection={initialSection} />) })
  return host
}
beforeEach(() => {
  vi.clearAllMocks()
  mocks.publishGovernanceChange.mockReset()
  mocks.loadGovernanceAudit.mockResolvedValue({payload:{items:[],nextCursor:null}})
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>Response.json(url.includes('/changes')
    ? {contractVersion:'orgmaster.grease-trap-changes.v1',items:[],nextCursor:null}
    : {contractVersion:'orgmaster.grease-trap-qualifications.v1',users:[]})))
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }) })
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value() { this.open = true } })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value() { this.open = false } })
})
afterEach(() => { for (const { root, host } of mounted.splice(0)) { act(() => root.unmount()); host.remove() } vi.unstubAllGlobals() })

describe('ProJet users management in a read-only organization workspace', () => {
  async function renderUsers(manage = true, mobile = false) {
    const snapshot = fixture()
    mocks.loadGovernance.mockResolvedValue({ payload: snapshot, revision: snapshot.revision })
    mocks.loadGovernanceUserLinks.mockResolvedValue({ payload: { contractVersion: 'orgmaster.governance-user-links.v1',
      links: snapshot.document.draft.identityLinks.map(link => ({ ...link, accountType: null })), revision: snapshot.revision }, revision: snapshot.revision })
    mocks.allows.mockImplementation((permission: string) => manage && permission === 'orgmaster.governance.manage')
    Object.defineProperty(window, 'matchMedia', { configurable: true, value: () => ({ matches: mobile, addEventListener: vi.fn(), removeEventListener: vi.fn() }) })
    const user = { googleSubject: 'fixture-google-subject', accountId: 'fixture-account', principalId: 'fixture-principal', email: 'fixture@example.invalid', displayName: '測試使用者', kind: 'personal', enabled: true, revision: '3:7', identityStatus: 'ACTIVE', loginEligible: true, externalStatus: 'NONE' }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      expect(url).toBe('/api/orgmaster/projed-users/v1')
      return Response.json({ contractVersion: 'orgmaster.projed-users.v1', users: [user, {
        ...user, googleSubject: 'fixture-disabled-subject', principalId: 'fixture-disabled-principal',
        accountId: 'fixture-disabled-account', enabled: false, loginEligible: false,
      }] })
    }))
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    mounted.push({ host, root })
    await act(async () => { root.render(<GovernanceCenter employees={[]} departments={[]} roles={[]} currentOrganizationVersionId="organization-current" workspaceMutationAllowed={false} initialSection="projed-users" />) })
    return host
  }

  it('loads current input for user management and waits for full history when switching to assignments', async () => {
    const host = await renderUsers()
    expect(mocks.loadGovernanceUserLinks).toHaveBeenCalledTimes(1)
    expect(mocks.loadGovernance).not.toHaveBeenCalled()
    let resolve!: (value: unknown) => void
    mocks.loadGovernance.mockImplementationOnce(() => new Promise(done => { resolve = done }))
    await act(async () => [...host.querySelectorAll<HTMLButtonElement>('.governance-nav button')]
      .find(button => button.textContent === '角色指派')!.click())
    expect(mocks.loadGovernance).toHaveBeenCalledTimes(1)
    expect(host.querySelector('#assignment-settings-panel')).toBeNull()
    expect(host.querySelector('.governance-loading')).not.toBeNull()
    const full = fixture()
    await act(async () => resolve({ payload: full, revision: full.revision }))
    expect(host.querySelector('#assignment-settings-panel')).not.toBeNull()
    await act(async () => host.querySelector<HTMLButtonElement>('#assignment-changes-tab')!.click())
    expect(host.querySelector('#assignment-changes-panel')).not.toBeNull()
  })

  it('keeps ProJet account disable and restore available to a governance manager while the organization is read-only', async () => {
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
    await act(async () => host.querySelectorAll<HTMLButtonElement>('.governance-changes-table tbody tr button')[1].click())
    expect(host.querySelector('dialog[open]')).not.toBeNull()
    expect(host.textContent).toContain('第7次角色調整')
    expect(host.textContent).toContain('2026/10/05 07:06')
    expect(snapshot.versions.map(version=>version.versionNumber)).toEqual([6,7,9,8])
    expect([...host.querySelectorAll('button')].some(button=>/改用第|發布新版本|查看待發布/.test(button.textContent??''))).toBe(false)
    expect(host.querySelector('.governance-publish-box')).toBeNull()
  })
  it('opens an old catalog link at assignments and puts each needed action in its own system caption', async () => {
    const old = structuredClone(readAiPdmRoleCatalog()); old.catalogVersion='old';old.payloadHash='1'.repeat(64)
    const host = await render(withPublishedCatalog(fixture(),old),true,'verified-session','catalog')
    expect(host.querySelector('nav')?.textContent).not.toContain('應用角色目錄')
    expect([...host.querySelectorAll('button')].some(button => button.textContent === '特權設定')).toBe(false)
    expect(host.querySelector('.governance-privileged')).toBeNull()
    expect(host.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe('指派設定')
    expect(host.querySelector('#assignment-system-orgmaster')?.closest('caption')?.textContent).toContain('新增工作區唯讀角色')
    expect(host.querySelector('#assignment-system-ai-pdm')?.closest('caption')?.textContent).toContain('更新角色目錄')
    expect(host.querySelector('#assignment-system-financial-management-system')?.closest('caption')?.querySelector('button')).toBeNull()
    expect(host.querySelector('[aria-label="待發布變更"]')).toBeNull()
  })

  it.each([ORGMASTER_WORKSPACE_VIEWER_ROLE,RELEASE_READER])('only offers the absent role when $code exists', async (role) => {
    const snapshot = fixture()
    snapshot.document.draft.applicationRoles.push(role)
    const host = await render(withPublishedCatalog(snapshot),true,'verified-session','assignments')
    const buttons = [...host.querySelectorAll('.governance-matrix__caption-action')]
    expect(buttons).toHaveLength(1)
    expect(buttons[0].textContent).toContain(role.id === RELEASE_READER.id ? '新增工作區唯讀角色' : '新增發布驗證角色')
  })

  it('hides setup actions once the role exists and the catalog is already current', async () => {
    const snapshot=fixture();snapshot.document.draft.applicationRoles.push(ORGMASTER_WORKSPACE_VIEWER_ROLE, RELEASE_READER)
    const host=await render(withPublishedCatalog(snapshot),true,'verified-session','assignments')
    expect(host.querySelectorAll('.governance-matrix__caption-action')).toHaveLength(0)
  })

  it.each(['read-only','mobile'])('hides setup actions for %s access', async mode => {
    if(mode==='mobile') Object.defineProperty(window,'matchMedia',{configurable:true,value:()=>({matches:true,addEventListener:vi.fn(),removeEventListener:vi.fn()})})
    const host=await render(fixture(),mode!=='read-only','verified-session','assignments')
    expect(host.querySelectorAll('.governance-matrix__caption-action')).toHaveLength(0)
  })

  it('publishes the explicit login reader only and leaves staff unassigned', async () => {
    const snapshot = withPublishedCatalog(fixture())
    const host = await render(snapshot, true, 'verified-session', 'catalog')
    const button = [...host.querySelectorAll('button')].find(b => b.textContent === '新增發布驗證角色（僅查看員工登入帳號）')!
    await act(async () => button.click())
    expect(mocks.publishGovernanceChange).toHaveBeenCalledTimes(1)
    expect(mocks.publishGovernanceChange.mock.calls[0][1]).toMatchObject({type:'UPSERT_APPLICATION_ROLE', value:RELEASE_READER})
    expect(mocks.patchGovernanceDraft).not.toHaveBeenCalled()
  })

  it('publishes the missing viewer role once and removes its setup action after the published role appears', async () => {
    const snapshot=withPublishedCatalog(fixture())
    snapshot.document.draft=structuredClone(snapshot.document.draft)
    snapshot.document.draft.applicationRoles.push(ORGMASTER_WORKSPACE_VIEWER_ROLE)
    const published=structuredClone(snapshot.document)
    published.publishedVersions[0].policy.applicationRoles.push(ORGMASTER_WORKSPACE_VIEWER_ROLE)
    mocks.publishGovernanceChange.mockResolvedValue({payload:{document:published},revision:'new-revision'})
    const host=await render(snapshot,true,'verified-session','assignments')
    const button=host.querySelector<HTMLButtonElement>('#assignment-system-orgmaster')!.closest('caption')!.querySelector('button')!
    await act(async()=>button.click())
    expect(mocks.publishGovernanceChange).toHaveBeenCalledTimes(1)
    expect(mocks.publishGovernanceChange.mock.calls[0][1]).toMatchObject({type:'UPSERT_APPLICATION_ROLE',value:ORGMASTER_WORKSPACE_VIEWER_ROLE})
    expect(host.textContent).not.toContain('新增工作區唯讀角色')
    expect(mocks.patchGovernanceDraft).not.toHaveBeenCalled()
  })

  it('publishes the selected catalog binding from the PDM table and hides the action after adoption', async () => {
    const old=structuredClone(readAiPdmRoleCatalog());old.catalogVersion='old';old.payloadHash='1'.repeat(64)
    const snapshot=withPublishedCatalog(fixture(),old)
    const published=structuredClone(snapshot.document)
    Object.assign(published.publishedVersions[0],{externalRoleCatalogs:[snapshot.catalogs[0]]})
    mocks.publishGovernanceChange.mockResolvedValue({payload:{document:published},revision:'new-revision'})
    const host=await render(snapshot,true,'verified-session','assignments')
    await act(async()=>host.querySelector('#assignment-system-ai-pdm')!.closest('caption')!.querySelector<HTMLButtonElement>('button')!.click())
    expect(mocks.publishGovernanceChange.mock.calls[0]).toEqual(['governance-revision',expect.objectContaining({type:'ADOPT_ROLE_CATALOG'}),undefined,{catalogVersion:snapshot.catalogs[0].catalogVersion,catalogSha256:snapshot.catalogs[0].catalogSha256??snapshot.catalogs[0].payloadHash}])
    expect(host.textContent).not.toContain('更新角色目錄')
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
    expect(rows.map(row => row.cells[0].textContent)).toEqual(['平台超級管理員', '管理員', '管理員', '管理員', '管理員'])
    expect(rows[0].textContent).toContain('平台測試員工')
    expect(rows[1].textContent).toContain('已指派員工')
    expect(rows[0].querySelector('[role="status"]')).toBeNull()
    for (const row of rows.slice(2, 4)) {
      expect(row.querySelector('[role="status"]')).toBeNull()
      expect(row.textContent).toContain('繼承自平台超管')
    }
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
    const title=(table:HTMLTableElement)=>table.querySelector('.governance-matrix__caption-title')?.textContent??table.caption?.textContent
    expect(tables.map(title)).toEqual(['平台', 'OrgMaster', 'AI-PDM', 'JF-FMS', '油脂截留器'])
    const pdm = tables.find(table => title(table) === 'AI-PDM')!
    const org = tables.find(table => title(table) === 'OrgMaster')!
    expect(tables[3].textContent).not.toContain('負責人')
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

describe('unified users and accounts', () => {
  it('opens old identity links in the combined directory and preserves protected bindings', async () => {
    const snapshot = fixture()
    const link = { id:'identity-fixture', principalId:'principal-operator', issuer:'issuer', subjectHint:'account hint', subjectFingerprint:'fingerprint', employeeId:'employee-operator', status:'active' as const, validFrom:'2026-01-01T00:00:00Z', validTo:null }
    snapshot.document.draft.identityLinks = [link, {...link,id:'another-link',principalId:'another-account',employeeId:'another-employee'}]
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json({contractVersion:'orgmaster.users.v1',systems:[],users:[]})))
    const host = await render(snapshot,true,'verified-session','identity')
    expect(host.querySelector('nav')?.textContent).toContain('使用者管理')
    expect(host.querySelector('nav')?.textContent).not.toContain('帳號治理')
    expect(host.querySelector('nav')?.textContent).toContain('角色指派')
    expect(host.querySelectorAll('.users-table tbody tr')).toHaveLength(2)
    await act(async()=>host.querySelector<HTMLButtonElement>('.users-table tbody tr button')!.click())
    expect(host.querySelector('.users-account-detail')?.textContent).toContain('設定狀態啟用')
    expect(host.querySelector('.users-dialog')?.textContent).toContain('中央員工身分：待確認')
    expect(host.querySelector('.users-account-detail')?.textContent).not.toContain('停用身分連結')
    await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="關閉使用者明細"]')!.click())
    await act(async()=>host.querySelectorAll<HTMLButtonElement>('.users-table tbody tr button')[1].click())
    mocks.patchGovernanceDraft.mockResolvedValue({payload:snapshot,revision:snapshot.revision})
    const disable=[...host.querySelectorAll<HTMLButtonElement>('dialog button')].find(button=>button.textContent==='停用身分連結')!
    expect(disable).toBeDefined()
    mocks.loadGovernance.mockResolvedValueOnce({payload:snapshot,revision:'changed'})
    await act(async()=>disable.click())
    expect(mocks.patchGovernanceDraft).not.toHaveBeenCalled()
    await act(async()=>disable.click())
    expect(mocks.patchGovernanceDraft.mock.calls[0].slice(0,2)).toEqual(['governance-revision',expect.objectContaining({type:'SET_IDENTITY_LINK_STATUS',id:'another-link',status:'inactive'})])
    expect(mocks.publishGovernanceChange).not.toHaveBeenCalled()
  })
})

it.each(['administrators','check'] as const)('opens the old %s section in assignments without a separate navigation item', async(section)=>{
 const host=await render(fixture(),false,'verified-session',section)
 expect(host.querySelector('nav')?.textContent).not.toContain('平台管理員')
 expect(host.querySelector('nav')?.textContent).not.toContain('指派檢查')
 expect(host.querySelector('table.governance-matrix caption')?.textContent).toBe('平台')
 expect(host.querySelector('[role=tab][aria-selected=true]')?.textContent).toBe('指派設定')
 expect(host.querySelector('table.governance-matrix')?.textContent).toContain('平台超級管理員')
 expect(host.querySelector('table.governance-matrix')?.querySelector('button')).toBeNull()
})
