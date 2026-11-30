import { DEFAULT_DUTY_MAP_VIEW, DUTY_CHAPTERS, type DutyMapViewState } from './dutyMap'
import type { OrgDirectoryState } from './types'

export const DUTY_MAP_QUERY_KEYS = ['dutyDepartment', 'dutyChapter', 'dutyMethod', 'dutyFlywheel', 'dutyExpanded', 'dutyMapLevel', 'dutyMapChapters', 'dutyMapMethods', 'dutyFlywheelText', 'dutyMapNode']

type LegacySelections = Partial<Record<'departmentId' | 'chapterId' | 'methodId' | 'flywheelId', string | null>>

// Older saved workspaces stored one ID per category. A single-value URL already
// uses the same key as a multi-selection.
function filterIds(values: string[] | undefined, legacy?: unknown) {
  return [...new Set((values ?? (typeof legacy === 'string' ? [legacy] : [])).filter(Boolean))]
}

export function readDutyMapView(params: URLSearchParams): DutyMapViewState {
  const selected = /^(department|group|duty):(.+)$/.exec(params.get('dutyMapNode') ?? '')
  const level = params.get('dutyMapLevel')
  return {
    ...DEFAULT_DUTY_MAP_VIEW,
    departmentIds: filterIds(params.getAll('dutyDepartment')),
    chapterIds: filterIds(params.getAll('dutyChapter')),
    methodIds: filterIds(params.getAll('dutyMethod')),
    flywheelIds: filterIds(params.getAll('dutyFlywheel')),
    expandedGroupIds: [...new Set(params.getAll('dutyExpanded'))],
    level: level === 'details' || level === 'duties' || level === 'departments' ? level : 'groups',
    showChapters: params.get('dutyMapChapters') !== '0',
    showMethods: params.get('dutyMapMethods') !== '0',
    showFlywheelText: params.get('dutyFlywheelText') !== '0',
    selectedNode: selected ? { kind: selected[1] as 'department' | 'group' | 'duty', id: selected[2] } : null,
  }
}

export function writeDutyMapView(value: DutyMapViewState, params: URLSearchParams) {
  const legacy = value as DutyMapViewState & LegacySelections
  for (const id of filterIds(value.departmentIds, legacy.departmentId)) params.append('dutyDepartment', id)
  for (const id of filterIds(value.chapterIds, legacy.chapterId)) params.append('dutyChapter', id)
  for (const id of filterIds(value.methodIds, legacy.methodId)) params.append('dutyMethod', id)
  for (const id of filterIds(value.flywheelIds, legacy.flywheelId)) params.append('dutyFlywheel', id)
  for (const id of value.expandedGroupIds) params.append('dutyExpanded', id)
  if (value.level !== 'groups') params.set('dutyMapLevel', value.level)
  if (!value.showChapters) params.set('dutyMapChapters', '0')
  if (!value.showMethods) params.set('dutyMapMethods', '0')
  if (value.showFlywheelText === false) params.set('dutyFlywheelText', '0')
  if (value.selectedNode) params.set('dutyMapNode', value.selectedNode.kind + ':' + value.selectedNode.id)
}

export function sanitizeDutyMapView(value: DutyMapViewState, state: OrgDirectoryState): DutyMapViewState {
  const groups = new Set(state.dutyMap?.groups.map(group => group.id) ?? [])
  const departments = new Set(state.departments.map(department => department.id))
  const duties = new Set(state.duties.map(duty => duty.id))
  const { departmentId, chapterId, methodId, flywheelId, ...current } = value as DutyMapViewState & LegacySelections
  const node = value.selectedNode
  const nodeExists = node && (node.kind === 'department' ? departments.has(node.id) : node.kind === 'group' ? groups.has(node.id) : duties.has(node.id))
  return {
    ...current,
    showMethods: value.showMethods !== false,
    showFlywheelText: value.showFlywheelText !== false,
    departmentIds: filterIds(value.departmentIds, departmentId).filter(id => departments.has(id)),
    chapterIds: filterIds(value.chapterIds, chapterId).filter(id => DUTY_CHAPTERS.some(chapter => chapter.chapterId === id)),
    methodIds: filterIds(value.methodIds, methodId).filter(id => state.dutyMap?.methodLinks.some(link => link.methodId === id)),
    flywheelIds: filterIds(value.flywheelIds, flywheelId).filter(id => state.dutyMap?.flywheels.some(flywheel => flywheel.id === id)),
    expandedGroupIds: [...new Set(value.expandedGroupIds)].filter(id => groups.has(id)),
    selectedNode: nodeExists ? node : null,
  }
}
