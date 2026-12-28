import { describe, expect, it } from 'vitest'
import { dutyMapTargetKey, validateDutyMap } from './dutyMap'
import { editDutyMap, type DutyMapEdit } from './dutyMapEditing'
import type { DutyMapNodeRef } from './dutyMap'
import type { OrgDirectoryState } from './types'
import { validateDutyState } from './duties'
import { createDefaultOrganizationLevels } from './organizationLevels'
import { createOrgDocumentFile, parseOrgDocument } from './documentStorage'
import { buildDutyMapTextPasteCommand } from './dutyMapClipboard'

function fixture(): OrgDirectoryState {
  return {
    employees: [], roles: [], positions: [], assignments: [], members: [],
    roleCombinationRiskRules: [], organizationLevels: createDefaultOrganizationLevels(),
    organizationLayout: { mode: 'tree', showLevelGuides: true, positionYOverrides: {} },
    departments: [
      { id: 'dep-a', name: '研發部', parentId: null },
      { id: 'dep-b', name: '生產部', parentId: null },
    ],
    duties: [
      { id: 'duty-a', title: '設計驗證', description: '既有設計說明' },
      { id: 'duty-a2', title: '開發改善', description: null },
      { id: 'duty-b', title: '組裝追溯', description: '既有組裝說明' },
      { id: 'duty-c', title: '放行檢查', description: null },
    ],
    dutyPositionRelations: [], processes: [], processNodes: [], processEdges: [], processNodeDutyLinks: [],
    dutyMap: {
      schemaVersion: 1, companyName: '測試公司',
      groups: [
        { id: 'group-a', title: '產品工程', departmentId: 'dep-a', order: 10 },
        { id: 'empty-group', title: '待規劃大項', departmentId: 'dep-a', order: 20 },
        { id: 'group-b', title: '生產管理', departmentId: 'dep-b', order: 10 },
        { id: 'group-c', title: '品質管理', departmentId: 'dep-b', order: 30 },
      ],
      memberships: [
        { dutyId: 'duty-a', groupId: 'group-a', order: 10, planningStage: 'long-term' },
        { dutyId: 'duty-a2', groupId: 'group-a', order: 30, planningStage: null },
        { dutyId: 'duty-b', groupId: 'group-b', order: 10, planningStage: null },
        { dutyId: 'duty-c', groupId: 'group-c', order: 10, planningStage: null },
      ],
      chapterLinks: [
        { id: 'chapter-group-a', target: { kind: 'group', id: 'group-a' }, chapterId: '03', kind: 'primary', explanation: '大項對應' },
        { id: 'chapter-duty-a', target: { kind: 'duty', id: 'duty-a' }, chapterId: '03', kind: 'primary', explanation: '細項對應' },
        { id: 'chapter-collaboration', target: { kind: 'duty', id: 'duty-a' }, chapterId: '05', kind: 'collaboration', explanation: '生產交接' },
        { id: 'chapter-empty', target: { kind: 'group', id: 'empty-group' }, chapterId: '12', kind: 'primary', explanation: '' },
        { id: 'chapter-unrelated', target: { kind: 'duty', id: 'duty-c' }, chapterId: '06', kind: 'primary', explanation: '' },
      ],
      methodLinks: [
        { id: 'method-group-a', target: { kind: 'group', id: 'group-a' }, methodId: 'shared-method' },
        { id: 'method-duty-a', target: { kind: 'duty', id: 'duty-a' }, methodId: 'design-method' },
        { id: 'method-empty', target: { kind: 'group', id: 'empty-group' }, methodId: 'shared-method' },
        { id: 'method-unrelated', target: { kind: 'duty', id: 'duty-c' }, methodId: 'shared-method' },
      ],
      sourceBindings: [
        { sourceKey: 'baseline/研發部', target: { kind: 'department', id: 'dep-a' } },
        { sourceKey: 'baseline/研發部/產品工程', target: { kind: 'group', id: 'group-a' } },
        { sourceKey: 'baseline/研發部/產品工程/設計驗證', target: { kind: 'duty', id: 'duty-a' } },
        { sourceKey: 'baseline/待規劃', target: { kind: 'group', id: 'empty-group' } },
        { sourceKey: 'baseline/品質/放行', target: { kind: 'duty', id: 'duty-c' } },
      ],
      flywheels: [{ id: 'handoff', title: '研發生產交接', colorKey: 'blue', presentation: 'cross-department', departmentId: null, steps: [] }],
      relationships: [{ id: 'delivery', flywheelId: 'handoff', fromDepartmentId: 'dep-a', toDepartmentId: 'dep-b', delivery: '驗證要求' }],
      departmentLayout: [{ departmentId: 'dep-a', side: 'left', order: 0 }, { departmentId: 'dep-b', side: 'right', order: 1 }],
    },
  }
}

