import { expect,it } from 'vitest'
import { aiOrgmasterAuthorizationVersion, legacyAiAuthorizationVersion } from './aiAuthorizationVersion'
import { buildAiOwnerFixture } from './testFixtures/aiSyntheticFixture'
import type { GovernanceDocumentV3 } from '../src/governance/types'
import { administrativeDefinitionBindings } from '../src/governance/administrativeDefinitions'

it('preserves OrgMaster authority across another App grant, while invalidating own withdrawal and epoch',()=>{
  const document=buildAiOwnerFixture().artifacts.find(row=>row[0]==='orgmaster-governance.v3.json')![2] as GovernanceDocumentV3
  const policy=document.draft,identity={principalId:'principal-legacy',employeeId:'employee-legacy'},next=structuredClone(policy)
  next.administration!.version++
  const original=next.administration!.grants.find(row=>row.applicationId==='orgmaster')!
  next.administration!.grants.push({...original,id:'74000000-0000-4000-8000-000000000099',applicationId:'projed',catalogBinding:administrativeDefinitionBindings.projed})
  expect(aiOrgmasterAuthorizationVersion(next,identity,7)).toBe(aiOrgmasterAuthorizationVersion(policy,identity,7))
  expect(legacyAiAuthorizationVersion(next,identity,7)).not.toBe(legacyAiAuthorizationVersion(policy,identity,7))
  original.status='revoked'
  expect(aiOrgmasterAuthorizationVersion(next,identity,7)).not.toBe(aiOrgmasterAuthorizationVersion(policy,identity,7))
  expect(aiOrgmasterAuthorizationVersion(policy,identity,8)).not.toBe(aiOrgmasterAuthorizationVersion(policy,identity,7))
})

it('ignores other persons and extra verified-session fields, but includes own role definition changes',()=>{
  const document=buildAiOwnerFixture().artifacts.find(row=>row[0]==='orgmaster-governance.v3.json')![2] as GovernanceDocumentV3
  const identity={principalId:'principal-dev074-employee',employeeId:'employee-dev074-employee'},policy=document.draft,changed=structuredClone(policy)
  changed.administration!.grants[0].reason='另一人任用說明變更'
  expect(aiOrgmasterAuthorizationVersion(changed,identity,0)).toBe(aiOrgmasterAuthorizationVersion(policy,identity,0))
  const withSession={...identity,id:'native-session',identityIssuer:'verified',issuedAt:'2026-12-04T00:00:00.000Z'}
  expect(aiOrgmasterAuthorizationVersion(policy,withSession,0)).toBe(aiOrgmasterAuthorizationVersion(policy,identity,0))
  changed.rolePermissionGrants.push({id:'changed-permission',roleId:'role-orgmaster-workspace-viewer',permissionId:changed.permissions[0].id,effect:'allow'})
  expect(aiOrgmasterAuthorizationVersion(changed,identity,0)).not.toBe(aiOrgmasterAuthorizationVersion(policy,identity,0))
})
