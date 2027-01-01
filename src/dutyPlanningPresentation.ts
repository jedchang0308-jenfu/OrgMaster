import { firstById, groupBy } from './collections'
import { dutyColumnForRelation, dutyMatrixColumnForResponsibilityColumn, type DutyMatrixColumn, type DutyResponsibilityColumn } from './dutyPlacement'
import { deriveDutyAnomalies, type DutyAnomaly, type DutyAnomalyType } from './duties'
import type { DutyPlanningStatusFilter } from './dutyPlanningRoute'
import type { Department, Duty, DutyRelationType, OrganizationLevel, OrgDirectoryState, OrgMember, Position } from './types'

export type DutyPlanningViewportMode = 'wide' | 'medium' | 'narrow'

export interface DutyMatrixRow {
  dutyId: string
  relationId: string
  positionId: string
  column: DutyResponsibilityColumn
  matrixColumn: DutyMatrixColumn
  relationType: DutyRelationType
  isPrimaryExecutor: boolean
  draggable: boolean
}

export type DutyResponsibilityFilter = 'all' | DutyMatrixColumn

export interface DutyPositionSummary {
  position: Position
  counts: Record<DutyMatrixColumn, number>
  total: number
}

export interface DutyPositionResponsibilityGroup {
  id: DutyMatrixColumn
  label: '執行' | '審核'
  rows: DutyMatrixRow[]
}

export interface DutyExpandedPositionSection {
  position: Position
  department: Department | null
  groups: DutyPositionResponsibilityGroup[]
  hasAnyRelation: boolean
  hasVisibleRelation: boolean
}

export interface DutyAnomalyCategoryItem {
  duty: Duty
  anomaly: DutyAnomaly
  context: string | null
}

export interface DutyAnomalyCategory {
  id: DutyAnomalyType
  label: '無執行職位' | '缺少主執行' | '待重新分配'
  items: DutyAnomalyCategoryItem[]
}

const compareTitles = new Intl.Collator('zh-Hant').compare
const DUTY_MASTER_COLUMNS: Array<{ id: DutyMatrixColumn; label: DutyPositionResponsibilityGroup['label'] }> = [
  { id: 'execute', label: '執行' },
  { id: 'review', label: '審核' },
]

export function getDutyPlanningViewportMode(width: number): DutyPlanningViewportMode {
  if (width >= 1280) return 'wide'
  if (width >= 1024) return 'medium'
  return 'narrow'
}

function orderDepartmentsByHierarchy(departments: Department[]) {
  const ids = new Set(departments.map(d => d.id))
  const childrenByParent = groupBy(departments, d => d.parentId && ids.has(d.parentId) ? d.parentId : null)
  const visited = new Set<string>()
  const visit = (department: Department) => {
    if (visited.has(department.id)) return
    visited.add(department.id)
    for (const child of childrenByParent.get(department.id) ?? []) visit(child)
  }
  for (const root of childrenByParent.get(null) ?? []) visit(root)
  for (const department of departments) visit(department)
  return visited
}