function freezeDeep(value: unknown) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return
  for (const child of Object.values(value)) freezeDeep(child)
  Object.freeze(value)
}

/** Every successful command must leave a reusable history snapshot and a valid map. */
function apply(state: OrgDirectoryState, edit: DutyMapEdit) {
  const before = structuredClone(state)
  expect(validateDutyMap(state)).toEqual({ ok: true })
  expect(validateDutyState(state)).toEqual({ ok: true })
  freezeDeep(state)
  const next = editDutyMap(state, edit)
  expect(state).toEqual(before)
  expect(next).not.toBe(state)
  expect(validateDutyMap(next)).toEqual({ ok: true })
  expect(validateDutyState(next)).toEqual({ ok: true })
  return next
}

function reject(state: OrgDirectoryState, edit: DutyMapEdit, message: RegExp) {
  const before = structuredClone(state)
  expect(validateDutyMap(state)).toEqual({ ok: true })
  expect(validateDutyState(state)).toEqual({ ok: true })
  freezeDeep(state)
  expect(() => editDutyMap(state, edit)).toThrow(message)
  expect(state).toEqual(before)
}

const dutyOrder = (state: OrgDirectoryState, groupId: string) => state.dutyMap!.memberships
  .filter(m => m.groupId === groupId).sort((a, b) => a.order - b.order).map(m => m.dutyId)
const groupOrder = (state: OrgDirectoryState, departmentId: string) => state.dutyMap!.groups
  .filter(g => g.departmentId === departmentId).sort((a, b) => a.order - b.order).map(g => g.id)

