import { EventEmitter } from 'node:events'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createOrgDocumentFile } from '../src/documentStorage'
import { DUTY_CHAPTER_CATALOG_VERSION } from '../src/dutyMap'
import { createDutyMapSeed } from '../src/dutyMapSeed'
import { createSeedDocumentV2 } from '../src/governance/migrateGovernanceV1ToV2'
import { ORGMASTER_BUSINESS_PERMISSIONS } from '../src/governance/aiPdmCatalog'
import { migrateGovernanceV2ToV3 } from '../src/governance/migrateGovernanceV2ToV3'
import type { GovernanceAssignmentVersionV3, GovernanceDocumentV3 } from '../src/governance/types'
import type { ManagementMethodV1 } from '../src/managementMethods/types'
import { screenshotOrganizationState } from '../src/screenshotData'
import type { WorkspaceDocumentResult } from '../src/versionWorkspace'
import { createOrgmasterDutyMapMiddleware, mapDutyMapError, type DutyMapApiDependencies, type AuthorizeDutyMapWorkspace } from './dutyMapApi'
import * as governance from './orgmasterGovernanceStore'
import { setVerifiedRequestIdentity, readVerifiedRequestIdentity, setTrustedRequestIdentityRevalidator } from './orgmasterRequestIdentity'
import { createWorkspaceManifest } from '../src/versionWorkspace'
import { mockMapScenario } from './scenarioMethod.testFixture'

const timestamp = '2026-01-01T00:00:00.000Z'
function version(id = 'draft-1', kind: 'current' | 'draft' = 'draft'): WorkspaceDocumentResult {
  let sequence = 0
  const state = createDutyMapSeed({ ...structuredClone(screenshotOrganizationState), departments: [], duties: [], dutyMap: undefined,
    employees: [], positions: [], members: [], assignments: [], dutyPositionRelations: [],
    processes: [], processNodes: [], processEdges: [], processNodeDutyLinks: [],
  }, () => `node-${++sequence}`)
  state.dutyMap!.methodLinks = [
    { id: 'common-link', methodId: 'readable', target: { kind: 'group', id: state.dutyMap!.groups[0].id } },
    { id: 'special-link', methodId: 'readable', target: { kind: 'duty', id: state.duties.at(-1)!.id } },
    { id: 'stopped-link', methodId: 'stopped', target: { kind: 'duty', id: state.duties[0].id } },
    { id: 'restricted-link', methodId: 'restricted', target: { kind: 'duty', id: state.duties[0].id } },
  ]
  return {
    document: createOrgDocumentFile(state, kind === 'draft' ? 'draft' : 'document', timestamp),
    version: { id, name: kind === 'draft' ? '規劃草稿' : '現行版', kind, revision: `revision-${id}`, status: 'active', basedOnVersionId: null, createdAt: timestamp, archivedAt: null, updatedAt: timestamp, loadStatus: 'ready' },
  }
}
function method(id: string): ManagementMethodV1 {
  const draft = { bodyFormat: 'editor-json-v1' as const, body: { type: 'doc' as const, content: [] }, bodyHash: 'hash', revision: 'draft-revision', mediaIds: [], updatedByPrincipalId: 'writer', updatedAt: timestamp }
  return {
    id, code: id === 'readable' ? 'MP-0001' : id === 'restricted' ? 'MP-0002' : 'MP-0003',
    title: '未提供的機密草稿標題', ownerEmployeeId: null, creationRequestId: id, creationInputHash: 'hash', methodRevision: 'revision', workingDraft: draft,
    readableSnapshot: id === 'stopped' ? null : { title: '公司閱讀版-' + id, ownerEmployeeId: 'owner', bodyFormat: draft.bodyFormat, body: draft.body, bodyHash: 'hash', sourceDraftRevision: 'revision', mediaIds: [], providedByPrincipalId: 'writer', providedAt: timestamp },
    generationMeta: { provider: 'openai', model: 'model', promptVersion: 'management-method-draft-v1', providerRequestId: null, durationMs: 0, inputTokens: null, outputTokens: null, generatedAt: timestamp },
    createdByPrincipalId: 'writer', updatedByPrincipalId: 'writer', createdAt: timestamp, updatedAt: timestamp,
  }
}
function publishedGovernance() {
  const document = migrateGovernanceV2ToV3(createSeedDocumentV2(timestamp), 'seed')
  const policy = structuredClone(document.draft)
  policy.permissions.push({ ...ORGMASTER_BUSINESS_PERMISSIONS[0] })
  policy.applicationRoles.push({ id: 'reviewer', applicationId: 'orgmaster', code: 'duty_reviewer', name: '具資格主管', status: 'active', systemDefined: false })
  policy.rolePermissionGrants.push({ id: 'allow-review', roleId: 'reviewer', permissionId: 'permission-orgmaster-duty-map-review', effect: 'allow' })
  policy.roleAssignments.push({ id: 'review-appointment', applicationId: 'orgmaster', employeeId: 'employee-1', roleId: 'reviewer', roleCodeSnapshot: 'duty_reviewer', roleNameSnapshot: '具資格主管', catalogVersion: null, scope: { kind: 'global' }, status: 'active', validFrom: timestamp, validTo: null, effectState: 'not-synchronized', basis: 'manual', subjectKind: 'principal', targetPrincipalId: 'principal-1', sources: [], metadata: { sponsorEmployeeId: null, reviewDueAt: null }, createdByPrincipalId: 'publisher', createdReason: 'RD fixture' })
  document.activePolicyVersionId = 'published'
  document.publishedVersions = [{ kind: 'assignment-governance-v3', id: 'published', versionNumber: 1, publishedAt: timestamp, publishedByPrincipalId: 'publisher', publishReason: 'RD fixture', snapshotHash: 'hash', effectState: 'not-synchronized', policy, externalRoleCatalogs: [], organizationSnapshot: { workspaceVersionId: 'current-1', workspaceRevision: 'revision', capturedAt: timestamp, employees: [], departments: [], organizationRoles: [], positions: [], assignments: [] } }]
  return document
}
function mockGovernance(document: GovernanceDocumentV3) {
  vi.spyOn(governance, 'readStoredGovernanceDocument').mockResolvedValue({ document, revision: 'governance-revision', raw: '{}', payload: document as unknown as Record<string, unknown>, artifactKey: 'orgmaster-governance.v3.json', artifactKind: 'governance', sourceRevision: null })
}

