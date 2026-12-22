import { afterEach, describe, expect, it, vi } from 'vitest'
import { initializeDutyMapDraft } from './dutyMapDraft'
import { createDutyMapSeed } from './dutyMapSeed'
import { createOrgDocumentFile } from './documentStorage'
import { screenshotOrganizationState } from './screenshotData'
import type { OrgWorkspaceIndex, WorkspaceDocumentResult } from './versionWorkspace'
import { createWorkspaceDraft, loadWorkspaceIndex, loadWorkspaceVersion, saveWorkspaceDocument } from './serverWorkspaceStorage'

vi.mock('./serverWorkspaceStorage', () => ({
  createWorkspaceDraft: vi.fn(), loadWorkspaceIndex: vi.fn(),
  loadWorkspaceVersion: vi.fn(), saveWorkspaceDocument: vi.fn(),
}))
afterEach(() => { vi.restoreAllMocks(); vi.resetAllMocks() })
const creationRequestId = 'd08bd703-d0a2-4fca-b811-84ccac30dfdc'
function createdDraft() {
  const randomUUID = crypto.randomUUID.bind(crypto)
  vi.spyOn(crypto, 'randomUUID').mockImplementation(randomUUID).mockReturnValueOnce(creationRequestId)
  const draft = version('draft-' + creationRequestId, 'draft')
  draft.version.creationRequestId = creationRequestId
  draft.version.createdByPrincipalId = 'principal-fixture'
  return draft
}

function version(id: string, kind: 'current' | 'draft', seeded = false): WorkspaceDocumentResult {
  return {
    version: {
      id, kind, name: kind === 'draft' ? '部門職掌規劃' : '現行版', status: 'active',
      basedOnVersionId: kind === 'draft' ? 'current-one' : null, createdAt: '2026-11-25T00:00:00Z',
      archivedAt: null, updatedAt: '2026-11-25T00:00:00Z', revision: id + '-revision', loadStatus: 'ready',
    },
    document: createOrgDocumentFile(seeded ? createDutyMapSeed(screenshotOrganizationState) : screenshotOrganizationState, kind === 'draft' ? 'draft' : 'document'),
  }
}
function arrange(existingDraft: WorkspaceDocumentResult, standalone = false) {
  const current = version('current-one', 'current')
  const index: OrgWorkspaceIndex = {
    app: 'OrgMaster', workspaceVersion: 1, currentVersionId: current.version.id, manifestRevision: 'manifest-one',
    versions: [current.version, existingDraft.version],
    actorPrincipalId: standalone ? undefined : 'principal-fixture',
  }
  vi.mocked(loadWorkspaceIndex).mockResolvedValue({ status: 'loaded', value: index })
  vi.mocked(loadWorkspaceVersion).mockResolvedValueOnce({ status: 'loaded', value: current })
    .mockResolvedValueOnce({ status: 'loaded', value: existingDraft })
  return { current, index }
}

