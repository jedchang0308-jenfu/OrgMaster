import { describe, expect, it } from 'vitest'
import { buildDutyMapProjection, dutyMapTargetKey, validateDutyMap } from './dutyMap'
import { editDutyMap } from './dutyMapEditing'
import { buildDutyMapPasteCommand, buildDutyMapTextPasteCommand, createDutyMapClipboard, getDutyMapClipboardText, getDutyMapCutStructureFingerprint, normalizeDutyMapForestRoots } from './dutyMapClipboard'
import type { DutyMapNodeRef } from './dutyMap'
import type { OrgDirectoryState } from './types'
import { validateDutyState } from './duties'
import { createDefaultOrganizationLevels } from './organizationLevels'
import { createOrgDocumentFile, parseOrgDocument } from './documentStorage'

function fixture(): OrgDirectoryState {
  return {
    employees: [], positions: [], roles: [], assignments: [], members: [], roleCombinationRiskRules: [], organizationLevels: createDefaultOrganizationLevels(),
    organizationLayout: { mode: 'tree', showLevelGuides: true },
    departments: [{ id: 'a', name: '研發部', parentId: null }, { id: 'b', name: '生產部', parentId: 'a' }],
    duties: [{ id: 'a1', title: '設計', description: '設計說明' }, { id: 'a2', title: '驗證', description: null }, { id: 'b1', title: '組裝', description: null }, { id: 'unlinked', title: '其他職掌', description: '不應跟著複製' }],
    dutyPositionRelations: [], processes: [], processNodes: [], processEdges: [], processNodeDutyLinks: [],
    dutyMap: {
      schemaVersion: 1, companyName: '公司',
      groups: [{ id: 'ga', departmentId: 'a', title: '工程', order: 10 }, { id: 'gb', departmentId: 'b', title: '製程', order: 10 }, { id: 'gc', departmentId: 'b', title: '品質', order: 20 }],
      memberships: [{ dutyId: 'a1', groupId: 'ga', order: 10, planningStage: 'long-term' }, { dutyId: 'a2', groupId: 'ga', order: 20, planningStage: null }, { dutyId: 'b1', groupId: 'gb', order: 10, planningStage: null }],
      chapterLinks: [{ id: 'c1', target: { kind: 'group', id: 'ga' }, chapterId: '03', kind: 'primary', explanation: '主要章節' }, { id: 'c2', target: { kind: 'duty', id: 'a1' }, chapterId: '05', kind: 'collaboration', explanation: '交接理由' }],
      methodLinks: [{ id: 'm1', target: { kind: 'group', id: 'ga' }, methodId: 'method' }, { id: 'm2', target: { kind: 'duty', id: 'a1' }, methodId: 'method' }],
      sourceBindings: [{ sourceKey: 'source/a', target: { kind: 'department', id: 'a' } }, { sourceKey: 'source/ga', target: { kind: 'group', id: 'ga' } }, { sourceKey: 'source/a1', target: { kind: 'duty', id: 'a1' } }],
      departmentLayout: [{ departmentId: 'a', side: 'left', order: 0 }, { departmentId: 'b', side: 'right', order: 0 }],
      flywheels: [{ id: 'flywheel', title: '交接', colorKey: 'blue', presentation: 'cross-department', departmentId: null, steps: [] }],
      relationships: [{ id: 'relationship', flywheelId: 'flywheel', fromDepartmentId: 'a', toDepartmentId: 'b', delivery: '要求' }],
    },
  }
}
const department: DutyMapNodeRef = { kind: 'department', id: 'a' }
const group: DutyMapNodeRef = { kind: 'group', id: 'ga' }
const duty: DutyMapNodeRef = { kind: 'duty', id: 'a1' }
const projection = (state = fixture()) => buildDutyMapProjection(state, { versionId: 'version-a', versionKind: 'draft', versionName: '草稿', revision: 'revision' }, [{ id: 'method', code: 'MP-1', title: '辦法' }], false)
const ids = () => { let count = 0; return () => 'new-' + ++count }
const groupOrder = (state: OrgDirectoryState, departmentId: string) => state.dutyMap!.groups.filter(g => g.departmentId === departmentId).sort((a, b) => a.order - b.order).map(g => g.id)
const dutyOrder = (state: OrgDirectoryState, groupId: string) => state.dutyMap!.memberships.filter(m => m.groupId === groupId).sort((a, b) => a.order - b.order).map(m => m.dutyId)
function expectValid(state: OrgDirectoryState) {
  expect(validateDutyMap(state)).toEqual({ ok: true })
  expect(validateDutyState(state)).toEqual({ ok: true })
}

