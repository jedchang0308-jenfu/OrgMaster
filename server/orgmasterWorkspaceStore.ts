import { randomUUID } from 'node:crypto'
import { stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import {
  createOrgDocumentFile,
  parseOrgDocument,
  type OrgDocumentFile,
} from '../src/documentStorage'
import {
  archiveDraftEntry,
  createDraftEntry,
  createWorkspaceManifest,
  renameDraftEntry,
  restoreDraftEntry,
  sortWorkspaceEntries,
  validateWorkspaceManifest,
  type OrgWorkspaceEntry,
  type OrgWorkspaceIndex,
  type OrgWorkspaceManifest,
  type OrgWorkspaceVersionSummary,
  type WorkspaceDocumentResult,
  type WorkspaceValidationCode,
} from '../src/versionWorkspace'
import { readStoredDocument } from './orgmasterApi'
import { hashFileContent, withOrgMasterRootLock, writeVerifiedAtomicFile } from './orgmasterFileStore'
import { assertMigrationWritesAllowed } from './orgmasterMigrationGate'
import {
  OrgmasterPersistenceError,
  persistenceArtifactExists,
  orgmasterPdmPublicationEnabled,
  readPersistenceArtifact,
  readPersistenceWorkspaceSnapshot,
  usesCloudSqlPersistence,
  writePersistenceArtifacts,
  persistenceTransactionActive,
} from './orgmasterPersistenceRepository'

export class WorkspaceStoreError extends Error {
  constructor(public readonly code: WorkspaceValidationCode | 'VERSION_CONFLICT' | 'VERSION_INVALID' | 'MANIFEST_CONFLICT' | 'WORKSPACE_NOT_FOUND' | string, message = code) {
    super(message)
    this.name = 'WorkspaceStoreError'
  }
}

function workspaceWriterPrincipal(actorPrincipalId?: string) {
  const principalId = actorPrincipalId?.trim() || undefined
  if (usesCloudSqlPersistence() && !principalId) throw new WorkspaceStoreError('WORKSPACE_ACTOR_REQUIRED')
  return principalId
}

export function getWorkspacePaths(rootDirectory = process.cwd()) {
  return {
    manifest: resolve(rootDirectory, 'data', 'orgmaster-workspace.v1.json'),
    versions: resolve(rootDirectory, 'data', 'orgmaster-versions'),
  }
}

const hashBytes = hashFileContent

export function getWorkspaceVersionPath(rootDirectory: string, versionId: string) {
  if (!/^[A-Za-z0-9-]{1,80}$/.test(versionId)) throw new WorkspaceStoreError('WORKSPACE_ENTRY_INVALID')
  return resolve(getWorkspacePaths(rootDirectory).versions, `${versionId}.json`)
}

const versionPath = getWorkspaceVersionPath

async function exists(path: string) {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

async function readManifest(rootDirectory: string) {
  const path = getWorkspacePaths(rootDirectory).manifest
  const stored = await readPersistenceArtifact({ localPath: path, artifactKey: 'orgmaster-workspace.v1.json', artifactKind: 'workspace-manifest' })
  const parsed = validateWorkspaceManifest(stored.payload)
  if (!parsed.ok) throw new WorkspaceStoreError(parsed.code)
  return { manifest: parsed.value, raw: stored.raw, revision: stored.revision }
}

const writeAtomic = writeVerifiedAtomicFile

async function readVersion(rootDirectory: string, entry: OrgWorkspaceEntry): Promise<WorkspaceDocumentResult> {
  const path = versionPath(rootDirectory, entry.id)
  const stored = await readPersistenceArtifact({ localPath: path, artifactKey: `orgmaster-versions/${entry.id}.json`, artifactKind: 'workspace-version' })
  const parsed = parseOrgDocument(stored.payload)
  if (!parsed.ok) throw new WorkspaceStoreError('VERSION_INVALID', parsed.code)
  if ((entry.kind === 'current' && parsed.document.kind !== 'document') || (entry.kind === 'draft' && parsed.document.kind !== 'draft')) {
    throw new WorkspaceStoreError('VERSION_INVALID')
  }
  return {
    version: {
      ...entry,
      updatedAt: parsed.document.savedAt,
      revision: stored.revision,
      loadStatus: 'ready',
    },
    document: parsed.document,
  }
}

function entryFailure(entry: OrgWorkspaceEntry, code: string): OrgWorkspaceVersionSummary {
  return {
    ...entry,
    updatedAt: entry.createdAt,
    revision: '',
    loadStatus: 'failed',
    failureCode: code,
  }
}

type DocumentSummary = { kind: OrgDocumentFile['kind']; updatedAt: string } | { failureCode: string }
// Bound process-local validation results. Keep failed results too: an unchanged
// damaged draft must remain visible without being parsed again every 1.5 seconds.
const documentSummaries = new Map<string, DocumentSummary>()
const localSummaryRevisions = new Map<string, { fingerprint: string; revision: string }>()
const SUMMARY_CACHE_LIMIT = 2048
function remember<K, V>(cache: Map<K, V>, key: K, value: V) {
  cache.delete(key)
  cache.set(key, value)
  while (cache.size > SUMMARY_CACHE_LIMIT) cache.delete(cache.keys().next().value!)
}
function summarizeDocument(payload: unknown): DocumentSummary {
  const parsed = parseOrgDocument(payload)
  return parsed.ok ? { kind: parsed.document.kind, updatedAt: parsed.document.savedAt } : { failureCode: 'VERSION_INVALID' }
}
function entrySummary(entry: OrgWorkspaceEntry, revision: string, summary: DocumentSummary): OrgWorkspaceVersionSummary {
  if ('failureCode' in summary) return entryFailure(entry, summary.failureCode)
  if (summary.kind !== (entry.kind === 'current' ? 'document' : 'draft')) return entryFailure(entry, 'VERSION_INVALID')
  return { ...entry, revision, updatedAt: summary.updatedAt, loadStatus: 'ready' }
}

async function readLocalEntrySummary(rootDirectory: string, entry: OrgWorkspaceEntry) {
  const path = versionPath(rootDirectory, entry.id)
  let fingerprint: string | undefined
  try {
    const metadata = await stat(path, { bigint: true })
    fingerprint = `${metadata.dev}:${metadata.ino}:${metadata.size}:${metadata.mtimeNs}:${metadata.ctimeNs}`
    const cached = localSummaryRevisions.get(path)
    const summary = cached?.fingerprint === fingerprint ? documentSummaries.get(cached.revision) : undefined
    if (summary && cached) return entrySummary(entry, cached.revision, summary)
    const stored = await readPersistenceArtifact({ localPath: path, artifactKey: `orgmaster-versions/${entry.id}.json`, artifactKind: 'workspace-version' })
    const validated = summarizeDocument(stored.payload)
    remember(documentSummaries, stored.revision, validated)
    remember(localSummaryRevisions, path, { fingerprint, revision: stored.revision })
    return entrySummary(entry, stored.revision, validated)
  } catch (error) {
    if (fingerprint && (error instanceof SyntaxError || error instanceof OrgmasterPersistenceError)) {
      const revision = `invalid-local-${hashBytes(`${path}:${fingerprint}`)}`
      remember(documentSummaries, revision, { failureCode: 'VERSION_INVALID' })
      remember(localSummaryRevisions, path, { fingerprint, revision })
    }
    return entryFailure(entry, 'VERSION_INVALID')
  }
}

async function readCloudWorkspaceIndex(): Promise<OrgWorkspaceIndex> {
  // Preserve the exact summaries represented by this request even if concurrent
  // readers evict global cache entries before the database response returns.
  const known = new Map(documentSummaries)
  const rows = await readPersistenceWorkspaceSnapshot([...known.keys()])
  const manifestRow = rows.find(row => row.artifact_key === 'orgmaster-workspace.v1.json')
  if (!manifestRow) throw new WorkspaceStoreError('WORKSPACE_NOT_FOUND')
  const parsed = validateWorkspaceManifest(manifestRow.payload)
  if (!parsed.ok) throw new WorkspaceStoreError(parsed.code)
  const artifacts = new Map(rows.map(row => [row.artifact_key, row]))
  const versions = parsed.value.entries.map(entry => {
    const row = artifacts.get(`orgmaster-versions/${entry.id}.json`)
    if (!row || row.artifact_kind !== 'workspace-version') return entryFailure(entry, 'VERSION_INVALID')
    const summary = row.payload === null ? known.get(row.revision) : summarizeDocument(row.payload)
    if (!summary) throw new WorkspaceStoreError('PERSISTENCE_READ_FAILED')
    remember(documentSummaries, row.revision, summary)
    return entrySummary(entry, row.revision, summary)
  })
  return { app: 'OrgMaster', workspaceVersion: 1, currentVersionId: parsed.value.currentVersionId,
    manifestRevision: manifestRow.revision, versions: sortWorkspaceEntries(versions) }
}

async function migrateWorkspace(rootDirectory: string) {
  const paths = getWorkspacePaths(rootDirectory)
  const legacy = await readStoredDocument(rootDirectory)
  const normalized = createOrgDocumentFile(legacy.document.state, 'document', legacy.document.savedAt)
  const signature = hashBytes(JSON.stringify(normalized.state)).slice(0, 20)
  const currentVersionId = `current-${signature}`
  const manifest = createWorkspaceManifest(currentVersionId, normalized.savedAt)
  await writeAtomic(versionPath(rootDirectory, currentVersionId), `${JSON.stringify(normalized, null, 2)}\n`)
  await writeAtomic(paths.manifest, `${JSON.stringify(manifest, null, 2)}\n`)
  return manifest
}

async function ensureManifest(rootDirectory: string) {
  const paths = getWorkspacePaths(rootDirectory)
  if (!(await persistenceArtifactExists(paths.manifest, 'orgmaster-workspace.v1.json'))) {
    if (usesCloudSqlPersistence()) throw new WorkspaceStoreError('WORKSPACE_NOT_FOUND')
    return migrateWorkspace(rootDirectory)
  }
  return (await readManifest(rootDirectory)).manifest
}

export async function getWorkspaceIndex(rootDirectory = process.cwd()): Promise<OrgWorkspaceIndex> {
  if (usesCloudSqlPersistence()) return readCloudWorkspaceIndex()
  let manifestRead: Awaited<ReturnType<typeof readManifest>>
  try {
    manifestRead = await readManifest(rootDirectory)
  } catch (error) {
    if (!(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')) throw error
    await migrateWorkspace(rootDirectory)
    manifestRead = await readManifest(rootDirectory)
  }
  const manifest = manifestRead.manifest
  const summaries: OrgWorkspaceVersionSummary[] = []
  // Keep the current transaction's native client sequential; retain main's
  // cached local summaries outside that transaction.
  if (persistenceTransactionActive()) {
    for (const entry of manifest.entries) summaries.push(await readLocalEntrySummary(rootDirectory, entry))
  } else summaries.push(...await Promise.all(manifest.entries.map(entry => readLocalEntrySummary(rootDirectory, entry))))
  return {
    app: 'OrgMaster',
    workspaceVersion: 1,
    currentVersionId: manifest.currentVersionId,
    manifestRevision: manifestRead.revision,
    versions: sortWorkspaceEntries(summaries),
  }
}

export async function getWorkspaceVersion(rootDirectory: string, versionId: string): Promise<WorkspaceDocumentResult> {
  return getWorkspaceVersionUnlocked(rootDirectory, versionId)
}

/** Advisory reads must never bootstrap a missing workspace or run a migration. */
export async function readCurrentWorkspaceVersion(rootDirectory: string): Promise<WorkspaceDocumentResult> {
  const { manifest } = await readManifest(rootDirectory)
  const entry = manifest.entries.find(candidate => candidate.id === manifest.currentVersionId && candidate.kind === 'current')
  if (!entry) throw new WorkspaceStoreError('WORKSPACE_NOT_FOUND')
  return readVersion(rootDirectory, entry)
}

export async function getWorkspaceVersionUnlocked(rootDirectory: string, versionId: string): Promise<WorkspaceDocumentResult> {
  const manifest = await ensureManifest(rootDirectory)
  const entry = manifest.entries.find((candidate) => candidate.id === versionId)
  if (!entry) throw new WorkspaceStoreError('WORKSPACE_ENTRY_NOT_FOUND')
  return readVersion(rootDirectory, entry)
}

export async function createWorkspaceDraft(
  rootDirectory: string,
  sourceVersionId: string,
  name: string,
  expectedManifestRevision: string,
  actorPrincipalId?: string,
  creationRequestId?: unknown,
) {
  const updatedBy = workspaceWriterPrincipal(actorPrincipalId)
  if (creationRequestId !== undefined && (typeof creationRequestId !== 'string'
    || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(creationRequestId))) throw new WorkspaceStoreError('WORKSPACE_ENTRY_INVALID')
  return withOrgMasterRootLock(rootDirectory, async () => {
    await assertMigrationWritesAllowed(rootDirectory)
    const current = await readManifest(rootDirectory)
    if (current.revision !== expectedManifestRevision) throw new WorkspaceStoreError('MANIFEST_CONFLICT')
    const source = await getWorkspaceVersion(rootDirectory, sourceVersionId)
    const requestId = typeof creationRequestId === 'string' ? creationRequestId : randomUUID()
    const id = `draft-${requestId}`
    const entryResult = createDraftEntry(current.manifest, sourceVersionId, name, id, new Date().toISOString())
    if (!entryResult.ok) throw new WorkspaceStoreError(entryResult.code)
    const document = createOrgDocumentFile(source.document.state, 'draft')
    const createdEntry = updatedBy ? { ...entryResult.value, creationRequestId: requestId, createdByPrincipalId: updatedBy } : entryResult.value
    const nextManifest = { ...current.manifest, entries: [...current.manifest.entries, createdEntry] }
    await assertMigrationWritesAllowed(rootDirectory)
    try {
      await writePersistenceArtifacts([
        {
          artifactKey: `orgmaster-versions/${id}.json`, artifactKind: 'workspace-version', localPath: versionPath(rootDirectory, id),
          payload: document as unknown as Record<string, unknown>, raw: `${JSON.stringify(document, null, 2)}\n`, expectedRevision: null,
        },
        {
          artifactKey: 'orgmaster-workspace.v1.json', artifactKind: 'workspace-manifest', localPath: getWorkspacePaths(rootDirectory).manifest,
          payload: nextManifest as unknown as Record<string, unknown>, raw: `${JSON.stringify(nextManifest, null, 2)}\n`, expectedRevision: current.revision,
        },
      ], { updatedBy, reasonCode: 'workspace_draft_create' })
    } catch (error) {
      if (error instanceof OrgmasterPersistenceError && error.code === 'PERSISTENCE_REVISION_CONFLICT') throw new WorkspaceStoreError('MANIFEST_CONFLICT')
      throw error
    }
    return { workspace: await getWorkspaceIndex(rootDirectory), createdVersionId: id }
  })
}

export async function saveWorkspaceVersion(
  rootDirectory: string,
  versionId: string,
  document: OrgDocumentFile,
  expectedVersionRevision: string,
  mode: 'draft-edit' | 'current-maintenance',
  actorPrincipalId?: string,
) {
  const updatedBy = workspaceWriterPrincipal(actorPrincipalId)
  await assertMigrationWritesAllowed(rootDirectory)
  const save = () => saveWorkspaceVersionUnlocked(rootDirectory, versionId, document, expectedVersionRevision, mode, updatedBy)
  return orgmasterPdmPublicationEnabled() && mode === 'current-maintenance' ? save() : withOrgMasterRootLock(rootDirectory, save)
}

export async function saveWorkspaceVersionUnlocked(
  rootDirectory: string,
  versionId: string,
  document: OrgDocumentFile,
  expectedVersionRevision: string,
  mode: 'draft-edit' | 'current-maintenance',
  actorPrincipalId?: string,
) {
    const updatedBy = workspaceWriterPrincipal(actorPrincipalId)
    const manifest = await readManifest(rootDirectory)
    const entry = manifest.manifest.entries.find((candidate) => candidate.id === versionId)
    if (!entry) throw new WorkspaceStoreError('WORKSPACE_ENTRY_NOT_FOUND')
    if (entry.status !== 'active') throw new WorkspaceStoreError('WORKSPACE_ENTRY_NOT_ACTIVE')
    if ((entry.kind === 'current' && mode !== 'current-maintenance') || (entry.kind === 'draft' && mode !== 'draft-edit')) throw new WorkspaceStoreError('VERSION_INVALID')
    const current = await readVersion(rootDirectory, entry)
    if (current.version.revision !== expectedVersionRevision) throw new WorkspaceStoreError('VERSION_CONFLICT')
    const compatibleDocument = document?.state && document.state.dutyMap === undefined && current.document.state.dutyMap
      ? { ...document, state: { ...document.state, dutyMap: current.document.state.dutyMap } }
      : document
    const parsed = parseOrgDocument(compatibleDocument)
    if (!parsed.ok || parsed.document.kind !== (entry.kind === 'current' ? 'document' : 'draft')) throw new WorkspaceStoreError('VERSION_INVALID')
    await assertMigrationWritesAllowed(rootDirectory)
    try {
      await writePersistenceArtifacts([{
        artifactKey: `orgmaster-versions/${versionId}.json`, artifactKind: 'workspace-version', localPath: versionPath(rootDirectory, versionId),
        payload: parsed.document as unknown as Record<string, unknown>, raw: `${JSON.stringify(parsed.document, null, 2)}\n`, expectedRevision: current.version.revision,
      }], { updatedBy, reasonCode: 'workspace_version_save' })
    } catch (error) {
      if (error instanceof OrgmasterPersistenceError && error.code === 'PERSISTENCE_REVISION_CONFLICT') throw new WorkspaceStoreError('VERSION_CONFLICT')
      throw error
    }
    return readVersion(rootDirectory, entry)
}

export async function updateWorkspaceEntry(
  rootDirectory: string,
  versionId: string,
  action: 'rename' | 'archive' | 'restore',
  value: string | undefined,
  expectedManifestRevision: string,
  actorPrincipalId?: string,
) {
  const updatedBy = workspaceWriterPrincipal(actorPrincipalId)
  return withOrgMasterRootLock(rootDirectory, async () => {
    const current = await readManifest(rootDirectory)
    if (current.revision !== expectedManifestRevision) throw new WorkspaceStoreError('MANIFEST_CONFLICT')
    const result = action === 'rename'
      ? renameDraftEntry(current.manifest, versionId, value ?? '')
      : action === 'archive'
        ? archiveDraftEntry(current.manifest, versionId, new Date().toISOString())
        : restoreDraftEntry(current.manifest, versionId)
    if (!result.ok) throw new WorkspaceStoreError(result.code)
    await assertMigrationWritesAllowed(rootDirectory)
    try {
      await writePersistenceArtifacts([{
        artifactKey: 'orgmaster-workspace.v1.json', artifactKind: 'workspace-manifest', localPath: getWorkspacePaths(rootDirectory).manifest,
        payload: result.value as unknown as Record<string, unknown>, raw: `${JSON.stringify(result.value, null, 2)}\n`, expectedRevision: current.revision,
      }], { updatedBy, reasonCode: `workspace_${action}` })
    } catch (error) {
      if (error instanceof OrgmasterPersistenceError && error.code === 'PERSISTENCE_REVISION_CONFLICT') throw new WorkspaceStoreError('MANIFEST_CONFLICT')
      throw error
    }
    return getWorkspaceIndex(rootDirectory)
  })
}
