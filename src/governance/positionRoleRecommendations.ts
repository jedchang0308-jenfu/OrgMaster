import { groupBy } from '../collections'
import { createHash } from 'node:crypto'
import { aiPdmRoleSelectable } from './assignmentSurface'
import type { ExternalRoleCatalogRoleV1, GovernanceOrganizationSnapshotV1, PositionRolePolicyV1, PositionRoleRecommendationStateV1, RecommendationDecisionV1 } from './types'

export type PositionRoleRecommendationV1 = {
  recommendationId: string
  employeeId: string
  applicationId: 'ai-pdm'
  stableRoleId: string
  roleCode: string
  roleName: string
  catalogVersion: string
  state: PositionRoleRecommendationStateV1
  scope: { kind: 'workspace' | 'project'; value: string }
  sourcePositionIds: string[]
  sourcePositionAssignmentIds: string[]
  policyId: string
  policyVersion: number
  reason: string
}

type RecommendationCatalogRole = ExternalRoleCatalogRoleV1 & {
  recommendationAllowed?: boolean
  roleDefinitionHash?: string
}

type RecommendationInput = {
  employeeId: string
  organization: GovernanceOrganizationSnapshotV1
  policies: PositionRolePolicyV1[]
  catalog: {
    catalogVersion: string
    roles: RecommendationCatalogRole[]
  }
  workspaceKey: string
  existingRoleAssignments?: Array<{ employeeId: string; roleId: string; scope: { kind: string; value?: string } }>
  decisions?: RecommendationDecisionV1[]
  organizationVersionId?: string
  organizationRevision?: string
  now?: string
}

function hash(value: string) {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

function policyScope(policy: PositionRolePolicyV1, workspaceKey: string) {
  if (policy.defaultScopeSource === 'jenfu_workspace') return { kind: 'workspace' as const, value: workspaceKey }
  if (!policy.fixedScopeKey?.trim()) return null
  return { kind: 'project' as const, value: policy.fixedScopeKey }
}

export function buildPositionRoleRecommendations(input: RecommendationInput): PositionRoleRecommendationV1[] {
  const at = Date.parse(input.now ?? new Date().toISOString())
  const active = new Set(input.organization.positions.filter(p => p.status === 'active').map(p => p.id))
  const matches = input.organization.assignments.filter(a => a.employeeId === input.employeeId && active.has(a.positionId)
    && Date.parse(a.validFrom) <= at && (a.validTo === null || at < Date.parse(a.validTo)))
  const byPosition = groupBy(matches, a => a.positionId)
  const results: PositionRoleRecommendationV1[] = []

  for (const policy of input.policies) {
    if (policy.applicationId !== 'ai-pdm' || policy.status !== 'active') continue
    const matchingAssignments = byPosition.get(policy.positionId)
    if (!matchingAssignments) continue
    const role = input.catalog.roles.find((candidate) => candidate.stableRoleId === policy.stableRoleId)
    if (!role?.roleDefinitionHash?.trim() || !aiPdmRoleSelectable(role) || role.recommendationAllowed === false) continue
    const scope = policyScope(policy, input.workspaceKey)
    if (!scope || !role.allowedScopeKinds.includes(scope.kind)) continue
    const sourcePositionAssignmentIds = [...new Set(matchingAssignments.map((assignment) => assignment.id))].sort()
    const recommendationId = hash([
      'ai-pdm', input.employeeId, sourcePositionAssignmentIds.join(','), policy.id,
      policy.version, role.stableRoleId, `${scope.kind}:${scope.value}`,
      input.catalog.catalogVersion, role.roleDefinitionHash,
    ].join('|'))
    const existing = input.existingRoleAssignments?.some((assignment) => assignment.employeeId === input.employeeId && assignment.roleId === role.stableRoleId && assignment.scope.kind === scope.kind && assignment.scope.value === scope.value)
    const decision = input.decisions?.find((candidate) => candidate.recommendationId === recommendationId)
    results.push({
      recommendationId,
      employeeId: input.employeeId,
      applicationId: 'ai-pdm',
      stableRoleId: role.stableRoleId,
      roleCode: role.code,
      roleName: role.displayName,
      catalogVersion: input.catalog.catalogVersion,
      state: decision?.decision === 'dismissed' ? 'dismissed' : existing ? 'already_assigned' : 'ready',
      scope,
      sourcePositionIds: [policy.positionId],
      sourcePositionAssignmentIds,
      policyId: policy.id,
      policyVersion: policy.version,
      reason: 'active Position assignment matched active Position-to-Role policy',
    })
  }
  for (const list of groupBy(results, r => r.stableRoleId).values()) {
    const first = list[0].scope
    if (list.some(({ scope }) => scope.kind !== first.kind || scope.value !== first.value)) {
      for (const recommendation of list) recommendation.state = 'scope_conflict'
    }
  }
  return results.sort((a, b) => a.recommendationId.localeCompare(b.recommendationId))
}