describe('duty map editing domain invariants', () => {
  it.each([true, false])('edits an existing duty description with map membership=%s without changing placement or other duties', placed => {
    const state = fixture()
    if (!placed) state.dutyMap!.memberships = state.dutyMap!.memberships.filter(m => m.dutyId !== 'duty-a')
    const next = apply(state, { type: 'describe-duty', dutyId: 'duty-a', description: '  新說明\n保留換行  ' })
    expect(next).toEqual({ ...state, duties: state.duties.map(d => d.id === 'duty-a' ? { ...d, description: '新說明\n保留換行' } : d) })
    const reloaded = parseOrgDocument(JSON.parse(JSON.stringify(createOrgDocumentFile(next, 'draft'))))
    expect(reloaded.ok).toBe(true)
    if (reloaded.ok) expect(reloaded.document.state.duties).toEqual(next.duties)
    const restored = apply(next, { type: 'describe-duty', dutyId: 'duty-a', description: state.duties[0].description! })
    expect(restored).toEqual(state)
  })

  it('rejects a missing duty and oversized descriptions without mutating any state', () => {
    reject(fixture(), { type: 'describe-duty', dutyId: 'missing', description: '不得新增' }, /細部職掌不存在/)
    reject(fixture(), { type: 'describe-duty', dutyId: 'duty-a', description: '字'.repeat(2001) }, /最多 2000/)
  })

  it.each<DutyMapNodeRef>([
    { kind: 'department', id: 'dep-a' }, { kind: 'group', id: 'group-a' }, { kind: 'duty', id: 'duty-a' },
  ])('renames $kind while preserving stable references and descriptions', target => {
    const state = fixture(), next = apply(state, { type: 'rename', target, title: '  新名稱  ' })
    if (target.kind === 'department') expect(next.departments.find(d => d.id === target.id)?.name).toBe('新名稱')
    else if (target.kind === 'group') expect(next.dutyMap!.groups.find(g => g.id === target.id)?.title).toBe('新名稱')
    else expect(next.duties.find(d => d.id === target.id)).toEqual({ ...state.duties[0], title: '新名稱' })
    expect(next.departments.map(d => d.id)).toEqual(state.departments.map(d => d.id))
    expect(next.duties.map(d => d.id)).toEqual(state.duties.map(d => d.id))
    expect(next.dutyMap!.groups.map(g => g.id)).toEqual(state.dutyMap!.groups.map(g => g.id))
    for (const field of ['memberships', 'chapterLinks', 'methodLinks', 'sourceBindings', 'relationships', 'departmentLayout'] as const) expect(next.dutyMap![field]).toEqual(state.dutyMap![field])
  })

  it.each<DutyMapNodeRef>([
    { kind: 'department', id: 'dep-a' }, { kind: 'group', id: 'group-a' }, { kind: 'duty', id: 'duty-a' },
  ])('returns the same history snapshot for an unchanged $kind title', target => {
    const state = fixture(), before = structuredClone(state)
    const title = target.kind === 'department' ? state.departments[0].name : target.kind === 'group' ? state.dutyMap!.groups[0].title : state.duties[0].title
    freezeDeep(state)
    expect(editDutyMap(state, { type: 'rename', target, title: '  ' + title + '  ' })).toBe(state)
    expect(state).toEqual(before)
    expect(validateDutyMap(state)).toEqual({ ok: true })
  })

  it.each<DutyMapNodeRef['kind']>(['department', 'group', 'duty'])('rejects renaming a missing %s instead of silently adding a history entry', kind => {
    reject(fixture(), { type: 'rename', target: { kind, id: 'missing' }, title: '新名稱' }, /職掌節點不存在/)
  })

  it('moves a group across departments with all duty ownership and links intact', () => {
    const state = fixture(), next = apply(state, { type: 'move', target: { kind: 'group', id: 'group-a' }, parent: { kind: 'department', id: 'dep-b' }, beforeId: 'group-c' })
    expect(groupOrder(next, 'dep-a')).toEqual(['empty-group'])
    expect(groupOrder(next, 'dep-b')).toEqual(['group-b', 'group-a', 'group-c'])
    expect(next.dutyMap!.groups.find(g => g.id === 'group-a')).toMatchObject({ id: 'group-a', departmentId: 'dep-b', title: '產品工程' })
    expect(next.dutyMap!.groups).toHaveLength(state.dutyMap!.groups.length)
    expect(next.duties).toEqual(state.duties)
    for (const field of ['memberships', 'chapterLinks', 'methodLinks', 'sourceBindings', 'flywheels', 'relationships', 'departmentLayout'] as const) expect(next.dutyMap![field]).toEqual(state.dutyMap![field])
  })

  it('moves a duty before a sibling, retaining its long-term marker, description and links', () => {
    const state = fixture(), next = apply(state, { type: 'move', target: { kind: 'duty', id: 'duty-a' }, parent: { kind: 'group', id: 'group-b' }, beforeId: 'duty-b' })
    expect(dutyOrder(next, 'group-a')).toEqual(['duty-a2'])
    expect(dutyOrder(next, 'group-b')).toEqual(['duty-a', 'duty-b'])
    expect(next.dutyMap!.memberships.filter(m => m.dutyId === 'duty-a')).toEqual([{ dutyId: 'duty-a', groupId: 'group-b', planningStage: 'long-term', order: 0 }])
    expect(next.duties).toEqual(state.duties)
    for (const field of ['groups', 'chapterLinks', 'methodLinks', 'sourceBindings'] as const) expect(next.dutyMap![field]).toEqual(state.dutyMap![field])
    const appended = apply(next, { type: 'move', target: { kind: 'duty', id: 'duty-a' }, parent: { kind: 'group', id: 'group-b' } })
    expect(dutyOrder(appended, 'group-b')).toEqual(['duty-b', 'duty-a'])
    expect(appended.dutyMap!.memberships.find(m => m.dutyId === 'duty-a')?.planningStage).toBe('long-term')
  })

  it('reorders same-parent groups and duties without losing or duplicating their IDs', () => {
    const state = fixture(), groups = apply(state, { type: 'move', target: { kind: 'group', id: 'group-c' }, parent: { kind: 'department', id: 'dep-b' }, beforeId: 'group-b' })
    expect(groupOrder(groups, 'dep-b')).toEqual(['group-c', 'group-b'])
    const duties = apply(groups, { type: 'move', target: { kind: 'duty', id: 'duty-a2' }, parent: { kind: 'group', id: 'group-a' }, beforeId: 'duty-a' })
    expect(dutyOrder(duties, 'group-a')).toEqual(['duty-a2', 'duty-a'])
    expect(duties.dutyMap!.memberships).toHaveLength(state.dutyMap!.memberships.length)
    expect(new Set(duties.dutyMap!.memberships.map(m => m.dutyId)).size).toBe(state.dutyMap!.memberships.length)
  })

  it.each(['position', 'process', 'pending-reassignment'] as const)('rejects deletion of a duty referenced by %s without changing the source', reference => {
    const state = fixture()
    if (reference === 'process') {
      state.processes = [{ id: 'process', title: '驗證流程', description: null, order: 0 }]
      state.processNodes = [{ id: 'node', processId: 'process', parentNodeId: null, title: '驗證', order: 0 }]
      state.processNodeDutyLinks = [{ id: 'process-link', processNodeId: 'node', dutyId: 'duty-a', order: 0 }]
    } else {
      state.roles = [{ id: 'role', name: '工程角色' }]
      state.positions = [{ id: 'position', roleId: 'role', departmentId: 'dep-a', parentPositionId: null, organizationLevelId: null, title: '工程師', status: 'active', allowMultipleAssignees: false }]
      state.dutyPositionRelations = [{ id: 'position-link', dutyId: 'duty-a', relationType: 'execute', isPrimaryExecutor: true, order: 0,
        target: reference === 'position' ? { kind: 'position', positionId: 'position' } : { kind: 'pending-reassignment', formerPositionId: 'former-position', formerPositionTitle: '前工程師', formerDepartmentId: 'dep-a', formerDepartmentName: '研發部' } }]
    }
    reject(state, { type: 'delete', target: { kind: 'duty', id: 'duty-a' } }, /流程或職位關聯/)
  })

  it('deletes an unreferenced duty and prunes only its ownership and links', () => {
    const state = fixture(), next = apply(state, { type: 'delete', target: { kind: 'duty', id: 'duty-a' } })
    expect(next.duties).toEqual(state.duties.filter(d => d.id !== 'duty-a'))
    expect(next.dutyMap!.memberships).toEqual(state.dutyMap!.memberships.filter(m => m.dutyId !== 'duty-a'))
    for (const field of ['chapterLinks', 'methodLinks', 'sourceBindings'] as const) expect(next.dutyMap![field]).toEqual(state.dutyMap![field].filter(l => dutyMapTargetKey(l.target) !== 'duty:duty-a'))
    expect(next.dutyMap!.groups).toEqual(state.dutyMap!.groups)
    expect(next.dutyMap!.relationships).toEqual(state.dutyMap!.relationships)
  })

  it('deletes an empty group and prunes its chapter/method/source links, preserving other targets', () => {
    const state = fixture()
    // References are typed: an unrelated duty may share the removed group's ID.
    state.duties.push({ id: 'empty-group', title: '另一細項', description: null })
    state.dutyMap!.memberships.push({ dutyId: 'empty-group', groupId: 'group-b', order: 20, planningStage: null })
    state.dutyMap!.chapterLinks.push({ id: 'same-id-chapter', target: { kind: 'duty', id: 'empty-group' }, chapterId: '01', kind: 'primary', explanation: '' })
    state.dutyMap!.methodLinks.push({ id: 'same-id-method', target: { kind: 'duty', id: 'empty-group' }, methodId: 'shared-method' })
    state.dutyMap!.sourceBindings.push({ sourceKey: 'baseline/另一細項', target: { kind: 'duty', id: 'empty-group' } })
    const next = apply(state, { type: 'delete', target: { kind: 'group', id: 'empty-group' } })
    expect(next.dutyMap!.groups).toEqual(state.dutyMap!.groups.filter(g => g.id !== 'empty-group'))
    for (const field of ['chapterLinks', 'methodLinks', 'sourceBindings'] as const) expect(next.dutyMap![field]).toEqual(state.dutyMap![field].filter(l => dutyMapTargetKey(l.target) !== 'group:empty-group'))
    expect(next.duties).toEqual(state.duties)
    expect(next.dutyMap!.memberships).toEqual(state.dutyMap!.memberships)
    expect(next.dutyMap!.relationships).toEqual(state.dutyMap!.relationships)
  })

  it('rejects deleting a nonempty group instead of cascading through its duties', () => {
    reject(fixture(), { type: 'delete', target: { kind: 'group', id: 'group-a' } }, /仍有細部職掌/)
  })

  it.each<DutyMapEdit>([
    { type: 'move', target: { kind: 'group', id: 'group-a' }, parent: { kind: 'group', id: 'group-b' } },
    { type: 'move', target: { kind: 'duty', id: 'duty-a' }, parent: { kind: 'department', id: 'dep-b' } },
    { type: 'move', target: { kind: 'duty', id: 'duty-a' }, parent: { kind: 'group', id: 'missing' } },
    { type: 'delete', target: { kind: 'department', id: 'dep-a' } },
  ])('rejects invalid hierarchy commands atomically: $type $target.kind to $parent.kind', edit => {
    reject(fixture(), edit, /大項可移到部門|移動目標不存在|部門設定/)
  })

  it('inserts group/duty siblings at the requested position and retains every prior reference', () => {
    const state = fixture(), group = apply(state, { type: 'insert', parent: { kind: 'department', id: 'dep-a' }, id: 'new-group', title: '  新大項  ', afterId: 'group-a' })
    expect(groupOrder(group, 'dep-a')).toEqual(['group-a', 'new-group', 'empty-group'])
    expect(group.dutyMap!.groups.find(g => g.id === 'new-group')?.title).toBe('新大項')
    const duty = apply(group, { type: 'insert', parent: { kind: 'group', id: 'group-a' }, id: 'new-duty', title: '  新細項  ', afterId: 'duty-a' })
    expect(dutyOrder(duty, 'group-a')).toEqual(['duty-a', 'new-duty', 'duty-a2'])
    expect(duty.duties.find(d => d.id === 'new-duty')).toEqual({ id: 'new-duty', title: '新細項', description: null })
    expect(duty.dutyMap!.memberships.find(m => m.dutyId === 'new-duty')?.planningStage).toBeNull()
    for (const field of ['chapterLinks', 'methodLinks', 'sourceBindings'] as const) expect(duty.dutyMap![field]).toEqual(state.dutyMap![field])
  })

  it('rejects duplicate inserted IDs and blank renames without damaging history', () => {
    reject(fixture(), { type: 'insert', parent: { kind: 'group', id: 'group-b' }, id: 'duty-a', title: '重複' }, /無法新增細部職掌/)
    reject(fixture(), { type: 'insert', parent: { kind: 'department', id: 'dep-b' }, id: 'group-a', title: '重複' }, /無法新增職掌大項/)
    reject(fixture(), { type: 'rename', target: { kind: 'duty', id: 'duty-a' }, title: '   ' }, /名稱需為/)
  })
})