type Reply = { status: number; headers: Map<string, string>; body: any }
function invoke(dependencies: DutyMapApiDependencies, input: { root?: string; path?: string; method?: string; body?: unknown; identity?: boolean; revalidator?: boolean; headers?: Record<string, string> } = {},
  authorizeWorkspace: AuthorizeDutyMapWorkspace = async () => 'principal-1') {
  const request = Readable.from(input.body === undefined ? [] : [Buffer.from(typeof input.body === 'string' ? input.body : JSON.stringify(input.body))]) as IncomingMessage
  request.url = input.path ?? '/api/orgmaster/duty-map?versionId=draft-1'
  request.method = input.method ?? 'GET'
  request.headers = { 'content-type': 'application/json', ...input.headers }
  if (input.identity !== false) setVerifiedRequestIdentity(request, {
    id: 'session', principalId: 'principal-1', employeeId: 'employee-1', identityIssuer: 'https://verified.example', identitySubject: 'subject', authEpoch: 1,
    sessionSchemaVersion: 2, epochKind: 'principal', principalAuthEpoch: 1, issuedAt: timestamp, authenticatedAt: timestamp, expiresAt: '2027-01-01T00:00:00Z', revokedAt: null, assuranceLevel: 'aal1',
  })
  if (input.identity !== false && input.revalidator !== false) {
    setTrustedRequestIdentityRevalidator(request, async () => ({ ...readVerifiedRequestIdentity(request)! }))
  }
  const headers = new Map<string, string>()
  const response = new EventEmitter() as ServerResponse
  let complete!: (reply: Reply) => void
  const finished = new Promise<Reply>(resolve => { complete = resolve })
  response.setHeader = ((key: string, value: string) => { headers.set(key, value); return response }) as ServerResponse['setHeader']
  response.end = ((raw: string) => { complete({ status: response.statusCode, headers, body: JSON.parse(raw) }); return response }) as ServerResponse['end']
  createOrgmasterDutyMapMiddleware(input.root ?? '/rd/api', authorizeWorkspace, dependencies)(request, response, () => complete({ status: 0, headers, body: null }))
  return { request, response, finished }
}
function setup() {
  const selected = version()
  mockMapScenario(selected, [method('readable'), method('restricted')])
  const readVersion = vi.fn(async () => structuredClone(selected))
  const generate = vi.fn(async () => ({ findings: [] }))
  const dependencies: DutyMapApiDependencies = {
    readVersion, readMethods: async () => [method('readable'), method('stopped'), method('restricted')],
    canReadMethod: async (_root, _actor, value) => value.id !== 'restricted',
  }
  const body = { versionId: 'draft-1', expectedVersionRevision: selected.version.revision, chapterCatalogVersion: DUTY_CHAPTER_CATALOG_VERSION, requestId: 'request-1' }
  return { selected, readVersion, generate, dependencies, body }
}
const roots: string[] = []
afterEach(async () => {
  vi.restoreAllMocks(); vi.unstubAllEnvs()
  for (const root of roots.splice(0)) {
    // Delete only directories created by this test within the OS temporary root.
    if (dirname(resolve(root)) !== resolve(tmpdir()) || !basename(root).startsWith('orgmaster-duty-map-rd-')) throw new Error('Unexpected fixture cleanup target')
    await rm(root, { recursive: true, force: true })
  }
})

