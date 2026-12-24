import { describe, expect, it, afterEach, vi } from 'vitest'
import { buildDutyMapProjection, validateDutyMap, DUTY_CHAPTER_CATALOG_VERSION, type DutyMapProjection, type DutyMapReviewResult } from './dutyMap'
import { createDutyMapSeed, DutyMapSeedConflict } from './dutyMapSeed'
import { screenshotOrganizationState } from './screenshotData'
import { createOrgDocumentFile, parseOrgDocument } from './documentStorage'
import { executeOrganizationCommand } from './organizationCommands'
import type { OrgDirectoryState } from './types'
import { subscribeOrgMasterPermissionInvalidation } from './auth/permissionInvalidation'
import { dutyMapClient, validateDutyMapReview } from './dutyMapClient'
import { readDutyMapView, writeDutyMapView, sanitizeDutyMapView } from './dutyMapRoute'
import { WORKSPACE_MODULES } from './workspace/moduleRegistry'

// dutyMap
function emptyState(): OrgDirectoryState {
  return {
    employees: [], departments: [], positions: [], roles: [], assignments: [], members: [],
    roleCombinationRiskRules: [], organizationLevels: [],
    organizationLayout: { mode: 'tree', showLevelGuides: true, positionYOverrides: {} },
    duties: [], dutyPositionRelations: [], processes: [], processNodes: [], processEdges: [], processNodeDutyLinks: [],
  }
}