function placementFixture() {
  const state = fixture()
  state.departments[1].parentId = 'dep-a'
  state.departments.push(
    { id: 'dep-c', name: '品質部', parentId: 'dep-b' },
    { id: 'dep-d', name: '管理部', parentId: null },
    { id: 'dep-e', name: '財務部', parentId: 'dep-a' },
  )
  state.dutyMap!.departmentLayout.push(
    { departmentId: 'dep-d', side: 'left', order: 40 },
    { departmentId: 'dep-c', side: 'left', order: 20 },
    { departmentId: 'dep-e', side: 'right', order: 30 },
  )
  return state
}

const departmentOrder = (state: OrgDirectoryState, side: 'left' | 'right') => state.dutyMap!.departmentLayout
  .filter(layout => layout.side === side).sort((a, b) => a.order - b.order).map(layout => layout.departmentId)

function place(state: OrgDirectoryState, edit: Extract<DutyMapEdit, { type: 'place-department' }>) {
  const next = apply(state, edit)
  expect(next.departments).toBe(state.departments)
  expect(next).toEqual({ ...state, dutyMap: { ...state.dutyMap!, departmentLayout: next.dutyMap!.departmentLayout } })
  const ids = next.dutyMap!.departmentLayout.map(layout => layout.departmentId)
  expect(new Set(ids).size).toBe(ids.length)
  return next
}