describe('DEV-071 duty map API RD self-check', () => {
  it('does not expose the removed AI review endpoint', async () => {
    const f = setup()
    const reply = await invoke(f.dependencies, { method: 'POST', path: '/api/orgmaster/duty-map/reviews', body: {} }).finished
    expect(reply).toMatchObject({ status: 404, body: { error: 'DUTY_MAP_NOT_FOUND' } })
    expect(f.generate).not.toHaveBeenCalled()
  })
  it('uses verified workspace read authorization and exposes only explicitly linked company-readable methods', async () => {
    const f = setup()
    const authorize = vi.fn(async () => 'principal-1')
    const result = await invoke(f.dependencies, {}, authorize).finished
    expect(result.status).toBe(200)
    expect(authorize).toHaveBeenCalledWith(expect.anything(), false)
    expect(result.headers.get('Cache-Control')).toBe('no-store')
    expect(result.body).toMatchObject({ versionId: 'draft-1', revision: 'revision-draft-1', versionKind: 'draft', canReview: false })
    expect(result.body.departments).toHaveLength(6)
    expect(result.body.map.groups).toHaveLength(33)
    expect(result.body.duties).toHaveLength(116)
    expect(result.body.methods).toEqual([{ id: 'readable', code: 'MP-0001', title: '公司閱讀版-readable' }])
    expect(result.body.map.methodLinks).toHaveLength(2)
    expect(JSON.stringify(result.body)).not.toContain('restricted')
    expect(JSON.stringify(result.body)).not.toContain('未提供的機密草稿標題')
    expect(result.body).not.toHaveProperty('employees')
    expect(result.body).not.toHaveProperty('positions')
    expect(f.generate).not.toHaveBeenCalled()
  })

  it('reverse-links the same zero-position group and detail exactly once with department paths', async () => {
    const f = setup()
    f.selected.document.state.dutyPositionRelations = []
    const reply = await invoke(f.dependencies, { path: '/api/orgmaster/duty-map/method-links?versionId=draft-1&methodId=readable' }).finished
    expect(reply.status).toBe(200)
    expect(reply.body.links).toHaveLength(2)
    expect(reply.body.links.map((link: any) => link.target.kind)).toEqual(['group', 'duty'])
    expect(new Set(reply.body.links.map((link: any) => link.departmentId)).size).toBe(2)
    expect(reply.body.links.every((link: any) => link.departmentName && link.groupTitle && link.title)).toBe(true)
    f.selected.document.state.dutyMap!.methodLinks.shift()
    mockMapScenario(f.selected, [method('readable'), method('restricted')])
    expect((await invoke(f.dependencies, { path: '/api/orgmaster/duty-map/method-links?versionId=draft-1&methodId=readable' }).finished).body.links).toHaveLength(1)
    const updatedMap = (await invoke(f.dependencies).finished).body
    expect(updatedMap.map.methodLinks).toHaveLength(1)
    expect(updatedMap.map.methodLinks[0].id).toBe('special-link')
  })

  it.each(['stopped', 'restricted', 'unknown'])('protects unavailable method %s using the existing unreadable response', async methodId => {
    const f = setup()
    const reply = await invoke(f.dependencies, { path: `/api/orgmaster/duty-map/method-links?versionId=draft-1&methodId=${methodId}` }).finished
    expect(reply.status).toBe(404)
    expect(reply.body).toEqual({ error: 'METHOD_NOT_FOUND' })
  })

  it('rechecks a stopped company-reading snapshot when following an old link', async () => {
    const f = setup()
    const readable = method('readable')
    f.dependencies.readMethods = async () => [readable]
    expect((await invoke(f.dependencies).finished).body.methods).toHaveLength(1)
    readable.readableSnapshot = null
    expect((await invoke(f.dependencies, { path: '/api/orgmaster/duty-map/method-links?versionId=draft-1&methodId=readable' }).finished).status).toBe(404)
  })

















  it('passes unrelated routes and returns safe sanitized errors', async () => {
    expect((await invoke({}, { path: '/api/orgmaster/duty-map-unrelated', identity: false }).finished).status).toBe(0)
    expect(mapDutyMapError(new Error('secret-provider-key'))).toEqual({ status: 503, code: 'DUTY_MAP_UNAVAILABLE' })
  })







  it('does not bootstrap a missing workspace during an advisory read', async () => {
    const root = await mkdtemp(join(tmpdir(), 'orgmaster-duty-map-rd-'))
    roots.push(root)
    const reply = await invoke({ canReview: async () => true }, { root }).finished
    expect(reply.status).toBe(503)
    expect(await readdir(root)).toEqual([])
  })


})
