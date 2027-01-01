import type { HierarchyNode, OrgDirectoryState, OrgMember, Position } from './types'

export type OrganizationValidationCode =
  | 'DUPLICATE_POSITION_ID'
  | 'DUPLICATE_LAYOUT_ID'
  | 'MISSING_LAYOUT'
  | 'ORPHAN_LAYOUT'
  | 'UNKNOWN_DEPARTMENT'
  | 'MISSING_PARENT'
  | 'SELF_PARENT'
  | 'HIERARCHY_CYCLE'
  | 'DEPARTMENT_DISCONNECTED'
  | 'DUPLICATE_LEVEL_ID'
  | 'DUPLICATE_LEVEL_ORDER'
  | 'DUPLICATE_LEVEL_NAME'
  | 'INVALID_LEVEL_ORDER'
  | 'EMPTY_LEVEL_CATALOG'
  | 'UNKNOWN_ORGANIZATION_LEVEL'
  | 'INVALID_PARENT_LEVEL_ORDER'
  | 'INCOMPLETE_LEVEL_ASSIGNMENT'

export type OrganizationValidationResult =
  | { ok: true }
  | {
      ok: false
      code: OrganizationValidationCode
      positionIds: string[]
    departmentIds: string[]
    }

export interface OrganizationValidationOptions {
  allowDisconnectedDepartments?: boolean
}

function issue(
  code: OrganizationValidationCode,
  positionIds: string[] = [],
  departmentIds: string[] = [],
): OrganizationValidationResult {
  return { ok: false, code, positionIds, departmentIds }
}

function duplicateIds<T extends { id: string }>(items: T[]) {
  const seen = new Set<string>()
  const duplicates: string[] = []
  for (const item of items) {
    if (seen.has(item.id) && !duplicates.includes(item.id)) duplicates.push(item.id)
    seen.add(item.id)
  }
  return duplicates
}

export function buildHierarchyNodes(state: OrgDirectoryState): HierarchyNode[] {
  return buildHierarchyNodesFromParts(state.positions, state.members)
}

export function buildHierarchyNodesFromParts(
  positions: Position[],
  members: OrgMember[],
): HierarchyNode[] {
  const memberById = new Map(members.map((member) => [member.id, member]))
  const nodes: HierarchyNode[] = []
  for (const position of positions) {
    if (position.status !== 'active') continue
    const member = memberById.get(position.id)
    if (member) nodes.push({
      ...member,
      parentId: position.parentPositionId,
      organizationLevelId: position.organizationLevelId,
      departmentId: position.departmentId,
      title: position.title,
    })
  }
  return nodes
}

function validateHierarchy(nodes: Position[], byId: ReadonlyMap<string, Position>): OrganizationValidationResult {
  const missingParentIds = nodes
    .filter((node) => node.parentPositionId !== null && !byId.has(node.parentPositionId))
    .map((node) => node.id)
  if (missingParentIds.length) return issue('MISSING_PARENT', missingParentIds)

  const selfParentIds = nodes.filter((node) => node.parentPositionId === node.id).map((node) => node.id)
  if (selfParentIds.length) return issue('SELF_PARENT', selfParentIds)

  const state = new Map<string, 0 | 1 | 2>()
  const cycleIds: string[] = []
  const visit = (id: string) => {
    const mark = state.get(id) ?? 0
    if (mark === 1) {
      cycleIds.push(id)
      return
    }
    if (mark === 2) return
    state.set(id, 1)
    const parentId = byId.get(id)?.parentPositionId
    if (parentId !== null && parentId !== undefined && byId.has(parentId)) visit(parentId)
    state.set(id, 2)
  }
  for (const node of nodes) visit(node.id)
  if (cycleIds.length) return issue('HIERARCHY_CYCLE', [...new Set(cycleIds)])
  return { ok: true }
}

function validateDepartmentConnectivity(
  positions: Position[],
  positionById: ReadonlyMap<string, Position>,
): OrganizationValidationResult {
  // After cycle and parent validation each department induces a forest.
  // Every component has exactly one position without a parent in that department.
  const roots = new Map<string, number>()
  for (const { departmentId, parentPositionId } of positions) {
    if (!departmentId) continue
    const internal = parentPositionId !== null && positionById.get(parentPositionId)?.departmentId === departmentId
    roots.set(departmentId, (roots.get(departmentId) ?? 0) + (internal ? 0 : 1))
  }
  for (const [departmentId, count] of roots) {
    if (count <= 1) continue
    const ids = positions.filter(p => p.departmentId === departmentId).map(p => p.id)
    return issue('DEPARTMENT_DISCONNECTED', ids, [departmentId])
  }
  return { ok: true }
}

