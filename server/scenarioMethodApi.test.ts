import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { afterEach, expect, it, vi } from 'vitest'
import { createOrgDocumentFile } from '../src/documentStorage'
import type { DutyMapTarget } from '../src/dutyMap'
import { editDutyMap } from '../src/dutyMapEditing'
import { createDutyMapSeed } from '../src/dutyMapSeed'
import type { EditorDocumentV1, ManagementMethodStoreV1 } from '../src/managementMethods/types'
import { executeOrganizationCommand } from '../src/organizationCommands'
import { buildScenarioComparison, buildScenarioComparisonInput } from '../src/scenarioComparison'
import { screenshotOrganizationState } from '../src/screenshotData'
import type { OrgDirectoryState } from '../src/types'
import { createWorkspaceManifest, type WorkspaceDocumentResult } from '../src/versionWorkspace'
import { bodyHash, getManagementMethodPaths, provideReadable, saveDraft, stopReadable } from './managementMethodStore'
import * as catalogReader from './managementMethodStore'
import * as authorization from './managementMethodAuthorization'
import * as workspaceReader from './orgmasterWorkspaceStore'
import { createOrgmasterApiMiddleware } from './orgmasterApi'
import { DEVELOPMENT_AUTH_PROFILES, DEV_ISSUER, type DevelopmentAuthProfile } from './orgmasterGovernanceIdentity'
import { setVerifiedRequestIdentity } from './orgmasterRequestIdentity'
import type { OrgmasterSession } from './orgmasterSessionRepository'

