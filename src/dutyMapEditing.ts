import type { DutyMapData, DutyMapNodeRef } from './dutyMap'
import { dutyMapTargetKey, reconcileDutyMap, validateDutyMap } from './dutyMap'
import { dutyMapClipboardRootKind, getDutyMapCutStructureFingerprint, normalizeDutyMapForestRoots } from './dutyMapClipboard'
import type { DutyMapClipboard, DutyMapPasteTarget } from './dutyMapClipboard'
import { validateDutyState } from './duties'
import { canSetDepartmentParent } from './organization'
import type { OrgDirectoryState } from './types'

export type DutyMapEdit =
  | { type: 'collaboration-growth'; target: import('./dutyMap').DutyMapTarget; content: { support: string; needs: string; improvement: string } | null }
  | { type: 'rename'; target: DutyMapNodeRef; title: string }
  | { type: 'describe-duty'; dutyId: string; description: string }
  | { type: 'insert'; parent: DutyMapNodeRef; id: string; title: string; afterId?: string }
  | { type: 'move'; target: DutyMapNodeRef; parent: DutyMapNodeRef; beforeId?: string }
  | { type: 'place-department'; departmentId: string; side: 'left' | 'right'; beforeId?: string }
  | { type: 'delete'; target: DutyMapNodeRef }
  | { type: 'delete-forest'; targets: DutyMapNodeRef[] }
  | { type: 'paste'; clipboard: DutyMapClipboard; target: DutyMapPasteTarget; idMap: Record<string, string> }
  | { type: 'batch'; edits: DutyMapEdit[] }
  | { type: 'update-relationship'; id: string; patch: Partial<DutyMapData['relationships'][number]> }
  | { type: 'create-relationship'; relationship: DutyMapData['relationships'][number] }
  | { type: 'delete-relationship'; id: string }

const clipboardSource = (state: OrgDirectoryState) => ({ departments: state.departments, duties: state.duties, map: state.dutyMap ?? null })

function assertBusinessState(state: OrgDirectoryState) {
  if (!state || !['departments', 'duties', 'dutyPositionRelations', 'positions', 'processNodeDutyLinks'].every(key => Array.isArray(state[key as keyof OrgDirectoryState]))) throw new Error('職掌編輯資料格式不正確')
  if (!state.dutyMap) throw new Error('此版本尚未建立職掌圖')
  const departmentIds = new Set<string>()
  for (const department of state.departments) {
    if (!department || typeof department.id !== 'string' || !department.id.trim() || departmentIds.has(department.id)) throw new Error('部門識別碼無效或重複')
    if (typeof department.name !== 'string' || !department.name.trim()) throw new Error('請輸入部門名稱')
    if (department.parentId !== null && typeof department.parentId !== 'string') throw new Error('部門上層資料格式不正確')
    departmentIds.add(department.id)
  }
  for (const department of state.departments) {
    if (department.parentId !== null && !departmentIds.has(department.parentId)) throw new Error('部門上層不存在')
    if (!canSetDepartmentParent(state.departments, department.id, department.parentId)) throw new Error('部門階層不能形成循環')
  }
  // Canonical validation includes IDs, the 120-character single-line title,
  // descriptions and position references. Guard runtime shapes it assumes.
  if (state.duties.some(d => !d || typeof d.id !== 'string' || typeof d.title !== 'string' || d.description !== null && typeof d.description !== 'string')) throw new Error('職掌資料格式不正確')
  let dutyValidation: ReturnType<typeof validateDutyState>
  try { dutyValidation = validateDutyState(state) } catch { throw new Error('職掌關聯資料格式不正確') }
  if (!dutyValidation.ok) {
    if (dutyValidation.issue.code === 'DUTY_TITLE_TOO_LONG') throw new Error('細部職掌名稱最多 120 個字（DUTY_TITLE_TOO_LONG）')
    throw new Error('職掌資料無效：' + dutyValidation.issue.code)
  }
  const mapValidation = validateDutyMap(state)
  if (!mapValidation.ok) throw new Error(mapValidation.message)
}

