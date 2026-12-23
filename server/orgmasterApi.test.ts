import { bindActiveFixture } from './effectiveGovernance.fixture'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createOrgDocumentFile } from '../src/documentStorage'
import { screenshotOrganizationState } from '../src/screenshotData'
import { getOrgMasterDocumentPaths, readStoredDocument, writeStoredDocument, createOrgmasterApiMiddleware } from './orgmasterApi'
import * as workspaceStore from './orgmasterWorkspaceStore'
import * as governanceStore from './orgmasterGovernanceStore'
import * as persistence from './orgmasterPersistenceRepository'
import { setVerifiedRequestIdentity } from './orgmasterRequestIdentity'
import type { OrgmasterSession } from './orgmasterSessionRepository'
import { createSeedDocumentV2 } from '../src/governance/migrateGovernanceV1ToV2'
import { migrateGovernanceV2ToV3 } from '../src/governance/migrateGovernanceV2ToV3'
import { administrationFixture } from '../src/governance/administration.fixtures'

const temporaryRoots: string[] = []

async function temporaryRoot() {
  const root = await mkdtemp(join(tmpdir(), 'orgmaster-dev019-'))
  temporaryRoots.push(root)
  return root
}

afterEach(async () => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  await Promise.all(temporaryRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

function principalSession(): OrgmasterSession {
  return {
    id: 'session-1', identityIssuer: 'urn:test', identitySubject: 'subject-1', principalId: 'principal-verified', employeeId: 'employee-1',
    authEpoch: 0, sessionSchemaVersion: 2, epochKind: 'principal', principalAuthEpoch: 0,
    issuedAt: '2026-10-05T00:00:00.000Z', authenticatedAt: '2026-10-05T00:00:00.000Z', expiresAt: '2026-10-05T08:00:00.000Z',
    revokedAt: null, assuranceLevel: 'aal1',
  }
}

function publishedWorkspaceRole({ write = false, validTo = null }: { write?: boolean; validTo?: string | null } = {}) {
  const document = migrateGovernanceV2ToV3(createSeedDocumentV2('2026-10-05T00:00:00.000Z'), 'fixture')
  const role = { id: 'role-workspace-reader', applicationId: 'orgmaster', code: 'workspace_reader',
    name: 'Workspace reader', status: 'active' as const, systemDefined: false }
  const policy = structuredClone(document.draft)
  policy.applicationRoles.push(role)
  policy.roleAssignments.push({
    id: 'workspace-grant', applicationId: 'orgmaster', roleId: role.id,
    roleCodeSnapshot: role.code, roleNameSnapshot: role.name, catalogVersion: null,
    employeeId: 'employee-1', scope: { kind: 'global' }, status: 'active',
    validFrom: '2026-10-05T00:00:00.000Z', validTo, effectState: 'orgmaster-enforced',
    subjectKind: 'principal', targetPrincipalId: 'principal-verified', basis: 'manual',
  } as typeof policy.roleAssignments[number])
  if (write) policy.rolePermissionGrants.push({
    id: 'workspace-write-grant', roleId: role.id, permissionId: 'permission-orgmaster-governance-manage', effect: 'allow',
  })
  document.activePolicyVersionId = 'published'
  document.publishedVersions.push({
    id: 'published', kind: 'assignment-governance-v3', policy,
    publishedAt:'2026-01-01T00:00:00.000Z', publishedByPrincipalId:'principal-fixture',
    externalRoleCatalogs:[], effectState:'not-synchronized',
    organizationSnapshot: { workspaceVersionId: 'workspace', workspaceRevision: 'revision' },
  } as typeof document.publishedVersions[number])
  return { document } as Awaited<ReturnType<typeof governanceStore.readStoredGovernanceDocument>>
}

async function withPersistenceMode<T>(mode: 'local-json' | 'cloud-sql', run: () => Promise<T>) {
  const previous = process.env.ORGMASTER_PERSISTENCE_MODE
  process.env.ORGMASTER_PERSISTENCE_MODE = mode
  try {
    return await run()
  } finally {
    if (previous === undefined) delete process.env.ORGMASTER_PERSISTENCE_MODE
    else process.env.ORGMASTER_PERSISTENCE_MODE = previous
  }
}

async function dispatchWorkspaceRequest(method: string, url: string, body: Record<string, unknown>, session?: OrgmasterSession, compressed?: Buffer, root?: string, headers: Record<string,string> = {}, received = new Headers()) {
  const request = new PassThrough() as PassThrough & IncomingMessage
  request.method = method
  request.url = url
  request.headers = compressed ? { ...headers, 'content-encoding': 'gzip' } : headers
  if (session) setVerifiedRequestIdentity(request, session)
  let complete!: (result: { statusCode: number; body: string }) => void
  const completed = new Promise<{ statusCode: number; body: string }>((resolve) => { complete = resolve })
  const response = {
    statusCode: 0,
    writableEnded: false,
    setHeader: (name: string, value: string) => received.set(name, value),
    end(body?: string | Buffer) {
      this.writableEnded = true
      complete({ statusCode: this.statusCode, body: String(body ?? '') })
    },
  } as unknown as ServerResponse
  createOrgmasterApiMiddleware(root)(request, response, () => { throw new Error('Unexpected middleware continuation') })
  request.end(compressed ?? JSON.stringify(body))
  return completed
}

describe('OrgMaster local document file compatibility', () => {
  it('reads V2, writes V6, and preserves the V2 bytes', async () => {
    const root = await temporaryRoot()
    const paths = getOrgMasterDocumentPaths(root)
    await mkdir(dirname(paths.v2), { recursive: true })
    const stateV2 = Object.fromEntries(
      Object.entries(screenshotOrganizationState).filter(([key]) => key !== 'roleCombinationRiskRules'),
    )
    const rawV2 = `${JSON.stringify({
      app: 'OrgMaster',
      version: 2,
      kind: 'document',
      savedAt: '2026-08-15T00:00:00.000Z',
      state: stateV2,
    }, null, 2)}\n`
    await writeFile(paths.v2, rawV2, 'utf8')

    const loaded = await readStoredDocument(root)
    expect(loaded.document).toMatchObject({ version: 7, state: { roleCombinationRiskRules: [], duties: [], dutyPositionRelations: [], processes: [], processNodes: [], processEdges: [], processNodeDutyLinks: [], organizationLayout: { mode: 'tree' } } })
    await writeStoredDocument(loaded.document, root)
    expect(JSON.parse(await readFile(paths.v7, 'utf8'))).toMatchObject({ version: 7 })
    expect(await readFile(paths.v2, 'utf8')).toBe(rawV2)
  })

  it('does not fall back to a valid V2 file when newer V3 exists but is malformed', async () => {
    const root = await temporaryRoot()
    const paths = getOrgMasterDocumentPaths(root)
    await mkdir(dirname(paths.v2), { recursive: true })
    const v2State = Object.fromEntries(
      Object.entries(screenshotOrganizationState).filter(([key]) => key !== 'roleCombinationRiskRules'),
    )
    await writeFile(paths.v2, JSON.stringify({
      app: 'OrgMaster', version: 2, kind: 'document', savedAt: 'now', state: v2State,
    }), 'utf8')
    await writeFile(paths.v3, '{"app":"OrgMaster","version":3', 'utf8')

    await expect(readStoredDocument(root)).rejects.toBeTruthy()
  })

  it('round-trips an explicit V6 document through the V6 path', async () => {
    const root = await temporaryRoot()
    const document = createOrgDocumentFile(screenshotOrganizationState, 'document', '2026-08-15T00:00:00.000Z')
    const stored = await writeStoredDocument(document, root)
    expect(stored.document).toEqual(document)
  })
})

describe('workspace writer actor plumbing', () => {
  it('binds the creation nonce and index reader to the verified actor, ignoring forged body actor metadata', async () => {
    const fixture = publishedWorkspaceRole({ write: true })
    vi.spyOn(governanceStore, 'readStoredGovernanceDocument').mockResolvedValue(fixture)
    vi.spyOn(persistence, 'readCurrentGovernanceArtifact').mockResolvedValue({ payload: { ...bindActiveFixture(fixture.document) }, revision: 'a'.repeat(64) })
    vi.spyOn(persistence, 'withPersistenceTransaction').mockImplementation(run => run())
    vi.spyOn(workspaceStore, 'getWorkspaceIndex').mockResolvedValue({ versions: [] } as never)
    const create = vi.spyOn(workspaceStore, 'createWorkspaceDraft').mockResolvedValue({ workspace: {} as never, createdVersionId: 'draft-1' })
    const requestId = 'd08bd703-d0a2-4fca-b811-84ccac30dfdc'
    await withPersistenceMode('cloud-sql', async () => {
      expect((await dispatchWorkspaceRequest('POST', '/api/orgmaster/workspace/versions', {
        sourceVersionId: 'current-1', name: 'Draft A', expectedManifestRevision: 'manifest-1', creationRequestId: requestId,
        actorPrincipalId: 'forged', createdByPrincipalId: 'forged',
      }, principalSession())).statusCode).toBe(201)
      const index = await dispatchWorkspaceRequest('GET', '/api/orgmaster/workspace', {}, principalSession())
      expect(JSON.parse(index.body).actorPrincipalId).toBe('principal-verified')
    })
    expect(create).toHaveBeenCalledWith(process.cwd(), 'current-1', 'Draft A', 'manifest-1', 'principal-verified', requestId)
  })
  it('uses only the verified Principal for cloud-SQL create, save, and metadata actions', async () => {
    vi.spyOn(governanceStore, 'readStoredGovernanceDocument').mockResolvedValue(publishedWorkspaceRole({ write: true }))
    vi.spyOn(persistence, 'withPersistenceTransaction').mockImplementation(run => run())
    const create = vi.spyOn(workspaceStore, 'createWorkspaceDraft').mockResolvedValue({ workspace: {} as never, createdVersionId: 'draft-1' })
    const save = vi.spyOn(workspaceStore, 'saveWorkspaceVersion').mockResolvedValue({ version: { revision: 'revision-next' }, document: createOrgDocumentFile(screenshotOrganizationState, 'document') } as never)
    const update = vi.spyOn(workspaceStore, 'updateWorkspaceEntry').mockResolvedValue({} as never)

    await withPersistenceMode('cloud-sql', async () => {
      const created = await dispatchWorkspaceRequest('POST', '/api/orgmaster/workspace/versions', {
        sourceVersionId: 'current-1', name: 'Draft A', expectedManifestRevision: 'manifest-1', actorPrincipalId: 'forged', updatedBy: 'forged',
      }, principalSession())
      const saved = await dispatchWorkspaceRequest('PUT', '/api/orgmaster/workspace/versions/current-1', {
        document: {}, expectedVersionRevision: 'version-1', mode: 'current-maintenance', actorPrincipalId: 'forged',
      }, principalSession())
      const renamed = await dispatchWorkspaceRequest('PATCH', '/api/orgmaster/workspace/versions/draft-1', {
        action: 'rename', name: 'Draft B', expectedManifestRevision: 'manifest-2', updatedBy: 'forged',
      }, principalSession())

      expect(created.statusCode).toBe(201)
      expect(saved.statusCode).toBe(200)
      expect(renamed.statusCode).toBe(200)
    })

    expect(create).toHaveBeenCalledWith(process.cwd(), 'current-1', 'Draft A', 'manifest-1', 'principal-verified')
    expect(save).toHaveBeenCalledWith(process.cwd(), 'current-1', {}, 'version-1', 'current-maintenance', 'principal-verified')
    expect(update).toHaveBeenCalledWith(process.cwd(), 'draft-1', 'rename', 'Draft B', 'manifest-2', 'principal-verified')
  })

  it('reads as a temporary viewer, rejects writes before the store, and refuses the same session at expiry', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-05T00:05:00.000Z'))
    const deadline = '2026-10-05T00:10:00.000Z'
    const fixture = publishedWorkspaceRole({ validTo: deadline })
    vi.spyOn(governanceStore, 'readStoredGovernanceDocument').mockResolvedValue(fixture)
    const readAuthority = vi.spyOn(persistence, 'readCurrentGovernanceArtifact').mockResolvedValue({
      payload: { ...bindActiveFixture(fixture.document) }, revision: 'a'.repeat(64),
    })
    const index = vi.spyOn(workspaceStore, 'getWorkspaceIndex').mockResolvedValue({ currentVersionId: 'current-1' } as never)
    const read = vi.spyOn(workspaceStore, 'getWorkspaceVersion').mockResolvedValue({ version: { revision: 'current' }, document: createOrgDocumentFile(screenshotOrganizationState, 'document') } as never)
    const create = vi.spyOn(workspaceStore, 'createWorkspaceDraft')
    const save = vi.spyOn(workspaceStore, 'saveWorkspaceVersion')
    const update = vi.spyOn(workspaceStore, 'updateWorkspaceEntry')
    const session = principalSession()
    const path = '/api/orgmaster/workspace'

    await withPersistenceMode('cloud-sql', async () => {
      expect((await dispatchWorkspaceRequest('GET', path, {}, session)).statusCode).toBe(200)
      expect((await dispatchWorkspaceRequest('GET', path + '/versions/current-1', {}, session)).statusCode).toBe(200)
      for (const [method, resource] of [['POST', '/versions'], ['PUT', '/versions/current-1'], ['PATCH', '/versions/current-1']]) {
        expect(await dispatchWorkspaceRequest(method, path + resource, {}, session))
          .toMatchObject({ statusCode: 403, body: expect.stringContaining('WORKSPACE_WRITE_FORBIDDEN') })
      }
      vi.setSystemTime(new Date(deadline))
      expect(await dispatchWorkspaceRequest('GET', path, {}, session))
        .toMatchObject({ statusCode: 403, body: expect.stringContaining('WORKSPACE_ACCESS_FORBIDDEN') })
      expect((await dispatchWorkspaceRequest('GET', path + '/versions/current-1', {}, session)).statusCode).toBe(403)
      readAuthority.mockRejectedValueOnce(new Error('authority unavailable'))
      expect((await dispatchWorkspaceRequest('GET', path, {}, session)).statusCode).toBe(503)
    })
    expect(index).toHaveBeenCalledTimes(1)
    expect(read).toHaveBeenCalledTimes(1)
    expect(create).not.toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
  })

  it('opens the workspace for a verified platform-only administrator', async () => {
    const fixture = publishedWorkspaceRole()
    const version = fixture.document.publishedVersions[0]
    if (version.kind !== 'assignment-governance-v3') throw Error('fixture')
    version.policy.roleAssignments = []
    const administration = structuredClone(administrationFixture().policy.administration!)
    administration.grants = administration.grants.filter(grant => grant.applicationId === null)
    administration.grants[0].principalId = 'principal-verified'
    administration.grants[0].employeeId = 'employee-1'
    version.policy.administration = administration
    vi.spyOn(persistence, 'readCurrentGovernanceArtifact').mockResolvedValue({ payload: { ...bindActiveFixture(fixture.document) }, revision: 'a'.repeat(64) })
    const readIndex = vi.spyOn(workspaceStore, 'getWorkspaceIndex').mockResolvedValue({ currentVersionId: 'current-1' } as never)
    const readVersion = vi.spyOn(workspaceStore, 'getWorkspaceVersion').mockResolvedValue({ version: { revision: 'current' }, document: createOrgDocumentFile(screenshotOrganizationState, 'document') } as never)
    await withPersistenceMode('cloud-sql', async () => {
      expect(await dispatchWorkspaceRequest('GET', '/api/orgmaster/workspace', {}, principalSession()))
        .toMatchObject({ statusCode: 200 })
      expect(await dispatchWorkspaceRequest('GET', '/api/orgmaster/workspace/versions/current-1', {}, principalSession()))
        .toMatchObject({ statusCode: 200 })
    })
    expect(readIndex).toHaveBeenCalled()
    expect(readVersion).toHaveBeenCalled()
  })

  it('rejects an in-flight write when the final authority check no longer allows it', async () => {
    vi.spyOn(persistence, 'withPersistenceTransaction').mockImplementation(run => run())
    vi.spyOn(governanceStore, 'readStoredGovernanceDocument')
      .mockResolvedValueOnce(publishedWorkspaceRole({ write: true }))
      .mockResolvedValueOnce(publishedWorkspaceRole())
    vi.spyOn(workspaceStore, 'saveWorkspaceVersion').mockResolvedValue({ version: { revision: 'pending' } } as never)
    await withPersistenceMode('cloud-sql', async () => {
      expect(await dispatchWorkspaceRequest('PUT', '/api/orgmaster/workspace/versions/current-1', {}, principalSession()))
        .toMatchObject({ statusCode: 403, body: expect.stringContaining('WORKSPACE_WRITE_FORBIDDEN') })
    })
  })

  it('rejects cloud-SQL writes without a verified human Principal before calling the store', async () => {
    const create = vi.spyOn(workspaceStore, 'createWorkspaceDraft')
    const developmentSession = { ...principalSession(), sessionSchemaVersion: 1 as const, epochKind: 'provider_pair' as const, principalAuthEpoch: null }

    await withPersistenceMode('cloud-sql', async () => {
      const missing = await dispatchWorkspaceRequest('POST', '/api/orgmaster/workspace/versions', {
        sourceVersionId: 'current-1', name: 'Draft A', expectedManifestRevision: 'manifest-1', actorPrincipalId: 'forged',
      })
      const development = await dispatchWorkspaceRequest('POST', '/api/orgmaster/workspace/versions', {
        sourceVersionId: 'current-1', name: 'Draft A', expectedManifestRevision: 'manifest-1', actorPrincipalId: 'forged',
      }, developmentSession)
      expect(missing).toMatchObject({ statusCode: 401, body: expect.stringContaining('WORKSPACE_ACTOR_REQUIRED') })
      expect(development).toMatchObject({ statusCode: 401, body: expect.stringContaining('WORKSPACE_ACTOR_REQUIRED') })
    })

    expect(create).not.toHaveBeenCalled()
  })

  it('keeps standalone local-JSON API calls actorless and ignores body actor fields', async () => {
    const create = vi.spyOn(workspaceStore, 'createWorkspaceDraft').mockResolvedValue({ workspace: {} as never, createdVersionId: 'draft-1' })

    await withPersistenceMode('local-json', async () => {
      const result = await dispatchWorkspaceRequest('POST', '/api/orgmaster/workspace/versions', {
        sourceVersionId: 'current-1', name: 'Draft A', expectedManifestRevision: 'manifest-1', actorPrincipalId: 'forged', updatedBy: 'forged',
      })
      expect(result.statusCode).toBe(201)
    })

    expect(create).toHaveBeenCalledWith(process.cwd(), 'current-1', 'Draft A', 'manifest-1', undefined)
  })
})

it('checks gzip decoding, revision conflicts and authorization on the ordinary workspace PUT path', async () => {
  const path = await temporaryRoot()
  const api = '/api/orgmaster/workspace'
  const version = api + '/versions/'
  await withPersistenceMode('local-json', async () => {
    await mkdir(join(path, 'data'))
    await writeFile(getOrgMasterDocumentPaths(path).v7, JSON.stringify(createOrgDocumentFile(screenshotOrganizationState, 'document')))
    const index = JSON.parse((await dispatchWorkspaceRequest('GET', api, {}, undefined, undefined, path)).body)
    const url = version + index.currentVersionId
    const current = JSON.parse((await dispatchWorkspaceRequest('GET', url, {}, undefined, undefined, path)).body)
    expect(current.version.id).toBe(index.currentVersionId)
    const invalid = await dispatchWorkspaceRequest('PUT', url, {}, undefined, Buffer.from('bad'), path)
    expect(invalid.statusCode).toBe(400)
    const encoded = gzipSync(JSON.stringify({ document: current.document, mode: 'current-maintenance', expectedVersionRevision: 'stale' }))
    const conflict = await dispatchWorkspaceRequest('PUT', url, {}, undefined, encoded, path)
    expect(conflict.statusCode).toBe(409)
    expect(JSON.parse(conflict.body).error).toBe('VERSION_CONFLICT')
  })
  await withPersistenceMode('cloud-sql', async () => {
    const blocked = await dispatchWorkspaceRequest('PUT', version + 'current', {}, undefined, Buffer.from('bad'), path)
    expect(blocked.statusCode).toBe(401)
  })
})

it('reconstructs only under the expected revision and validates the complete workspace before saving a delta', async () => {
  const root = await temporaryRoot()
  await withPersistenceMode('local-json', async () => {
    await mkdir(join(root, 'data'))
    const api = '/api/orgmaster/workspace'
    await writeFile(getOrgMasterDocumentPaths(root).v7, JSON.stringify(createOrgDocumentFile(screenshotOrganizationState, 'document')))
    const read = async (path: string) => JSON.parse((await dispatchWorkspaceRequest('GET', path, {}, undefined, undefined, root)).body)
    const url = api + '/versions/' + (await read(api)).currentVersionId
    const before = await read(url)
    const put = (state: object) => dispatchWorkspaceRequest('PUT', url, {
      mode: 'current-maintenance', partial: 'v1', expectedVersionRevision: before.version.revision,
      delta: { ...before.document, state, savedAt: '2026-12-01T08:00:00.000Z' },
    }, undefined, undefined, root)
    expect((await put({ employees: null })).statusCode).toBe(422)
    expect((await read(url)).version.revision).toBe(before.version.revision)
    const organizationLayout = { ...before.document.state.organizationLayout, showLevelGuides: !before.document.state.organizationLayout.showLevelGuides }
    expect((await put({ organizationLayout })).statusCode).toBe(200)
    expect((await read(url)).document.state).toEqual({ ...before.document.state, organizationLayout })
    expect((await put({})).statusCode).toBe(409)
  })
})

it('binds workspace receipts to the writer and command, preserving superseded evidence without disclosing it', async () => {
  const root = await temporaryRoot()
  await withPersistenceMode('local-json', async () => {
    await mkdir(join(root, 'data'))
    await writeFile(getOrgMasterDocumentPaths(root).v7, JSON.stringify(createOrgDocumentFile(screenshotOrganizationState, 'document')))
    const index = await workspaceStore.getWorkspaceIndex(root)
    const { createdVersionId } = await workspaceStore.createWorkspaceDraft(root, index.currentVersionId, 'A09', index.manifestRevision)
    const before = await workspaceStore.getWorkspaceVersion(root, createdVersionId)
    const url = '/api/orgmaster/workspace/versions/' + createdVersionId
    // Exercise the verified-principal gate while persistence stays on disposable local files.
    vi.spyOn(persistence, 'usesCloudSqlPersistence').mockReturnValue(true)
    const session = principalSession()
    const second = { ...session, principalId: 'another-principal' }
    const access = vi.spyOn(governanceStore, 'readStoredGovernanceDocument').mockResolvedValue(publishedWorkspaceRole({ write: true }))
    const body = { document: { ...before.document, savedAt: '2026-12-10T00:00:00.000Z' }, mode: 'draft-edit', expectedVersionRevision: before.version.revision }
    const digest = createHash('sha256').update(JSON.stringify(body)).digest('hex')
    const put = (content = body) => dispatchWorkspaceRequest('PUT', url, content, session, undefined, root,
      { 'x-orgmaster-save-digest': digest, 'x-orgmaster-expected-actor': session.principalId! })
    const check = async (user = session, expected = user.principalId!) => {
      const received = new Headers()
      const response = await dispatchWorkspaceRequest('GET', url, {}, user, undefined, root,
        { 'x-orgmaster-save-check': digest, 'x-orgmaster-expected-actor': expected }, received)
      expect(response.body).not.toMatch(/saveReceipt|previousSaveReceipts/i)
      return [response.statusCode, received.get('x-orgmaster-save-confirmed'), received.get('x-orgmaster-save-superseded')]
    }
    expect((await put({ ...body, document: before.document })).statusCode).toBe(422)
    expect((await workspaceStore.getWorkspaceVersion(root, createdVersionId)).version.revision).toBe(before.version.revision)
    const writes = vi.spyOn(persistence, 'writePersistenceArtifacts')
    expect((await Promise.all([put(), put()])).map(r => r.statusCode).sort()).toEqual([200, 409])
    expect(writes).toHaveBeenCalledTimes(1)
    expect(await check()).toEqual([200, digest, null])
    access.mockResolvedValue(publishedWorkspaceRole())
    expect(await check()).toEqual([403, null, null])
    const otherPolicy = publishedWorkspaceRole({ write: true })
    const published = otherPolicy.document.publishedVersions[0]
    if (published.kind !== 'assignment-governance-v3') throw Error('fixture')
    published.policy.roleAssignments.find(a => a.id === 'workspace-grant')!.targetPrincipalId = second.principalId
    access.mockResolvedValue(otherPolicy)
    expect(await check(second, session.principalId!)).toEqual([403, null, null])
    expect(await check(second)).toEqual([200, null, null])
    const latest = await workspaceStore.getWorkspaceVersion(root, createdVersionId)
    const next = await workspaceStore.saveWorkspaceVersion(root, createdVersionId, before.document,
      latest.version.revision, 'draft-edit', second.principalId!, 'b'.repeat(64))
    expect(await check(second)).toEqual([200, null, null])
    access.mockResolvedValue(publishedWorkspaceRole({ write: true }))
    expect(await check()).toEqual([200, null, digest])
    expect((await put()).statusCode).toBe(409)
    expect((await workspaceStore.getWorkspaceVersion(root, createdVersionId)).version.revision).toBe(next.version.revision)
    expect(writes).toHaveBeenCalledTimes(2)
  })
})