const roots: string[] = []
afterEach(async () => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})
const body = (text: string): EditorDocumentV1 => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })
async function setup(
  state = createDutyMapSeed(structuredClone(screenshotOrganizationState)),
  targets: DutyMapTarget[] = state.dutyMap!.groups.slice(0, 2).map(group => ({ kind: 'group', id: group.id })),
) {
  vi.stubEnv('ORGMASTER_PERSISTENCE_MODE', 'local-json')
  const root = await mkdtemp(join(tmpdir(), 'orgmaster-scenario-'))
  roots.push(root)
  const paths = getManagementMethodPaths(root)
  await mkdir(paths.media, { recursive: true })
  const bytes = Buffer.from([137,80,78,71,13,10,26,10])
  const image = { id: 'image-1', storedFileRef: 'image-1.png', mimeType: 'image/png' as const, methodId: 'purchase',
    contentHash: createHash('sha256').update(bytes).digest('hex'), byteSize: bytes.length, createdByPrincipalId: 'author',
    altText: '', width: null, height: null, pendingCreationRequestId: null, unreferencedSince: null, createdAt: '2026-01-01T00:00:00.000Z' }
  await writeFile(join(paths.media, image.storedFileRef), bytes.toString('base64'))
  const original = body('建立時原文')
  original.content.push({ type: 'methodImage', attrs: { mediaId: image.id } })
  const at = image.createdAt
  const draft = { bodyFormat: 'editor-json-v1' as const, body: original, revision: 'original', bodyHash: bodyHash(original),
    mediaIds: [image.id], updatedAt: at, updatedByPrincipalId: 'author' }
  const method = { id: 'purchase', code: 'MP-0001', title: '採購辦法', methodRevision: 'm1', workingDraft: draft,
    creationRequestId: 'request', creationInputHash: 'hash', ownerEmployeeId: 'owner',
    readableSnapshot: { ...draft, title: '採購辦法', ownerEmployeeId: 'owner', sourceDraftRevision: draft.revision, providedByPrincipalId: 'author', providedAt: at },
    generationMeta: { provider: 'fake' as const, model: 'fixture', promptVersion: 'management-method-draft-v1' as const,
      providerRequestId: null, durationMs: 0, inputTokens: null, outputTokens: null, generatedAt: at },
    createdAt: at, updatedAt: at, createdByPrincipalId: 'author', updatedByPrincipalId: 'author' }
  const catalog: ManagementMethodStoreV1 = { app: 'OrgMasterManagementMethods', schemaVersion: 1, nextMethodNumber: 2, methods: [method], mediaAssets: [image], commandReceipts: [] }
  await writeFile(paths.current, JSON.stringify(catalog))
  state.dutyMap!.methodLinks = targets.map((target, index) => ({ id: 'link-' + index, methodId: method.id, target }))
  const versionDir = join(root, 'data', 'orgmaster-versions')
  await mkdir(versionDir)
  const manifest = createWorkspaceManifest('current', at)
  manifest.entries.push({ ...manifest.entries[0], id: 'legacy', kind: 'draft', name: '舊草稿', basedOnVersionId: 'current' })
  await writeFile(join(root, 'data', 'orgmaster-workspace.v1.json'), JSON.stringify(manifest))
  await writeFile(join(versionDir, 'current.json'), JSON.stringify(createOrgDocumentFile(state, 'document', at)))
  await writeFile(join(versionDir, 'legacy.json'), JSON.stringify(createOrgDocumentFile(state, 'draft', at)))
  const middleware = createOrgmasterApiMiddleware(root)
  const dispatch = async (url: string, verb = 'GET', data?: unknown, profileId: DevelopmentAuthProfile['id'] | null = 'administrator') => {
    const req = Readable.from(data === undefined ? [] : [Buffer.from(JSON.stringify(data))]) as IncomingMessage
    req.url = '/api/orgmaster/' + url
    req.method = verb
    req.headers = { 'content-type': 'application/json' }
    const profile = DEVELOPMENT_AUTH_PROFILES.find(value => value.id === profileId)
    if (profile) setVerifiedRequestIdentity(req, { identityIssuer: DEV_ISSUER, identitySubject: profile.subject,
      principalId: profile.principalId, employeeId: profile.employeeId } as OrgmasterSession)
    const res = new EventEmitter() as ServerResponse
    res.setHeader = () => res
    return new Promise<{ status: number; data: any }>((resolve, reject) => {
      res.end = ((raw: string | Buffer) => { resolve({ status: res.statusCode, data: Buffer.isBuffer(raw) ? raw : JSON.parse(raw) }); return res }) as ServerResponse['end']
      middleware(req, res, () => reject(Error('Missing route')))
    })
  }
  async function create(sourceVersionId: string, name: string) {
    const index = await dispatch('workspace')
    const result = await dispatch('workspace/versions', 'POST', { sourceVersionId, name, expectedManifestRevision: index.data.manifestRevision })
    expect(result.status).toBe(201)
    return result.data.createdVersionId as string
  }
  return { root, paths, bytes, original, state, targets, dispatch, create }
}

it('compare GET pairs the ordinary view with the current workspace projection using the same method permissions and catalog', async () => {
  const f = await setup()
  const id = await f.create('current', '比較')
  const path = 'scenario-methods/' + id
  const currentRead = vi.spyOn(workspaceReader, 'readCurrentWorkspaceVersion')
  const ordinary = await f.dispatch(path, 'GET', undefined, 'employee')
  expect(ordinary.status).toBe(200)
  expect(ordinary.data).not.toHaveProperty('view')
  expect(ordinary.data).not.toHaveProperty('current')
  expect(currentRead).not.toHaveBeenCalled()

  const currentPath = join(f.root, 'data', 'orgmaster-versions', 'current.json')
  const document = JSON.parse(await readFile(currentPath, 'utf8'))
  document.state.departments[0].name = '建立方案後才更名的部門'
  document.state.dutyMap.methodLinks.push({ id: 'removed-link', methodId: 'unavailable-method', target: f.targets[0] })
  await writeFile(currentPath, JSON.stringify(document))
  const current = (await f.dispatch('workspace/versions/current', 'GET', undefined, 'employee')).data.document.state
  const catalog = vi.spyOn(catalogReader, 'readExistingMethodCatalog')
  const access = vi.spyOn(authorization, 'scenarioMethodPermissions')
  const result = await f.dispatch(path + '?compare=1', 'GET', undefined, 'employee')
  expect(result).toStrictEqual({ status: 200, data: { view: ordinary.data, current } })
  expect(result.data.current.departments[0].name).toBe('建立方案後才更名的部門')
  expect(result.data.current.dutyMap.methodLinks.map((link: { methodId: string }) => link.methodId)).toEqual(['purchase', 'purchase'])
  expect(currentRead).toHaveBeenCalledTimes(1)
  expect(catalog).toHaveBeenCalledTimes(1)
  expect(access).toHaveBeenCalledTimes(1)

  access.mockResolvedValue({ readReadable: false, readDraft: true, editDraft: true, create: true })
  const restricted = await f.dispatch(path + '?compare=1')
  expect(restricted.status).toBe(200)
  expect(restricted.data.current.dutyMap.methodLinks).toEqual([])
  expect(restricted.data.view.methods).toEqual([])
  expect(access).toHaveBeenCalledTimes(2)
  currentRead.mockClear()
  expect((await f.dispatch(path + '?compare=1', 'GET', undefined, null)).status).toBe(401)
  expect(currentRead).not.toHaveBeenCalled()
})

