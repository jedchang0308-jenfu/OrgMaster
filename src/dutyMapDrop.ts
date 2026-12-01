import type { MindMapDropMode } from './components/mindMap/mindMapDropPointer'
import { dutyMapTargetKey } from './dutyMap'
import type { DutyMapNodeRef, DutyMapProjection } from './dutyMap'
import type { DutyMapEdit } from './dutyMapEditing'
import type { DutyMapLayoutNode } from './dutyMapLayout'

export function dutyMapDropMode(forest: DutyMapNodeRef[], target: DutyMapNodeRef, pointerMode: MindMapDropMode): MindMapDropMode | null {
  const kind = forest[0]?.kind
  if (!kind || forest.some(ref => ref.kind !== kind || dutyMapTargetKey(ref) === dutyMapTargetKey(target))) return null
  if (kind === target.kind) return pointerMode === 'after' ? 'after' : 'before'
  if (kind === 'group' && target.kind === 'department' || kind === 'duty' && target.kind === 'group') return 'child'
  return null
}

export function planDutyMapDrop(projection: DutyMapProjection, forest: DutyMapNodeRef[], target: DutyMapLayoutNode, mode: MindMapDropMode) {
  const map = projection.map
  if (!map || dutyMapDropMode(forest, target.ref, mode) !== mode) return null
  const movedIds = new Set(forest.map(ref => ref.id))
  const ordered = (entries: { id: string; order: number }[]) => entries.sort((a, b) => a.order - b.order)
  const anchor = (siblings: ReturnType<typeof ordered>) => {
    if (mode === 'child') return undefined
    if (mode === 'before') return target.ref.id
    const index = siblings.findIndex(item => item.id === target.ref.id)
    return siblings.slice(index + 1).find(item => !movedIds.has(item.id))?.id
  }
  if (forest[0].kind === 'department') {
    const siblings = projection.departments.map((department, i) => {
      const saved = map.departmentLayout.find(item => item.departmentId === department.id)
      return { id: department.id, side: saved?.side ?? (i % 2 ? 'right' : 'left'), order: saved?.order ?? i }
    }).filter(item => item.side === target.side)
    const beforeId = anchor(ordered(siblings))
    return { edits: forest.map<DutyMapEdit>(ref => ({ type: 'place-department', departmentId: ref.id, side: target.side, beforeId })) }
  }

  const dutyGroup = target.ref.kind === 'duty' ? map.memberships.find(m => m.dutyId === target.ref.id)?.groupId : null
  if (target.ref.kind === 'duty' && !dutyGroup) return null
  const parent: DutyMapNodeRef = mode === 'child'
    ? target.ref
    : forest[0].kind === 'group'
      ? { kind: 'department', id: target.parentKey.slice('department:'.length) }
      : { kind: 'group', id: dutyGroup! }
  const siblings = parent.kind === 'department'
    ? map.groups.filter(item => item.departmentId === parent.id)
    : map.memberships.filter(item => item.groupId === parent.id).map(item => ({ id: item.dutyId, order: item.order }))
  const beforeId = anchor(ordered(siblings))
  return { parent, edits: forest.map<DutyMapEdit>(ref => ({ type: 'move', target: ref, parent, beforeId })) }
}
