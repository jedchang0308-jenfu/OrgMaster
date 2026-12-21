import { createHash, randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import type { DutyMapData, DutyMapTarget } from '../src/dutyMap'
import { canonicalJson } from '../src/managementMethods/canonicalize'
import { collectMediaIds, validateEditorDocument, validateEditorSemantics } from '../src/managementMethods/schema'
import type { ManagementMethodV1, MethodMediaAssetV1 } from '../src/managementMethods/types'
import type { ScenarioMethodCommand, ScenarioMethodContent, ScenarioMethodsView } from '../src/scenarioMethods'
import type { OrgDirectoryState } from '../src/types'
import type { WorkspaceDocumentResult } from '../src/versionWorkspace'
import { readManagementMethodMedia } from './managementMethodMediaStore'
import { readExistingMethodCatalog } from './managementMethodStore'
import { readPersistenceArtifact, type PersistenceArtifactWrite } from './orgmasterPersistenceRepository'

export class ScenarioError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code) }
}
type Links = DutyMapData['methodLinks']
interface StoredMethod {
  id: string
  code: string
  scenarioOnly: boolean
  baseline: ScenarioMethodContent | null
  edit?: ScenarioMethodContent
  baselineRetired: boolean
  retired: boolean
  baselineLinks: Links
  links?: Links
  // Only bytes referenced by this method are captured. A mutable shared asset
  // record or a URL into the current publication cannot restore old images.
  media: Array<{ id: string; mimeType: MethodMediaAssetV1['mimeType']; base64: string }>
}
interface ScenarioStore {
  schemaVersion: 1
  orgBaseline: OrgDirectoryState | null
  baselineAt: string | null
  methods: StoredMethod[]
}
export interface ScenarioAccess {
  write: boolean
  readReadable: boolean
  readDraft: boolean
  editDraft: boolean
  create: boolean
}
function location(root: string, versionId: string) {
  if (!/^[A-Za-z0-9-]{1,80}$/.test(versionId)) throw new ScenarioError(400, 'SCENARIO_INPUT_INVALID')
  const artifactKey = 'orgmaster-scenarios/' + versionId + '.json'
  return { artifactKey, artifactKind: 'management-methods' as const, localPath: resolve(root, 'data', artifactKey) }
}
export function scenarioArtifact(root: string, versionId: string, store: ScenarioStore, expectedRevision: string | null): PersistenceArtifactWrite {
  const payload = { ...store, writeId: randomUUID() }
  return { ...location(root, versionId), payload, raw: JSON.stringify(payload), expectedRevision }
}
export async function readScenario(root: string, versionId: string) {
  const source = location(root, versionId)
  try {
    const stored = await readPersistenceArtifact(source)
    const store = stored.payload as unknown as ScenarioStore
    if (store.schemaVersion !== 1 || !Array.isArray(store.methods)) throw new ScenarioError(503, 'SCENARIO_STORE_INVALID')
    return { store, revision: stored.revision }
  } catch (error) {
    if (['ENOENT', 'PERSISTENCE_ARTIFACT_NOT_FOUND'].includes((error as { code?: string }).code ?? '')) return null
    throw error
  }
}
export function withoutMethodLinks(state: OrgDirectoryState): OrgDirectoryState {
  return state.dutyMap ? { ...state, dutyMap: { ...state.dutyMap, methodLinks: [] } } : state
}
export function readableSnapshotIds(methods: Iterable<ManagementMethodV1>) {
  const ids = new Set<string>()
  for (const method of methods) if (method.readableSnapshot) ids.add(method.id)
  return ids
}
export function projectMethodLinks(state: OrgDirectoryState, readableIds: ReadonlySet<string>): OrgDirectoryState {
  const map = state.dutyMap
  if (!map?.methodLinks.length) return state
  return { ...state, dutyMap: { ...map, methodLinks: map.methodLinks.filter(link => readableIds.has(link.methodId)) } }
}
function snapshot(method: ManagementMethodV1 | undefined): ScenarioMethodContent | null {
  const value = method?.readableSnapshot
  return value ? { title: value.title, body: value.body, revision: value.sourceDraftRevision } : null
}
function content(method: StoredMethod) {
  const value = method.edit ?? method.baseline
  if (!value) throw new ScenarioError(503, 'SCENARIO_STORE_INVALID')
  return value
}
function targetExists(state: OrgDirectoryState, target: DutyMapTarget) {
  return !!state.dutyMap && (target.kind === 'group' ? state.dutyMap.groups : state.duties).some(item => item.id === target.id)
}
function activeLinks(method: StoredMethod, state: OrgDirectoryState) {
  return (method.links ?? method.baselineLinks).filter(link => targetExists(state, link.target))
}
export async function freezeReadableMethods(root: string, state: OrgDirectoryState, orgBaseline: OrgDirectoryState | null): Promise<ScenarioStore> {
  const shared = await readExistingMethodCatalog(root)
  const methods: StoredMethod[] = []
  for (const method of shared?.methods ?? []) {
    const baseline = snapshot(method)
    if (!baseline || !shared) continue
    const media: StoredMethod['media'] = []
    for (const id of collectMediaIds(baseline.body)) {
      const { asset, bytes } = await readManagementMethodMedia(root, shared, id, method.id, 'readable')
      if (createHash('sha256').update(bytes).digest('hex') !== asset.contentHash) throw new ScenarioError(503, 'SCENARIO_MEDIA_INVALID')
      media.push({ id, mimeType: asset.mimeType, base64: bytes.toString('base64') })
    }
    methods.push({ id: method.id, code: method.code, scenarioOnly: false, baseline, baselineRetired: false,
      retired: false, baselineLinks: state.dutyMap?.methodLinks.filter(link => link.methodId === method.id) ?? [], media })
  }
  return { schemaVersion: 1, orgBaseline, baselineAt: new Date().toISOString(), methods }
}
export async function scenarioForNewDraft(root: string, source: WorkspaceDocumentResult) {
  const state = source.document.state
  const orgBaseline = withoutMethodLinks(state)
  if (source.version.kind === 'current') return freezeReadableMethods(root, state, orgBaseline)
  const parent = await readScenario(root, source.version.id)
  if (!parent?.store.baselineAt) return { schemaVersion: 1 as const, orgBaseline, baselineAt: null, methods: [] }
  const methods = parent.store.methods.map(method => {
    const baseline = content(method)
    const mediaIds = collectMediaIds(baseline.body)
    return { id: method.id, code: method.code, scenarioOnly: method.scenarioOnly, baseline,
      baselineRetired: method.retired, retired: method.retired, baselineLinks: activeLinks(method, state),
      media: method.media.filter(asset => mediaIds.includes(asset.id)) }
  })
  return { schemaVersion: 1 as const, orgBaseline, baselineAt: new Date().toISOString(), methods }
}
export function scenarioRevision(selected: WorkspaceDocumentResult, revision?: string) {
  return selected.version.revision + '.' + (revision ?? 'missing')
}
function visible(method: StoredMethod, shared: Map<string, ManagementMethodV1>, access: ScenarioAccess) {
  return method.scenarioOnly ? access.readDraft : access.readReadable && !!shared.get(method.id)?.readableSnapshot
}
export function scenarioView(selected: WorkspaceDocumentResult, data: Awaited<ReturnType<typeof readScenario>>,
  shared: Map<string, ManagementMethodV1>, access: ScenarioAccess): ScenarioMethodsView {
  const store = data?.store
  const write = access.write && selected.version.status === 'active'
  return { versionId: selected.version.id, versionName: selected.version.name, revision: scenarioRevision(selected, data?.revision),
    baselineStatus: store?.baselineAt ? 'fixed' : 'missing', baselineAt: store?.baselineAt ?? null,
    orgBaseline: store?.orgBaseline ?? null, canInitialize: write && access.readReadable && !store?.baselineAt,
    canCreate: write && access.create && !!store?.baselineAt,
    methods: (store?.methods ?? []).filter(method => visible(method, shared, access)).map(method => ({
      id: method.id, code: method.code, scenarioOnly: method.scenarioOnly, baseline: method.baseline, scenario: content(method),
      current: snapshot(shared.get(method.id)), retired: method.retired, baselineRetired: method.baselineRetired,
      links: activeLinks(method, selected.document.state).map(link => link.target), baselineLinks: method.baselineLinks.map(link => link.target),
      canEdit: write && access.editDraft,
    })) }
}
export function scenarioMap(store: ScenarioStore | undefined, state: OrgDirectoryState, canSee: (id: string, scenarioOnly: boolean) => boolean) {
  const visibleMethods = (store?.methods ?? []).filter(method => canSee(method.id, method.scenarioOnly))
  return { methods: visibleMethods.map(method => ({ id: method.id, code: method.code, title: content(method).title })),
    links: visibleMethods.flatMap(method => activeLinks(method, state)) }
}
export function scenarioMedia(store: ScenarioStore | undefined, methodId: string, mediaId: string, shared: Map<string, ManagementMethodV1>, access: ScenarioAccess) {
  const method = store?.methods.find(item => item.id === methodId)
  const asset = method && visible(method, shared, access) && method.media.find(item => item.id === mediaId)
  if (!asset) throw new ScenarioError(404, 'MEDIA_NOT_FOUND')
  return asset
}
export function requireCommandAccess(store: ScenarioStore | undefined, command: ScenarioMethodCommand, shared: Map<string, ManagementMethodV1>, access: ScenarioAccess) {
  if (!access.write) throw new ScenarioError(403, 'WORKSPACE_WRITE_FORBIDDEN')
  if (command.type === 'initialize') {
    if (!access.readReadable) throw new ScenarioError(403, 'SCENARIO_FORBIDDEN')
    return
  }
  if (!store?.baselineAt) throw new ScenarioError(409, 'SCENARIO_BASELINE_MISSING')
  if (command.type === 'create') {
    if (!access.create) throw new ScenarioError(403, 'SCENARIO_FORBIDDEN')
    return
  }
  const method = store.methods.find(item => item.id === command.methodId)
  if (!method || !visible(method, shared, access)) throw new ScenarioError(404, 'METHOD_NOT_FOUND')
  if (!access.editDraft) throw new ScenarioError(403, 'SCENARIO_FORBIDDEN')
}
function checkedBody(body: unknown, media: StoredMethod['media']) {
  const result = validateEditorDocument(body)
  if (!result.ok || validateEditorSemantics(result.document).length) throw new ScenarioError(422, 'SCENARIO_BODY_INVALID')
  if (collectMediaIds(result.document).some(id => !media.some(asset => asset.id === id))) throw new ScenarioError(422, 'SCENARIO_MEDIA_INVALID')
  return result.document
}
function replaceLinks(method: StoredMethod, targets: DutyMapTarget[], state: OrgDirectoryState) {
  const seen = new Set<string>()
  const previous = method.links ?? method.baselineLinks
  method.links = targets.map(target => {
    const key = target.kind + ':' + target.id
    if (seen.has(key) || !targetExists(state, target)) throw new ScenarioError(422, 'SCENARIO_TARGET_INVALID')
    seen.add(key)
    return previous.find(link => link.target.kind === target.kind && link.target.id === target.id)
      ?? { id: randomUUID(), methodId: method.id, target }
  })
}
export function applyScenarioCommand(store: ScenarioStore, command: Exclude<ScenarioMethodCommand, { type: 'initialize' }>, state: OrgDirectoryState) {
  if (command.type === 'create') {
    const method: StoredMethod = { id: 'scenario-' + randomUUID(), code: '草案-' + (1 + store.methods.filter(item => item.scenarioOnly).length),
      scenarioOnly: true, baseline: null, edit: { title: command.title, body: checkedBody(command.body, []), revision: randomUUID() },
      baselineLinks: [], baselineRetired: false, retired: false, media: [] }
    replaceLinks(method, command.links ?? [], state)
    store.methods.push(method)
    return
  }
  const method = store.methods.find(item => item.id === command.methodId)
  if (!method) throw new ScenarioError(404, 'METHOD_NOT_FOUND')
  if (command.type === 'edit') {
    const body = checkedBody(command.body, method.media)
    if (command.links) replaceLinks(method, command.links, state)
    if (method.baseline?.title === command.title && canonicalJson(method.baseline.body) === canonicalJson(body)) delete method.edit
    else method.edit = { title: command.title, body, revision: randomUUID() }
  } else if (command.type === 'retire') {
    if (method.scenarioOnly) throw new ScenarioError(422, 'SCENARIO_RETIRE_INVALID')
    method.retired = command.retired
  } else replaceLinks(method, command.links, state)
}