it('pins body, image bytes and organization at creation; edits, links, retirement and descendants remain independent', async () => {
  const f = await setup()
  const a = await f.create('current', '方案 A')
  const b = await f.create('current', '方案 B')
  const path = 'scenario-methods/' + a
  const initial = (await f.dispatch(path)).data
  expect(initial).toMatchObject({ baselineStatus: 'fixed', canCreate: true })
  expect(initial.orgBaseline.departments).toEqual(f.state.departments)
  expect(initial.methods[0].baseline.body).toEqual(f.original)
  const organization = (await f.dispatch('workspace/versions/' + a)).data
  organization.document.state.departments[0].name = '方案內調整的部門'
  expect((await f.dispatch('workspace/versions/' + a, 'PUT', { document: organization.document,
    expectedVersionRevision: organization.version.revision, mode: 'draft-edit' })).status).toBe(200)
  const reloaded = (await f.dispatch(path)).data
  expect(reloaded.orgBaseline.departments).toEqual(initial.orgBaseline.departments)
  const currentDraft = await saveDraft(f.root, 'purchase', 'original', 'revise', body('現行新文'), 'author')
  const shared = currentDraft.result.method
  await provideReadable(f.root, 'purchase', shared.workingDraft.revision, shared.methodRevision, 'publish', 'author')
  await rm(join(f.paths.media, 'image-1.png'))
  const mediaUrl = path + '/media/purchase/image-1'
  expect((await f.dispatch(mediaUrl)).data).toEqual(f.bytes)
  let revision = reloaded.revision
  const write = async (command: unknown) => {
    const reply = await f.dispatch(path, 'POST', { expectedRevision: revision, command })
    expect(reply.status).toBe(200)
    revision = reply.data.revision
    return reply.data
  }
  const edit = { type: 'edit', methodId: 'purchase', title: '草稿交接', body: body('草稿新文') }
  expect((await f.dispatch(path, 'POST', { expectedRevision: revision, command: { ...edit, links: [{ kind: 'duty', id: 'missing' }] } })).status).toBe(422)
  expect((await f.dispatch(path)).data.revision).toBe(revision)
  const edited = await write({ ...edit, links: f.targets })
  expect(edited.methods[0]).toMatchObject({ baseline: { body: f.original }, scenario: { body: body('草稿新文') }, current: { body: body('現行新文') } })
  await write({ type: 'retire', methodId: 'purchase', retired: true })
  await write({ type: 'links', methodId: 'purchase', links: [f.targets[0]] })
  const created = await write({ type: 'create', title: '方案專屬', body: body('第一版'), links: [f.targets[1]] })
  const privateId = created.methods.find((m: { scenarioOnly: boolean }) => m.scenarioOnly).id
  await write({ type: 'edit', methodId: privateId, title: '方案專屬', body: body('第二版') })
  const reverse = 'duty-map/method-links?versionId=' + a + '&methodId='
  expect((await f.dispatch(reverse + 'purchase')).data.links.map((l: { target: unknown }) => l.target)).toEqual([f.targets[0]])
  expect((await f.dispatch(reverse + privateId)).data.links).toHaveLength(1)
  const child = await f.create(a, '衍生方案')
  const inherited = (await f.dispatch('scenario-methods/' + child)).data
  expect(inherited.orgBaseline.departments[0].name).toBe('方案內調整的部門')
  expect(inherited.methods[0]).toMatchObject({ baseline: { title: '草稿交接' }, baselineRetired: true, retired: true, baselineLinks: [f.targets[0]] })
  expect(inherited.methods[1]).toMatchObject({ id: privateId, baseline: { body: body('第二版') }, links: [f.targets[1]] })
  const restored = await write({ type: 'retire', methodId: 'purchase', retired: false })
  expect(restored.methods[0]).toMatchObject({ retired: false, links: [f.targets[0]], scenario: { title: '草稿交接' } })
  expect((await f.dispatch('scenario-methods/' + child)).data.methods[0].retired).toBe(true)
  expect((await f.dispatch('scenario-methods/' + b)).data.methods).toHaveLength(1)
  expect((await f.dispatch('duty-map/method-links?versionId=current&methodId=purchase')).data.links).toHaveLength(2)
  expect(await f.dispatch(path + '/media/' + privateId + '/image-1')).toMatchObject({ status: 404 })
  const workspace = (await f.dispatch('workspace/versions/' + a)).data
  expect(workspace.document.state.dutyMap.methodLinks).toEqual([])
  expect(JSON.stringify(workspace)).not.toContain('草稿交接')
  expect(JSON.stringify(workspace)).not.toContain(privateId)
})

