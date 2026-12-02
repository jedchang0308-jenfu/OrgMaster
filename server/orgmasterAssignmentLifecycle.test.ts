import { createServer } from 'node:http'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { createOrgmasterGovernanceMiddleware } from './orgmasterGovernanceApi'
import { ensureGovernanceStore, readGovernanceStore, getGovernancePaths, loadOrganizationSource, publishGovernance } from './orgmasterGovernanceStore'
import { writeSyntheticWorkspaceFixture } from './syntheticWorkspaceFixture'
import { issuerFingerprintSha256, principalFingerprintSha256 } from '../src/governance/identityAdmission'

it('publishes restore/remove through managed CAS, audit, idempotent replay and persistent readback', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orgmaster-assignment-lifecycle-'))
  await writeSyntheticWorkspaceFixture(root)
  const seeded=await ensureGovernanceStore(root), source=await loadOrganizationSource(root)
  const actor={principalId:'dev-principal-local-admin',employeeId:'employee-shijie',issuer:'urn:orgmaster:dev',subject:'local-admin',bootstrap:true}
  const role={id:'role-research',applicationId:'orgmaster' as const,code:'research',name:'研發人員',status:'active' as const,systemDefined:false}
  const value={id:'restore-target',employeeId:actor.employeeId,applicationId:'orgmaster' as const,roleId:role.id,roleCodeSnapshot:role.code,roleNameSnapshot:role.name,catalogVersion:null,scope:{kind:'global' as const},status:'revoked' as const,validFrom:'2026-01-01T00:00:00Z',validTo:null,effectState:'orgmaster-enforced' as const}
  const draft=seeded.document.draft
  draft.applicationRoles.push(role)
  draft.identityLinks=[{id:'operator-link',principalId:actor.principalId,employeeId:actor.employeeId,issuer:actor.issuer,subject:actor.subject,status:'active',validFrom:value.validFrom,validTo:null}]
  draft.principalAdmissions=[{id:'operator-admission',identityLinkId:'operator-link',accountType:'human_personal',status:'active',sharedRetirementState:'not_applicable',principalFingerprintSha256:principalFingerprintSha256(actor.issuer,actor.subject),issuerFingerprintSha256:issuerFingerprintSha256(actor.issuer),evidenceRefSha256:'a'.repeat(64),recordedAt:new Date().toISOString()}]
  const metadata={basis:'manual' as const,subjectKind:'employee' as const,targetPrincipalId:null,sources:[],metadata:{sponsorEmployeeId:null,reviewDueAt:null},createdByPrincipalId:actor.principalId,createdReason:'fixture'}
  draft.roleAssignments=[{...value,...metadata,id:'operator-admin',roleId:'role-orgmaster-admin',roleCodeSnapshot:'orgmaster_admin',roleNameSnapshot:'OrgMaster 管理者',status:'active'},{...value,...metadata}]
  await writeFile(getGovernancePaths(root).current,JSON.stringify(seeded.document))
  const initial=await readGovernanceStore(root)
  await publishGovernance(root,initial.revision,'fixture-publication','fixture',source.workspaceVersionId,actor)
  const middleware = createOrgmasterGovernanceMiddleware(root, true)
  const server = createServer((request, response) => middleware(request, response, () => { response.statusCode = 404; response.end() }))
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as { port: number }).port
  const origin = `http://127.0.0.1:${port}/api/orgmaster/governance`
  const headers = { 'content-type': 'application/json', cookie: 'orgmaster_dev_profile=administrator' }
  let revision = (await readGovernanceStore(root)).revision
  const request = async (command: unknown, expectedRevision = revision, requestHeaders: Record<string, string> = headers) => {
    const response = await fetch(origin + '/draft', { method: 'PATCH', headers: requestHeaders, body: JSON.stringify({ expectedRevision, command }) })
    const body = await response.json()
    if (response.ok) revision = body.revision
    return { response, body }
  }
  try {
    const frozen = await readGovernanceStore(root)
    const restore = { type: 'RESTORE_ROLE_ASSIGNMENT', id: value.id, commandId: 'restore', reason: '啟用指派' }
    expect((await request(restore, revision, { 'content-type': 'application/json', cookie: 'orgmaster_dev_profile=employee' })).response.status).toBe(403)
    const stale=await request(restore,'stale')
    expect(stale.response.status,JSON.stringify(stale.body)).toBe(409)
    const restoreExpectedRevision = revision
    const result = await request(restore, restoreExpectedRevision)
    expect(result.response.status).toBe(200)
    expect(result.body.document.draft.roleAssignments.find((row:{id:string})=>row.id===value.id)).toEqual({ ...frozen.document.draft.roleAssignments.find(row=>row.id===value.id), status: 'active' })
    expect((await request(restore, restoreExpectedRevision)).body.status).toBe('replayed')
    const remove = { type: 'REMOVE_ROLE_ASSIGNMENT', id: value.id, commandId: 'remove', reason: '刪除指派' }
    expect((await request(remove)).response.status).toBe(422)
    expect((await request({ type: 'REVOKE_ROLE_ASSIGNMENT', id: value.id, commandId: 'revoke', reason: '撤銷指派' })).response.status).toBe(200)
    const removeExpectedRevision = revision
    expect((await request(remove, removeExpectedRevision)).response.status).toBe(200)
    expect((await request(remove, removeExpectedRevision)).body.status).toBe('replayed')
    expect((await request({ ...remove, reason: 'conflicting command reuse' })).response.status).toBe(409)
    const persisted = await readGovernanceStore(root)
    expect(persisted.document.draft.roleAssignments.map(row=>row.id)).toEqual(['operator-admin'])
    expect(persisted.document.publishedVersions.length).toBe(frozen.document.publishedVersions.length+3)
    expect(persisted.document.publishedVersions.at(-1)!.policy.roleAssignments.map(row=>row.id)).toEqual(['operator-admin'])
    expect(persisted.document.activePolicyVersionId).toBe(persisted.document.publishedVersions.at(-1)!.id)
    expect(persisted.document.auditEvents.filter(event => event.commandId === 'restore')).toHaveLength(1)
    expect(persisted.document.auditEvents.filter(event => event.commandId === 'remove')).toHaveLength(1)
    expect(persisted.document.auditEvents.at(-1)).toMatchObject({ entityId: value.id, action: 'REMOVE_ROLE_ASSIGNMENT', actorPrincipalId: 'dev-principal-local-admin' })
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    await rm(root, { recursive: true, force: true })
  }
})
