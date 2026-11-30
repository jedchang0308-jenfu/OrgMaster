import { DEFAULT_DUTY_MAP_VIEW } from '../dutyMap'
import type { OrgDirectoryState } from '../types'
import type { WorkspaceModuleContextMap } from './types'

type DutyContext = WorkspaceModuleContextMap['duties']

/** Keep legacy position context useful without reopening the configuration canvas. */
export function dutyMapNavigationContext(state: OrgDirectoryState, context: Partial<DutyContext> = {}): DutyContext {
  const source = state.dutyPositionRelations.find(relation => relation.id === context.sourceRelationId)
  const dutyId = context.dutyId ?? source?.dutyId ?? null
  const position = state.positions.find(position => position.id === context.focusPositionId && position.status === 'active')
  const mapState = context.mapState ?? {
    ...DEFAULT_DUTY_MAP_VIEW,
    ...(position?.departmentId && !dutyId ? {
      departmentIds: [position.departmentId],
      selectedNode: { kind: 'department' as const, id: position.departmentId },
    } : {}),
  }
  return {
    lane: null, query: '', statusFilters: [],
    focusPositionId: null, sourceRelationId: null, attentionOnly: false,
    ...context, dutyId, view: 'map', mapState,
  }
}
