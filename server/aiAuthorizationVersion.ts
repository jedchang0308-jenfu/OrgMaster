import type { GovernancePolicyDataV3 } from '../src/governance/types'
import { assignmentMatchesSecuritySubject } from '../src/governance/evaluatePermission'
import { intentHash } from './aiAppStore'

type Identity={principalId:string;employeeId:string}
export function aiOrgmasterAuthorizationVersion(policy:GovernancePolicyDataV3,identity:Identity,epoch:number) {
  const assignments=policy.roleAssignments.filter(row=>row.applicationId==='orgmaster'&&assignmentMatchesSecuritySubject(row,identity.principalId,identity.employeeId))
  const roleIds=new Set(assignments.map(row=>row.roleId)),grants=policy.rolePermissionGrants.filter(row=>roleIds.has(row.roleId)),permissionIds=new Set(grants.map(row=>row.permissionId))
  return intentHash({principalId:identity.principalId,employeeId:identity.employeeId,epoch,application:policy.applications.filter(row=>row.id==='orgmaster'),assignments,roles:policy.applicationRoles.filter(row=>roleIds.has(row.id)),grants,
    permissions:policy.permissions.filter(row=>permissionIds.has(row.id)),administration:policy.administration?.grants.filter(row=>row.principalId===identity.principalId&&row.employeeId===identity.employeeId&&(row.applicationId==='orgmaster'||row.roleCode==='platform_super_admin'))})
}
/** Development predecessor fingerprint, accepted only with an owner-history
 * proof that its OrgMaster authority is identical to the current native state. */
export function legacyAiAuthorizationVersion(policy:GovernancePolicyDataV3,identity:Identity,epoch:number) {
  const assignments=policy.roleAssignments.filter(row=>assignmentMatchesSecuritySubject(row,identity.principalId,identity.employeeId)),roleIds=new Set(assignments.map(row=>row.roleId))
  return intentHash({principalId:identity.principalId,employeeId:identity.employeeId,epoch,assignments,roles:policy.applicationRoles.filter(row=>roleIds.has(row.id)),permissions:policy.rolePermissionGrants.filter(row=>roleIds.has(row.roleId)),
    administration:policy.administration?.grants.filter(row=>row.principalId===identity.principalId&&row.employeeId===identity.employeeId),management:policy.managementGrants.filter(row=>row.principalId===identity.principalId&&row.employeeId===identity.employeeId)})
}