it('reopens the combined purchase reassignment and procedure revision, including its derived draft and references', async () => {
  const purchase = { kind: 'duty' as const, id: 'duty-parts-purchase' }
  const title = '產品零件採購'
  const state: OrgDirectoryState = {
    ...structuredClone(screenshotOrganizationState),
    duties: [{ id: purchase.id, title, description: '依零件需求下單' }],
    dutyPositionRelations: [{ id: 'original-executor', dutyId: purchase.id, relationType: 'execute', isPrimaryExecutor: true,
      order: 0, target: { kind: 'position', positionId: 'position-procurement-specialist' } }],
    dutyMap: { schemaVersion: 1, companyName: '測試公司', groups: [
      { id: 'admin-work', departmentId: 'department-management', title: '行政採購', order: 0 },
      { id: 'production-work', departmentId: 'department-production', title: '生產備料', order: 0 },
    ], memberships: [{ dutyId: purchase.id, groupId: 'admin-work', order: 0, planningStage: null }],
    chapterLinks: [], methodLinks: [], flywheels: [], relationships: [], sourceBindings: [], departmentLayout: [] },
  }
  const f = await setup(state, [purchase])
  const reopen = async (id: string): Promise<WorkspaceDocumentResult> => {
    const reply = await f.dispatch('workspace/versions/' + id)
    expect(reply.status).toBe(200)
    return reply.data
  }
  const currentBefore = await reopen('current')
  const catalogBefore = await readFile(f.paths.current, 'utf8')
  const parentId = await f.create('current', '零件採購試排')
  const parent = await reopen(parentId)
  const moved = editDutyMap(parent.document.state, { type: 'move', target: purchase, parent: { kind: 'group', id: 'production-work' } })
  const transfer = executeOrganizationCommand(moved, { type: 'TRANSFER_PRIMARY_DUTY_EXECUTOR', dutyId: purchase.id,
    sourceRelationId: 'original-executor', targetPositionId: 'position-production-manager', targetRelationId: 'production-executor' })
  expect(transfer.status).toBe('applied')
  const submitted = createOrgDocumentFile(transfer.state, 'draft')
  const saved = await f.dispatch('workspace/versions/' + parentId, 'PUT', {
    document: submitted, expectedVersionRevision: parent.version.revision, mode: 'draft-edit',
  })
  expect(saved.status).toBe(200)
  const methodPath = 'scenario-methods/' + parentId
  const initial = await f.dispatch(methodPath)
  expect(initial.status).toBe(200)
  const revisedBody = body('生產部經理依需求核對零件後下單，並將交期回報生產備料。')
  const edit = await f.dispatch(methodPath, 'POST', { expectedRevision: initial.data.revision,
    command: { type: 'edit', methodId: 'purchase', title: '採購辦法', body: revisedBody } })
  expect(edit.status).toBe(200)
  const childId = await f.create(parentId, '零件採購衍生方案')

  const reopened = await reopen(parentId)
  expect(reopened.version.revision).toBe(saved.data.version.revision)
  expect(reopened.document).toStrictEqual(submitted)
  const view = await f.dispatch(methodPath)
  expect(view.status).toBe(200)
  const currentForComparison = await reopen('current')
  const rows = buildScenarioComparison(buildScenarioComparisonInput(view.data, reopened.document.state, currentForComparison.document.state))
  expect(rows.map(r => r.group)).toEqual(['職掌歸屬', '職位分工', '管理辦法'])
  expect(rows[0]).toMatchObject({ title, target: purchase, baseline: '部門：管理部\n大項：行政採購', draft: '部門：生產部\n大項：生產備料' })
  expect(rows[1]).toMatchObject({ target: purchase, baseline: '主執行：採購專員', draft: '主執行：生產部經理' })
  expect(rows[2]).toMatchObject({ methodId: 'purchase', change: '正文修改', documents: { baseline: { body: f.original }, draft: { body: revisedBody } } })
  expect(rows[2].references).toStrictEqual([{ target: purchase, label: '生產部／生產備料／產品零件採購', locatable: true }])
  expect(rows.every(row => row.current === undefined)).toBe(true)
  const reverse = await f.dispatch('duty-map/method-links?versionId=' + parentId + '&methodId=purchase')
  expect(reverse.status).toBe(200)
  expect(reverse.data.links).toStrictEqual([{ target: purchase, title, departmentId: 'department-production', departmentName: '生產部',
    groupId: 'production-work', groupTitle: '生產備料' }])

  const child = await reopen(childId)
  expect(child.version.basedOnVersionId).toBe(parentId)
  expect(child.document.state).toStrictEqual(submitted.state)
  expect(child.document).toStrictEqual(JSON.parse(await readFile(join(f.root, 'data', 'orgmaster-versions', childId + '.json'), 'utf8')))
  const inherited = await f.dispatch('scenario-methods/' + childId)
  expect(inherited.status).toBe(200)
  expect(inherited.data.orgBaseline).toStrictEqual(submitted.state)
  expect(inherited.data.methods).toHaveLength(1)
  const childMethod = inherited.data.methods[0]
  expect(childMethod.baseline).toStrictEqual(view.data.methods[0].scenario)
  expect(childMethod.scenario).toStrictEqual(childMethod.baseline)
  expect(childMethod.baselineLinks).toStrictEqual([purchase])
  expect(childMethod.links).toStrictEqual([purchase])
  expect(await reopen('current')).toStrictEqual(currentBefore)
  expect(await readFile(f.paths.current, 'utf8')).toBe(catalogBefore)
})