export function validateOrganizationState(
  state: OrgDirectoryState,
  options: OrganizationValidationOptions = {},
): OrganizationValidationResult {
  const positionDuplicates = duplicateIds(state.positions)
  if (positionDuplicates.length) return issue('DUPLICATE_POSITION_ID', positionDuplicates)
  const layoutDuplicates = duplicateIds(state.members)
  if (layoutDuplicates.length) return issue('DUPLICATE_LAYOUT_ID', layoutDuplicates)

  const activePositions = state.positions.filter((position) => position.status === 'active')
  const positionById = new Map(activePositions.map(position => [position.id, position]))
  const layoutIds = new Set(state.members.map((member) => member.id))
  const missingLayoutIds = activePositions.filter((position) => !layoutIds.has(position.id)).map((position) => position.id)
  if (missingLayoutIds.length) return issue('MISSING_LAYOUT', missingLayoutIds)
  if (layoutIds.size !== positionById.size) {
    return issue('ORPHAN_LAYOUT', state.members.filter(m => !positionById.has(m.id)).map(m => m.id))
  }

  if (state.organizationLevels.length === 0) return issue('EMPTY_LEVEL_CATALOG')
  const levelById = new Map(state.organizationLevels.map(level => [level.id, level]))
  if (levelById.size !== state.organizationLevels.length) return issue('DUPLICATE_LEVEL_ID')
  const levelOrders = state.organizationLevels.map((level) => level.order)
  if (new Set(levelOrders).size !== levelOrders.length) return issue('DUPLICATE_LEVEL_ORDER')
  if (levelOrders.some(order => !Number.isInteger(order) || order < 0 || order >= levelOrders.length)) return issue('INVALID_LEVEL_ORDER')
  const levelNames = state.organizationLevels.map((level) => level.name.trim())
  if (levelNames.some((name) => !name) || new Set(levelNames).size !== levelNames.length) return issue('DUPLICATE_LEVEL_NAME')
  const unknownLevelPositionIds = state.positions
    .filter((position) => position.organizationLevelId !== null && !levelById.has(position.organizationLevelId))
    .map((position) => position.id)
  if (unknownLevelPositionIds.length) return issue('UNKNOWN_ORGANIZATION_LEVEL', unknownLevelPositionIds)

  const departmentIds = new Set(state.departments.map((department) => department.id))
  const unknownDepartmentIds = activePositions
    .filter((position) => position.departmentId !== null && !departmentIds.has(position.departmentId))
    .map((position) => position.id)
  if (unknownDepartmentIds.length) return issue('UNKNOWN_DEPARTMENT', unknownDepartmentIds)

  const hierarchyResult = validateHierarchy(activePositions, positionById)
  if (!hierarchyResult.ok) return hierarchyResult
  const invalidLevelOrderIds = new Set<string>()
  for (const position of activePositions) {
    if (!position.parentPositionId || !position.organizationLevelId) continue
    const parent = positionById.get(position.parentPositionId)
    if (!parent?.organizationLevelId) continue
    const parentOrder = levelById.get(parent.organizationLevelId)?.order
    const childOrder = levelById.get(position.organizationLevelId)?.order
    if (parentOrder === undefined || childOrder === undefined || parentOrder >= childOrder) {
      invalidLevelOrderIds.add(parent.id)
      invalidLevelOrderIds.add(position.id)
    }
  }
  if (invalidLevelOrderIds.size) return issue('INVALID_PARENT_LEVEL_ORDER', [...invalidLevelOrderIds])
  if (state.organizationLayout.mode === 'levels') {
    const incompleteIds = activePositions.filter((position) => position.organizationLevelId === null).map((position) => position.id)
    if (incompleteIds.length) return issue('INCOMPLETE_LEVEL_ASSIGNMENT', incompleteIds)
  }
  if (options.allowDisconnectedDepartments) return { ok: true }
  return validateDepartmentConnectivity(activePositions, positionById)
}

export function collectActiveBranchIds(state: OrgDirectoryState, rootId: string) {
  const layouts = new Set(state.members.map(member => member.id))
  const nodes = state.positions.filter(p => p.status === 'active' && layouts.has(p.id))
  const ids = new Set([rootId])
  let changed = true
  while (changed) {
    changed = false
    for (const node of nodes) {
      if (node.parentPositionId && ids.has(node.parentPositionId) && !ids.has(node.id)) {
        ids.add(node.id)
        changed = true
      }
    }
  }
  return ids
}

type HierarchyInput = HierarchyNode | OrgMember

export function parentOf(member: HierarchyInput) {
  return 'parentId' in member ? member.parentId ?? null : null
}

function ancestorIds(byId: ReadonlyMap<string, HierarchyInput>, id: string, stopAt?: string) {
  let node = byId.get(id)
  const visited = new Set<string>()
  while (node) {
    const parentId = parentOf(node)
    if (!parentId || visited.has(parentId)) break
    visited.add(parentId)
    if (parentId === stopAt) break
    node = byId.get(parentId)
  }
  return visited
}

export function getAncestorCount(byId: ReadonlyMap<string, HierarchyInput>, id: string) {
  return ancestorIds(byId, id).size
}

export function getHierarchyDepth(nodes: HierarchyNode[], id: string) {
  return 1 + getAncestorCount(new Map(nodes.map(node => [node.id, node])), id)
}

export function isDescendantById(byId: ReadonlyMap<string, HierarchyInput>, id: string, ancestorId: string) {
  return ancestorIds(byId, id, ancestorId).has(ancestorId)
}

export function isHierarchyDescendant(nodes: HierarchyNode[], possibleDescendantId: string, ancestorId: string) {
  return isDescendantById(new Map(nodes.map(node => [node.id, node])), possibleDescendantId, ancestorId)
}