export function sortDutyMatrixPositions(
  positions: Position[],
  departments: Department[],
  members: OrgMember[],
  organizationLevels: OrganizationLevel[],
) {
  const activePositions = positions.filter((position) => position.status === 'active')
  const memberOrderById = new Map(members.map((member) => [member.id, member.order]))
  const levelOrderById = new Map(organizationLevels.map((level) => [level.id, level.order]))
  const knownDepartmentIds = orderDepartmentsByHierarchy(departments)
  const byDepartment = groupBy(activePositions, position => position.departmentId)
  const unknownDepartmentIds = [...byDepartment.keys()]
    .filter((id): id is string => Boolean(id && !knownDepartmentIds.has(id)))
    .sort((first, second) => first.localeCompare(second))
  const groupIds: Array<string | null> = [...knownDepartmentIds, ...unknownDepartmentIds, null]
  const compareSiblings = (first: Position, second: Position) => {
    const memberOrder = (memberOrderById.get(first.id) ?? Number.MAX_SAFE_INTEGER) - (memberOrderById.get(second.id) ?? Number.MAX_SAFE_INTEGER)
    if (memberOrder) return memberOrder
    const levelOrder = (levelOrderById.get(first.organizationLevelId ?? '') ?? Number.MAX_SAFE_INTEGER) - (levelOrderById.get(second.organizationLevelId ?? '') ?? Number.MAX_SAFE_INTEGER)
    return levelOrder || compareTitles(first.title, second.title) || first.id.localeCompare(second.id)
  }
  const compareRoots = (first: Position, second: Position) => {
    const levelOrder = (levelOrderById.get(first.organizationLevelId ?? '') ?? Number.MAX_SAFE_INTEGER) - (levelOrderById.get(second.organizationLevelId ?? '') ?? Number.MAX_SAFE_INTEGER)
    return levelOrder || compareSiblings(first, second)
  }
  const ordered: Position[] = []
  const visited = new Set<string>()
  for (const departmentId of groupIds) {
    const group = byDepartment.get(departmentId)
    if (!group) continue
    const ids = new Set(group.map(position => position.id))
    const childrenByParent = groupBy(group, p => p.parentPositionId && ids.has(p.parentPositionId) ? p.parentPositionId : null)
    for (const [parent, children] of childrenByParent) children.sort(parent === null ? compareRoots : compareSiblings)
    const visit = (position: Position) => {
      if (visited.has(position.id)) return
      visited.add(position.id)
      ordered.push(position)
      for (const child of childrenByParent.get(position.id) ?? []) visit(child)
    }
    const start = ordered.length
    for (const root of childrenByParent.get(null) ?? []) visit(root)
    if (ordered.length - start === group.length) continue
    // Invalid legacy cycles must not make a position disappear from this read-only projection.
    for (const position of group.filter(p => !visited.has(p.id)).sort(compareRoots)) visit(position)
  }
  // Active positions with unusual department values remain visible as a final fail-safe.
  for (const position of activePositions) {
    if (visited.has(position.id)) continue
    ordered.push(position)
  }
  return ordered
}

function normalizedDutyQuery(value: string | undefined) {
  return value?.trim().toLowerCase() ?? ''
}

function matchingDutyIds(state: OrgDirectoryState, query: string) {
  const normalized = normalizedDutyQuery(query)
  if (!normalized) return null
  return new Set(state.duties
    .filter((duty) => duty.title.toLowerCase().includes(normalized)
      || (duty.description ?? '').toLowerCase().includes(normalized))
    .map((duty) => duty.id))
}

export function buildDutyMatrixRows(state: OrgDirectoryState, positions: Position[]) {
  const ids = new Set(positions.map(p => p.id))
  const rows: DutyMatrixRow[] = []
  for (const relation of state.dutyPositionRelations) {
    const { target, dutyId, id, relationType, isPrimaryExecutor } = relation
    if (target.kind !== 'position' || !ids.has(target.positionId)) continue
    const column = dutyColumnForRelation(relation)
    rows.push({
      dutyId, relationId: id, positionId: target.positionId, column, relationType, isPrimaryExecutor,
      matrixColumn: dutyMatrixColumnForResponsibilityColumn(column), draggable: true,
    })
  }
  return rows
}

function filterMatrixPositions(state: OrgDirectoryState, sortedPositions: Position[],
  filters: { dutyQuery: string; positionQuery: string; departmentId: string }) {
  const dutyIds = matchingDutyIds(state, filters.dutyQuery)
  const query = normalizedDutyQuery(filters.positionQuery)
  if (!filters.departmentId && !query) return { positions: sortedPositions, dutyIds }
  const positions = sortedPositions.filter(p => (!filters.departmentId || p.departmentId === filters.departmentId)
    && (!query || p.title.toLowerCase().includes(query)))
  return { positions, dutyIds }
}

export function buildDutyMasterPositionSummaries(
  state: OrgDirectoryState,
  sortedPositions: Position[],
  filters: { dutyQuery: string; positionQuery: string; departmentId: string },
): DutyPositionSummary[] {
  const { positions, dutyIds } = filterMatrixPositions(state, sortedPositions, filters)
  const countsByPosition = new Map(positions.map(p => [p.id, { execute: 0, review: 0 }]))
  for (const relation of state.dutyPositionRelations) {
    if (relation.target.kind !== 'position' || (dutyIds && !dutyIds.has(relation.dutyId))) continue
    const counts = countsByPosition.get(relation.target.positionId)
    if (counts) counts[dutyMatrixColumnForResponsibilityColumn(dutyColumnForRelation(relation))]++
  }
  return positions.map((position) => {
    const counts = countsByPosition.get(position.id) ?? { execute: 0, review: 0 }
    return { position, counts, total: counts.execute + counts.review }
  })
}

