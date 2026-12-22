import { createOrgDocumentFile, orgStateSignature } from './documentStorage'
import { createDutyMapSeed } from './dutyMapSeed'
import { createWorkspaceDraft, loadWorkspaceIndex, loadWorkspaceVersion, saveWorkspaceDocument, type WorkspaceClientResult } from './serverWorkspaceStorage'

function loaded<T>(result: WorkspaceClientResult<T>): T {
  if (result.status !== 'loaded') throw new Error(result.message)
  return result.value
}

/** Uses the ordinary verified workspace APIs and resumes an existing planning draft. */
export async function initializeDutyMapDraft(sourceVersionId: string) {
  const index = loaded(await loadWorkspaceIndex())
  const source = loaded(await loadWorkspaceVersion(sourceVersionId))
  const creationRequestId = crypto.randomUUID()
  // Resolve ambiguous source data before creating a new version.
  createDutyMapSeed(source.document.state)
  const name = '部門職掌規劃'
  const existing = index.versions.find(version => version.kind === 'draft' && version.status === 'active'
    && version.name === name && (version.basedOnVersionId === sourceVersionId || version.id === sourceVersionId))
  let targetVersionId = existing?.id
  if (!targetVersionId) {
    const created = await createWorkspaceDraft(sourceVersionId, name, index.manifestRevision, creationRequestId)
    if (created.status === 'loaded') targetVersionId = created.value.createdVersionId
    else {
      // A server/transport failure can occur after the native commit. Resolve
      // only a newly observed exact planning draft; never repeat the POST.
      if ((created.statusCode !== undefined && created.statusCode < 500) || !index.actorPrincipalId) throw new Error(created.message)
      const observed = await loadWorkspaceIndex()
      const priorIds = new Set(index.versions.map(version => version.id))
      const candidates = observed.status === 'loaded' && observed.value.actorPrincipalId === index.actorPrincipalId ? observed.value.versions.filter(version =>
        !priorIds.has(version.id) && version.kind === 'draft' && version.status === 'active'
        && version.creationRequestId === creationRequestId
        && version.createdByPrincipalId === index.actorPrincipalId && version.loadStatus === 'ready'
        && version.name === name && version.basedOnVersionId === sourceVersionId) : []
      if (candidates.length !== 1 || candidates[0].id !== 'draft-' + creationRequestId) throw new Error(created.message)
      targetVersionId = candidates[0].id
    }
  }
  const target = loaded(await loadWorkspaceVersion(targetVersionId))
  const state = createDutyMapSeed(target.document.state)
  const document = createOrgDocumentFile(state, 'draft')
  if (orgStateSignature(document.state) === orgStateSignature(target.document.state)) return target
  const saved = await saveWorkspaceDocument(targetVersionId, document, target.version.revision, 'draft-edit', undefined, index.actorPrincipalId)
  if (saved.status === 'loaded') return saved.value
  // Authenticated saves already perform an actor-bound receipt lookup. Matching content
  // alone is not proof of a commit by this person. Retain standalone local compatibility.
  if (index.actorPrincipalId || saved.statusCode !== undefined && saved.statusCode < 500) throw new Error(saved.message)
  const readback = await loadWorkspaceVersion(targetVersionId)
  if (readback.status === 'loaded' && orgStateSignature(readback.value.document.state) === orgStateSignature(document.state)) return readback.value
  throw new Error(saved.message)
}