it('requires explicit initialization for legacy drafts and serializes competing changes and archive writes', async () => {
  const f = await setup()
  const missing = (await f.dispatch('scenario-methods/legacy')).data
  expect(missing).toMatchObject({ baselineStatus: 'missing', orgBaseline: null, canInitialize: true, methods: [] })
  expect((await f.dispatch('duty-map?versionId=legacy')).data.methods).toEqual([])
  expect(JSON.stringify((await f.dispatch('workspace/versions/legacy')).data)).not.toContain('"methodId":"purchase"')
  const child = await f.create('legacy', '衍生舊草稿')
  const childView = (await f.dispatch('scenario-methods/' + child)).data
  expect(childView.baselineStatus).toBe('missing')
  expect(childView.orgBaseline.departments).toEqual(f.state.departments)
  const change = (revision: string, command: unknown) => f.dispatch('scenario-methods/legacy', 'POST', { expectedRevision: revision, command })
  const initialized = (await change(missing.revision, { type: 'initialize' })).data
  expect(initialized).toMatchObject({ baselineStatus: 'fixed', orgBaseline: null, methods: [{ baselineLinks: f.targets }] })
  const command = { type: 'create', title: '並行建立', body: body('新規') }
  const results = await Promise.all([change(initialized.revision, command), change(initialized.revision, command)])
  expect(results.map(r => r.status).sort()).toEqual([200, 409])
  const after = (await f.dispatch('scenario-methods/legacy')).data
  expect(after.methods).toHaveLength(2)
  expect((await change(after.revision, { type: 'links', methodId: 'purchase', links: [{ kind: 'duty', id: 'missing' }] })).status).toBe(422)
  const manifest = (await f.dispatch('workspace')).data
  await f.dispatch('workspace/versions/legacy', 'PATCH', { action: 'archive', expectedManifestRevision: manifest.manifestRevision })
  expect((await change(after.revision, command)).status).toBe(403)
  expect((await f.dispatch('scenario-methods/legacy')).data).toMatchObject({ canCreate: false, revision: after.revision })
})

