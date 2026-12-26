import { isAssignmentActive } from '../src/assignments'
import type { WorkspaceDocumentResult } from '../src/versionWorkspace'

/** A projection of the normal workspace, never an identity resolver. */
export function currentEmploymentMine(selected: WorkspaceDocumentResult, identity: { principalId: string; employeeId: string }, now: string) {
  if (selected.version.kind !== 'current' || selected.version.status !== 'active') throw new Error('CURRENT_VERSION_REQUIRED')
  const state = selected.document.state
  const employee = state.employees.find(row => row.id === identity.employeeId && row.status === 'active')
  if (!employee) throw new Error('IDENTITY_UNMAPPED')
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now))
  const assignments = state.assignments.filter(row => row.employeeId === employee.id && isAssignmentActive(row, date)
    && state.positions.some(position => position.id === row.positionId && position.status === 'active'))
  return {principalId:identity.principalId,employeeId:identity.employeeId,employee,assignments,positions:state.positions.filter(row=>assignments.some(assignment=>assignment.positionId===row.id)),
    departments:state.departments.filter(row=>employee.departmentIds.includes(row.id)||state.positions.some(position=>position.departmentId===row.id&&assignments.some(assignment=>assignment.positionId===position.id))),
    versionId:selected.version.id,revision:selected.version.revision,updatedAt:selected.version.updatedAt}
}

export function currentDutiesMine(selected: WorkspaceDocumentResult, identity: { principalId: string; employeeId: string }, now: string) {
  const {employee,assignments}=currentEmploymentMine(selected,identity,now),state=selected.document.state
  return state.duties.flatMap(duty => {
    const relations = state.dutyPositionRelations.filter(row => row.dutyId === duty.id && row.target.kind === 'position'
      && assignments.some(assignment => row.target.kind === 'position' && assignment.positionId === row.target.positionId))
    if (!relations.length) return []
    return [{ ...duty, principalId: identity.principalId, employeeId: employee.id,
      versionId: selected.version.id, revision: selected.version.revision, updatedAt: selected.version.updatedAt,
      assignments: assignments.filter(row => relations.some(relation => relation.target.kind === 'position' && relation.target.positionId === row.positionId))
        .map(assignment => ({ ...assignment, position: state.positions.find(row => row.id === assignment.positionId)!,
          department: state.departments.find(row => row.id === state.positions.find(position => position.id === assignment.positionId)?.departmentId) ?? null })),
      relations, sourceUrl: `/?panels=duties&select=${encodeURIComponent('duty:' + duty.id)}`,
    }]
  }).sort((a, b) => a.id.localeCompare(b.id))
}
