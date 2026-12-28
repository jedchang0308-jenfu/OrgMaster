import { isDeepStrictEqual } from 'node:util'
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
import { scenarioArtifact, scenarioForNewDraft, withoutMethodLinks } from './scenarioMethodStore'
import {
  OrgmasterPersistenceError,
  orgmasterPdmPublicationEnabled,
  readPersistenceArtifact,
  readPersistenceWorkspaceSnapshot,
  usesCloudSqlPersistence,
  withPersistenceTransaction,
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

// Only cache validation of the exact bytes. Always re-read persistence, verify
// access at the API and project links per reader. A private copy prevents one
// caller's changes from leaking to the next. Bound retention to two large files.
const validatedVersions = new Map<string, { revision: string; raw: string; receipts: string[]; document: string; kind: OrgDocumentFile['kind']; savedAt: string }>()

// Only actor-bound hashes, never previous documents. Older, evicted receipts stay unknown.
function recentReceipts(payload: unknown): string[] {
  const data = payload as { saveReceipt?: unknown; previousSaveReceipts?: unknown }
  return [data.saveReceipt, ...(Array.isArray(data.previousSaveReceipts) ? data.previousSaveReceipts : [])]
    .filter((value): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)).slice(0, 32)
}

async function readVersion(rootDirectory: string, entry: OrgWorkspaceEntry, previous?: string[]): Promise<WorkspaceDocumentResult> {
  const path = versionPath(rootDirectory, entry.id)
  const cached = validatedVersions.get(path)
  const stored = await readPersistenceArtifact({
    localPath: path, artifactKey: `orgmaster-versions/${entry.id}.json`, artifactKind: 'workspace-version',
    deferLocalPayload: !!cached,
  })
  const expected = entry.kind === 'current' ? 'document' : 'draft'
  if (cached && cached.revision === stored.revision && cached.raw === stored.raw) {
    previous?.push(...cached.receipts)
    if (cached.kind !== expected) throw new WorkspaceStoreError('VERSION_INVALID')
    // Summary polling needs only metadata. Materialize a private copy per reader on demand.
    let copy: OrgDocumentFile | undefined
    return {
      version: { ...entry, updatedAt: cached.savedAt, revision: stored.revision, loadStatus: 'ready' },
      get document(): OrgDocumentFile { return copy ??= JSON.parse(cached.document) }
    }
  }
  const parsed = parseOrgDocument(stored.payload)
  if (!parsed.ok) throw new WorkspaceStoreError('VERSION_INVALID', parsed.code)
  const document = parsed.document
  const receipts = recentReceipts(stored.payload)
  previous?.push(...receipts)
  if (document.kind !== expected) throw new WorkspaceStoreError('VERSION_INVALID')
  if (stored.raw?.length >= 65536 && stored.raw.length <= 8388608) {
    validatedVersions.delete(path)
    if (validatedVersions.size >= 2) validatedVersions.delete(validatedVersions.keys().next().value!)
    validatedVersions.set(path, { receipts, revision: stored.revision, raw: stored.raw, document: JSON.stringify(document),
      kind: document.kind, savedAt: document.savedAt })
  }
  return {
    version: {
      ...entry,
      updatedAt: document.savedAt,
      revision: stored.revision,
      loadStatus: 'ready',
    },
    document,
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
  const raw = `${JSON.stringify(manifest, null, 2)}\n`
  await assertMigrationWritesAllowed(rootDirectory)
  await writeAtomic(versionPath(rootDirectory, currentVersionId), `${JSON.stringify(normalized, null, 2)}\n`)
  await writeAtomic(paths.manifest, raw)
  return { manifest, raw, revision: hashBytes(raw) }
}

async function ensureManifest(rootDirectory: string) {
  try {
    return await readManifest(rootDirectory)
  } catch (error) {
    const code = (error as { code?: string })?.code
    if (code !== 'ENOENT' && code !== 'PERSISTENCE_ARTIFACT_NOT_FOUND') throw error
    if (usesCloudSqlPersistence()) throw new WorkspaceStoreError('WORKSPACE_NOT_FOUND')
    return migrateWorkspace(rootDirectory)
  }
}

async function readSummary(rootDirectory: string, entry: OrgWorkspaceEntry, capture?: (result: WorkspaceDocumentResult) => void): Promise<OrgWorkspaceVersionSummary> {
  try {
    const result = await readVersion(rootDirectory, entry)
    capture?.(result)
    return result.version
  } catch (error) {
    return entryFailure(entry, error instanceof WorkspaceStoreError ? error.code : 'VERSION_INVALID')
  }
}

export async function getWorkspaceIndex(rootDirectory = process.cwd()): Promise<OrgWorkspaceIndex> {
  await assertMigrationWritesAllowed(rootDirectory)
  if (usesCloudSqlPersistence()) return readCloudWorkspaceIndex()
  const { manifest, revision } = await ensureManifest(rootDirectory)
  return indexFromManifest(rootDirectory, manifest, revision, persistenceTransactionActive() ? 1 : 2)
}

// Reuse the validated document for this request only. The API must still project
// method links for the verified reader before including it in the response.
export async function openWorkspace(root: string, preferredId: string) {
  await assertMigrationWritesAllowed(root)
  if (usesCloudSqlPersistence()) {
    const index = await readCloudWorkspaceIndex()
    const selected = index.versions.find(v => v.id === preferredId) ?? index.versions.find(v => v.id === index.currentVersionId)
    const result = selected?.loadStatus === 'ready' ? await readVersion(root, selected) : undefined
    return { index, opening: result && result.version.revision === selected?.revision ? result : undefined }
  }
  const { manifest, revision } = await ensureManifest(root)
  const selectedId = manifest.entries.some(entry => entry.id === preferredId) ? preferredId : manifest.currentVersionId
  let opening: WorkspaceDocumentResult | undefined
  const index = await indexFromManifest(root, manifest, revision, 2, result => {
    if (result.version.id === selectedId) opening = result
  })
  return { index, opening }
}

// Governance needs the authoritative current document, never draft summaries.
export async function getCurrentWorkspaceSource(root: string) {
  await assertMigrationWritesAllowed(root)
  const { manifest } = await ensureManifest(root)
  return versionFromManifest(root, manifest, manifest.currentVersionId)
}

// A normal index request uses at most half of the four-client local PG pool.
// Mutation responses already own a transaction client and read sequentially.
async function indexFromManifest(rootDirectory: string, manifest: OrgWorkspaceManifest, revision: string, concurrency: 1 | 2, capture?: (result: WorkspaceDocumentResult) => void): Promise<OrgWorkspaceIndex> {
  const summaries: OrgWorkspaceVersionSummary[] = []
  const cachedLocal = !capture && !usesCloudSqlPersistence()
  for (let start = 0; start < manifest.entries.length; start += concurrency) {
    const batch = manifest.entries.slice(start, start + concurrency)
    summaries.push(...await Promise.all(batch.map(entry => cachedLocal ? readLocalEntrySummary(rootDirectory, entry) : readSummary(rootDirectory, entry, capture))))
  }
  return {
    app: 'OrgMaster',
    workspaceVersion: 1,
    currentVersionId: manifest.currentVersionId,
    manifestRevision: revision,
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
  const { manifest } = await ensureManifest(rootDirectory)
  return versionFromManifest(rootDirectory, manifest, versionId)
}

export async function readExistingWorkspaceVersion(rootDirectory: string, versionId: string) {
  const { manifest } = await readManifest(rootDirectory)
  return versionFromManifest(rootDirectory, manifest, versionId)
}

function versionFromManifest(rootDirectory: string, manifest: OrgWorkspaceManifest, versionId: string) {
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
  return withPersistenceTransaction(() => withOrgMasterRootLock(rootDirectory, async () => {
    await assertMigrationWritesAllowed(rootDirectory)
    const current = await readManifest(rootDirectory)
    if (current.revision !== expectedManifestRevision) throw new WorkspaceStoreError('MANIFEST_CONFLICT')
    const source = await versionFromManifest(rootDirectory, current.manifest, sourceVersionId)
    const requestId = typeof creationRequestId === 'string' ? creationRequestId : randomUUID()
    const id = `draft-${requestId}`
    const entryResult = createDraftEntry(current.manifest, sourceVersionId, name, id, new Date().toISOString())
    if (!entryResult.ok) throw new WorkspaceStoreError(entryResult.code)
    const scenario = await scenarioForNewDraft(rootDirectory, source)
    // Legacy descendants retain their source link IDs privately until explicit initialization.
    const document = createOrgDocumentFile(scenario.baselineAt ? withoutMethodLinks(source.document.state) : source.document.state, 'draft')
    const createdEntry = updatedBy ? { ...entryResult.value, creationRequestId: requestId, createdByPrincipalId: updatedBy } : entryResult.value
    const nextManifest = { ...current.manifest, entries: [...current.manifest.entries, createdEntry] }
    await assertMigrationWritesAllowed(rootDirectory)
    const manifestKey = 'orgmaster-workspace.v1.json'
    let manifestRevision: string
    try {
      const written = await writePersistenceArtifacts([
        scenarioArtifact(rootDirectory, id, scenario, null),
        {
          artifactKey: `orgmaster-versions/${id}.json`, artifactKind: 'workspace-version', localPath: versionPath(rootDirectory, id),
          payload: document as unknown as Record<string, unknown>, raw: `${JSON.stringify(document, null, 2)}\n`, expectedRevision: null,
        },
        {
          artifactKey: manifestKey, artifactKind: 'workspace-manifest', localPath: getWorkspacePaths(rootDirectory).manifest,
          payload: nextManifest as unknown as Record<string, unknown>, raw: `${JSON.stringify(nextManifest, null, 2)}\n`, expectedRevision: current.revision,
        },
      ], { updatedBy, reasonCode: 'workspace_draft_create' })
      manifestRevision = written.revisions[manifestKey]
      if (usesCloudSqlPersistence()) {
        // Capture the org and method baselines from one coherent source even
        // when another process edits its organization while we are copying media.
        const verified = await readExistingWorkspaceVersion(rootDirectory, sourceVersionId)
        if (verified.version.revision !== source.version.revision) throw new WorkspaceStoreError('VERSION_CONFLICT')
      }
    } catch (error) {
      if (error instanceof OrgmasterPersistenceError && error.code === 'PERSISTENCE_REVISION_CONFLICT') throw new WorkspaceStoreError('MANIFEST_CONFLICT')
      throw error
    }
    await assertMigrationWritesAllowed(rootDirectory)
    return { workspace: await indexFromManifest(rootDirectory, nextManifest, manifestRevision, 1), createdVersionId: id }
  }))
}

// Use only the two server-validated CAS snapshots. Mixed changes retain full invalidation.
export function workspaceSaveReason(previous: OrgDocumentFile, next: OrgDocumentFile) {
  const fallback = 'workspace_version_save'
  if (previous.kind !== 'document' || next.kind !== 'document') return fallback
  const before = previous.state.employees
  const after = next.state.employees
  if (before.length !== after.length) return fallback
  const index = before.findIndex((employee, i) => employee.status !== after[i].status)
  if (index < 0 || before[index].id !== after[index].id) return fallback
  const restored = after.slice()
  restored[index] = { ...after[index], status: before[index].status }
  if (!isDeepStrictEqual(previous.state, { ...next.state, employees: restored })) return fallback
  return after[index].status === 'inactive' ? 'employee_suspended_v1' : 'employee_reinstated_v1'
}

type WorkspaceSaveInput = OrgDocumentFile | ((current: WorkspaceDocumentResult) => Promise<OrgDocumentFile>)

// Stored inside the same CAS artifact, stripped by parseOrgDocument before projection.
export async function saveReceiptState(root: string, result: WorkspaceDocumentResult, digest: string) {
  const id = result.version.id
  const stored = await readPersistenceArtifact({ localPath: versionPath(root, id),
    artifactKey: `orgmaster-versions/${id}.json`, artifactKind: 'workspace-version' })
  if (stored.revision !== result.version.revision) return
  if ((stored.payload as Record<string, unknown>)?.saveReceipt === digest) return 'confirmed'
  if (recentReceipts(stored.payload).includes(digest)) return 'superseded'
}

export async function saveWorkspaceVersion(
  rootDirectory: string,
  versionId: string,
  document: WorkspaceSaveInput,
  expectedVersionRevision: string,
  mode: 'draft-edit' | 'current-maintenance',
  actorPrincipalId?: string,
  receipt?: string,
) {
  const updatedBy = workspaceWriterPrincipal(actorPrincipalId)
  await assertMigrationWritesAllowed(rootDirectory)
  const save = () => saveWorkspaceVersionUnlocked(rootDirectory, versionId, document, expectedVersionRevision, mode, updatedBy, receipt)
  return orgmasterPdmPublicationEnabled() && mode === 'current-maintenance' ? save() : withOrgMasterRootLock(rootDirectory, save)
}

export async function saveWorkspaceVersionUnlocked(
  rootDirectory: string,
  versionId: string,
  input: WorkspaceSaveInput,
  expectedVersionRevision: string,
  mode: 'draft-edit' | 'current-maintenance',
  actorPrincipalId?: string,
  receipt?: string,
) {
    const updatedBy = workspaceWriterPrincipal(actorPrincipalId)
    const manifest = await readManifest(rootDirectory)
    const entry = manifest.manifest.entries.find((candidate) => candidate.id === versionId)
    if (!entry) throw new WorkspaceStoreError('WORKSPACE_ENTRY_NOT_FOUND')
    if (entry.status !== 'active') throw new WorkspaceStoreError('WORKSPACE_ENTRY_NOT_ACTIVE')
    if ((entry.kind === 'current' && mode !== 'current-maintenance') || (entry.kind === 'draft' && mode !== 'draft-edit')) throw new WorkspaceStoreError('VERSION_INVALID')
    const previousSaveReceipts: string[] = []
    const current = await readVersion(rootDirectory, entry, previousSaveReceipts)
    if (current.version.revision !== expectedVersionRevision) throw new WorkspaceStoreError('VERSION_CONFLICT')
    const document = typeof input === 'function' ? await input(current) : input
    const compatibleDocument = document?.state && document.state.dutyMap === undefined && current.document.state.dutyMap
      ? { ...document, state: { ...document.state, dutyMap: current.document.state.dutyMap } }
      : document
    const parsed = parseOrgDocument(compatibleDocument)
    if (!parsed.ok || parsed.document.kind !== (entry.kind === 'current' ? 'document' : 'draft')) throw new WorkspaceStoreError('VERSION_INVALID')
    if (entry.kind === 'current') {
      const kept = new Set(parsed.document.state.employees.map(e => e.id))
      const removed = new Set(current.document.state.employees.filter(e => !kept.has(e.id)).map(e => e.id))
      if (removed.size) {
        const { readStoredGovernanceDocument, getGovernancePaths } = await import('./orgmasterGovernanceStore')
        const { persistenceArtifactExists } = await import('./orgmasterPersistenceRepository')
        if (usesCloudSqlPersistence() || await persistenceArtifactExists(getGovernancePaths(rootDirectory).current, 'orgmaster-governance.v3.json')) {
          const { document: governance } = await readStoredGovernanceDocument(rootDirectory, false)
          const active = governance.publishedVersions.find(v => v.id === governance.activePolicyVersionId)
          if (governance.activePolicyVersionId && active?.kind !== 'assignment-governance-v3')
            throw new WorkspaceStoreError('EMPLOYEE_GOVERNANCE_REFERENCE_EXISTS')
          const policies = active?.kind === 'assignment-governance-v3' ? [governance.draft, active.policy] : [governance.draft]
          for (const policy of policies) {
            if (!Array.isArray(policy?.roleAssignments) || !Array.isArray(policy.identityLinks) || !Array.isArray(policy.roleDelegations) ||
                policy.administration?.grants.some(g => removed.has(g.employeeId)) ||
                policy.managementGrants?.some(g => removed.has(g.employeeId)) ||
                policy.roleAssignments.some(a => removed.has(a.employeeId) || !!a.metadata?.sponsorEmployeeId && removed.has(a.metadata.sponsorEmployeeId)) ||
                policy.identityLinks.some(a => removed.has(a.employeeId)) ||
                policy.roleDelegations.some(a => removed.has(a.fromEmployeeId) || removed.has(a.toEmployeeId))) {
              throw new WorkspaceStoreError('EMPLOYEE_GOVERNANCE_REFERENCE_EXISTS')
            }
          }
        }
      }
    }
    await assertMigrationWritesAllowed(rootDirectory)
    try {
      const payload = { ...parsed.document, ...(receipt && { saveReceipt: receipt }),
        ...(previousSaveReceipts.length && { previousSaveReceipts }) }
      await writePersistenceArtifacts([{
        artifactKey: `orgmaster-versions/${versionId}.json`, artifactKind: 'workspace-version', localPath: versionPath(rootDirectory, versionId),
        payload: payload as unknown as Record<string, unknown>, raw: `${JSON.stringify(payload, null, 2)}\n`, expectedRevision: current.version.revision,
      }], { updatedBy, reasonCode: workspaceSaveReason(current.document, parsed.document) })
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
    const manifestKey = 'orgmaster-workspace.v1.json'
    let manifestRevision: string
    try {
      const written = await writePersistenceArtifacts([{
        artifactKey: manifestKey, artifactKind: 'workspace-manifest', localPath: getWorkspacePaths(rootDirectory).manifest,
        payload: result.value as unknown as Record<string, unknown>, raw: `${JSON.stringify(result.value, null, 2)}\n`, expectedRevision: current.revision,
      }], { updatedBy, reasonCode: `workspace_${action}` })
      manifestRevision = written.revisions[manifestKey]
    } catch (error) {
      if (error instanceof OrgmasterPersistenceError && error.code === 'PERSISTENCE_REVISION_CONFLICT') throw new WorkspaceStoreError('MANIFEST_CONFLICT')
      throw error
    }
    await assertMigrationWritesAllowed(rootDirectory)
    return indexFromManifest(rootDirectory, result.value, manifestRevision, 1)
  })
}