export function buildDutyMasterResponsibilityGroups(
  state: OrgDirectoryState,
  positionId: string,
  dutyQuery: string,
  filter: DutyResponsibilityFilter,
): DutyPositionResponsibilityGroup[] {
  const dutyIds = matchingDutyIds(state, dutyQuery)
  const position = state.positions.find(p => p.id === positionId && p.status === 'active')
  const rows = position ? buildDutyMatrixRows(state, [position]) : []
  const columns = filter === 'all' ? DUTY_MASTER_COLUMNS : DUTY_MASTER_COLUMNS.filter((column) => column.id === filter)
  return columns.map((column) => ({
    id: column.id,
    label: column.label,
    rows: rows.filter(row => row.matrixColumn === column.id && (!dutyIds || dutyIds.has(row.dutyId))),
  }))
}

export function resolveDutyMasterPositionId(
  summaries: DutyPositionSummary[],
  requestedPositionId: string | null,
  currentPositionId: string | null,
): string | null {
  const present = (id: string) => summaries.some(s => s.position.id === id)
  if (currentPositionId && present(currentPositionId)) return currentPositionId
  if (requestedPositionId && present(requestedPositionId)) return requestedPositionId
  return summaries[0]?.position.id ?? null
}

export const statusOptions: Array<{ id: DutyAnomalyType; label: DutyAnomalyCategory['label'] }> = [
  { id: 'no-executor', label: '無執行職位' },
  { id: 'missing-primary-executor', label: '缺少主執行' },
  { id: 'pending-reassignment', label: '待重新分配' },
]

export function buildDutyExpandedPositionSections(
  state: OrgDirectoryState,
  sortedPositions: Position[],
  filters: { dutyQuery: string; positionQuery: string; departmentId: string },
): DutyExpandedPositionSection[] {
  const { positions, dutyIds } = filterMatrixPositions(state, sortedPositions, filters)
  const rows = groupBy(buildDutyMatrixRows(state, positions), row => row.positionId)
  const departmentById = new Map(state.departments.map((department) => [department.id, department]))
  return positions.map((position) => {
    const positionRows = rows.get(position.id) ?? []
    const visibleRows = dutyIds ? positionRows.filter((row) => dutyIds.has(row.dutyId)) : positionRows
    const groups = !visibleRows.length ? [] : DUTY_MASTER_COLUMNS
      .map((column) => ({
        id: column.id,
        label: column.label,
        rows: visibleRows.filter((row) => row.matrixColumn === column.id),
      }))
      .filter((group) => group.rows.length > 0)
    return {
      position,
      department: departmentById.get(position.departmentId ?? '') ?? null,
      groups,
      hasAnyRelation: positionRows.length > 0,
      hasVisibleRelation: visibleRows.length > 0,
    }
  })
}

export function buildDutyAnomalyCategories(state: OrgDirectoryState): DutyAnomalyCategory[] {
  const anomalies = deriveDutyAnomalies(state)
  if (!anomalies.length) return []
  const dutyById = new Map(state.duties.map(duty => [duty.id, duty]))
  const relations = firstById(state.dutyPositionRelations)
  return statusOptions.map(({ id, label }) => {
    const items = anomalies
      .filter((anomaly) => anomaly.type === id)
      .map((anomaly) => {
        const duty = dutyById.get(anomaly.dutyId)
        if (!duty) return null
        const relation = anomaly.relationId
          ? relations.get(anomaly.relationId)
          : null
        const context = anomaly.type === 'pending-reassignment' && relation?.target.kind === 'pending-reassignment'
          ? `原職位：${relation.target.formerPositionTitle}`
          : null
        return { duty, anomaly, context }
      })
      .filter((item): item is DutyAnomalyCategoryItem => Boolean(item))
      .sort((first, second) => compareTitles(first.duty.title, second.duty.title)
        || compareTitles(first.context ?? '', second.context ?? '')
        || first.anomaly.id.localeCompare(second.anomaly.id))
    return { id, label, items }
  }).filter((category) => category.items.length > 0)
}

export type DutyPlanningLane = DutyResponsibilityColumn

export interface DutyAssignmentLabel {
  id: string
  label: string
  positionId: string | null
  pending: boolean
}

export interface DutyAuditRow {
  dutyId: string
  dutyTitle: string
  assignments: Record<DutyPlanningLane, DutyAssignmentLabel[]>
  anomalyTypes: DutyPlanningStatusFilter[]
}

export const laneLabels = { 'primary-execute': '主執行', collaborate: '協作', review: '審核', countersign: '會簽' } as const

