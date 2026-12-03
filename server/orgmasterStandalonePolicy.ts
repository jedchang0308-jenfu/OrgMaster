import { AsyncLocalStorage } from 'node:async_hooks'
import { fullAccessDefinitionBindings } from '../src/governance/administrativeDefinitions'
import { ORGMASTER_WORKSPACE_VIEWER_ROLE } from '../src/governance/aiPdmCatalog'
import type { GovernanceDocumentV3 } from '../src/governance/types'

export type StandaloneAppointment = { profile_id: 'administrator' | 'employee'; principal_id: string; employee_id: string; role_id: string; company_id: string; epoch: string; enabled: boolean }
const appointment = new AsyncLocalStorage<StandaloneAppointment>()
export function withStandaloneAppointment<T>(value: StandaloneAppointment, run: () => T) { return appointment.run(value, run) }

/** Request-local authorization projection. Never persisted or published to central consumers. */
export function standalonePolicy(document: GovernanceDocumentV3): GovernanceDocumentV3 {
 const actor = appointment.getStore()
 if (!actor) return document
 const copy = structuredClone(document)
 const version = copy.publishedVersions.find(value => value.id === copy.activePolicyVersionId)
 if (!version || version.kind !== 'assignment-governance-v3') throw new Error('STANDALONE_POLICY_UNAVAILABLE')
 const policy = version.policy
 policy.applicationRoles = [...policy.applicationRoles.filter(role => role.id !== ORGMASTER_WORKSPACE_VIEWER_ROLE.id), { ...ORGMASTER_WORKSPACE_VIEWER_ROLE }]
 policy.roleAssignments = policy.roleAssignments.filter(row => row.employeeId !== actor.employee_id)
 policy.administration = { contractVersion: 'orgmaster.administration-policy.v1', version: 1, initializedByCommandId: null, grants: [] }
 if (actor.role_id === 'role-orgmaster-admin') {
  policy.administration.grants.push({
   id: 'cb45f173-e963-47e0-b0e3-a484b13feb1f', principalId: actor.principal_id, employeeId: actor.employee_id,
   roleCode: 'application_system_admin', applicationId: 'orgmaster', subjectKind: 'principal', basis: 'manual',
   scope: { kind: 'global' }, status: 'active', validFrom: '2026-01-01T00:00:00.000Z', validTo: null,
   createdBy: { kind: 'owner_workload', id: 'orgmaster-standalone' }, reason: '本機開發測試任用',
   catalogBinding: fullAccessDefinitionBindings.orgmaster,
  })
 } else {
  policy.roleAssignments.push({
   id: 'orgmaster-standalone-viewer', employeeId: actor.employee_id, applicationId: 'orgmaster',
   roleId: ORGMASTER_WORKSPACE_VIEWER_ROLE.id, roleCodeSnapshot: ORGMASTER_WORKSPACE_VIEWER_ROLE.code,
   roleNameSnapshot: ORGMASTER_WORKSPACE_VIEWER_ROLE.name, catalogVersion: null, scope: { kind: 'global' },
   status: 'active', validFrom: '2026-01-01T00:00:00.000Z', validTo: null, effectState: 'orgmaster-enforced',
   basis: 'manual', subjectKind: 'principal', targetPrincipalId: actor.principal_id, sources: [],
   metadata: { sponsorEmployeeId: null, reviewDueAt: null }, createdByPrincipalId: actor.principal_id, createdReason: '本機唯讀任用',
  })
 }
 return copy
}
