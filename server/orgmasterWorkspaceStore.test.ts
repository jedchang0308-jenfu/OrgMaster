import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { workspaceSaveReason, saveReceiptState, openWorkspace, getCurrentWorkspaceSource, getWorkspacePaths, getWorkspaceVersionPath, getWorkspaceIndex, getWorkspaceVersion, readExistingWorkspaceVersion, createWorkspaceDraft, saveWorkspaceVersion, saveWorkspaceVersionUnlocked, updateWorkspaceEntry, WorkspaceStoreError } from './orgmasterWorkspaceStore'
import * as migrationGate from './orgmasterMigrationGate'
import * as persistenceRepository from './orgmasterPersistenceRepository'
import { createOrgDocumentFile } from '../src/documentStorage'
import { createDutyMapSeed } from '../src/dutyMapSeed'
import { screenshotOrganizationState } from '../src/screenshotData'
import { validateWorkspaceIndex, validateWorkspaceVersionSummary } from '../src/versionWorkspace'

it('classifies only a single verified status transition without other edits', () => {
  const before = createOrgDocumentFile(screenshotOrganizationState, 'document')
  const next = structuredClone(before)
  const employee = next.state.employees[0]
  before.state.employees[0].status = 'active'
  employee.status = 'inactive'
  expect(workspaceSaveReason(before, next)).toBe('employee_suspended_v1')
  expect(workspaceSaveReason(next, before)).toBe('employee_reinstated_v1')
  expect(workspaceSaveReason(before, before)).toBe('workspace_version_save')
  expect(workspaceSaveReason(before, {...next, kind:'draft'})).toBe('workspace_version_save')
  employee.name += ' edited'
  expect(workspaceSaveReason(before, next)).toBe('workspace_version_save')
  next.state.employees.splice(0,1)
  expect(workspaceSaveReason(before, next)).toBe('workspace_version_save')
})

const roots: string[] = []
async function root() {
  const path = await mkdtemp(join(tmpdir(), 'orgmaster-dev020-'))
  roots.push(path)
  return path
}
afterEach(async () => { vi.restoreAllMocks(); await Promise.all(roots.splice(0).map((path) => rm(path, { recursive: true, force: true }))) })

async function withCloudSqlMode<T>(run: () => Promise<T>) {
  const previous = process.env.ORGMASTER_PERSISTENCE_MODE
  process.env.ORGMASTER_PERSISTENCE_MODE = 'cloud-sql'
  try {
    return await run()
  } finally {
    if (previous === undefined) delete process.env.ORGMASTER_PERSISTENCE_MODE
    else process.env.ORGMASTER_PERSISTENCE_MODE = previous
  }
}