describe('duty map department branch placement', () => {
  it('moves a branch across sides before a destination sibling, without changing real parentIds or links', () => {
    const state = placementFixture(), next = place(state, { type: 'place-department', departmentId: 'dep-a', side: 'right', beforeId: 'dep-e' })
    expect(departmentOrder(next, 'right')).toEqual(['dep-b', 'dep-a', 'dep-e'])
    expect(departmentOrder(next, 'left')).toEqual(['dep-c', 'dep-d'])
    expect(next.dutyMap!.departmentLayout.filter(l => l.side === 'left')).toEqual(state.dutyMap!.departmentLayout.filter(l => l.side === 'left' && l.departmentId !== 'dep-a'))
    expect(next.departments.find(d => d.id === 'dep-b')?.parentId).toBe('dep-a')
    expect(next.departments.find(d => d.id === 'dep-c')?.parentId).toBe('dep-b')
  })

  it('reorders on the same side and preserves opposite-side entries exactly', () => {
    const state = placementFixture(), next = place(state, { type: 'place-department', departmentId: 'dep-d', side: 'left', beforeId: 'dep-c' })
    expect(departmentOrder(next, 'left')).toEqual(['dep-a', 'dep-d', 'dep-c'])
    expect(next.dutyMap!.departmentLayout.filter(l => l.side === 'right')).toEqual(state.dutyMap!.departmentLayout.filter(l => l.side === 'right'))
    const appended = place(next, { type: 'place-department', departmentId: 'dep-a', side: 'left' })
    expect(departmentOrder(appended, 'left')).toEqual(['dep-d', 'dep-c', 'dep-a'])
  })

  it.each([undefined, 'missing', 'dep-b'])('appends when beforeId is absent, missing or on the other side: %s', beforeId => {
    const next = place(placementFixture(), { type: 'place-department', departmentId: 'dep-c', side: 'left', beforeId })
    expect(departmentOrder(next, 'left')).toEqual(['dep-a', 'dep-d', 'dep-c'])
  })

  it('creates a missing target layout entry and inserts before an existing sibling', () => {
    const state = placementFixture()
    state.dutyMap!.departmentLayout = state.dutyMap!.departmentLayout.filter(l => l.departmentId !== 'dep-e')
    const next = place(state, { type: 'place-department', departmentId: 'dep-e', side: 'right', beforeId: 'dep-b' })
    expect(departmentOrder(next, 'right')).toEqual(['dep-e', 'dep-b'])
    expect(next.dutyMap!.departmentLayout.find(l => l.departmentId === 'dep-e')?.side).toBe('right')
  })

  it('honors implicit sibling side/order when the entire initial layout is empty', () => {
    const state = placementFixture()
    state.dutyMap!.departmentLayout = []
    // Layout defaults by original department index: a/c/e left, b/d right.
    const next = place(state, { type: 'place-department', departmentId: 'dep-a', side: 'right', beforeId: 'dep-d' })
    expect(departmentOrder(next, 'right')).toEqual(['dep-b', 'dep-a', 'dep-d'])
    expect(next.dutyMap!.departmentLayout.every(l => l.side === 'right')).toBe(true)
    const reordered = place(next, { type: 'place-department', departmentId: 'dep-e', side: 'left', beforeId: 'dep-c' })
    expect(departmentOrder(reordered, 'left')).toEqual(['dep-e', 'dep-c'])
    expect(departmentOrder(reordered, 'right')).toEqual(['dep-b', 'dep-a', 'dep-d'])
  })

  it('uses the implicit side of an unconfigured beforeId to decide append versus insert', () => {
    const state = placementFixture()
    state.dutyMap!.departmentLayout = []
    const next = place(state, { type: 'place-department', departmentId: 'dep-a', side: 'right', beforeId: 'dep-c' })
    expect(departmentOrder(next, 'right')).toEqual(['dep-b', 'dep-d', 'dep-a'])
  })

  it('rejects an unknown department atomically instead of creating a dangling layout entry', () => {
    reject(placementFixture(), { type: 'place-department', departmentId: 'missing', side: 'left', beforeId: 'dep-c' }, /部門不存在/)
  })
})