function pasteDutyMap(state: OrgDirectoryState, edit: Extract<DutyMapEdit, { type: 'paste' }>): OrgDirectoryState {
  const { clipboard, target, idMap } = edit, kind = dutyMapClipboardRootKind(clipboard, target)
  if (clipboard.schemaVersion !== 1) throw new Error('不支援此剪貼簿格式')
  if (clipboard.mode === 'cut') {
    // Version identity is checked by the UI; structure is checked against live
    // state here. Titles, descriptions and links may have changed since cut.
    if (getDutyMapCutStructureFingerprint(clipboardSource(state), clipboard.rootRefs) !== clipboard.sourceStructureFingerprint) throw new Error('剪下來源已變更，請重新剪下')
    if (kind === 'department') return state // Company paste retains the actual hierarchy and IDs.
    if (target.kind !== 'company' && clipboard.nodes.some(n => dutyMapTargetKey(n.ref) === dutyMapTargetKey(target))) throw new Error('不能貼到剪下來源或其子節點')
  }
  const map = structuredClone(state.dutyMap!), next = { ...state, dutyMap: map }
  let parentId = '', afterId: string | undefined
  if (kind === 'group') {
    if (target.kind === 'department') parentId = state.departments.find(d => d.id === target.id)?.id ?? ''
    else if (target.kind === 'group') { parentId = map.groups.find(g => g.id === target.id)?.departmentId ?? ''; afterId = target.id }
  } else if (kind === 'duty') {
    if (target.kind === 'group') parentId = map.groups.find(g => g.id === target.id)?.id ?? ''
    else if (target.kind === 'duty') { parentId = map.memberships.find(m => m.dutyId === target.id)?.groupId ?? ''; afterId = target.id }
  }
  if (kind !== 'department' && !parentId) throw new Error('貼上目標已失效，請重新選取')
  const roots = new Set(clipboard.rootRefs.map(dutyMapTargetKey))
  const copiedId = (ref: DutyMapNodeRef) => {
    const id = idMap[dutyMapTargetKey(ref)]
    if (!id) throw new Error('貼上缺少新識別碼')
    return id
  }
  if (clipboard.mode === 'copy') {
    const existing = new Set([...state.departments, ...state.duties, ...map.groups, ...map.chapterLinks, ...map.methodLinks, ...map.flywheels, ...map.relationships].map(n => n.id))
    const expectedKeys = [...clipboard.nodes.map(n => dutyMapTargetKey(n.ref)), ...clipboard.chapterLinks.map(l => 'chapter-link:' + l.id), ...clipboard.methodLinks.map(l => 'method-link:' + l.id)]
    const allocated = expectedKeys.map(key => idMap[key])
    if (new Set(expectedKeys).size !== expectedKeys.length || new Set(allocated).size !== allocated.length || allocated.some(id => !id || !id.trim() || id.length > 256 || existing.has(id))) throw new Error('貼上識別碼缺漏、重複或已存在')
    for (const node of clipboard.nodes) {
      const id = copiedId(node.ref), root = roots.has(dutyMapTargetKey(node.ref))
      if (node.ref.kind === 'department') {
        next.departments = [...next.departments, { id, name: node.title, parentId: null }]
        const side = node.side ?? 'right'
        const orders = next.departments.map((d, i) => map.departmentLayout.find(l => l.departmentId === d.id) ?? { side: i % 2 ? 'right' : 'left', order: i }).filter(l => l.side === side).map(l => l.order)
        map.departmentLayout.push({ departmentId: id, side, order: Math.max(-10, ...orders) + 10 })
      } else if (node.ref.kind === 'group') {
        if (!root && node.parent?.kind !== 'department') throw new Error('剪貼簿大項缺少部門')
        map.groups.push({ id, title: node.title, departmentId: root ? parentId : copiedId(node.parent!), order: node.order })
      } else {
        if (!root && node.parent?.kind !== 'group') throw new Error('剪貼簿細項缺少大項')
        next.duties = [...next.duties, { id, title: node.title, description: node.description }]
        map.memberships.push({ dutyId: id, groupId: root ? parentId : copiedId(node.parent!), order: node.order, planningStage: node.planningStage })
      }
    }
    const targetRef = (ref: { kind: 'group' | 'duty'; id: string }) => ({ kind: ref.kind, id: copiedId(ref) })
    map.chapterLinks.push(...clipboard.chapterLinks.map(l => ({ ...l, id: idMap['chapter-link:' + l.id], target: targetRef(l.target) })))
    map.methodLinks.push(...clipboard.methodLinks.map(l => ({ ...l, id: idMap['method-link:' + l.id], target: targetRef(l.target) })))
    // Source bindings identify originals; copied nodes never inherit them.
  }
  const rootIds = clipboard.rootRefs.map(ref => clipboard.mode === 'copy' ? copiedId(ref) : ref.id)
  if (kind === 'group') {
    const moving = rootIds.map(id => map.groups.find(g => g.id === id)!)
    if (moving.some(g => !g)) throw new Error('貼上來源大項不存在')
    const siblings = map.groups.filter(g => g.departmentId === parentId && !rootIds.includes(g.id)).sort((a, b) => a.order - b.order)
    const index = afterId ? siblings.findIndex(g => g.id === afterId) + 1 : siblings.length
    if (afterId && !index) throw new Error('貼上錨點已失效')
    siblings.splice(index, 0, ...moving.map(g => ({ ...g, departmentId: parentId })))
    map.groups = [...map.groups.filter(g => g.departmentId !== parentId && !rootIds.includes(g.id)), ...siblings.map((g, i) => ({ ...g, order: i * 10 }))]
  } else if (kind === 'duty') {
    const moving = rootIds.map(id => map.memberships.find(m => m.dutyId === id) ?? { dutyId: id, groupId: parentId, order: 0, planningStage: null })
    const siblings = map.memberships.filter(m => m.groupId === parentId && !rootIds.includes(m.dutyId)).sort((a, b) => a.order - b.order)
    const index = afterId ? siblings.findIndex(m => m.dutyId === afterId) + 1 : siblings.length
    if (afterId && !index) throw new Error('貼上錨點已失效')
    siblings.splice(index, 0, ...moving.map(m => ({ ...m, groupId: parentId })))
    map.memberships = [...map.memberships.filter(m => m.groupId !== parentId && !rootIds.includes(m.dutyId)), ...siblings.map((m, i) => ({ ...m, order: i * 10 }))]
  }
  return next
}

