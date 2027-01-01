import { firstById, groupBy } from '../collections'
import type { OrgDirectoryState } from '../types'
import { aiPdmRoleSelectable } from './assignmentSurface'
import type { ExternalRoleCatalogRoleV1, GovernanceRoleAssignmentV2, GovernanceScopeV1 } from './types'

export type EmployeeRecommendationRequest = {
  applicationId: 'ai-pdm'
  roleId: string
  expectedRevision: string
  expectedOrganizationVersionId: string
  expectedOrganizationRevision: string
  expectedCatalogVersion: string
  expectedCatalogPayloadHash: string
  scope: GovernanceScopeV1
  validFrom: string
  validTo: string | null
}
export type EmployeeRecommendationCandidate = {
  employeeId: string
  name: string
  departmentName: string
  positionTitle: string
  positionId: string
  reason: string
  basis: 'position' | 'duty'
}
export type EmployeeRecommendationResponse = {
  method: 'rules' | 'ai-assisted'
  fallback: 'not-configured' | 'provider-unavailable' | 'context-limit' | 'external-tool-model' | null
  governanceRevision: string
  organizationVersionId: string
  organizationRevision: string
  sourceDataAt: string
  catalogVersion: string
  catalogPayloadHash: string
  candidates: EmployeeRecommendationCandidate[]
}
export type RecommendationPosition = {
  positionId: string
  title: string
  organizationRole: string
  department: string
  parentTitle: string | null
  duties: Array<{ dutyId: string; title: string; description: string; relation: 'execute' | 'review' }>
}
export type RecommendationMatch = { positionId: string; dutyIds: string[] }

export function employeeRecommendationAllowed(role: ExternalRoleCatalogRoleV1 | undefined) {
  return Boolean(role && aiPdmRoleSelectable(role) && role.recommendationAllowed === true
    && role.subjectKind === 'employee' && role.code !== 'system_admin' && role.code !== 'external_specialist')
}

function effective(from: string, to: string | null, at: number) {
  const start = Date.parse(from), end = to === null ? Infinity : Date.parse(to)
  return Number.isFinite(start) && (to === null || Number.isFinite(end)) && start <= at && at < end
}
function overlaps(left: GovernanceRoleAssignmentV2, scope: GovernanceScopeV1, start: number, end: number) {
  const sameScope = left.scope.kind === 'global' || (left.scope.kind === scope.kind && left.scope.value === scope.value)
  return sameScope && Date.parse(left.validFrom) < end && start < (left.validTo === null ? Infinity : Date.parse(left.validTo))
}

/** Use saved, effective assignments; reporting titles never imply inherited application access. */
export function recommendationSources(state: OrgDirectoryState, assignments: GovernanceRoleAssignmentV2[], request: EmployeeRecommendationRequest, actorEmployeeId: string | null, at: number) {
  const start = Date.parse(request.validFrom)
  const end = request.validTo === null ? Infinity : Date.parse(request.validTo)
  const assigned = new Set(assignments.filter(value => value.applicationId === request.applicationId
    && value.roleId === request.roleId && value.status === 'active' && overlaps(value, request.scope, start, end)).map(value => value.employeeId))
  const employees = state.employees.filter(employee => employee.status === 'active' && !assigned.has(employee.id)
    && !(request.roleId === 'role-pdm-admin' && employee.id === actorEmployeeId))
  const eligibleEmployees = new Set(employees.map(employee => employee.id))
  const currentAssignments = state.assignments.filter(value => eligibleEmployees.has(value.employeeId) && effective(value.validFrom, value.validTo, at))
  const assignedPositions = new Set(currentAssignments.map(value => value.positionId))
  const positions = state.positions.filter(position => position.status === 'active' && assignedPositions.has(position.id)
    && (request.scope.kind !== 'department' || position.departmentId === request.scope.value))
  if (!positions.length) return { employees, currentAssignments, positions, context: [] }
  const roles = firstById(state.roles)
  const departments = firstById(state.departments)
  const parents = firstById(state.positions.filter(p => p.status === 'active'))
  const duties = firstById(state.duties)
  const relations = groupBy(state.dutyPositionRelations, r => r.target.kind === 'position' ? r.target.positionId : null)
  const context: RecommendationPosition[] = positions.map(position => ({
    positionId: position.id, title: position.title,
    organizationRole: roles.get(position.roleId)?.name ?? '',
    department: departments.get(position.departmentId)?.name ?? '',
    parentTitle: parents.get(position.parentPositionId)?.title ?? null,
    duties: (relations.get(position.id) ?? []).flatMap(relation => {
      if (relation.relationType !== 'execute' && relation.relationType !== 'review') return []
      const duty = duties.get(relation.dutyId)
      return duty ? [{ dutyId: duty.id, title: duty.title, description: duty.description ?? '', relation: relation.relationType }] : []
    }),
  }))
  return { employees, currentAssignments, positions, context }
}

