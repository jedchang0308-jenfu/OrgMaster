import { describe, expect, it } from 'vitest'
import vectors from '../config/catalogs/test-vectors/ai-pdm-dynamic-policy-v1.json'
import { decodeDynamicAiPdmRoleCatalog } from './aiPdmDynamicRoleCatalog'
import { readPublishedAiPdmRoleCatalog, readHistoricalAiPdmRoleCatalogFromDatabase, readPublishedAiPdmRoleCatalogFromDatabase } from './aiPdmRoleCatalogRepository'
import { catalogQueryResult } from './aiPdmRoleCatalogRepository.fixture'
import boundaryVector from '../config/catalogs/test-vectors/ai-pdm-dynamic-policy-boundary-v1.json'
import v2Vector from '../contracts/ai-pdm-role-policy-catalog/v3/conformance.json'
import { createAiPdmRoleCatalog, validateExternalRoleCatalog } from '../src/governance/aiPdmCatalog'

// aiPdmDynamicRoleCatalog.input
{
  /** Producer-shaped rows from the immutable handoff vector; no product canonicalization is duplicated here. */
  function projection(vector = vectors[2]): Record<string, unknown>[] {
    const policy = vector.policy
    return policy.roles.map((role, index) => ({
      contract_version: 'jenfu.platform-entitlement.v1', application_id: 'ai-pdm',
      catalog_version: policy.candidateCatalogVersion, catalog_sha256: policy.contentHash,
      published_at: vector.publishedAt, display_order: index,
      stable_role_id: role.stableRoleId, role_code: role.roleCode, display_name: role.displayName,
      assignable: role.assignable, risk: role.risk, subject_kind: role.subjectKind,
      recommendation_allowed: role.recommendationAllowed, delegation_allowed: role.delegationAllowed,
      allowed_scope_kinds: role.allowedScopeKinds, assignment_tier: role.assignmentTier,
      metadata: role.metadata, permissions: role.permissions, role_definition_hash: role.roleDefinitionHash,
      role_status: role.roleStatus, lifecycle: 'active', publication_format: policy.format,
      canonicalization_version: 'jenfu.canonical-json.v1', role_schema_id: policy.roleSchemaId,
      role_profile_schema_id: policy.roleProfileSchemaId, baseline_role_identity_hash: policy.baselineRoleIdentityHash,
      role_identity_hash: policy.roleIdentityHash, registry_hash: policy.registryHash,
      protected_policy_hash: policy.protectedPolicyHash, role_profile_hash: policy.roleProfileHash,
      permission_role_id: policy.roleProfiles[index].permissionRoleId,
      presentation_name: policy.roleProfiles[index].presentationName,
      presentation_order: policy.roleProfiles[index].presentationOrder,
      assignment_disposition: policy.roleProfiles[index].assignmentDisposition,
    }))
  }

  describe('dynamic PDM catalog source input boundary', () => {
    it('accepts the 34-column producer projection without activation_generation', async () => {
      const rows = projection()
      const baseline = await readPublishedAiPdmRoleCatalog(process.cwd(), vectors[2].baselineCatalogVersion)

      expect(Object.keys(rows[0])).toHaveLength(34)
      expect(rows.every(row => !Object.hasOwn(row, 'activation_generation'))).toBe(true)
      const catalog = decodeDynamicAiPdmRoleCatalog(rows, [baseline])

      expect(catalog.roles).toHaveLength(10)
      expect(catalog.catalogVersion).toBe(vectors[2].policy.candidateCatalogVersion)
    })

    it('accepts a valid Unicode custom identity from the producer vector', async () => {
      const rows = projection()
      const baseline = await readPublishedAiPdmRoleCatalog(process.cwd(), vectors[2].baselineCatalogVersion)
      const catalog = decodeDynamicAiPdmRoleCatalog(rows, [baseline])

      expect(catalog.roles[9]).toMatchObject({ stableRoleId: vectors[2].policy.roles[9].stableRoleId, displayName: '供應協作' })
    })

    it.each([
      ['positive unsafe integer', Number.MAX_SAFE_INTEGER + 1],
      ['negative unsafe integer', Number.MIN_SAFE_INTEGER - 1],
      ['NaN', Number.NaN],
      ['positive Infinity', Number.POSITIVE_INFINITY],
      ['negative Infinity', Number.NEGATIVE_INFINITY],
    ])('rejects %s in producer numeric input', async (_label, value) => {
      const rows = projection()
      const baseline = await readPublishedAiPdmRoleCatalog(process.cwd(), vectors[2].baselineCatalogVersion)
      rows[9].presentation_order = value

      expect(() => decodeDynamicAiPdmRoleCatalog(rows, [baseline])).toThrow('EXTERNAL_CATALOG_INVALID')
    })

    it.each([
      ['lone high surrogate', '\uD800'],
      ['lone low surrogate', '\uDC00'],
    ])('rejects %s in a custom identity display name', async (_label, value) => {
      const rows = projection()
      const baseline = await readPublishedAiPdmRoleCatalog(process.cwd(), vectors[2].baselineCatalogVersion)
      rows[9].display_name = value

      expect(() => decodeDynamicAiPdmRoleCatalog(rows, [baseline])).toThrow('EXTERNAL_CATALOG_INVALID')
    })
  })
}