it('leaves the manifest untouched when a referenced attachment cannot be frozen', async () => {
  const f = await setup()
  const index = (await f.dispatch('workspace')).data
  await writeFile(join(f.paths.media, 'image-1.png'), Buffer.from('broken').toString('base64'))
  const failed = await f.dispatch('workspace/versions', 'POST', { sourceVersionId: 'current', name: '缺附件',
    expectedManifestRevision: index.manifestRevision })
  expect(failed.status).toBeGreaterThanOrEqual(500)
  expect((await f.dispatch('workspace')).data).toEqual(index)
})

it('checks workspace and document capabilities on each command, map, comparison and media read', async () => {
  const f = await setup()
  const a = await f.create('current', '隔離方案')
  const path = 'scenario-methods/' + a
  const initial = (await f.dispatch(path)).data
  const edit = { command: { type: 'edit', methodId: 'purchase', title: '不允許', body: body('內容') }, expectedRevision: initial.revision }
  for (const role of ['method-manager', 'governance-manager'] as const) {
    expect((await f.dispatch(path, 'POST', edit, role)).status).toBe(403)
    expect((await f.dispatch(path, 'GET', undefined, role)).data.methods[0].canEdit).toBe(false)
  }
  expect((await f.dispatch(path, 'GET', undefined, null)).status).toBe(401)
  const newMethod = (await f.dispatch(path, 'POST', { expectedRevision: initial.revision,
    command: { type: 'create', title: '僅草稿', body: body('私有'), links: [f.targets[0]] } })).data.methods[1]
  const employeeView = await f.dispatch(path, 'GET', undefined, 'employee')
  expect(employeeView.data.methods.map((m: { id: string }) => m.id)).toEqual(['purchase'])
  expect(JSON.stringify(await f.dispatch('duty-map?versionId=' + a, 'GET', undefined, 'employee'))).not.toContain(newMethod.id)
  await stopReadable(f.root, 'purchase', 'm1', 'withdraw', 'author')
  expect((await f.dispatch(path, 'GET', undefined, 'employee')).data.methods).toEqual([])
  expect((await f.dispatch(path + '/media/purchase/image-1')).status).toBe(404)
  expect((await f.dispatch('duty-map/method-links?versionId=' + a + '&methodId=purchase')).status).toBe(404)
  expect((await f.dispatch(path, 'POST', edit)).status).toBe(404)
  expect((await f.dispatch('workspace/versions/current', 'GET', undefined, 'employee')).data.document.state.dutyMap.methodLinks).toEqual([])
})