/** Canvas commands stay within department -> group -> duty, preserving stable IDs and links. */
export function editDutyMap(state: OrgDirectoryState, edit: DutyMapEdit): OrgDirectoryState {
  // Validate both sides of every public return, including paste, batch and
  // intentional no-ops. Invalid sources are rejected rather than silently fixed.
  assertBusinessState(state)
  const next = applyDutyMapEdit(state, edit)
  assertBusinessState(next)
  return next
}

function applyDutyMapEdit(state: OrgDirectoryState, edit: DutyMapEdit): OrgDirectoryState {
  if (edit.type === 'batch') {
    // Intermediate states are local only. Throwing abandons the entire batch;
    // the caller commits this one returned state as one undo/history action.
    return edit.edits.reduce((next, command) => editDutyMap(next, command), state)
  }
  if (edit.type === 'paste') return pasteDutyMap(state, edit)
  const map = structuredClone(state.dutyMap!)
  let next = { ...state, dutyMap: map }
  if (edit.type === 'create-relationship') {
    if (map.relationships.some(r => r.id === edit.relationship.id)) throw new Error('交接關係識別碼已存在')
    if (edit.relationship.fromDepartmentId === edit.relationship.toDepartmentId) throw new Error('交接起點與終點不能是同一部門')
    map.relationships.push(structuredClone(edit.relationship))
  } else if (edit.type === 'update-relationship') {
    const index = map.relationships.findIndex(r => r.id === edit.id)
    if (index < 0) throw new Error('交接關係不存在')
    if (edit.patch.id !== undefined && edit.patch.id !== edit.id) throw new Error('不能變更交接關係識別碼')
    map.relationships[index] = { ...map.relationships[index], ...structuredClone(edit.patch), id: edit.id }
    if (map.relationships[index].fromDepartmentId === map.relationships[index].toDepartmentId) throw new Error('交接起點與終點不能是同一部門')
  } else if (edit.type === 'delete-relationship') {
    if (!map.relationships.some(r => r.id === edit.id)) throw new Error('交接關係不存在')
    map.relationships = map.relationships.filter(r => r.id !== edit.id)
  } else if (edit.type === 'delete-forest') {
    const roots = normalizeDutyMapForestRoots(clipboardSource(state), edit.targets)
    if (roots.some(ref => ref.kind === 'department')) throw new Error('請由部門設定維護部門')
    const groups = new Set(roots.filter(ref => ref.kind === 'group').map(ref => ref.id))
    const duties = new Set([...roots.filter(ref => ref.kind === 'duty').map(ref => ref.id), ...map.memberships.filter(m => groups.has(m.groupId)).map(m => m.dutyId)])
    if (state.dutyPositionRelations.some(l => duties.has(l.dutyId)) || state.processNodeDutyLinks.some(l => duties.has(l.dutyId))) throw new Error('此職掌已有流程或職位關聯，請先在職掌配置中處理關聯')
    next = { ...next, duties: state.duties.filter(d => !duties.has(d.id)) }
    map.groups = map.groups.filter(g => !groups.has(g.id))
    map.memberships = map.memberships.filter(m => !duties.has(m.dutyId) && !groups.has(m.groupId))
    const retained = (ref: DutyMapNodeRef) => !(ref.kind === 'group' && groups.has(ref.id) || ref.kind === 'duty' && duties.has(ref.id))
    map.collaborationGrowth = map.collaborationGrowth?.filter(l => retained(l.target))
    map.chapterLinks = map.chapterLinks.filter(l => retained(l.target))
    map.methodLinks = map.methodLinks.filter(l => retained(l.target))
    map.sourceBindings = map.sourceBindings.filter(l => retained(l.target))
  } else if (edit.type === 'rename') {
    const title = edit.title.trim()
    const maxLength = edit.target.kind === 'duty' ? 120 : edit.target.kind === 'group' ? 500 : 300
    if (!title || title.length > maxLength) throw new Error(`名稱需為 1～${maxLength} 個字`)
    const previous = edit.target.kind === 'department' ? state.departments.find(d => d.id === edit.target.id)?.name : edit.target.kind === 'group' ? map.groups.find(g => g.id === edit.target.id)?.title : state.duties.find(d => d.id === edit.target.id)?.title
    if (previous === undefined) throw new Error('職掌節點不存在')
    if (previous === title) return state
    if (edit.target.kind === 'department') next = { ...next, departments: state.departments.map(d => d.id === edit.target.id ? { ...d, name: title } : d) }
    else if (edit.target.kind === 'group') map.groups = map.groups.map(g => g.id === edit.target.id ? { ...g, title } : g)
    else next = { ...next, duties: state.duties.map(d => d.id === edit.target.id ? { ...d, title } : d) }
  } else if (edit.type === 'collaboration-growth') {
    const exists = edit.target.kind === 'group' ? map.groups.some(g => g.id === edit.target.id) : state.duties.some(d => d.id === edit.target.id)
    if (!exists) throw new Error('職掌不存在')
    const entries = (map.collaborationGrowth ?? []).filter(entry => entry.target.kind !== edit.target.kind || entry.target.id !== edit.target.id)
    if (edit.content) {
      const content = { support: edit.content.support.trim(), needs: edit.content.needs.trim(), improvement: edit.content.improvement.trim() }
      if (Object.values(content).some(value => value.length > 2000)) throw new Error('欄位最多 2000 個字')
      entries.push({ target: edit.target, ...content })
    }
    map.collaborationGrowth = entries
  } else if (edit.type === 'describe-duty') {
    const duty = state.duties.find(item => item.id === edit.dutyId)
    // Placement is optional: search/details also expose existing unplaced duties.
    // Editing their content must not create or require a map relationship.
    if (!duty) throw new Error('細部職掌不存在')
    const description = edit.description.trim() || null
    if (description && description.length > 2000) throw new Error('職掌說明最多 2000 個字')
    if (duty.description === description) return state
    next = { ...next, duties: state.duties.map(item => item.id === duty.id ? { ...item, description } : item) }
  } else if (edit.type === 'place-department') {
    if (!state.departments.some(d => d.id === edit.departmentId)) throw new Error('部門不存在')
    // Match buildDutyMapLayout's implicit side/order for departments without an
    // entry. Materialize destination siblings so insertion also works in legacy
    // maps with partial/empty departmentLayout, without reparenting Departments.
    const placements = new Map(map.departmentLayout.map(layout => [layout.departmentId, layout]))
    const siblings = state.departments.map((department, index) => placements.get(department.id) ?? {
      departmentId: department.id, side: index % 2 ? 'right' as const : 'left' as const, order: index,
    }).filter(layout => layout.departmentId !== edit.departmentId && layout.side === edit.side).sort((a, b) => a.order - b.order)
    const index = edit.beforeId ? siblings.findIndex(layout => layout.departmentId === edit.beforeId) : -1
    siblings.splice(index < 0 ? siblings.length : index, 0, { departmentId: edit.departmentId, side: edit.side, order: 0 })
    map.departmentLayout = [
      ...map.departmentLayout.filter(layout => layout.side !== edit.side && layout.departmentId !== edit.departmentId),
      ...siblings.map((layout, i) => ({ ...layout, order: i * 10 })),
    ]
  } else if (edit.type === 'insert') {
    if (edit.parent.kind === 'department') {
      if (!state.departments.some(d => d.id === edit.parent.id) || map.groups.some(g => g.id === edit.id)) throw new Error('無法新增職掌大項')
      const siblings = map.groups.filter(g => g.departmentId === edit.parent.id).sort((a,b) => a.order-b.order)
      const entry = { id: edit.id, departmentId: edit.parent.id, title: edit.title.trim() || '新職掌大項', order: 0 }
      const index = edit.afterId ? siblings.findIndex(g => g.id === edit.afterId) + 1 : siblings.length
      siblings.splice(index, 0, entry)
      map.groups = [...map.groups.filter(g => g.departmentId !== edit.parent.id), ...siblings.map((g, i) => ({ ...g, order: i * 10 }))]
    } else if (edit.parent.kind === 'group') {
      if (!map.groups.some(g => g.id === edit.parent.id) || state.duties.some(d => d.id === edit.id)) throw new Error('無法新增細部職掌')
      next = { ...next, duties: [...state.duties, { id: edit.id, title: edit.title.trim() || '新細部職掌', description: null }] }
      const siblings = map.memberships.filter(m => m.groupId === edit.parent.id).sort((a,b) => a.order-b.order)
      const index = edit.afterId ? siblings.findIndex(m => m.dutyId === edit.afterId) + 1 : siblings.length
      siblings.splice(index, 0, { dutyId: edit.id, groupId: edit.parent.id, order: 0, planningStage: null })
      map.memberships = [...map.memberships.filter(m => m.groupId !== edit.parent.id), ...siblings.map((m, i) => ({ ...m, order: i * 10 }))]
    } else throw new Error('細部職掌已是最末層，請新增同層職掌')
  } else if (edit.type === 'move') {
    if (edit.target.kind === 'group' && edit.parent.kind === 'department') {
      const item = map.groups.find(g => g.id === edit.target.id)
      if (!item || !state.departments.some(d => d.id === edit.parent.id)) throw new Error('移動目標不存在')
      const siblings = map.groups.filter(g => g.departmentId === edit.parent.id && g.id !== item.id).sort((a,b) => a.order-b.order)
      const index = edit.beforeId ? siblings.findIndex(g => g.id === edit.beforeId) : siblings.length
      siblings.splice(index < 0 ? siblings.length : index, 0, { ...item, departmentId: edit.parent.id })
      map.groups = [...map.groups.filter(g => g.departmentId !== edit.parent.id && g.id !== item.id), ...siblings.map((g,i) => ({ ...g, order: i * 10 }))]
    } else if (edit.target.kind === 'duty' && edit.parent.kind === 'group') {
      const item = map.memberships.find(m => m.dutyId === edit.target.id)
      if (!item || !map.groups.some(g => g.id === edit.parent.id)) throw new Error('移動目標不存在')
      const siblings = map.memberships.filter(m => m.groupId === edit.parent.id && m.dutyId !== item.dutyId).sort((a,b) => a.order-b.order)
      const index = edit.beforeId ? siblings.findIndex(m => m.dutyId === edit.beforeId) : siblings.length
      siblings.splice(index < 0 ? siblings.length : index, 0, { ...item, groupId: edit.parent.id })
      map.memberships = [...map.memberships.filter(m => m.groupId !== edit.parent.id && m.dutyId !== item.dutyId), ...siblings.map((m,i) => ({ ...m, order: i * 10 }))]
    } else throw new Error('大項可移到部門；細部職掌可移到大項')
  } else {
    if (edit.target.kind === 'department') throw new Error('請由部門設定維護部門')
    if (edit.target.kind === 'group') {
      if (map.memberships.some(m => m.groupId === edit.target.id)) throw new Error('此大項仍有細部職掌，請先移動或刪除細項')
      map.collaborationGrowth = map.collaborationGrowth?.filter(l => l.target.kind !== 'group' || l.target.id !== edit.target.id)
      map.groups = map.groups.filter(g => g.id !== edit.target.id)
      map.chapterLinks = map.chapterLinks.filter(l => l.target.kind !== 'group' || l.target.id !== edit.target.id)
      map.methodLinks = map.methodLinks.filter(l => l.target.kind !== 'group' || l.target.id !== edit.target.id)
      map.sourceBindings = map.sourceBindings.filter(l => l.target.kind !== 'group' || l.target.id !== edit.target.id)
    } else {
      if (state.processNodeDutyLinks.some(l => l.dutyId === edit.target.id) || state.dutyPositionRelations.some(l => l.dutyId === edit.target.id)) throw new Error('此職掌已有流程或職位關聯，請先在職掌配置中處理關聯')
      next = { ...next, duties: state.duties.filter(d => d.id !== edit.target.id) }
    }
  }
  next = reconcileDutyMap(state, next) as typeof next
  return next
}
