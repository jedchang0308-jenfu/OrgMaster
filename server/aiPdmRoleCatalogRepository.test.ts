import { catalogQueryResult } from './aiPdmRoleCatalogRepository.fixture'
import { describe, expect, it } from 'vitest'
import { mkdtemp, readFile, rm, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { readPublishedAiPdmRoleCatalog, readPublishedAiPdmRoleCatalogFromDatabase } from './aiPdmRoleCatalogRepository'

// aiPdmRoleCatalogRepository
describe('AI-PDM published role catalog adapter', () => {
  it('reads the pinned v5 consumer catalog while preserving the old contract fixture', async () => {
    const catalog = await readPublishedAiPdmRoleCatalog()
    expect(catalog.contractVersion).toBe('jenfu.platform-entitlement.v1')
    expect(catalog.applicationId).toBe('ai-pdm')
    expect(catalog.catalogVersion).toBe('ai-pdm.role-catalog.2026-09-28.v5')
    expect(catalog.catalogSha256).toBe('4f05dd4228b51e5086f30886330f48f1f137e37d383a26114bb34f5874d39197')
    expect(catalog.roles).toHaveLength(9)
    expect(catalog.roles.find((role) => role.roleCode === 'system_admin')).toMatchObject({
      stableRoleId: 'role-system-admin',
      assignable: true,
      risk: 'critical',
      subjectKind: 'principal',
      assignmentTier: 'cross_app_override',
      recommendationAllowed: false,
      delegationAllowed: false,
      allowedScopeKinds: ['global'],
    })
    expect(catalog.roles.find((role) => role.roleCode === 'external_specialist')).toMatchObject({
      subjectKind: 'employee',
      recommendationAllowed: false,
      delegationAllowed: false,
      allowedScopeKinds: ['project'],
    })
  })

  it('fails closed when the vendored catalog hash is tampered', async () => {
    const root = await mkdtemp(join(tmpdir(), 'orgmaster-dev005-'))
    try {
      const fixtureDir = join(root, 'config', 'catalogs')
      await mkdir(fixtureDir, { recursive: true })
      const source = join(process.cwd(), 'config', 'catalogs', 'ai-pdm-role-catalog.v5.json')
      const target = join(fixtureDir, 'ai-pdm-role-catalog.v5.json')
      const catalog = JSON.parse(await readFile(source, 'utf8')) as { catalogSha256: string }
      catalog.catalogSha256 = '0'.repeat(64)
      await writeFile(target, JSON.stringify(catalog), 'utf8')
      await expect(readPublishedAiPdmRoleCatalog(root)).rejects.toMatchObject({ code: 'EXTERNAL_CATALOG_INVALID' })
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('returns unavailable when the catalog fixture is absent', async () => {
    const root = await mkdtemp(join(tmpdir(), 'orgmaster-dev005-empty-'))
    try {
      await expect(readPublishedAiPdmRoleCatalog(root)).rejects.toMatchObject({ code: 'EXTERNAL_CATALOG_UNAVAILABLE' })
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('reads the live view in publication order and rejects stale, retired, or tampered projections', async () => {
    const fixture = await readPublishedAiPdmRoleCatalog()
    const rows = fixture.roles.map((role, displayOrder) => ({
      contract_version: fixture.contractVersion,
      application_id: fixture.applicationId,
      catalog_version: fixture.catalogVersion,
      published_at: fixture.publishedAt,
      catalog_sha256: fixture.catalogSha256,
      display_order: displayOrder,
      stable_role_id: role.stableRoleId,
      role_code: role.roleCode,
      display_name: role.displayName,
      assignable: role.assignable,
      risk: role.risk,
      subject_kind: role.subjectKind,
      recommendation_allowed: role.recommendationAllowed,
      delegation_allowed: role.delegationAllowed,
      allowed_scope_kinds: role.allowedScopeKinds,
      assignment_tier: role.assignmentTier,
      permissions: role.permissions,
      metadata: role.metadata ?? null,
      role_definition_hash: role.roleDefinitionHash,
    }))
    const live = await readPublishedAiPdmRoleCatalogFromDatabase({ query: async sql => catalogQueryResult(sql, rows) }, fixture.catalogSha256)
    const pinnedQueries: string[] = []
    await expect(readPublishedAiPdmRoleCatalogFromDatabase({ query: async (sql) => {
      pinnedQueries.push(sql)
      return catalogQueryResult(sql, rows)
    } }, fixture.catalogSha256, { localV7: true })).rejects.toMatchObject({ code: 'EXTERNAL_CATALOG_STALE' })
    expect(pinnedQueries).toHaveLength(1)
    expect(pinnedQueries[0]).toContain('FROM ai_pdm_contract.v_application_role_catalog_v2')
    expect(live.roles.map((role) => role.stableRoleId)).toEqual(fixture.roles.map((role) => role.stableRoleId))
    expect(live.roles.find((role) => role.roleCode === 'system_admin')).toMatchObject({ stableRoleId: 'role-system-admin', assignable: true, risk: 'critical', subjectKind: 'principal', assignmentTier: 'cross_app_override', recommendationAllowed: false, delegationAllowed: false, allowedScopeKinds: ['global'] })
    const reorderedJsonb = (value: unknown): unknown => Array.isArray(value)
      ? value.map(reorderedJsonb)
      : value && typeof value === 'object'
        ? Object.fromEntries(Object.entries(value).reverse().map(([key, item]) => [key, reorderedJsonb(item)]))
        : value
    const jsonbRows = rows.map((row) => ({ ...row,
      permissions: reorderedJsonb(row.permissions), metadata: reorderedJsonb(row.metadata) }))
    await expect(readPublishedAiPdmRoleCatalogFromDatabase({ query: async sql => catalogQueryResult(sql, jsonbRows) }))
      .resolves.toMatchObject({ catalogSha256: fixture.catalogSha256 })
    await expect(readPublishedAiPdmRoleCatalogFromDatabase({ query: async sql => catalogQueryResult(sql, jsonbRows.map((row, index) =>
      index === 0 ? { ...row, permissions: [{ code: 'unauthorized.permission', kind: 'action', allowed: true }] } : row)) }))
      .rejects.toMatchObject({ code: 'EXTERNAL_CATALOG_INVALID' })
    await expect(readPublishedAiPdmRoleCatalogFromDatabase({ query: async sql => catalogQueryResult(sql, []) })).rejects.toMatchObject({ code: 'EXTERNAL_CATALOG_UNAVAILABLE' })
    await expect(readPublishedAiPdmRoleCatalogFromDatabase({ query: async sql => catalogQueryResult(sql, rows.map((row) => ({ ...row, catalog_version: 'ai-pdm.role-catalog.retired.v1' }))) })).rejects.toMatchObject({ code: 'EXTERNAL_CATALOG_STALE' })
    await expect(readPublishedAiPdmRoleCatalogFromDatabase({ query: async sql => catalogQueryResult(sql, rows.map((row, index) => index === 0 ? { ...row, display_name: 'tampered' } : row)) })).rejects.toMatchObject({ code: 'EXTERNAL_CATALOG_INVALID' })
  })
})

// aiPdmRoleCatalogRepository.v7
const version = 'ai-pdm.role-catalog.2026-10-10.v7'
const hash = '4d624b16a58299a78bc3bac4b7f39f261ec2ba34ae604f06ed7cdb7a078e01f9'

async function publishedRows() {
  const fixture = JSON.parse(await readFile(resolve('config/catalogs/ai-pdm-role-catalog.v7.json'), 'utf8'))
  return fixture.roles.map((role: Record<string, unknown>, index: number) => ({
    contract_version: fixture.contractVersion, application_id: fixture.applicationId,
    catalog_version: fixture.catalogVersion, published_at: fixture.publishedAt,
    catalog_sha256: fixture.catalogSha256, display_order: index,
    stable_role_id: role.stableRoleId, role_code: role.roleCode,
    display_name: role.displayName, assignable: role.assignable, risk: role.risk,
    subject_kind: role.subjectKind, recommendation_allowed: role.recommendationAllowed,
    delegation_allowed: role.delegationAllowed, allowed_scope_kinds: role.allowedScopeKinds,
    assignment_tier: role.assignmentTier, permissions: role.permissions,
    metadata: role.metadata ?? null, role_definition_hash: role.roleDefinitionHash,
  }))
}

describe('DEV-057 active AI-PDM v7 catalog compatibility', () => {
  it('accepts the exact producer publication and exposes RD drawings without approval authority', async () => {
    const rows = await publishedRows()
    const catalog = await readPublishedAiPdmRoleCatalogFromDatabase({ query: async sql => catalogQueryResult(sql, rows) }, hash)
    expect(catalog).toMatchObject({ catalogVersion: version, catalogSha256: hash })
    expect(catalog.roles).toHaveLength(9)
    const rd = catalog.roles.find(role => role.roleCode === 'rd')!
    expect(rd.permissions).toContainEqual({ code: 'numbering.drawings.view', kind: 'page', allowed: true })
    expect(rd.permissions.some(permission => permission.code === 'approval.request.decide' && permission.allowed)).toBe(false)
  })

  it.each(['v5', 'v6', 'v7'] as const)('retains the exact approved %s snapshot', async (suffix) => {
    const versions = { v5: 'ai-pdm.role-catalog.2026-09-28.v5', v6: 'ai-pdm.role-catalog.2026-10-05.v6', v7: version } as const
    const catalog = await readPublishedAiPdmRoleCatalog(process.cwd(), versions[suffix])
    expect(catalog.catalogVersion).toBe(versions[suffix])
  })

  it.each(['hash', 'permission', 'identity', 'order', 'publication'] as const)('rejects v7 %s drift', async (field) => {
    const rows = await publishedRows()
    if (field === 'hash') rows[0].catalog_sha256 = '0'.repeat(64)
    if (field === 'permission') rows[0].permissions = [{ code: 'approval.request.decide', kind: 'action', allowed: true }]
    if (field === 'identity') rows[0].subject_kind = 'principal'
    if (field === 'order') rows[0].display_order = 2
    if (field === 'publication') rows[0].published_at = '2026-10-11T00:00:00.000Z'
    await expect(readPublishedAiPdmRoleCatalogFromDatabase({ query: async sql => catalogQueryResult(sql, rows) })).rejects.toMatchObject({ code: 'EXTERNAL_CATALOG_INVALID' })
  })

  it('rejects an unapproved publication and a stale caller hash without fallback', async () => {
    const rows = await publishedRows()
    await expect(readPublishedAiPdmRoleCatalogFromDatabase({ query: async sql => catalogQueryResult(sql, rows) }, '0'.repeat(64))).rejects.toMatchObject({ code: 'EXTERNAL_CATALOG_STALE' })
    await expect(readPublishedAiPdmRoleCatalogFromDatabase({ query: async sql => catalogQueryResult(sql, rows.map(row => ({ ...row, catalog_version: 'ai-pdm.role-catalog.unapproved.v8' }))) })).rejects.toMatchObject({ code: 'EXTERNAL_CATALOG_STALE' })
    await expect(readPublishedAiPdmRoleCatalogFromDatabase({ query: async () => { throw Error('dependency unavailable') } })).rejects.toMatchObject({ code: 'EXTERNAL_CATALOG_UNAVAILABLE' })
  })
})
