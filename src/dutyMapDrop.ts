import type { MindMapDropMode } from './components/mindMap/mindMapDropPointer'
import type { DutyMapNodeRef, DutyMapProjection } from './dutyMap'
import type { DutyMapEdit } from './dutyMapEditing'
import type { DutyMapLayoutNode } from './dutyMapLayout'

export function dutyMapDropMode(forest: DutyMapNodeRef[], target: DutyMapNodeRef, pointerMode: MindMapDropMode): MindMapDropMode | null {
  const kind = forest[0]?.kind
  if (!kind || forest.some(ref => ref.kind !== kind || ref.kind === target.kind && ref.id === target.id)) return null
  if (kind === target.kind) return pointerMode === 'after' ? 'after' : 'before'
  if (kind === 'group' && target.kind === 'department' || kind === 'duty' && target.kind === 'group') return 'child'
  return null
}

export function planDutyMapDrop(projection: DutyMapProjection, forest: DutyMapNodeRef[], target: DutyMapLayoutNode, mode: MindMapDropMode) {
  const map = projection.map
  if (!map || dutyMapDropMode(forest, target.ref, mode) !== mode) return null
  const anchor = (load: () => { id: string; order: number }[]) => {
    if (mode !== 'after') return mode === 'child' ? undefined : target.ref.id
    const movedIds = new Set(forest.map(ref => ref.id))
    const siblings = load().sort((a, b) => a.order - b.order)
    const index = siblings.findIndex(item => item.id === target.ref.id)
    return siblings.slice(index + 1).find(item => !movedIds.has(item.id))?.id
  }
  if (forest[0].kind === 'department') {
    const beforeId = anchor(() => projection.departments.map((department, i) => {
      const saved = map.departmentLayout.find(item => item.departmentId === department.id)
      return { id: department.id, side: saved?.side ?? (i % 2 ? 'right' : 'left'), order: saved?.order ?? i }
    }).filter(item => item.side === target.side))
    return { edits: forest.map<DutyMapEdit>(ref => ({ type: 'place-department', departmentId: ref.id, side: target.side, beforeId })) }
  }

  const dutyGroup = target.ref.kind === 'duty' ? map.memberships.find(m => m.dutyId === target.ref.id)?.groupId : null
  if (target.ref.kind === 'duty' && !dutyGroup) return null
  const parent: DutyMapNodeRef = mode === 'child' ? target.ref : dutyGroup
    ? { kind: 'group', id: dutyGroup }
    : { kind: 'department', id: target.parentKey.slice('department:'.length) }
  const beforeId = anchor(() => parent.kind === 'department'
    ? map.groups.filter(item => item.departmentId === parent.id)
    : map.memberships.filter(item => item.groupId === parent.id).map(item => ({ id: item.dutyId, order: item.order })))
  return { parent, edits: forest.map<DutyMapEdit>(ref => ({ type: 'move', target: ref, parent, beforeId })) }
}