describe('DEV-071 department duties', () => {
  it('builds the complete six department baseline with no position or employee assignments', () => {
    const state = createDutyMapSeed(emptyState())
    expect(state.departments).toHaveLength(6)
    expect(state.dutyMap?.groups).toHaveLength(33)
    expect(state.duties).toHaveLength(116)
    expect(state.dutyMap?.memberships).toHaveLength(116)
    expect(state.dutyMap?.chapterLinks.filter(link => link.kind === 'primary')).toHaveLength(116)
    expect(state.dutyMap?.flywheels).toHaveLength(5)
    expect(state.dutyMap?.relationships).toHaveLength(9)
    expect(state.positions).toEqual([])
    expect(state.assignments).toEqual([])
    expect(state.dutyPositionRelations).toEqual([])
    expect(state.dutyMap?.memberships.every(value => value.planningStage === null)).toBe(true)
    expect(validateDutyMap(state)).toEqual({ ok: true })
  })

  it('reuses saved source IDs on retry and preserves existing descriptions', () => {
    const state = createDutyMapSeed(emptyState())
    state.duties[0].description = '主管已確認的內容'
    expect(createDutyMapSeed(state, () => { throw new Error('unexpected new ID') })).toEqual(state)
  })

  it('preserves renamed departments, groups and duties when resuming the same source bindings', () => {
    const state = createDutyMapSeed(emptyState())
    const department = state.departments.find(value => value.name === '研發部')!
    const group = state.dutyMap!.groups.find(value => value.title === '品質策劃、檢驗與放行')!
    const duty = state.duties.find(value => value.title === '進料與委外品質驗收')!
    department.name = '研發與品質部'
    group.title = '品質策劃與檢驗放行'
    duty.title = '進料及委外品質驗收'
    expect(createDutyMapSeed(state, () => { throw new Error('unexpected replacement ID') })).toEqual(state)
    const projection = buildDutyMapProjection(state, { versionId: 'renamed-draft', versionName: '改名草稿', versionKind: 'draft', revision: 'r2' }, [], false)
    expect(projection.map!.relationships.some(value => value.toDepartmentId === department.id)).toBe(true)
    expect(projection.departments.find(value => value.id === department.id)?.name).toBe('研發與品質部')
  })

  it('reports same-name conflicts without mutating the source', () => {
    const state = emptyState()
    state.duties = [
      { id: 'one', title: '進料與委外品質驗收', description: null },
      { id: 'two', title: '進料與委外品質驗收', description: null },
    ]
    expect(() => createDutyMapSeed(state)).toThrow(DutyMapSeedConflict)
    expect(state.departments).toEqual([])
    expect(state.dutyMap).toBeUndefined()
  })

  it('rejects duplicate ownership, invalid chapter IDs and dangling targets', () => {
    const state = createDutyMapSeed(emptyState())
    const duplicate = structuredClone(state)
    duplicate.dutyMap!.memberships.push({ ...duplicate.dutyMap!.memberships[0] })
    expect(validateDutyMap(duplicate).ok).toBe(false)
    const chapter = structuredClone(state)
    chapter.dutyMap!.chapterLinks[0].chapterId = '99'
    expect(validateDutyMap(chapter).ok).toBe(false)
    const dangling = structuredClone(state)
    dangling.dutyMap!.methodLinks.push({ id: 'bad', target: { kind: 'group', id: 'missing' }, methodId: 'method-one' })
    expect(validateDutyMap(dangling).ok).toBe(false)
  })

  it('round-trips all map fields through existing document serialization and legacy compatibility', () => {
    const state = createDutyMapSeed(structuredClone(screenshotOrganizationState))
    state.dutyMap!.memberships[0].planningStage = 'long-term'
    const document = createOrgDocumentFile(state, 'draft')
    const parsed = parseOrgDocument(JSON.parse(JSON.stringify(document)))
    expect(parsed.ok).toBe(true)
    if (parsed.ok) expect(parsed.document.state.dutyMap).toEqual(state.dutyMap)
    const legacy = createOrgDocumentFile(screenshotOrganizationState, 'document')
    expect(parseOrgDocument(legacy).ok).toBe(true)
    document.state.dutyMap!.groups[0].departmentId = 'missing'
    expect(parseOrgDocument(document)).toMatchObject({ ok: false, code: 'DUTY_MAP_INVALID' })
  })

  it('removes links to an explicitly deleted duty in the normal command path', () => {
    const state = createDutyMapSeed(structuredClone(screenshotOrganizationState))
    const dutyId = state.duties[0].id
    state.dutyMap!.methodLinks.push({ id: 'document-link', target: { kind: 'duty', id: dutyId }, methodId: 'readable-method' })
    const result = executeOrganizationCommand(state, { type: 'DELETE_DUTY', dutyId })
    expect(result.status).toBe('applied')
    if (result.status !== 'applied') return
    expect(result.state.dutyMap!.memberships.some(value => value.dutyId === dutyId)).toBe(false)
    expect(result.state.dutyMap!.methodLinks).toEqual([])
    expect(validateDutyMap(result.state).ok).toBe(true)
    expect(state.duties.some(value => value.id === dutyId)).toBe(true)
  })

  it('projects no employee or position data and preserves exact selected version metadata', () => {
    const state = createDutyMapSeed(structuredClone(screenshotOrganizationState))
    Object.assign(state.departments[0], { employees: [{ id: 'legacy-private-employee', name: '不應隨職掌圖輸出的姓名' }] })
    Object.assign(state.duties[0], { assignedPositionIds: ['legacy-private-position'] })
    const projection = buildDutyMapProjection(state, { versionId: 'draft-one', versionName: '規劃草稿', versionKind: 'draft', revision: 'revision-one' }, [], false)
    expect(projection.versionId).toBe('draft-one')
    expect(projection.revision).toBe('revision-one')
    expect(projection).not.toHaveProperty('employees')
    expect(projection).not.toHaveProperty('positions')
    expect(projection.departments[0]).not.toHaveProperty('employees')
    expect(projection.duties[0]).not.toHaveProperty('assignedPositionIds')
    expect(JSON.stringify(projection)).not.toContain('legacy-private-employee')
    expect(JSON.stringify(projection)).not.toContain('legacy-private-position')
    expect(projection.duties).toHaveLength(116)
    projection.map!.groups[0].title = '只改投影'
    expect(state.dutyMap!.groups[0].title).not.toBe('只改投影')
  })
})

