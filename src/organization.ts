import { groupBy } from './collections'
import { getActiveAssignments, type AssignmentOptions } from './assignments'
import type { Assignment, Department, OrgMember, Position, PositionView } from './types'

export const TODAY = new Date().toISOString().slice(0, 10)

export function buildPositionViews(
  members: OrgMember[],
  positions: Position[],
  assignments: Assignment[],
  asOf = TODAY,
): PositionView[] {
  const positionById = new Map(positions.map((position) => [position.id, position]))
  const assignmentsByPosition = groupBy(getActiveAssignments(assignments, asOf), a => a.positionId)

  const views: PositionView[] = []
  for (const member of members) {
    const position = positionById.get(member.id)
    if (!position || position.status !== 'active') continue
    views.push({
      ...member,
      parentPositionId: position.parentPositionId,
      organizationLevelId: position.organizationLevelId,
      title: position.title,
      roleId: position.roleId,
      departmentId: position.departmentId,
      allowMultipleAssignees: position.allowMultipleAssignees,
      activeAssignments: assignmentsByPosition.get(position.id) ?? [],
    })
  }
  return views
}

export function getDepartmentName(departments: Department[], departmentId: string | null) {
  return departments.find((department) => department.id === departmentId)?.name ?? '未設定部門'
}

export function getDepartmentPath(departments: Department[] | ReadonlyMap<string, Department>, departmentId: string | null) {
  if (!departmentId) return []
  const byId = Array.isArray(departments) ? new Map(departments.map(d => [d.id, d])) : departments
  const path: Department[] = []
  const visited = new Set<string>()
  let current = byId.get(departmentId)

  while (current && !visited.has(current.id)) {
    visited.add(current.id)
    path.push(current)
    current = current.parentId ? byId.get(current.parentId) : undefined
  }

  return path.reverse()
}

export function getDepartmentLabel(departments: Department[] | ReadonlyMap<string, Department>, departmentId: string | null) {
  return getDepartmentPath(departments, departmentId).map((department) => department.name).join(' / ') || '未設定部門'
}

export function getDepartmentDescendantIds(departments: Department[], departmentId: string) {
  const descendants = new Set<string>()
  const children = groupBy(departments, department => department.parentId)
  const visit = (id: string) => {
    if (id) for (const child of children.get(id) ?? []) descendants.add(child.id)
  }
  visit(departmentId)
  for (const id of descendants) visit(id)
  return descendants
}

export function canSetDepartmentParent(
  departments: Department[],
  departmentId: string,
  parentId: string | null,
) {
  if (parentId === departmentId) return false
  if (!parentId) return true
  return !getDepartmentDescendantIds(departments, departmentId).has(parentId)
}

export function positionAssignmentOptions(asOf: string): AssignmentOptions {
  return { asOf }
}