// Negated responsibility clauses do not constitute positive administration evidence.
function positiveText(value: string) {
  const text = value.toLowerCase()
  const negation = /不負責|不含|不涉及|無權|不得|禁止|毋須|不需/
  const separator = /[。；;\n]/
  if (!separator.test(text)) return negation.test(text) ? '' : text
  return text.split(separator).filter(part => !negation.test(part)).join(' ')
}
function explicitAdministration(value: string) {
  return /系統管理[員者]|(?:pdm|帳號|權限|資訊系統|資訊平台|it系統).{0,12}(?:管理|維護|設定|配置|administrat)|(?:管理|維護|設定|配置).{0,12}(?:pdm|帳號|權限|資訊系統|資訊平台|it系統)/i.test(positiveText(value))
}
export function administrationEvidence(position: RecommendationPosition) {
  return explicitAdministration(`${position.title} ${position.organizationRole}`)
    || position.duties.some(duty => explicitAdministration(`${duty.title} ${duty.description}`))
}
function businessMatch(code: string, value: string) {
  const text = positiveText(value)
  if (code === 'rd_manager') return /研發|工程|r&d/.test(text) && /主管|經理|課長|主任|管理|manager|lead/.test(text)
  if (code === 'rd') return /研發|設計|開發|工程|r&d/.test(text)
  if (code === 'qa') return /品保|品管|品質|檢驗|\bqa\b|\bqc\b/.test(text)
  if (code === 'production_planning') return /生管|生產管理|生產計[畫劃]|排程/.test(text)
  if (code === 'manufacturing') return /製造|生產|加工|組裝/.test(text) && !/生管|生產管理|生產計[畫劃]/.test(text)
  if (code === 'procurement') return /採購|供應商|購料/.test(text)
  return false
}
export function ruleRecommendationMatches(context: RecommendationPosition[], role: ExternalRoleCatalogRoleV1): RecommendationMatch[] {
  const matches: RecommendationMatch[] = []
  const test = role.code === 'pdm_admin' ? explicitAdministration : (text: string) => businessMatch(role.code, text)
  for (const position of context) {
    const dutyIds = position.duties.filter(duty => test(`${duty.title} ${duty.description}`)).map(duty => duty.dutyId)
    if (dutyIds.length || test(`${position.title} ${position.organizationRole}`)) matches.push({ positionId: position.positionId, dutyIds })
  }
  return matches
}

export function expandRecommendationMatches(sources: ReturnType<typeof recommendationSources>, matches: RecommendationMatch[]) {
  if (!matches.length) return []
  const candidates = new Map<string, EmployeeRecommendationCandidate>()
  const employees = firstById(sources.employees)
  const assignments = groupBy(sources.currentAssignments, a => a.positionId)
  const positions = groupBy(sources.context, p => p.positionId)
  for (const match of matches) {
    const position = positions.get(match.positionId)?.[0]
    if (!position) continue
    const duties: string[] = []
    for (const duty of position.duties) {
      if (match.dutyIds.includes(duty.dutyId)) duties.push(duty.title)
      if (duties.length === 2) break
    }
    const reason = duties.length ? `職掌：${duties.join('、')}` : `職位：${position.title}${position.organizationRole && position.organizationRole !== position.title ? `（${position.organizationRole}）` : ''}`
    for (const assignment of assignments.get(match.positionId) ?? []) {
      const employee = employees.get(assignment.employeeId)
      if (!employee || candidates.has(employee.id)) continue
      candidates.set(employee.id, { employeeId: employee.id, name: employee.name, departmentName: position.department || '未設定部門', positionTitle: position.title, positionId: position.positionId, reason, basis: duties.length ? 'duty' : 'position' })
      if (candidates.size === 8) return [...candidates.values()]
    }
  }
  return [...candidates.values()]
}