describe('workspace disk store', () => {
  it('binds the last save receipt to the committed version without projecting it', async () => {
    const path = await root()
    await mkdir(join(path, 'data'), { recursive: true })
    await writeFile(join(path, 'data', 'orgmaster-document.v4.json'), JSON.stringify(createOrgDocumentFile(screenshotOrganizationState, 'document')))
    const index = await getWorkspaceIndex(path)
    const current = await getWorkspaceVersion(path, index.currentVersionId)
    const receipt = 'a'.repeat(64)
    await saveWorkspaceVersion(path, current.version.id, current.document, current.version.revision, 'current-maintenance', undefined, receipt)
    const reopened = await getWorkspaceVersion(path, current.version.id)
    expect(reopened.document).not.toHaveProperty('saveReceipt')
    expect(await saveReceiptState(path, reopened, receipt)).toBe('confirmed')
    expect(await saveReceiptState(path, current, receipt)).toBeUndefined()
    expect(await saveReceiptState(path, reopened, 'b'.repeat(64))).toBeUndefined()
    await expect(saveWorkspaceVersion(path, current.version.id, current.document, current.version.revision, 'current-maintenance')).rejects.toMatchObject({ code: 'VERSION_CONFLICT' })
  })

  it('reuses unchanged summaries and notices a document save without a manifest change', async () => {
    const path = await root()
    await mkdir(join(path, 'data'), { recursive: true })
    await writeFile(join(path, 'data', 'orgmaster-document.v4.json'), JSON.stringify(createOrgDocumentFile(screenshotOrganizationState, 'document')))
    const initial = await getWorkspaceIndex(path)
    const created = await createWorkspaceDraft(path, initial.currentVersionId, '摘要草稿', initial.manifestRevision)
    const draft = await getWorkspaceVersion(path, created.createdVersionId)
    const reader = vi.spyOn(persistenceRepository, 'readPersistenceArtifact')
    const unchanged = await getWorkspaceIndex(path)
    expect(reader.mock.calls.filter(([input]) => input.artifactKind === 'workspace-version')).toHaveLength(0)
    const changed = createOrgDocumentFile({ ...draft.document.state, departments: [...draft.document.state.departments, { id: 'summary-new', name: '跨視窗修改', parentId: null }] }, 'draft', '2026-12-11T02:00:00Z')
    const saved = await saveWorkspaceVersion(path, draft.version.id, changed, draft.version.revision, 'draft-edit')
    reader.mockClear()
    const refreshed = await getWorkspaceIndex(path)
    expect(refreshed.manifestRevision).toBe(unchanged.manifestRevision)
    expect(refreshed.versions.find(version => version.id === draft.version.id)).toMatchObject({ revision: saved.version.revision, updatedAt: changed.savedAt })
    expect(reader.mock.calls.filter(([input]) => input.artifactKind === 'workspace-version')).toHaveLength(1)
    reader.mockClear()
    await getWorkspaceIndex(path)
    expect(reader.mock.calls.filter(([input]) => input.artifactKind === 'workspace-version')).toHaveLength(0)
    await writeFile(getWorkspaceVersionPath(path, draft.version.id), '{broken-json')
    expect((await getWorkspaceIndex(path)).versions.find(version => version.id === draft.version.id)?.loadStatus).toBe('failed')
    reader.mockClear()
    expect((await getWorkspaceIndex(path)).versions.find(version => version.id === draft.version.id)?.loadStatus).toBe('failed')
    expect(reader.mock.calls.filter(([input]) => input.artifactKind === 'workspace-version')).toHaveLength(0)
  })

  it('uses one cloud snapshot for cold, unchanged, changed, renamed and damaged versions', async () => {
    const path = await root()
    await mkdir(join(path, 'data'), { recursive: true })
    await writeFile(join(path, 'data', 'orgmaster-document.v4.json'), JSON.stringify(createOrgDocumentFile(screenshotOrganizationState, 'document')))
    const initial = await getWorkspaceIndex(path)
    const created = await createWorkspaceDraft(path, initial.currentVersionId, '雲端摘要', initial.manifestRevision)
    const manifest = JSON.parse(await readFile(getWorkspacePaths(path).manifest, 'utf8'))
    const currentDocument = (await getWorkspaceVersion(path, initial.currentVersionId)).document
    const draftDocument = (await getWorkspaceVersion(path, created.createdVersionId)).document
    let draftRevision = `cloud-draft-${path}`
    let draftPayload: Record<string, unknown> = draftDocument as unknown as Record<string, unknown>
    let manifestRevision = 'manifest-cloud-1'
    const bodies: number[] = []
    const snapshot = vi.spyOn(persistenceRepository, 'readPersistenceWorkspaceSnapshot').mockImplementation(async known => {
      const versions = [
        { artifact_key: `orgmaster-versions/${initial.currentVersionId}.json`, artifact_kind: 'workspace-version', revision: `cloud-current-${path}`, payload: currentDocument as unknown as Record<string, unknown> },
        { artifact_key: `orgmaster-versions/${created.createdVersionId}.json`, artifact_kind: 'workspace-version', revision: draftRevision, payload: draftPayload },
      ].map(row => ({ ...row, payload: known.includes(row.revision) ? null : row.payload }))
      bodies.push(versions.filter(row => row.payload !== null).length)
      return [{ artifact_key: 'orgmaster-workspace.v1.json', artifact_kind: 'workspace-manifest', revision: manifestRevision, payload: manifest }, ...versions]
    })
    const reader = vi.spyOn(persistenceRepository, 'readPersistenceArtifact')
    await withCloudSqlMode(async () => {
      await getWorkspaceIndex(path)
      await getWorkspaceIndex(path)
      draftRevision += '-saved'
      draftPayload = { ...draftPayload, savedAt: '2026-12-11T03:00:00Z' }
      const saved = await getWorkspaceIndex(path)
      expect(saved.manifestRevision).toBe('manifest-cloud-1')
      expect(saved.versions.find(version => version.id === created.createdVersionId)?.updatedAt).toBe('2026-12-11T03:00:00Z')
      manifestRevision = 'manifest-cloud-2'
      Object.assign(manifest.entries[1], { name: '重新命名', status: 'archived', archivedAt: '2026-12-11T04:00:00Z' })
      expect((await getWorkspaceIndex(path)).versions[1]).toMatchObject({ name: '重新命名', status: 'archived' })
      draftRevision += '-damaged'
      draftPayload = { ...draftPayload, state: { ...draftDocument.state, employees: 'corrupt' } }
      expect((await getWorkspaceIndex(path)).versions[1]).toMatchObject({ loadStatus: 'failed', failureCode: 'VERSION_INVALID' })
      expect((await getWorkspaceIndex(path)).versions[1].loadStatus).toBe('failed')
      expect(bodies).toEqual([2, 0, 1, 0, 1, 0])
      expect(snapshot).toHaveBeenCalledTimes(6)
      expect(reader).not.toHaveBeenCalled()
    })
  })

  it('opens the preferred draft in one pass, falls back to current, and isolates large validated snapshots', async () => {
    const path = await root()
    await mkdir(join(path, 'data'))
    const file = createOrgDocumentFile(screenshotOrganizationState, 'document')
    await writeFile(join(path, 'data', 'orgmaster-document.v7.json'), JSON.stringify(file))
    const first = await getWorkspaceIndex(path)
    const draft = await createWorkspaceDraft(path, first.currentVersionId, '設備', first.manifestRevision)
    const reads = vi.spyOn(persistenceRepository, 'readPersistenceArtifact')
    const opened = await openWorkspace(path, draft.createdVersionId)
    expect(opened.index).toEqual(draft.workspace)
    expect(opened.opening?.version.id).toBe(draft.createdVersionId)
    expect(reads.mock.calls.filter(([input]) => input.artifactKind === 'workspace-version')).toHaveLength(2)
    const current = getWorkspaceVersionPath(path, first.currentVersionId)
    await writeFile(current, JSON.stringify(file) + ' '.repeat(70000))
    const recovered = await openWorkspace(path, 'missing')
    expect(recovered.opening?.version.id).toBe(first.currentVersionId)
    recovered.opening!.document.state.employees.length = 0
    reads.mockClear()
    expect((await getCurrentWorkspaceSource(path)).document.state.employees.length).toBeGreaterThan(0)
    expect(reads.mock.calls.filter(([input]) => input.artifactKind === 'workspace-version')).toHaveLength(1)
    const indexOnly = await getWorkspaceIndex(path)
    expect(indexOnly).toEqual(recovered.index)
    const cached = await getCurrentWorkspaceSource(path)
    expect(cached.document).toBe(cached.document)
    cached.document.state.employees.length = 0
    expect((await getCurrentWorkspaceSource(path)).document.state.employees.length).toBeGreaterThan(0)
    await writeFile(current, '{}' + ' '.repeat(70000))
    const invalid = await openWorkspace(path, '*')
    expect(invalid.opening).toBeUndefined()
    expect(invalid.index.versions.find(item => item.id === first.currentVersionId)?.loadStatus).toBe('failed')
  })

  it('reads one manifest and gates once for the whole index, with at most two version reads in flight', async () => {
    const path = await root()
    await mkdir(join(path, 'data'))
    await writeFile(join(path, 'data', 'orgmaster-document.v4.json'), JSON.stringify(createOrgDocumentFile(screenshotOrganizationState, 'document')))
    let index = await getWorkspaceIndex(path)
    for (const name of ['A', 'B', 'C']) {
      index = (await createWorkspaceDraft(path, index.currentVersionId, name, index.manifestRevision)).workspace
    }
    const assertAllowed = vi.spyOn(migrationGate, 'assertMigrationWritesAllowed')
    const exists = vi.spyOn(persistenceRepository, 'persistenceArtifactExists')
    const read = persistenceRepository.readPersistenceArtifact
    let active = 0
    let peak = 0
    const reads = vi.spyOn(persistenceRepository, 'readPersistenceArtifact').mockImplementation(async input => {
      if (input.artifactKind !== 'workspace-version') return read(input)
      peak = Math.max(peak, ++active)
      try { return await read(input) } finally { --active }
    })
    // Force a cold local summary read even if a previous request primed one.
    for (const version of index.versions) {
      const file = getWorkspaceVersionPath(path, version.id)
      await utimes(file, 1, 1)
    }
    expect(await getWorkspaceIndex(path)).toEqual(index)
    expect(assertAllowed).toHaveBeenCalledTimes(1)
    expect(exists).not.toHaveBeenCalled()
    expect(reads.mock.calls.map(([input]) => input.artifactKind)).toEqual(['workspace-manifest', ...index.versions.map(() => 'workspace-version')])
    expect(peak).toBeGreaterThan(0)
    expect(peak).toBeLessThanOrEqual(2)

    reads.mockClear()
    const archived = await updateWorkspaceEntry(path, index.versions[1].id, 'archive', undefined, index.manifestRevision)
    expect(reads.mock.calls.filter(([input]) => input.artifactKind === 'workspace-manifest')).toHaveLength(1)
    expect(await getWorkspaceIndex(path)).toEqual(archived)
  })

  it('blocks the whole index before any artifact read during migration; an advisory read never initializes a missing workspace', async () => {
    const path = await root()
    await mkdir(join(path, 'data'))
    await writeFile(join(path, 'data', 'orgmaster-document.v4.json'), JSON.stringify(createOrgDocumentFile(screenshotOrganizationState, 'document')))
    await expect(readExistingWorkspaceVersion(path, 'current')).rejects.toMatchObject({ code: 'ENOENT' })
    await expect(readFile(getWorkspacePaths(path).manifest)).rejects.toMatchObject({ code: 'ENOENT' })
    await writeFile(migrationGate.migrationSentinelPath(path), '{}')
    const reads = vi.spyOn(persistenceRepository, 'readPersistenceArtifact')
    await expect(getWorkspaceIndex(path)).rejects.toMatchObject({ code: 'EMPLOYEE_REKEY_IN_PROGRESS' })
    expect(reads).not.toHaveBeenCalled()
  })
  it('preserves the map when an older editor saves a document without its optional field', async () => {
    const path = await root()
    const legacyPath = getWorkspacePaths(path).manifest.replace('orgmaster-workspace.v1.json', 'orgmaster-document.v4.json')
    await mkdir(join(path, 'data'), { recursive: true })
    await writeFile(legacyPath, JSON.stringify(createOrgDocumentFile(screenshotOrganizationState, 'document')), 'utf8')
    const index = await getWorkspaceIndex(path)
    const created = await createWorkspaceDraft(path, index.currentVersionId, '職掌規劃相容', index.manifestRevision)
    const draft = await getWorkspaceVersion(path, created.createdVersionId)
    const seeded = await saveWorkspaceVersion(path, draft.version.id, createOrgDocumentFile(createDutyMapSeed(draft.document.state), 'draft'), draft.version.revision, 'draft-edit')
    const oldClientDocument = structuredClone(seeded.document)
    delete oldClientDocument.state.dutyMap
    oldClientDocument.state.departments[0].name = '保留職掌圖的部門改名'
    const saved = await saveWorkspaceVersion(path, draft.version.id, oldClientDocument, seeded.version.revision, 'draft-edit')
    expect(saved.document.state.dutyMap).toEqual(seeded.document.state.dutyMap)
    expect(saved.document.state.departments[0].name).toBe('保留職掌圖的部門改名')
    const broken = structuredClone(saved.document)
    delete broken.state.dutyMap
    broken.state.duties = []
    await expect(saveWorkspaceVersion(path, draft.version.id, broken, saved.version.revision, 'draft-edit')).rejects.toMatchObject({ code: 'VERSION_INVALID' })
    expect((await getWorkspaceVersion(path, draft.version.id)).version.revision).toBe(saved.version.revision)
    expect((await getWorkspaceVersion(path, index.currentVersionId)).document.state.dutyMap).toBeUndefined()
  })
  it('migrates the current document once and preserves the legacy source', async () => {
    const path = await root()
    const legacyPath = getWorkspacePaths(path).manifest.replace('orgmaster-workspace.v1.json', 'orgmaster-document.v4.json')
    const raw = `${JSON.stringify(createOrgDocumentFile(screenshotOrganizationState, 'document', '2026-08-16T00:00:00.000Z'), null, 2)}\n`
    await mkdir(join(path, 'data'), { recursive: true })
    await writeFile(legacyPath, raw, 'utf8')
    const index = await getWorkspaceIndex(path)
    expect(index.versions[0]).toMatchObject({ kind: 'current', name: '現行版', loadStatus: 'ready' })
    expect(await readFile(legacyPath, 'utf8')).toBe(raw)
    const current = await getWorkspaceVersion(path, index.currentVersionId)
    expect(current.document.version).toBe(7)
  })

  it('keeps drafts isolated and rejects stale version writes', async () => {
    const path = await root()
    const legacyPath = getWorkspacePaths(path).manifest.replace('orgmaster-workspace.v1.json', 'orgmaster-document.v4.json')
    await mkdir(join(path, 'data'), { recursive: true })
    await writeFile(legacyPath, `${JSON.stringify(createOrgDocumentFile(screenshotOrganizationState, 'document'), null, 2)}\n`, 'utf8')
    const index = await getWorkspaceIndex(path)
    const created = await createWorkspaceDraft(path, index.currentVersionId, '方案 A', index.manifestRevision)
    const draftIndex = created.workspace
    const draftId = created.createdVersionId
    const draft = await getWorkspaceVersion(path, draftId)
    const changed = createOrgDocumentFile({
      ...draft.document.state,
      departments: [...draft.document.state.departments, { id: 'extra', name: '新部門', parentId: null }],
      organizationLevels: draft.document.state.organizationLevels.map((level) => level.id === 'level-team' ? { ...level, name: '草稿專用組級層' } : level),
      organizationLayout: { ...draft.document.state.organizationLayout, mode: 'levels' },
    }, 'draft')
    const saved = await saveWorkspaceVersion(path, draftId, changed, draft.version.revision, 'draft-edit')
    expect(saved.document.state.departments.some((department) => department.id === 'extra')).toBe(true)
    expect(saved.document.state.organizationLevels.some((level) => level.name === '草稿專用組級層')).toBe(true)
    await expect(saveWorkspaceVersion(path, draftId, changed, draft.version.revision, 'draft-edit')).rejects.toMatchObject({ code: 'VERSION_CONFLICT' })
    const current = await getWorkspaceVersion(path, draftIndex.currentVersionId)
    expect(current.document.state.departments.some((department) => department.id === 'extra')).toBe(false)
    expect(current.document.state.organizationLevels.some((level) => level.name === '草稿專用組級層')).toBe(false)
    expect(current.document.state.organizationLayout.mode).toBe('tree')
  })

  it('canonicalizes legacy collaboration relations at the workspace save boundary', async () => {
    const path = await root()
    const legacyPath = getWorkspacePaths(path).manifest.replace('orgmaster-workspace.v1.json', 'orgmaster-document.v4.json')
    await mkdir(join(path, 'data'), { recursive: true })
    await writeFile(legacyPath, `${JSON.stringify(createOrgDocumentFile(screenshotOrganizationState, 'document'), null, 2)}\n`, 'utf8')
    const index = await getWorkspaceIndex(path)
    const created = await createWorkspaceDraft(path, index.currentVersionId, '協作 canonicalization', index.manifestRevision)
    const draft = await getWorkspaceVersion(path, created.createdVersionId)
    const changed = {
      ...draft.document,
      state: {
        ...draft.document.state,
        duties: [{ id: 'duty-backend-collaboration', title: '後端協作', description: null }],
        dutyPositionRelations: [{
          id: 'relation-legacy-collaboration',
          dutyId: 'duty-backend-collaboration',
          relationType: 'collaborate' as const,
          target: { kind: 'position' as const, positionId: 'position-general-manager' },
          isPrimaryExecutor: false,
          order: 0,
        }],
      },
    }

    const saved = await saveWorkspaceVersion(path, created.createdVersionId, changed, draft.version.revision, 'draft-edit')
    expect(saved.document.state.dutyPositionRelations).toMatchObject([{
      id: 'relation-legacy-collaboration',
      relationType: 'execute',
      isPrimaryExecutor: false,
    }])
  })

  it('fails closed when the manifest is invalid', async () => {
    const path = await root()
    const paths = getWorkspacePaths(path)
    await mkdir(join(path, 'data'), { recursive: true })
    await writeFile(paths.manifest, JSON.stringify({ app: 'OrgMaster', workspaceVersion: 1, currentVersionId: 'missing', entries: [] }), 'utf8')
    await expect(getWorkspaceIndex(path)).rejects.toBeInstanceOf(WorkspaceStoreError)
  })

  it('keeps the workspace index readable when one stored draft fails to load', async () => {
    const path = await root()
    const legacyPath = join(path, 'data', 'orgmaster-document.v4.json')
    await mkdir(join(path, 'data'), { recursive: true })
    await writeFile(legacyPath, JSON.stringify(createOrgDocumentFile(screenshotOrganizationState, 'document')), 'utf8')
    const index = await getWorkspaceIndex(path)
    const { createdVersionId } = await createWorkspaceDraft(path, index.currentVersionId, '損壞草稿', index.manifestRevision)
    await writeFile(getWorkspaceVersionPath(path, createdVersionId), '{}', 'utf8')

    const result = await getWorkspaceIndex(path)
    const [current, failedDraft] = result.versions
    expect(current).toMatchObject({ id: index.currentVersionId, loadStatus: 'ready' })
    expect(failedDraft).toMatchObject({ id: createdVersionId, loadStatus: 'failed', revision: '', failureCode: 'VERSION_INVALID' })
    expect(validateWorkspaceIndex(result)).toEqual({ ok: true, value: result })
    expect(validateWorkspaceIndex({ ...result, versions: [{ ...current, revision: '' }, failedDraft] })).toEqual({ ok: false, code: 'WORKSPACE_ENTRY_INVALID' })
    expect(validateWorkspaceIndex({ ...result, versions: [current, { ...failedDraft, failureCode: '' }] })).toEqual({ ok: false, code: 'WORKSPACE_ENTRY_INVALID' })
    expect(validateWorkspaceVersionSummary(failedDraft)).toEqual({ ok: false, code: 'WORKSPACE_ENTRY_INVALID' })
  })

  it('requires a Principal actor for cloud-SQL workspace writers before reading state', async () => {
    await withCloudSqlMode(async () => {
      const missingRoot = join(tmpdir(), 'orgmaster-missing-actor')
      const document = createOrgDocumentFile(screenshotOrganizationState, 'draft')
      await expect(createWorkspaceDraft(missingRoot, 'source', 'Draft', 'manifest')).rejects.toMatchObject({ code: 'WORKSPACE_ACTOR_REQUIRED' })
      await expect(saveWorkspaceVersion(missingRoot, 'draft-1', document, 'version', 'draft-edit')).rejects.toMatchObject({ code: 'WORKSPACE_ACTOR_REQUIRED' })
      await expect(saveWorkspaceVersionUnlocked(missingRoot, 'draft-1', document, 'version', 'draft-edit')).rejects.toMatchObject({ code: 'WORKSPACE_ACTOR_REQUIRED' })
      await expect(updateWorkspaceEntry(missingRoot, 'draft-1', 'archive', undefined, 'manifest')).rejects.toMatchObject({ code: 'WORKSPACE_ACTOR_REQUIRED' })
    })
  })

  it('passes the supplied Principal actor through create, save, rename, archive, and restore writes', async () => {
    const path = await root()
    const writer = vi.spyOn(persistenceRepository, 'writePersistenceArtifacts')
    const legacyPath = getWorkspacePaths(path).manifest.replace('orgmaster-workspace.v1.json', 'orgmaster-document.v4.json')
    await mkdir(join(path, 'data'), { recursive: true })
    await writeFile(legacyPath, `${JSON.stringify(createOrgDocumentFile(screenshotOrganizationState, 'document'), null, 2)}\n`, 'utf8')

    const index = await getWorkspaceIndex(path)
    const creationRequestId = 'a0b1c2d3-1234-4567-890a-b1c2d3e4f567'
    await expect(createWorkspaceDraft(path, index.currentVersionId, 'Actor draft', index.manifestRevision, 'principal-actor', 'invalid')).rejects.toMatchObject({ code: 'WORKSPACE_ENTRY_INVALID' })
    const created = await createWorkspaceDraft(path, index.currentVersionId, 'Actor draft', index.manifestRevision, 'principal-actor', creationRequestId)
    expect(created.createdVersionId).toBe('draft-' + creationRequestId)
    expect(created.workspace.versions.find(version => version.id === created.createdVersionId)).toMatchObject({ creationRequestId, createdByPrincipalId: 'principal-actor' })
    const draft = await getWorkspaceVersion(path, created.createdVersionId)
    const saved = await saveWorkspaceVersion(path, created.createdVersionId, draft.document, draft.version.revision, 'draft-edit', 'principal-actor')
    const afterSave = await getWorkspaceIndex(path)
    const renamed = await updateWorkspaceEntry(path, created.createdVersionId, 'rename', 'Renamed draft', afterSave.manifestRevision, 'principal-actor')
    const archived = await updateWorkspaceEntry(path, created.createdVersionId, 'archive', undefined, renamed.manifestRevision, 'principal-actor')
    await updateWorkspaceEntry(path, created.createdVersionId, 'restore', undefined, archived.manifestRevision, 'principal-actor')

    expect(writer.mock.calls.map(([, input]) => input?.updatedBy)).toEqual(Array(5).fill('principal-actor'))
  })

  it('keeps actorless standalone local-JSON metadata actions compatible', async () => {
    const path = await root()
    const legacyPath = getWorkspacePaths(path).manifest.replace('orgmaster-workspace.v1.json', 'orgmaster-document.v4.json')
    await mkdir(join(path, 'data'), { recursive: true })
    await writeFile(legacyPath, `${JSON.stringify(createOrgDocumentFile(screenshotOrganizationState, 'document'), null, 2)}\n`, 'utf8')

    const index = await getWorkspaceIndex(path)
    const created = await createWorkspaceDraft(path, index.currentVersionId, 'Standalone draft', index.manifestRevision)
    const renamed = await updateWorkspaceEntry(path, created.createdVersionId, 'rename', 'Standalone renamed', created.workspace.manifestRevision)
    const archived = await updateWorkspaceEntry(path, created.createdVersionId, 'archive', undefined, renamed.manifestRevision)
    const restored = await updateWorkspaceEntry(path, created.createdVersionId, 'restore', undefined, archived.manifestRevision)

    expect(restored.versions.find((version) => version.id === created.createdVersionId)).toMatchObject({ name: 'Standalone renamed', status: 'active' })
  })
})


