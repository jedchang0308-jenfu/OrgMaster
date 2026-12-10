import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer as createViteModuleLoader } from 'vite'

import {
  DEV013_ORGMASTER_FIXTURE_APPROVAL,
  DEV013_ORGMASTER_FIXTURE_TARGET,
  assertDev013OrgmasterFixtureEnvironment,
  buildDev013OrgmasterFixture,
  summarizeDev013OrgmasterFixture,
} from './lib/dev013-orgmaster-l3-fixture-bootstrap.mjs'

const uid = 'SyntheticUidDev013PBoth1234567890'

test('DEV-013 OrgMaster fixture is deterministic and grants both applications', () => {
  const first = buildDev013OrgmasterFixture(uid)
  const second = buildDev013OrgmasterFixture(uid)
  assert.equal(first.sourceRevision, second.sourceRevision)
  assert.deepEqual(first.artifacts.map((item) => item.artifactKey), ['orgmaster-workspace.v1.json', 'orgmaster-versions/current-dev013-p-both-v1.json', 'orgmaster-governance.v3.json'])
  const governance = first.artifacts.find((item) => item.artifactKind === 'governance').payload
  const catalog = governance.publishedVersions[0].externalRoleCatalogs[0]
  assert.equal(catalog.catalogVersion, 'ai-pdm.role-catalog.2026-10-10.v7')
  assert.equal(catalog.payloadHash, '4d624b16a58299a78bc3bac4b7f39f261ec2ba34ae604f06ed7cdb7a078e01f9')
  assert.deepEqual(catalog.sourceRefs.map(({ path, sha256 }) => [path, sha256]), [
    ['AI_PDM/config/access-control/jenfu-role-catalog.v7.json', '121ca7cd424b9d919cb9217516c0c5f6dcec3879ee389b0d676b9dd62cb0d94d'],
    ['AI_PDM/db/postgres/012_number_state_flow_phase1a.sql', 'E9E5645FA73AD0E930E13858A9E284D5ECB5E7E8BBC3ECF09A6325709F4DFCD2'],
    ['AI_PDM/db/postgres/016_number_state_flow_phase1c.sql', '6BBEB3A283171C1E99C0F2AE50661F6F1ABC0EBC23C6281DD8F6128063E0E6F5'],
  ])
  assert.deepEqual(governance.publishedVersions[0].policy.roleAssignments.map((item) => [item.applicationId, item.roleId]), [['orgmaster', 'role-orgmaster-admin'], ['ai-pdm', 'role-rd']])
  assert.equal(governance.publishedVersions[0].policy.principalAdmissions[0].accountType, 'human_personal')
})

test('DEV-013 OrgMaster fixture passes the production workspace and governance validators', async () => {
  const loader = await createViteModuleLoader({ root: process.cwd(), configFile: false, appType: 'custom', logLevel: 'silent', server: { middlewareMode: true } })
  try {
    const [{ parseOrgDocument }, { validateDocumentV3 }, { syncOrgMasterSystemCatalog }] = await Promise.all([
      loader.ssrLoadModule('/src/documentStorage.ts'),
      loader.ssrLoadModule('/src/governance/validation.ts'),
      loader.ssrLoadModule('/server/orgmasterGovernanceStore.ts'),
    ])
    const fixture = buildDev013OrgmasterFixture(uid)
    const workspace = fixture.artifacts.find((item) => item.artifactKind === 'workspace-version')
    const governance = fixture.artifacts.find((item) => item.artifactKind === 'governance').payload
    const parsed = parseOrgDocument(workspace.payload)
    assert.equal(parsed.ok, true, parsed.ok ? undefined : parsed.code)
    const source = {
      workspaceVersionId: 'current-dev013-p-both-v1',
      workspaceRevision: workspace.sourceSha256,
      sourceDataAt: workspace.payload.savedAt,
      state: workspace.payload.state,
    }
    assert.deepEqual(validateDocumentV3(governance, source, governance.publishedVersions[0].externalRoleCatalogs), [])
    assert.equal(syncOrgMasterSystemCatalog(governance), governance, 'fresh fixture must pass the actual login-time system catalog check without mutation')
  } finally {
    await loader.close()
  }
})

test('DEV-013 OrgMaster fixture environment is exact-target and fail closed', () => {
  const env = {
    DEV013_L3_FIXTURE_APPROVAL: DEV013_ORGMASTER_FIXTURE_APPROVAL,
    DEV013_TARGET_PROJECT_ID: DEV013_ORGMASTER_FIXTURE_TARGET.projectId,
    DEV013_TARGET_REGION: DEV013_ORGMASTER_FIXTURE_TARGET.region,
    DEV013_TARGET_CLOUD_SQL_INSTANCE: DEV013_ORGMASTER_FIXTURE_TARGET.cloudSqlInstance,
    DEV013_TARGET_DATABASE: DEV013_ORGMASTER_FIXTURE_TARGET.database,
    DEV013_DATABASE_USER: DEV013_ORGMASTER_FIXTURE_TARGET.databaseUser,
    DEV013_FIXTURE_FIREBASE_UID: uid,
  }
  assert.equal(assertDev013OrgmasterFixtureEnvironment(env).identitySubject, uid)
  assert.throws(() => assertDev013OrgmasterFixtureEnvironment({ ...env, DEV013_TARGET_DATABASE: 'jenfu_prod' }), /DEV013_FIXTURE_TARGET_MISMATCH/u)
})

test('DEV-013 OrgMaster receipt excludes the raw identity subject', () => {
  const fixture = buildDev013OrgmasterFixture(uid)
  const receipt = summarizeDev013OrgmasterFixture(fixture, { replayed: false, authorityVersion: 1, principalCount: 1, visibleApplications: ['ai-pdm', 'orgmaster'], effectiveRoleCount: 1 })
  assert.equal(JSON.stringify(receipt).includes(uid), false)
  assert.equal(receipt.containsRawIdentity, false)
})