describe('duty map clipboard forest snapshots', () => {
  it('normalizes duplicate/descendant selections exactly once and keeps sibling order in the outline', () => {
    const p = projection(), clipboard = createDutyMapClipboard(p, [duty, group, department, group, duty], 'copy')
    expect(clipboard.rootRefs).toEqual([department])
    expect(clipboard.nodes.map(n => dutyMapTargetKey(n.ref))).toEqual(['department:a', 'group:ga', 'duty:a1', 'duty:a2'])
    expect(getDutyMapClipboardText(clipboard)).toBe('研發部\n\t工程\n\t\t設計\n\t\t驗證')
    expect(normalizeDutyMapForestRoots(p, [duty, { kind: 'duty', id: 'b1' }, duty])).toEqual([duty, { kind: 'duty', id: 'b1' }])
    expect(() => createDutyMapClipboard(p, [], 'copy')).toThrow(/先選取/)
    expect(() => createDutyMapClipboard(p, [{ kind: 'duty', id: 'missing' }], 'copy')).toThrow(/不存在/)
  })

  it('stores a deep immutable private snapshot containing only selected readable business fields', () => {
    const p = projection()
    Object.assign(p, { employees: [{ name: 'private-person' }], accessToken: 'private-token' })
    Object.assign(p.duties[0], { secret: 'private-secret' })
    const before = structuredClone(p), clipboard = createDutyMapClipboard(p, [group], 'copy')
    expect(p).toEqual(before)
    expect(Object.isFrozen(clipboard)).toBe(true)
    expect(Object.isFrozen(clipboard.nodes[0].ref)).toBe(true)
    expect(Object.isFrozen(clipboard.chapterLinks[0].target)).toBe(true)
    expect(JSON.stringify(clipboard)).not.toMatch(/private-|sourceBindings|unlinked/)
    p.duties[0].description = '稍後變更'; p.map!.groups[0].title = '稍後改名'; p.map!.chapterLinks[0].explanation = '稍後改章節'
    expect(clipboard.nodes.find(n => n.ref.id === 'a1')?.description).toBe('設計說明')
    expect(getDutyMapClipboardText(clipboard)).toBe('工程\n\t設計\n\t驗證')
    expect(clipboard.chapterLinks[0].explanation).toBe('主要章節')
  })

  it('copies groups after an anchor with new IDs, complete metadata and no source identity bindings', () => {
    const state = fixture(), before = structuredClone(state), clipboard = createDutyMapClipboard(projection(state), [group], 'copy')
    const { edit, rootRefs } = buildDutyMapPasteCommand(clipboard, { kind: 'group', id: 'gb' }, ids())
    const next = editDutyMap(state, edit), newGroup = rootRefs[0].id
    expect(rootRefs[0].kind).toBe('group')
    expect(groupOrder(next, 'b')).toEqual(['gb', newGroup, 'gc'])
    const membership = next.dutyMap!.memberships.filter(m => m.groupId === newGroup)
    expect(membership).toHaveLength(2)
    const newDuty = membership[0].dutyId
    expect(next.duties.find(d => d.id === newDuty)).toMatchObject({ title: '設計', description: '設計說明' })
    expect(membership[0].planningStage).toBe('long-term')
    expect(next.dutyMap!.chapterLinks.filter(l => l.target.id === newDuty)).toMatchObject([{ target: { kind: 'duty', id: newDuty }, chapterId: '05', kind: 'collaboration', explanation: '交接理由' }])
    expect(next.dutyMap!.methodLinks.filter(l => l.target.id === newDuty)).toMatchObject([{ methodId: 'method' }])
    expect(next.dutyMap!.sourceBindings).toEqual(state.dutyMap!.sourceBindings)
    expect(next.dutyMap!.relationships).toEqual(state.dutyMap!.relationships)
    expect(next.duties).toHaveLength(state.duties.length + 2)
    expect(state).toEqual(before); expectValid(next)
  })

  it('copies a department under company as a new root without employees, positions or actual subdepartments', () => {
    const state = fixture(), before = structuredClone(state), clipboard = createDutyMapClipboard(projection(state), [department], 'copy')
    const { edit, rootRefs } = buildDutyMapPasteCommand(clipboard, { kind: 'company' }, ids())
    const next = editDutyMap(state, edit), newDepartment = rootRefs[0].id
    expect(next.departments).toHaveLength(3)
    expect(next.departments.find(d => d.id === newDepartment)).toEqual({ id: newDepartment, name: '研發部', parentId: null })
    expect(next.departments.find(d => d.id === 'b')?.parentId).toBe('a')
    expect(next.dutyMap!.groups.filter(g => g.departmentId === newDepartment)).toHaveLength(1)
    expect(next.dutyMap!.departmentLayout.find(l => l.departmentId === newDepartment)?.side).toBe('left')
    for (const field of ['employees', 'positions', 'assignments', 'dutyPositionRelations', 'processNodeDutyLinks'] as const) expect(next[field]).toEqual(state[field])
    expect(next.dutyMap!.sourceBindings).toEqual(state.dutyMap!.sourceBindings)
    expect(next.dutyMap!.relationships).toEqual(state.dutyMap!.relationships)
    expect(state).toEqual(before); expectValid(next)
  })

  it('copies a duty forest to children or after a duty, retaining selected-root order', () => {
    const state = fixture(), clipboard = createDutyMapClipboard(projection(state), [{ kind: 'duty', id: 'a2' }, duty], 'copy'), makeId = ids()
    const command = buildDutyMapPasteCommand(clipboard, { kind: 'duty', id: 'b1' }, makeId)
    const next = editDutyMap(state, command.edit)
    expect(dutyOrder(next, 'gb')).toEqual(['b1', ...command.rootRefs.map(r => r.id)])
    expect(command.rootRefs.map(r => next.duties.find(d => d.id === r.id)!.title)).toEqual(['驗證', '設計'])
    const under = buildDutyMapPasteCommand(clipboard, { kind: 'group', id: 'gc' }, makeId)
    expect(dutyOrder(editDutyMap(next, under.edit), 'gc')).toEqual(under.rootRefs.map(r => r.id))
    expectValid(next)
  })

  it('can paste a copy snapshot after its source was deleted, and paste it again with fresh IDs', () => {
    const state = fixture(), clipboard = createDutyMapClipboard(projection(state), [group], 'copy'), makeId = ids()
    const removed = editDutyMap(state, { type: 'delete-forest', targets: [group] })
    expect(removed.duties.some(d => d.id === 'a1')).toBe(false)
    const first = buildDutyMapPasteCommand(clipboard, { kind: 'department', id: 'b' }, makeId)
    const pasted = editDutyMap(removed, first.edit)
    const second = buildDutyMapPasteCommand(clipboard, { kind: 'department', id: 'b' }, makeId)
    const twice = editDutyMap(pasted, second.edit)
    expect(first.rootRefs[0].id).not.toBe(second.rootRefs[0].id)
    expect(groupOrder(twice, 'b')).toEqual(['gb', 'gc', first.rootRefs[0].id, second.rootRefs[0].id])
    expect(twice.duties.filter(d => d.description === '設計說明')).toHaveLength(2)
    expect(twice.dutyMap!.methodLinks).toHaveLength(4)
    expect(twice.dutyMap!.chapterLinks).toHaveLength(4)
    expect(twice.dutyMap!.sourceBindings).toEqual(removed.dutyMap!.sourceBindings)
    expectValid(twice)
  })

  it('cuts a group using live titles, descriptions and all links without cloning IDs or losing metadata', () => {
    const state = fixture(), clipboard = createDutyMapClipboard(projection(state), [group, duty], 'cut')
    state.dutyMap!.groups[0].title = '最新工程'
    state.duties[0].description = '最新說明'
    state.dutyMap!.methodLinks.push({ id: 'later-method', target: { kind: 'duty', id: 'a2' }, methodId: 'latest-method' })
    state.dutyMap!.chapterLinks[0].explanation = '最新章節'
    const before = structuredClone(state)
    const command = buildDutyMapPasteCommand(clipboard, { kind: 'group', id: 'gb' }, () => { throw new Error('cut must not allocate') })
    expect(command.rootRefs).toEqual([group])
    const next = editDutyMap(state, command.edit)
    expect(groupOrder(next, 'b')).toEqual(['gb', 'ga', 'gc'])
    expect(next.dutyMap!.groups.find(g => g.id === 'ga')?.title).toBe('最新工程')
    expect(next.duties).toEqual(state.duties)
    for (const field of ['memberships', 'chapterLinks', 'methodLinks', 'sourceBindings', 'relationships'] as const) expect(next.dutyMap![field]).toEqual(state.dutyMap![field])
    expect(() => editDutyMap(next, command.edit)).toThrow(/剪下來源已變更/)
    expect(state).toEqual(before); expectValid(next)
  })

  it('cuts multiple duty roots atomically after an anchor while preserving stage and all current links', () => {
    const state = fixture(), clipboard = createDutyMapClipboard(projection(state), [duty, { kind: 'duty', id: 'a2' }], 'cut')
    const next = editDutyMap(state, buildDutyMapPasteCommand(clipboard, { kind: 'duty', id: 'b1' }).edit)
    expect(dutyOrder(next, 'ga')).toEqual([])
    expect(dutyOrder(next, 'gb')).toEqual(['b1', 'a1', 'a2'])
    expect(next.dutyMap!.memberships.find(m => m.dutyId === 'a1')?.planningStage).toBe('long-term')
    for (const field of ['chapterLinks', 'methodLinks', 'sourceBindings'] as const) expect(next.dutyMap![field]).toEqual(state.dutyMap![field])
    expect(next.duties).toEqual(state.duties); expectValid(next)
  })

  it.each(['added-child', 'deleted-child', 'moved-root'] as const)('rejects a structurally stale cut (%s) without losing source or target data', change => {
    const state = fixture(), clipboard = createDutyMapClipboard(projection(state), [group], 'cut')
    if (change === 'added-child') state.dutyMap!.memberships.push({ dutyId: 'unlinked', groupId: 'ga', order: 30, planningStage: null })
    if (change === 'deleted-child') { state.duties = state.duties.filter(d => d.id !== 'a2'); state.dutyMap!.memberships = state.dutyMap!.memberships.filter(m => m.dutyId !== 'a2') }
    if (change === 'moved-root') state.dutyMap!.groups[0].departmentId = 'b'
    const before = structuredClone(state)
    expect(() => editDutyMap(state, buildDutyMapPasteCommand(clipboard, { kind: 'department', id: 'b' }).edit)).toThrow(/剪下來源已變更/)
    expect(state).toEqual(before); expectValid(state)
  })

  it('retains department IDs and business parents when a cut department is pasted to company', () => {
    const state = fixture(), clipboard = createDutyMapClipboard(projection(state), [department], 'cut')
    const command = buildDutyMapPasteCommand(clipboard, { kind: 'company' })
    expect(editDutyMap(state, command.edit)).toBe(state)
    expect(command.rootRefs).toEqual([department])
  })

  it('rejects mixed levels, incompatible destinations, stale targets and self-cut paste', () => {
    const state = fixture(), p = projection(state)
    const mixed = createDutyMapClipboard(p, [group, { kind: 'duty', id: 'b1' }], 'copy')
    expect(() => buildDutyMapPasteCommand(mixed, { kind: 'group', id: 'gb' })).toThrow(/同一層級/)
    expect(() => buildDutyMapPasteCommand(createDutyMapClipboard(p, [department], 'copy'), group)).toThrow(/層級不相容/)
    const copied = createDutyMapClipboard(p, [group], 'copy')
    const before = structuredClone(state)
    expect(() => editDutyMap(state, buildDutyMapPasteCommand(copied, { kind: 'department', id: 'missing' }, ids()).edit)).toThrow(/目標已失效/)
    expect(() => editDutyMap(state, buildDutyMapPasteCommand(createDutyMapClipboard(p, [group], 'cut'), group).edit)).toThrow(/剪下來源或其子節點/)
    expect(state).toEqual(before)
  })

  it('rejects duplicate allocated IDs and destination collisions before changing state', () => {
    const state = fixture(), clipboard = createDutyMapClipboard(projection(state), [group], 'copy')
    expect(() => buildDutyMapPasteCommand(clipboard, { kind: 'department', id: 'b' }, () => 'duplicate')).toThrow(/識別碼/)
    const single = createDutyMapClipboard(projection(state), [{ kind: 'duty', id: 'a2' }], 'copy')
    const before = structuredClone(state)
    expect(() => editDutyMap(state, buildDutyMapPasteCommand(single, { kind: 'group', id: 'gb' }, () => 'a2').edit)).toThrow(/識別碼/)
    expect(state).toEqual(before)
  })

  it('abandons a paste inside a failing batch with no partial clones or links left behind', () => {
    const state = fixture(), before = structuredClone(state)
    const clipboard = createDutyMapClipboard(projection(state), [group], 'copy')
    const command = buildDutyMapPasteCommand(clipboard, { kind: 'department', id: 'b' }, ids())
    expect(() => editDutyMap(state, { type: 'batch', edits: [command.edit, { type: 'delete-forest', targets: [department] }] })).toThrow(/部門設定/)
    expect(state).toEqual(before)
  })

  it('fingerprints structure independently of renamed text and new method links', () => {
    const state = fixture(), before = getDutyMapCutStructureFingerprint(projection(state), [group])
    state.duties[0].title = '改名'; state.dutyMap!.methodLinks = []
    expect(getDutyMapCutStructureFingerprint(projection(state), [group])).toBe(before)
    state.dutyMap!.memberships[0].order = 25
    expect(getDutyMapCutStructureFingerprint(projection(state), [group])).not.toBe(before)
  })
})