describe('dutyMapClient', () => {
  afterEach(() => vi.unstubAllGlobals())
  const input = { versionId: 'draft /一', expectedVersionRevision: 'r1', chapterCatalogVersion: DUTY_CHAPTER_CATALOG_VERSION, requestId: 'request1' }
  describe('duty map API client', () => {
    it('uses no-store, encoded version, same-session wrapper, and cancellable exact review body', async () => {
      const fetcher = vi.fn().mockImplementation(async () => new Response('{}'))
      vi.stubGlobal('fetch', fetcher)
      const controller = new AbortController()
      await dutyMapClient.get(input.versionId, controller.signal)
      expect(fetcher).toHaveBeenLastCalledWith('/api/orgmaster/duty-map?versionId=draft%20%2F%E4%B8%80', expect.objectContaining({ cache: 'no-store', credentials: 'same-origin', signal: controller.signal }))
      await dutyMapClient.review(input, controller.signal)
      const [url, init] = fetcher.mock.lastCall!
      expect(url).toBe('/api/orgmaster/duty-map/reviews')
      expect(JSON.parse(init.body)).toEqual(input)
      expect(init.method).toBe('POST'); expect(init.signal).toBe(controller.signal)
      expect(init.headers).toEqual({ 'Content-Type': 'application/json' })
    })
    it('notifies existing permission invalidation without exposing provider error bodies', async () => {
      const notify = vi.fn(), unsubscribe = subscribeOrgMasterPermissionInvalidation(notify)
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'private provider detail secret-value' }), { status: 403 })))
      await expect(dutyMapClient.get('v1')).rejects.toMatchObject({ code: 'DUTY_MAP_REQUEST_FAILED', status: 403 })
      expect(notify).toHaveBeenCalledWith('forbidden'); unsubscribe()
    })
    it('rejects malformed JSON and result provenance or unknown references', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>internal</html>', { status: 502 })))
      await expect(dutyMapClient.get('v1')).rejects.toMatchObject({ code: 'DUTY_MAP_INVALID_RESPONSE' })
      const projection = { versionKind: 'draft', departments: [], duties: [], map: null, chapters: [] } as unknown as DutyMapProjection
      const result = { ...input, revision: 'r1', versionName: '草稿', versionKind: 'draft', generatedAt: '', findings: [] } as unknown as DutyMapReviewResult
      expect(validateDutyMapReview(result, input, projection)).toBe(result)
      expect(() => validateDutyMapReview({ ...result, requestId: 'other' }, input, projection)).toThrow('DUTY_MAP_INVALID_REVIEW')
      expect(() => validateDutyMapReview({ ...result, findings: [{ id: 'f1', kind: 'chapter-no-duty', chapterIds: ['99'], nodeRefs: [], relationshipIds: [], summary: '', observed: '', reason: '', suggestion: '' }] }, input, projection)).toThrow('DUTY_MAP_INVALID_REVIEW')
    })
  })

  it.each(['系統維護中，請稍後重新整理。\n', JSON.stringify({ code: 'SERVICE_MAINTENANCE' })])('recognizes legacy and current holding response %s', async body => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status: 503 })))
    await expect(dutyMapClient.get('draft')).rejects.toMatchObject({ code: 'SERVICE_MAINTENANCE' })
  })
})

// dutyMapRoute
describe('duty map route restoration', () => {
  it('round-trips all map view fields through the normal module registry', () => {
    const state = createDutyMapSeed(screenshotOrganizationState)
    const map = state.dutyMap!
    const departmentId = map.groups[0].departmentId
    const groupId = map.groups[0].id
    map.methodLinks.push({ id: 'route-method-link', methodId: 'route-method', target: { kind: 'group', id: groupId } })
    const params = new URLSearchParams({ dutyView: 'map', dutyDepartment: departmentId, dutyChapter: '04', dutyMethod: 'route-method', dutyFlywheel: 'flywheel-customer', dutyMapLevel: 'details', dutyMapChapters: '0', dutyMapMethods: '0', dutyFlywheelText: '0', dutyMapNode: 'group:' + groupId })
    params.append('dutyExpanded', groupId)
    params.append('dutyChapter', '05')
    params.append('dutyChapter', '04')
    params.append('dutyFlywheel', 'flywheel-knowledge')
    params.append('dutyFlywheel', 'missing')
    params.append('dutyDepartment', state.departments.find(d => d.id !== departmentId)!.id)
    const view = sanitizeDutyMapView(readDutyMapView(params), state)
    const written = new URLSearchParams()
    writeDutyMapView(view, written)
    expect(readDutyMapView(written)).toEqual(view)
    expect(view).toMatchObject({ departmentIds: params.getAll('dutyDepartment'), chapterIds: ['04','05'], flywheelIds: ['flywheel-customer','flywheel-knowledge'], methodIds: ['route-method'], level: 'details', showChapters: false, showMethods: false, showFlywheelText: false, selectedNode: { kind: 'group', id: groupId } })
    expect(WORKSPACE_MODULES.duties.readRouteContext(params, '').view).toBe('map')
  })

  it('drops stale references while keeping valid chapter and display choices', () => {
    const params = new URLSearchParams('dutyDepartment=missing&dutyChapter=04&dutyMethod=missing&dutyFlywheel=missing&dutyExpanded=missing&dutyMapNode=duty:missing')
    const value = sanitizeDutyMapView(readDutyMapView(params), screenshotOrganizationState)
    expect(value).toMatchObject({ departmentIds: [], chapterIds: ['04'], methodIds: [], showMethods: true, showFlywheelText: true, flywheelIds: [], expandedGroupIds: [], selectedNode: null })
  })
})