describe('initial duty planning draft through the existing workspace APIs', () => {
  it('resumes an already populated planning draft without another create or save', async () => {
    const draft = version('draft-one', 'draft', true)
    arrange(draft)
    expect(await initializeDutyMapDraft('current-one')).toEqual(draft)
    expect(createWorkspaceDraft).not.toHaveBeenCalled()
    expect(saveWorkspaceDocument).not.toHaveBeenCalled()
  })

  it('never substitutes another reader’s identical content for an authenticated save receipt', async () => {
    const draft = version('draft-one', 'draft')
    arrange(draft)
    vi.mocked(saveWorkspaceDocument).mockResolvedValue({ status: 'failed', code: 'SAVE_PENDING', message: '待查' })
    await expect(initializeDutyMapDraft('current-one')).rejects.toThrow('待查')
    expect(saveWorkspaceDocument).toHaveBeenCalledWith('draft-one', expect.anything(), draft.version.revision,
      'draft-edit', undefined, 'principal-fixture')
    expect(loadWorkspaceVersion).toHaveBeenCalledTimes(2)
  })

  it('reads back a lost standalone save response and accepts the already saved exact content', async () => {
    const draft = version('draft-one', 'draft')
    arrange(draft, true)
    vi.mocked(saveWorkspaceDocument).mockImplementation(async (_id, document) => {
      vi.mocked(loadWorkspaceVersion).mockResolvedValueOnce({ status: 'loaded', value: { ...draft, document } })
      return { status: 'failed', message: '連線中斷' }
    })
    const result = await initializeDutyMapDraft('current-one')
    expect(result.document.state.dutyMap?.memberships).toHaveLength(116)
    expect(saveWorkspaceDocument).toHaveBeenCalledTimes(1)
    expect(createWorkspaceDraft).not.toHaveBeenCalled()
  })

  it('finishes the explicitly reopened half-initialized planning draft without creating a replacement', async () => {
    const draft = version('draft-one', 'draft')
    arrange(draft)
    vi.mocked(loadWorkspaceVersion).mockReset()
    vi.mocked(loadWorkspaceVersion).mockResolvedValue({ status: 'loaded', value: draft })
    vi.mocked(saveWorkspaceDocument).mockImplementation(async (_id, document) => ({ status: 'loaded', value: { ...draft, document } }))
    const result = await initializeDutyMapDraft('draft-one')
    expect(result.version.id).toBe('draft-one')
    expect(result.document.state.dutyMap?.memberships).toHaveLength(116)
    expect(createWorkspaceDraft).not.toHaveBeenCalled()
    expect(saveWorkspaceDocument).toHaveBeenCalledTimes(1)
  })

  it('keeps a concurrent change and exposes the save conflict without retrying the write', async () => {
    const draft = version('draft-one', 'draft')
    arrange(draft)
    vi.mocked(saveWorkspaceDocument).mockResolvedValue({ status: 'failed', statusCode: 409, message: '版本已變更' })
    vi.mocked(loadWorkspaceVersion).mockResolvedValueOnce({ status: 'loaded', value: draft })
    await expect(initializeDutyMapDraft('current-one')).rejects.toThrow('版本已變更')
    expect(saveWorkspaceDocument).toHaveBeenCalledTimes(1)
    expect(draft.document.state.dutyMap).toBeUndefined()
  })

  it.each([500, undefined])('reads back a committed create failure (%s) and completes initialization without another POST', async statusCode => {
    const draft = createdDraft()
    const { index } = arrange(draft)
    vi.mocked(loadWorkspaceIndex).mockReset()
    vi.mocked(loadWorkspaceIndex).mockResolvedValueOnce({ status: 'loaded', value: { ...index, versions: [index.versions[0]] } })
      .mockResolvedValueOnce({ status: 'loaded', value: index })
    vi.mocked(createWorkspaceDraft).mockResolvedValue({ status: 'failed', statusCode, message: '建立結果未確認' })
    vi.mocked(saveWorkspaceDocument).mockImplementation(async (_id, document) => ({ status: 'loaded', value: { ...draft, document } }))
    const result = await initializeDutyMapDraft('current-one')
    expect(result.document.state.dutyMap?.memberships).toHaveLength(116)
    expect(createWorkspaceDraft).toHaveBeenCalledTimes(1)
    expect(loadWorkspaceIndex).toHaveBeenCalledTimes(2)
    expect(saveWorkspaceDocument).toHaveBeenCalledTimes(1)
  })

  it.each(['missing', 'ambiguous', 'wrong-source', 'unreadable', 'wrong-actor', 'wrong-request', 'changed-reader', 'missing-reader'] as const)('preserves an unresolved create (%s) without choosing or writing an arbitrary draft', async outcome => {
    const draft = createdDraft(), { index } = arrange(draft)
    const candidates = outcome === 'missing' ? [] : outcome === 'ambiguous' ? [draft.version, { ...draft.version, id: 'draft-other' }]
      : [{ ...draft.version, ...(outcome === 'wrong-source' ? { basedOnVersionId: 'another-source' }
        : outcome === 'unreadable' ? { loadStatus: 'failed' as const }
        : outcome === 'wrong-actor' ? { createdByPrincipalId: 'another-principal' }
        : outcome === 'wrong-request' ? { creationRequestId: 'e08bd703-d0a2-4fca-b811-84ccac30dfdc' } : {}) }]
    vi.mocked(loadWorkspaceIndex).mockReset()
    vi.mocked(loadWorkspaceIndex).mockResolvedValueOnce({ status: 'loaded', value: { ...index, versions: [index.versions[0]] } })
      .mockResolvedValueOnce({ status: 'loaded', value: { ...index, versions: candidates,
        ...(outcome === 'changed-reader' ? { actorPrincipalId: 'another-principal' } : outcome === 'missing-reader' ? { actorPrincipalId: undefined } : {}) } })
    vi.mocked(createWorkspaceDraft).mockResolvedValue({ status: 'failed', statusCode: 500, message: '建立結果未確認' })
    await expect(initializeDutyMapDraft('current-one')).rejects.toThrow('建立結果未確認')
    expect(createWorkspaceDraft).toHaveBeenCalledTimes(1)
    expect(saveWorkspaceDocument).not.toHaveBeenCalled()
  })

  it.each([401, 403, 409])('keeps a definite rejected create (%s) rejected without recovery writes', async statusCode => {
    const draft = version('draft-created', 'draft'), { index } = arrange(draft)
    vi.mocked(loadWorkspaceIndex).mockResolvedValue({ status: 'loaded', value: { ...index, versions: [index.versions[0]] } })
    vi.mocked(createWorkspaceDraft).mockResolvedValue({ status: 'failed', statusCode, message: '建立遭拒' })
    await expect(initializeDutyMapDraft('current-one')).rejects.toThrow('建立遭拒')
    expect(loadWorkspaceIndex).toHaveBeenCalledTimes(1)
    expect(createWorkspaceDraft).toHaveBeenCalledTimes(1)
    expect(saveWorkspaceDocument).not.toHaveBeenCalled()
  })
})