describe('tab-indented external duty map paste', () => {
  it('imports group/duty outlines as one valid atomic edit without flattening hierarchy', () => {
    const state = fixture(), command = buildDutyMapTextPasteCommand('新大項\r\n\t新細項\r\n第二大項\n\t第二細項', { kind: 'department', id: 'b' }, ids())
    const next = editDutyMap(state, command.edit)
    expect(command.rootRefs).toHaveLength(2)
    expect(groupOrder(next, 'b')).toEqual(['gb', 'gc', ...command.rootRefs.map(r => r.id)])
    for (const root of command.rootRefs) expect(dutyOrder(next, root.id)).toHaveLength(1)
    expect(next.dutyMap!.methodLinks).toEqual(state.dutyMap!.methodLinks)
    expect(next.dutyMap!.sourceBindings).toEqual(state.dutyMap!.sourceBindings)
    expectValid(next)
  })

  it('imports department outlines at company, and flat duty text after a duty or under a group', () => {
    const state = fixture(), makeId = ids()
    const command = buildDutyMapTextPasteCommand('\uFEFF新部門\n\t新大項\n\t\t新細項', { kind: 'company' }, makeId)
    const next = editDutyMap(state, command.edit)
    expect(next.departments.find(d => d.id === command.rootRefs[0].id)?.parentId).toBeNull()
    const duties = buildDutyMapTextPasteCommand('一\n\n二', { kind: 'duty', id: 'a1' }, makeId)
    const after = editDutyMap(next, duties.edit)
    expect(dutyOrder(after, 'ga')).toEqual(['a1', ...duties.rootRefs.map(r => r.id), 'a2'])
    const children = buildDutyMapTextPasteCommand('三\n四', { kind: 'group', id: 'gc' }, makeId)
    expect(dutyOrder(editDutyMap(after, children.edit), 'gc')).toEqual(children.rootRefs.map(r => r.id))
    expectValid(after)
  })

  it.each(['\t孤兒', '大項\n\t\t跳層', '大項\n\t細項\n\t\t過深', '大項\n  空白縮排', '', '字'.repeat(501)])('rejects malformed/excessive indentation or unusable text: %s', text => {
    expect(() => buildDutyMapTextPasteCommand(text, { kind: 'department', id: 'b' }, ids())).toThrow()
  })

  it('rejects nested input under a group instead of flattening grandchildren into duties', () => {
    expect(() => buildDutyMapTextPasteCommand('細項\n\t過深', { kind: 'group', id: 'gb' }, ids())).toThrow(/層級/)
  })

  it('rejects a 121-character external duty paste atomically, including inside an outline', () => {
    const state = fixture(), before = structuredClone(state), longTitle = '甲'.repeat(121)
    expect(() => editDutyMap(state, buildDutyMapTextPasteCommand(longTitle, { kind: 'group', id: 'ga' }, ids()).edit)).toThrow(/120/)
    expect(() => editDutyMap(state, buildDutyMapTextPasteCommand('新大項\n\t有效細項\n\t' + longTitle, { kind: 'department', id: 'b' }, ids()).edit)).toThrow(/120/)
    expect(state).toEqual(before)
  })

  it('authoritatively rejects a copy snapshot containing an invalid duty title', () => {
    const state = fixture(), before = structuredClone(state), p = projection(state)
    p.duties[0].title = '甲'.repeat(121)
    const clipboard = createDutyMapClipboard(p, [duty], 'copy')
    expect(() => editDutyMap(state, buildDutyMapPasteCommand(clipboard, { kind: 'group', id: 'gb' }, ids()).edit)).toThrow(/120/)
    expect(state).toEqual(before)
  })

  it('accepts a 120-character duty and a 500-character group, and round-trips the saved document', () => {
    const state = fixture(), makeId = ids(), groupTitle = '組'.repeat(500), dutyTitle = '甲'.repeat(120)
    const command = buildDutyMapTextPasteCommand(groupTitle + '\n\t' + dutyTitle, { kind: 'department', id: 'b' }, makeId)
    const next = editDutyMap(state, command.edit)
    expect(next.dutyMap!.groups.find(g => g.id === command.rootRefs[0].id)?.title).toBe(groupTitle)
    expect(next.duties.some(d => d.title === dutyTitle)).toBe(true)
    expectValid(next)
    const parsed = parseOrgDocument(JSON.parse(JSON.stringify(createOrgDocumentFile(next, 'draft'))))
    expect(parsed.ok).toBe(true)
    if (parsed.ok) {
      expect(parsed.document.state.duties).toEqual(next.duties)
      expect(parsed.document.state.dutyMap).toEqual(next.dutyMap)
    }
  })
})