// aiPdmDynamicRoleCatalog
{
  /** Immutable synthetic handoff vectors produced by PDM's actual policy core; no sibling source imports. */
  function projection(vector: {policy: typeof vectors[number]['policy']; publishedAt:string}= vectors[2]):Record<string,unknown>[]{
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
  describe('dynamic PDM catalog independent consumer',()=>{
    it('accepts owner-domain v2 upgrade with preserved custom role before protected administrator',async()=>{
      const baseline=await readPublishedAiPdmRoleCatalog(process.cwd(),v2Vector.baselineCatalogVersion)
      const rows=projection(v2Vector)
      const catalog=decodeDynamicAiPdmRoleCatalog(rows,[baseline])
      expect(catalog.publicationFormat).toBe('dynamic-policy-v2')
      expect(catalog.catalogSha256).toBe('016151219045963068c514611b201c09348d674101ab093da34667db322e87dc')
      expect(catalog.roles[9]).toEqual(v2Vector.before.roles[9])
      expect(catalog.roles[10].stableRoleId).toBe('role-application-system-admin')
      expect(catalog.roleProfiles[9].assignmentDisposition).toBe('selectable')
      expect(catalog.roleProfiles[10].assignmentDisposition).toBe('hidden-protected')
      expect(validateExternalRoleCatalog(createAiPdmRoleCatalog('valid',catalog.publishedAt,catalog))).toEqual([])
      const altered=structuredClone(rows);altered[10].assignable=true
      expect(()=>decodeDynamicAiPdmRoleCatalog(altered,[baseline])).toThrow('EXTERNAL_CATALOG_INVALID')
    })
    it('accepts the producer-built maximum of 64 complete identities',async()=>{
      const baseline=await readPublishedAiPdmRoleCatalog(process.cwd(),boundaryVector.baselineCatalogVersion)
      const catalog=decodeDynamicAiPdmRoleCatalog(projection(boundaryVector),[baseline])
      expect(catalog.roles).toHaveLength(64)
      expect(catalog.catalogSha256).toBe(boundaryVector.policy.contentHash)
      expect(catalog.roleProfiles.filter(profile=>profile.assignmentDisposition==='selectable')).toHaveLength(62)
      expect(validateExternalRoleCatalog(createAiPdmRoleCatalog('valid',catalog.publishedAt,catalog))).toEqual([])
    })
    for(const vector of vectors)it(`verifies complete producer vector from ${vector.baselineCatalogVersion}`,async()=>{
      const baseline=await readPublishedAiPdmRoleCatalog(process.cwd(),vector.baselineCatalogVersion)
      const catalog=decodeDynamicAiPdmRoleCatalog(projection(vector),[baseline])
      expect(catalog.catalogSha256).toBe(vector.policy.contentHash);expect(catalog.roles).toHaveLength(10)
      expect(catalog.roleProfiles[4].assignmentDisposition).toBe('legacy-only')
      expect(catalog.roleProfiles[8].assignmentDisposition).toBe('hidden-protected')
      expect(catalog.roleProfiles[9].presentationName).toBe('供應協作')
      const snapshot=createAiPdmRoleCatalog('valid',catalog.publishedAt,catalog)
      expect(validateExternalRoleCatalog(snapshot)).toEqual([])
      expect(snapshot.roles[4].assignmentDisposition).toBe('legacy-only')
    })
    it('rejects identity, scope, protected, status, profile, schema and hash tampering',async()=>{
      const baseline=await readPublishedAiPdmRoleCatalog(process.cwd(),vectors[2].baselineCatalogVersion)
      for(const mutate of [
        (r:Record<string,unknown>[])=>{r[0].display_name='偽裝角色'},
        (r:Record<string,unknown>[])=>{r[9].allowed_scope_kinds=['global']},
        (r:Record<string,unknown>[])=>{r[8].role_status='inactive'},
        (r:Record<string,unknown>[])=>{r[0].role_status='removed'},
        (r:Record<string,unknown>[])=>{r[4].permission_role_id='role-system-admin'},
        (r:Record<string,unknown>[])=>{r[4].assignment_disposition='selectable'},
        (r:Record<string,unknown>[])=>{r[0].presentation_name='另外的 RD'},
        (r:Record<string,unknown>[])=>{r.forEach(row=>{row.registry_hash='0'.repeat(64)})},
        (r:Record<string,unknown>[])=>{r.forEach(row=>{row.role_schema_id='unknown'})},
        (r:Record<string,unknown>[])=>{r[9].permissions=[{kind:'action',code:'settings.admin_matrix',allowed:true}]},
      ]){const rows=structuredClone(projection());mutate(rows);expect(()=>decodeDynamicAiPdmRoleCatalog(rows,[baseline])).toThrow('EXTERNAL_CATALOG_INVALID')}
      expect(()=>decodeDynamicAiPdmRoleCatalog(projection().slice(0,8),[baseline])).toThrow('EXTERNAL_CATALOG_INVALID')
      expect(()=>decodeDynamicAiPdmRoleCatalog(Array.from({length:65},()=>projection()[0]),[baseline])).toThrow('EXTERNAL_CATALOG_INVALID')
    })
    it.each<[string, (rows: Record<string,unknown>[]) => void]>([
      ['duplicate stable ID', rows=>{rows[9].stable_role_id=rows[0].stable_role_id}],
      ['duplicate role code', rows=>{rows[9].role_code=rows[0].role_code}],
      ['duplicate display name', rows=>{rows[9].display_name=rows[0].display_name}],
      ['custom Principal subject', rows=>{rows[9].subject_kind='principal'}],
      ['custom global scope', rows=>{rows[9].allowed_scope_kinds=['global']}],
      ['custom admin tier', rows=>{rows[9].assignment_tier='system_admin'}],
      ['custom caller metadata', rows=>{rows[9].metadata={aliasOf:'role-system-admin'}}],
      ['custom alias target', rows=>{rows[9].permission_role_id='role-procurement'}],
      ['custom hidden profile', rows=>{rows[9].assignment_disposition='hidden-protected'}],
      ['custom profile name mismatch', rows=>{rows[9].presentation_name='另一個名稱'}],
      ['blank custom name', rows=>{rows[9].display_name='   '}],
      ['oversized custom name', rows=>{rows[9].display_name='角'.repeat(81)}],
      ['noncanonical custom code', rows=>{rows[9].role_code='custom_caller_selected'}],
      ['legacy alias subject change', rows=>{rows[4].subject_kind='principal'}],
      ['legacy alias scope change', rows=>{rows[4].allowed_scope_kinds=['global']}],
      ['legacy alias status mismatch', rows=>{rows[4].role_status='inactive'}],
      ['legacy alias capabilities', rows=>{rows[4].permissions=[{kind:'action',code:'pdm.drawing.view',allowed:true}]}],
      ['protected role profile', rows=>{rows[8].assignment_disposition='selectable'}],
      ['protected role permissions', rows=>{rows[8].permissions=[]}],
    ])('rejects %s independently at the consumer boundary',async(_label,mutate)=>{
      const baseline=await readPublishedAiPdmRoleCatalog(process.cwd(),vectors[2].baselineCatalogVersion)
      const rows=structuredClone(projection());mutate(rows)
      expect(()=>decodeDynamicAiPdmRoleCatalog(rows,[baseline])).toThrow('EXTERNAL_CATALOG_INVALID')
    })
    it('reads current v3 for a dynamic pointer and rejects unavailable dependencies',async()=>{
      const rows=projection(),queries:string[]=[]
      const db={query:async(sql:string)=>{queries.push(sql);return catalogQueryResult(sql,rows)}}
      const catalog=await readPublishedAiPdmRoleCatalogFromDatabase(db)
      expect(catalog.publicationFormat).toBe('dynamic-policy-v1');expect(queries).toHaveLength(2)
      expect(queries[0]).toContain('pg_catalog.to_regclass');expect(queries[1]).toContain('FROM ai_pdm_contract.v_application_role_catalog_v3');expect(queries[1]).not.toContain('SELECT *')
      await expect(readPublishedAiPdmRoleCatalogFromDatabase({query:async()=>{throw new Error('missing')}})).rejects.toMatchObject({code:'EXTERNAL_CATALOG_UNAVAILABLE'})
      const changed=structuredClone(rows);changed.forEach(row=>{row.catalog_sha256='0'.repeat(64)})
      await expect(readPublishedAiPdmRoleCatalogFromDatabase({query:async sql=>catalogQueryResult(sql,changed)})).rejects.toMatchObject({code:'EXTERNAL_CATALOG_INVALID'})
    })
    it('reads one immutable history version through a parameterized fixed-column query',async()=>{
      const rows=projection().map(row=>({...row,lifecycle:'retired'})),queries:Array<{sql:string;values?:unknown[]}>=[]
      const catalog=await readHistoricalAiPdmRoleCatalogFromDatabase({query:async(sql,values)=>{queries.push({sql,values});return {rows}}},String(rows[0].catalog_version),String(rows[0].catalog_sha256))
      expect(catalog.catalogVersion).toBe(rows[0].catalog_version);expect(queries).toHaveLength(1)
      expect(queries[0].sql).toContain('v_role_policy_publications_v1');expect(queries[0].sql).not.toContain('SELECT *')
      expect(queries[0].values).toEqual(['ai-pdm',rows[0].catalog_version])
    })
  });
}