describe('atomic duty map forest and batch commands', () => {
  it('deletes a normalized group forest and selected leaves with no dangling links or unrelated loss', () => {
    const state = fixture(), next = apply(state, { type: 'delete-forest', targets: [
      { kind: 'duty', id: 'duty-a' }, { kind: 'group', id: 'group-a' }, { kind: 'group', id: 'group-a' }, { kind: 'duty', id: 'duty-c' },
    ] })
    expect(next.duties.map(d => d.id)).toEqual(['duty-b'])
    expect(next.dutyMap!.groups.map(g => g.id)).toEqual(['empty-group', 'group-b', 'group-c'])
    expect(next.dutyMap!.memberships).toEqual(state.dutyMap!.memberships.filter(m => m.dutyId === 'duty-b'))
    for (const field of ['chapterLinks', 'methodLinks', 'sourceBindings'] as const) expect(next.dutyMap![field]).toEqual(state.dutyMap![field].filter(l => !['group:group-a', 'duty:duty-a', 'duty:duty-a2', 'duty:duty-c'].includes(dutyMapTargetKey(l.target))))
    expect(next.dutyMap!.relationships).toEqual(state.dutyMap!.relationships)
    expect(next.departments).toBe(state.departments)
  })

  it.each(['process', 'position'] as const)('rejects the entire forest if one descendant has a %s reference', kind => {
    const state = fixture()
    if (kind === 'process') state.processNodeDutyLinks = [{ id: 'process-link', processNodeId: 'node', dutyId: 'duty-a2', order: 0 }]
    else {
      state.positions = [{ id: 'position', roleId: 'role', departmentId: 'dep-a', parentPositionId: null, organizationLevelId: null, title: '審查人', status: 'active', allowMultipleAssignees: false }]
      state.dutyPositionRelations = [{ id: 'position-link', dutyId: 'duty-a2', relationType: 'review', isPrimaryExecutor: false, order: 0, target: { kind: 'position', positionId: 'position' } }]
    }
    reject(state, { type: 'delete-forest', targets: [{ kind: 'group', id: 'group-a' }, { kind: 'duty', id: 'duty-c' }] }, /流程或職位關聯/)
  })

  it('rejects department forests and missing selections atomically', () => {
    reject(fixture(), { type: 'delete-forest', targets: [{ kind: 'department', id: 'dep-a' }, { kind: 'duty', id: 'duty-c' }] }, /部門設定/)
    reject(fixture(), { type: 'delete-forest', targets: [{ kind: 'duty', id: 'missing' }, { kind: 'duty', id: 'duty-c' }] }, /不存在/)
  })

  it('applies a nested batch sequentially as one new immutable snapshot', () => {
    const state = fixture(), next = apply(state, { type: 'batch', edits: [
      { type: 'rename', target: { kind: 'group', id: 'group-a' }, title: '新工程' },
      { type: 'batch', edits: [{ type: 'insert', parent: { kind: 'group', id: 'group-a' }, id: 'new-duty', title: '新細項' }] },
      { type: 'move', target: { kind: 'duty', id: 'new-duty' }, parent: { kind: 'group', id: 'group-b' } },
    ] })
    expect(next.dutyMap!.groups.find(g => g.id === 'group-a')?.title).toBe('新工程')
    expect(dutyOrder(next, 'group-b')).toEqual(['duty-b', 'new-duty'])
    expect(next.dutyMap!.methodLinks).toEqual(state.dutyMap!.methodLinks)
    expect(editDutyMap(state, { type: 'batch', edits: [] })).toBe(state)
  })

  it('abandons all preceding batch edits when a later edit fails', () => {
    reject(fixture(), { type: 'batch', edits: [
      { type: 'rename', target: { kind: 'group', id: 'group-a' }, title: '不得留下' },
      { type: 'insert', parent: { kind: 'group', id: 'group-b' }, id: 'temporary', title: '不得留下' },
      { type: 'delete-forest', targets: [{ kind: 'department', id: 'dep-a' }] },
    ] }, /部門設定/)
  })
})

