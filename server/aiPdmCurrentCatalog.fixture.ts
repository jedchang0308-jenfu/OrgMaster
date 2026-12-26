import vectors from '../config/catalogs/test-vectors/ai-pdm-dynamic-policy-v1.json'
export function currentProjection(vector: {policy: typeof vectors[number]['policy']; publishedAt:string}= vectors[2]):Record<string,unknown>[]{
    const p=vector.policy
    return p.roles.map((role,index)=>({contract_version:'jenfu.platform-entitlement.v1',application_id:'ai-pdm',
      catalog_version:p.candidateCatalogVersion,catalog_sha256:p.contentHash,published_at:vector.publishedAt,display_order:index,
      stable_role_id:role.stableRoleId,role_code:role.roleCode,display_name:role.displayName,assignable:role.assignable,risk:role.risk,
      subject_kind:role.subjectKind,recommendation_allowed:role.recommendationAllowed,delegation_allowed:role.delegationAllowed,
      allowed_scope_kinds:role.allowedScopeKinds,assignment_tier:role.assignmentTier,metadata:role.metadata,permissions:role.permissions,
      role_definition_hash:role.roleDefinitionHash,role_status:role.roleStatus,lifecycle:'active',publication_format:p.format,
      canonicalization_version:'jenfu.canonical-json.v1',role_schema_id:p.roleSchemaId,role_profile_schema_id:p.roleProfileSchemaId,
      baseline_role_identity_hash:p.baselineRoleIdentityHash,role_identity_hash:p.roleIdentityHash,registry_hash:p.registryHash,
      protected_policy_hash:p.protectedPolicyHash,role_profile_hash:p.roleProfileHash,
      permission_role_id:p.roleProfiles[index].permissionRoleId,presentation_name:p.roleProfiles[index].presentationName,
      presentation_order:p.roleProfiles[index].presentationOrder,assignment_disposition:p.roleProfiles[index].assignmentDisposition}))
  }
