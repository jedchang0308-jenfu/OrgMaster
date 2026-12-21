import type { Employee, PositionView } from './types'

export type DirectSupervisorUnresolvedReason =
  | 'NO_PRIMARY_ASSIGNMENT'
  | 'PRIMARY_ASSIGNMENT_UNAVAILABLE'
  | 'NO_DIRECT_SUPERVISOR_POSITION'
  | 'DIRECT_SUPERVISOR_POSITION_UNAVAILABLE'
  | 'DIRECT_SUPERVISOR_VACANT'
  | 'DIRECT_SUPERVISOR_SELF_ONLY'
  | 'DIRECT_SUPERVISOR_MULTIPLE'

export type DirectSupervisorResolution =
  | {
      status: 'resolved'
      employeeId: string
      supervisorEmployeeId: string
      supervisorPositionId: string
      supervisorPositionTitle: string
    }
  | {
      status: 'unresolved'
      employeeId: string
      reason: DirectSupervisorUnresolvedReason
      supervisorPositionId: string | null
      supervisorPositionTitle: string | null
    }

/**
 * Resolves the direct supervisor for display only.
 * It follows the employee's primary assignment to the position's immediate
 * parent and never applies approval overrides or jumps to an ancestor.
 */
export function resolveDirectSupervisor(
  members: PositionView[],
  employees: Employee[],
  employeeId: string,
): DirectSupervisorResolution {
  const unresolved = (reason: DirectSupervisorUnresolvedReason, supervisorPositionId: string | null = null,
    supervisorPositionTitle: string | null = null): DirectSupervisorResolution => ({
    status: 'unresolved', employeeId, reason, supervisorPositionId, supervisorPositionTitle,
  })
  const primaryId = employees.find(candidate => candidate.id === employeeId)?.primaryAssignmentId
  if (!primaryId) return unresolved('NO_PRIMARY_ASSIGNMENT')
  let primaryAssignment
  for (const member of members) {
    primaryAssignment = member.activeAssignments.find(a => a.id === primaryId && a.employeeId === employeeId)
    if (primaryAssignment) break
  }
  if (!primaryAssignment) return unresolved('PRIMARY_ASSIGNMENT_UNAVAILABLE')

  const primaryPosition = members.find((member) => member.id === primaryAssignment.positionId)
  const parentId = primaryPosition?.parentPositionId
  if (!parentId) return unresolved('NO_DIRECT_SUPERVISOR_POSITION')
  const supervisor = members.find(member => member.id === parentId)
  if (!supervisor) return unresolved('DIRECT_SUPERVISOR_POSITION_UNAVAILABLE', parentId)

  let other: string | undefined
  for (const assignment of supervisor.activeAssignments) {
    if (assignment.employeeId === employeeId) continue
    if (other !== undefined && other !== assignment.employeeId) {
      return unresolved('DIRECT_SUPERVISOR_MULTIPLE', parentId, supervisor.title)
    }
    other = assignment.employeeId
  }
  if (other === undefined) {
    return unresolved(supervisor.activeAssignments.length ? 'DIRECT_SUPERVISOR_SELF_ONLY' : 'DIRECT_SUPERVISOR_VACANT',
      parentId, supervisor.title)
  }
  return {
    status: 'resolved', employeeId, supervisorEmployeeId: other,
    supervisorPositionId: parentId, supervisorPositionTitle: supervisor.title,
  }
}