describe('duty map relationship commands', () => {
  it('creates, updates and deletes relationships while keeping stable IDs and all other map data', () => {
    const state = fixture(), relationship = { ...state.dutyMap!.relationships[0], id: 'new-relationship', fromDepartmentId: 'dep-b', toDepartmentId: 'dep-a', delivery: '回饋' }
    const created = apply(state, { type: 'create-relationship', relationship })
    expect(created.dutyMap!.relationships).toEqual([...state.dutyMap!.relationships, relationship])
    const geometry = { controlPoints: [{ x: 100, y: 40 }, { x: 300, y: 60 }] as [{ x: number; y: number }, { x: number; y: number }], labelPosition: { x: 200, y: 30 } }
    const updated = apply(created, { type: 'update-relationship', id: relationship.id, patch: { delivery: '新回饋', geometry } })
    expect(updated.dutyMap!.relationships.find(r => r.id === relationship.id)).toEqual({ ...relationship, delivery: '新回饋', geometry })
    const reset = apply(updated, { type: 'update-relationship', id: relationship.id, patch: { geometry: undefined } })
    expect(reset.dutyMap!.relationships.find(r => r.id === relationship.id)?.geometry).toBeUndefined()
    const deleted = apply(reset, { type: 'delete-relationship', id: relationship.id })
    expect(deleted).toEqual(state)
    expect(deleted.dutyMap!.sourceBindings).toEqual(state.dutyMap!.sourceBindings)
  })

  it('rejects identical endpoints on create and update', () => {
    const state = fixture(), original = state.dutyMap!.relationships[0]
    reject(state, { type: 'create-relationship', relationship: { ...original, id: 'self', toDepartmentId: original.fromDepartmentId } }, /同一部門/)
    reject(fixture(), { type: 'update-relationship', id: original.id, patch: { fromDepartmentId: original.toDepartmentId } }, /同一部門/)
  })

  it('rejects duplicate IDs, missing endpoints, missing relationships and stable-ID replacement', () => {
    const state = fixture(), original = state.dutyMap!.relationships[0]
    reject(state, { type: 'create-relationship', relationship: original }, /已存在/)
    reject(fixture(), { type: 'update-relationship', id: original.id, patch: { toDepartmentId: 'missing' } }, /不存在/)
    reject(fixture(), { type: 'update-relationship', id: original.id, patch: { id: 'different-id' } }, /識別碼/)
    reject(fixture(), { type: 'delete-relationship', id: 'missing' }, /不存在/)
    reject(fixture(), { type: 'update-relationship', id: 'missing', patch: { delivery: '不可新增' } }, /不存在/)
  })

  it('requires a cross-department flywheel and valid finite geometry', () => {
    const state = fixture(), original = state.dutyMap!.relationships[0]
    state.dutyMap!.flywheels.push({ id: 'local', title: '部門循環', colorKey: 'green', presentation: 'department-cycle', departmentId: 'dep-a', steps: ['改善'] })
    reject(state, { type: 'create-relationship', relationship: { ...original, id: 'new', flywheelId: 'local' } }, /飛輪不存在/)
    reject(state, { type: 'update-relationship', id: original.id, patch: { flywheelId: 'local' } }, /飛輪不存在/)
    reject(fixture(), { type: 'update-relationship', id: original.id, patch: { geometry: { labelPosition: { x: NaN, y: 0 } } } }, /資料格式/)
  })
})