function positionTitleForRelation(positions: ReadonlyMap<string | null, Position>, relation: OrgDirectoryState['dutyPositionRelations'][number]) {
  const target = relation.target
  if (target.kind === 'position') {
    return positions.get(target.positionId)?.title ?? '未知職位'
  }
  return `${target.formerPositionTitle}（待重新分配）`
}

export type AuditInput = Pick<OrgDirectoryState, 'duties' | 'dutyPositionRelations'>
export type AuditIndex = Omit<DutyAuditRow, 'assignments'>[]
type AuditCache = { relations: AuditInput['dutyPositionRelations']; index: AuditIndex; rows: WeakMap<OrgDirectoryState['positions'], DutyAuditRow[]> }
const audits = new WeakMap<AuditInput['duties'], AuditCache>()

export function buildDutyAuditIndex(state: AuditInput): AuditIndex {
  const anomalies = groupBy(deriveDutyAnomalies(state), a => a.dutyId)
  return [...state.duties]
    .sort((first, second) => compareTitles(first.title, second.title) || first.id.localeCompare(second.id))
    .map(({ id: dutyId, title: dutyTitle }) => {
      const types = anomalies.get(dutyId)
      const anomalyTypes = types ? statusOptions.flatMap(({ id }) => types.some(a => a.type === id) ? [id] : []) : []
      return { dutyId, dutyTitle, anomalyTypes }
    })
}

function cachedAudit(state: AuditInput) {
  const cached = audits.get(state.duties)
  return cached?.relations === state.dutyPositionRelations ? cached : undefined
}

export function rememberAudit(state: AuditInput, index: AuditIndex) {
  const cache: AuditCache = { relations: state.dutyPositionRelations, index, rows: new WeakMap() }
  audits.set(state.duties, cache)
  return cache
}

// Indexing is optional. A first click during startup, a CSP block, or a worker
// failure uses exactly the same synchronous builder, without waiting.
export function prepareDutyAudit(duties: AuditInput['duties'], dutyPositionRelations: AuditInput['dutyPositionRelations']) {
  const input = { duties, dutyPositionRelations }
  if (duties.length < 300 || cachedAudit(input) || typeof Worker === 'undefined') return
  let worker: Worker | undefined
  const stop = () => {
    worker?.terminate()
    worker = undefined
  }
  try {
    worker = new Worker(new URL('./workspace/dutyAudit.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<AuditIndex>) => {
      if (worker && !cachedAudit(input)) {
        rememberAudit(input, data)
      }
      stop()
    }
    worker.onerror = worker.onmessageerror = stop
    worker.postMessage(input)
    return stop
  } catch { stop() }
}

export function dutyAuditForSnapshot(state: OrgDirectoryState) {
  const cache = cachedAudit(state) ?? rememberAudit(state, buildDutyAuditIndex(state))
  let rows = cache.rows.get(state.positions)
  if (!rows) {
    rows = buildDutyAuditRows(state, cache.index)
    cache.rows.set(state.positions, rows)
  }
  return rows
}

export function buildDutyAuditRows(state: OrgDirectoryState, index = buildDutyAuditIndex(state)): DutyAuditRow[] {
  const positions = firstById(state.positions)
  const relationsByDuty = groupBy(state.dutyPositionRelations, relation => relation.dutyId)
  return index.map(({ dutyId, dutyTitle, anomalyTypes }) => {
    let labels: DutyAuditRow['assignments'] | undefined
    return {
      dutyId, dutyTitle, anomalyTypes,
      get assignments() {
        if (labels) return labels
        labels = { 'primary-execute': [], collaborate: [], review: [], countersign: [] }
        const relations = relationsByDuty.get(dutyId) ?? []
        if (relations.length > 1) relations.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
        for (const relation of relations) {
          const lane = dutyColumnForRelation(relation)
          labels[lane].push({
            id: relation.id, label: `${positionTitleForRelation(positions, relation)} · ${laneLabels[lane]}`,
            positionId: relation.target.kind === 'position' ? relation.target.positionId : null,
            pending: relation.target.kind === 'pending-reassignment',
          })
        }
        return labels
      },
    }
  })
}

export function filterDutyAuditRows(rows: DutyAuditRow[], filters: { query?: string; anomalyTypes?: DutyPlanningStatusFilter[] }) {
  const query = normalizedDutyQuery(filters.query)
  const statuses = filters.anomalyTypes ?? []
  if (!query && !statuses.length) return rows
  return rows.filter((row) => {
    if (statuses.length && !statuses.some(status => row.anomalyTypes.includes(status))) return false
    return !query || row.dutyTitle.toLowerCase().includes(query)
  })
}