it('guards referenced employees on normal and restored documents without blocking inactivation', async () => {
  const path = await root()
  const {ensureGovernanceStore, getGovernancePaths} = await import('./orgmasterGovernanceStore')
  const extra = {...screenshotOrganizationState.employees[0], id:'temporary-person', name:'temporary', primaryAssignmentId:null, administrativeApproverOverrideEmployeeId:null}
  const state = {...screenshotOrganizationState, employees:[...screenshotOrganizationState.employees, extra]}
  await mkdir(join(path, 'data'), { recursive: true })
  await writeFile(join(path, 'data', 'orgmaster-document.v4.json'), JSON.stringify(createOrgDocumentFile(state, 'document')))
  const index = await getWorkspaceIndex(path)
  const current = await getWorkspaceVersion(path, index.currentVersionId)
  const {document} = await ensureGovernanceStore(path)
  const removed = createOrgDocumentFile(screenshotOrganizationState, 'document')
  const ref = { employeeId:extra.id }
  for (const change of [
    {identityLinks:[ref]}, {roleAssignments:[ref]}, {roleDelegations:[{toEmployeeId:extra.id}]},
    {roleDelegations:[{fromEmployeeId:extra.id}]}, {managementGrants:[ref]}, {administration:{grants:[ref]}},
  ]) {
    await writeFile(getGovernancePaths(path).current, JSON.stringify({...document,draft:{...document.draft,...change}}))
    for (const input of [removed, () => removed]) {
      await expect(saveWorkspaceVersion(path, current.version.id, input, current.version.revision, 'current-maintenance'))
        .rejects.toMatchObject({code:'EMPLOYEE_GOVERNANCE_REFERENCE_EXISTS'})
    }
  }
  const inactive = createOrgDocumentFile({...state, employees:[...screenshotOrganizationState.employees, {...extra, status:'inactive'}]}, 'document')
  const changed = await saveWorkspaceVersion(path,current.version.id,inactive,current.version.revision,'current-maintenance')
  expect(changed.document.state.employees.at(-1)?.status).toBe('inactive')
  await writeFile(getGovernancePaths(path).current, JSON.stringify(document))
  const deleted = await saveWorkspaceVersion(path,current.version.id,removed,changed.version.revision,'current-maintenance')
  expect(deleted.document.state.employees.some(row=>row.id===extra.id)).toBe(false)
})