describe('duty map persisted business contracts', () => {
  it('rejects a 121-character rename, insert and later batch step without partial changes', () => {
    const title = '甲'.repeat(121)
    reject(fixture(), { type: 'rename', target: { kind: 'duty', id: 'duty-a' }, title }, /120/)
    reject(fixture(), { type: 'insert', parent: { kind: 'group', id: 'group-a' }, id: 'new-duty', title }, /120/)
    reject(fixture(), { type: 'batch', edits: [
      { type: 'rename', target: { kind: 'group', id: 'group-a' }, title: '不得留下' },
      { type: 'insert', parent: { kind: 'group', id: 'group-a' }, id: 'new-duty', title },
    ] }, /120/)
  })

  it('accepts 120-character rename/insert results and round-trips them through document persistence', () => {
    const title = '甲'.repeat(120), state = fixture()
    const renamed = apply(state, { type: 'rename', target: { kind: 'duty', id: 'duty-a' }, title })
    const inserted = apply(renamed, { type: 'insert', parent: { kind: 'group', id: 'group-a' }, id: 'new-duty', title })
    for (const result of [renamed, inserted]) {
      const parsed = parseOrgDocument(JSON.parse(JSON.stringify(createOrgDocumentFile(result, 'draft'))))
      expect(parsed.ok).toBe(true)
      if (parsed.ok) {
        expect(parsed.document.state.duties).toEqual(result.duties)
        expect(parsed.document.state.dutyMap).toEqual(result.dutyMap)
      }
    }
  })

  it('keeps the separate 500-character group contract for rename and insert', () => {
    const title = '組'.repeat(500), state = fixture()
    const renamed = apply(state, { type: 'rename', target: { kind: 'group', id: 'group-a' }, title })
    const inserted = apply(renamed, { type: 'insert', parent: { kind: 'department', id: 'dep-b' }, id: 'new-group', title })
    expect(inserted.dutyMap!.groups.filter(g => g.title === title)).toHaveLength(2)
    expect(parseOrgDocument(createOrgDocumentFile(inserted, 'draft')).ok).toBe(true)
    reject(fixture(), { type: 'rename', target: { kind: 'group', id: 'group-a' }, title: title + '組' }, /500/)
  })

  it('validates source duties even for no-op, paste and empty batch paths', () => {
    const state = fixture(), paste = buildDutyMapTextPasteCommand('新細項', { kind: 'group', id: 'group-a' }, () => 'new-duty')
    state.duties[0].title = '甲'.repeat(121)
    const before = structuredClone(state)
    freezeDeep(state)
    for (const edit of [
      { type: 'rename', target: { kind: 'group', id: 'group-a' }, title: state.dutyMap!.groups[0].title },
      { type: 'batch', edits: [] }, paste.edit,
    ] as DutyMapEdit[]) expect(() => editDutyMap(state, edit)).toThrow(/120/)
    expect(state).toEqual(before)
  })

  it('rejects empty or malformed duty data and a missing map instead of returning a silent success', () => {
    const cases = [fixture(), fixture(), fixture(), fixture()]
    cases[0].duties[0].title = ''
    cases[1].duties[0].description = undefined as unknown as null
    cases[2].dutyMap = undefined
    cases[3].duties = null as unknown as OrgDirectoryState['duties']
    for (const state of cases) {
      const before = structuredClone(state)
      freezeDeep(state)
      expect(() => editDutyMap(state, { type: 'batch', edits: [] })).toThrow()
      expect(state).toEqual(before)
    }
  })

  it('rejects invalid Department names, duplicate IDs and parent references without broader layout requirements', () => {
    const cases = [fixture(), fixture(), fixture(), fixture()]
    cases[0].departments[0].name = '  '
    cases[1].departments.push({ ...cases[1].departments[0] })
    cases[2].departments[0].parentId = 'missing'
    cases[3].departments[0].parentId = 'dep-b'; cases[3].departments[1].parentId = 'dep-a'
    for (const state of cases) {
      const before = structuredClone(state)
      freezeDeep(state)
      expect(() => editDutyMap(state, { type: 'batch', edits: [] })).toThrow(/部門/)
      expect(state).toEqual(before)
    }
  })
})

describe('協作與成長', () => {
  it('persists additions, edits and deletions with the duty document', () => {
    const target = { kind: 'duty' as const, id: 'duty-a' }
    const content = { support: '分享資訊', needs: '確認需求', improvement: '記錄改善' }
    const added = apply(fixture(), { type: 'collaboration-growth', target, content })
    const document = createOrgDocumentFile(added, 'draft')
    const restored = parseOrgDocument(JSON.parse(JSON.stringify(document)))
    expect(JSON.stringify(restored)).toContain('分享資訊')
    const edited = apply(added, { type: 'collaboration-growth', target, content: { ...content, support: '協助同仁' } })
    expect(edited.dutyMap!.collaborationGrowth).toEqual([{ target, ...content, support: '協助同仁' }])
    const deleted = apply(edited, { type: 'collaboration-growth', target, content: null })
    expect(deleted.dutyMap!.collaborationGrowth).toEqual([])
  })
  it('rejects missing targets and prunes deleted targets', () => {
    const content = { support: '分享', needs: '', improvement: '' }
    expect(() => editDutyMap(fixture(), { type: 'collaboration-growth', target: { kind: 'duty', id: 'missing' }, content })).toThrow()
    const added = apply(fixture(), { type: 'collaboration-growth', target: { kind: 'duty', id: 'duty-a' }, content })
    const deleted = apply(added, { type: 'delete', target: { kind: 'duty', id: 'duty-a' } })
    expect(deleted.dutyMap!.collaborationGrowth).toEqual([])
  })
})
