import { groupBy } from './collections'
import { dutyMapTargetKey } from './dutyMap'
import type { DutyMapData, DutyMapNodeRef, DutyMapProjection } from './dutyMap'
import type { DutyMapEdit } from './dutyMapEditing'

export type DutyMapPasteTarget = DutyMapNodeRef | { kind: 'company' }
type Source = Pick<DutyMapProjection, 'departments' | 'duties' | 'map'>
type DeepReadonly<T> = T extends object ? { readonly [K in keyof T]: DeepReadonly<T[K]> } : T
export interface DutyMapClipboardNode {
  ref: DutyMapNodeRef
  parent: DutyMapNodeRef | null
  title: string
  order: number
  description: string | null
  planningStage: 'long-term' | null
  side?: 'left' | 'right'
}
export type DutyMapClipboard = DeepReadonly<{
  schemaVersion: 1
  mode: 'copy' | 'cut'
  versionId: string
  rootRefs: DutyMapNodeRef[]
  nodes: DutyMapClipboardNode[]
  chapterLinks: DutyMapData['chapterLinks']
  methodLinks: DutyMapData['methodLinks']
  sourceStructureFingerprint: string
}>

// Adapted from ProJED/src/components/MindMap/mindMapClipboard.ts:
// normalizeMindMapForestRoots, collectMindMapForestTaskIds, copy snapshots and
// getMindMapCutStructureFingerprint. No task stores, personnel or credentials.
function sourceNodes(source: Source): DutyMapClipboardNode[] {
  if (!source.map) throw new Error('此版本尚未建立職掌圖')
  const map = source.map
  const memberships = groupBy(map.memberships, m => m.dutyId)
  return [
    ...source.departments.map((d, i): DutyMapClipboardNode => {
      const layout = map.departmentLayout.find(l => l.departmentId === d.id)
      return { ref: { kind: 'department', id: d.id }, parent: null, title: d.name, order: layout?.order ?? i, side: layout?.side ?? (i % 2 ? 'right' : 'left'), description: null, planningStage: null }
    }),
    ...map.groups.map((g): DutyMapClipboardNode => ({ ref: { kind: 'group', id: g.id }, parent: { kind: 'department', id: g.departmentId }, title: g.title, order: g.order, description: null, planningStage: null })),
    ...source.duties.map((d, i): DutyMapClipboardNode => {
      const membership = memberships.get(d.id)?.[0]
      return { ref: { kind: 'duty', id: d.id }, parent: membership ? { kind: 'group', id: membership.groupId } : null, title: d.title, order: membership?.order ?? i, description: d.description, planningStage: membership?.planningStage ?? null }
    }),
  ]
}

export function normalizeDutyMapForestRoots(source: Source, refs: readonly DutyMapNodeRef[]): DutyMapNodeRef[] {
  const nodes = new Map(sourceNodes(source).map(n => [dutyMapTargetKey(n.ref), n]))
  const selected = new Map(refs.map(ref => [dutyMapTargetKey(ref), ref]))
  for (const key of selected.keys()) if (!nodes.has(key)) throw new Error('選取的職掌節點不存在')
  return [...selected.values()].filter(ref => {
    let parent = nodes.get(dutyMapTargetKey(ref))!.parent
    while (parent) {
      if (selected.has(dutyMapTargetKey(parent))) return false
      parent = nodes.get(dutyMapTargetKey(parent))?.parent ?? null
    }
    return true
  }).map(ref => ({ ...ref }))
}

function collectForest(source: Source, roots: readonly DutyMapNodeRef[]) {
  const nodes = sourceNodes(source), byKey = new Map(nodes.map(n => [dutyMapTargetKey(n.ref), n]))
  const children = groupBy(nodes, n => n.parent && dutyMapTargetKey(n.parent))
  const result: DutyMapClipboardNode[] = [], visited = new Set<string>()
  const visit = (ref: DutyMapNodeRef) => {
    const key = dutyMapTargetKey(ref), node = byKey.get(key)
    if (!node) throw new Error('剪下來源已變更，請重新剪下')
    if (visited.has(key)) return
    visited.add(key); result.push(node)
    children.get(key)?.sort((a, b) => a.order - b.order).forEach(child => visit(child.ref))
  }
  roots.forEach(visit)
  return result
}

export function getDutyMapCutStructureFingerprint(source: Source, roots: readonly DutyMapNodeRef[]) {
  return fingerprint(roots, collectForest(source, roots))
}

function fingerprint(roots: readonly DutyMapNodeRef[], nodes: DutyMapClipboardNode[]) {
  return JSON.stringify({ roots: roots.map(dutyMapTargetKey), nodes: nodes
    .map(n => ({ key: dutyMapTargetKey(n.ref), parent: n.parent && dutyMapTargetKey(n.parent), order: n.order, side: n.side }))
    .sort((a, b) => a.key.localeCompare(b.key)) })
}

function freezeSnapshot<T>(value: T): DeepReadonly<T> {
  if (value && typeof value === 'object') { Object.values(value).forEach(freezeSnapshot); Object.freeze(value) }
  return value as DeepReadonly<T>
}

export function createDutyMapClipboard(projection: DutyMapProjection, refs: readonly DutyMapNodeRef[], mode: 'copy' | 'cut'): DutyMapClipboard {
  const rootRefs = normalizeDutyMapForestRoots(projection, refs)
  if (!rootRefs.length) throw new Error('請先選取要複製或剪下的節點')
  const nodes = collectForest(projection, rootRefs), keys = new Set(nodes.map(n => dutyMapTargetKey(n.ref)))
  return freezeSnapshot(structuredClone({ schemaVersion: 1 as const, mode, versionId: projection.versionId, rootRefs, nodes,
    chapterLinks: projection.map!.chapterLinks.filter(l => keys.has(dutyMapTargetKey(l.target))),
    methodLinks: projection.map!.methodLinks.filter(l => keys.has(dutyMapTargetKey(l.target))),
    sourceStructureFingerprint: fingerprint(rootRefs, nodes),
  }))
}

export function getDutyMapClipboardText(clipboard: DutyMapClipboard): string {
  const lines: string[] = []
  const byKey = groupBy(clipboard.nodes, n => dutyMapTargetKey(n.ref))
  const children = groupBy(clipboard.nodes, n => n.parent && dutyMapTargetKey(n.parent))
  const visit = (ref: DutyMapNodeRef, depth: number) => {
    const node = byKey.get(dutyMapTargetKey(ref))?.[0]
    if (!node) throw new Error('剪貼簿缺少職掌節點')
    lines.push('\t'.repeat(depth) + node.title.replace(/[\r\n\t]+/g, ' '))
    children.get(dutyMapTargetKey(ref))?.sort((a, b) => a.order - b.order).forEach(n => visit(n.ref, depth + 1))
  }
  clipboard.rootRefs.forEach(ref => visit(ref, 0))
  return lines.join('\n')
}

export function dutyMapClipboardRootKind(clipboard: DutyMapClipboard, target: DutyMapPasteTarget) {
  const kinds = new Set(clipboard.rootRefs.map(ref => ref.kind))
  if (kinds.size !== 1) throw new Error('請選取同一層級的節點再貼上，不能混合部門、大項與細項')
  const kind = clipboard.rootRefs[0]?.kind
  const compatible = kind === 'department' ? target.kind === 'company' : kind === 'group' ? target.kind === 'department' || target.kind === 'group' : kind === 'duty' && (target.kind === 'group' || target.kind === 'duty')
  if (!compatible) throw new Error('貼上層級不相容：部門貼到公司，大項貼到部門或大項後，細項貼到大項或細項後')
  return kind!
}

export function buildDutyMapPasteCommand(clipboard: DutyMapClipboard, target: DutyMapPasteTarget, makeId: () => string = () => crypto.randomUUID()): { edit: DutyMapEdit; rootRefs: DutyMapNodeRef[] } {
  dutyMapClipboardRootKind(clipboard, target)
  const idMap: Record<string, string> = Object.create(null), allocated = new Set<string>()
  const allocate = (key: string) => {
    const id = makeId()
    if (!id.trim() || id.length > 256 || allocated.has(id)) throw new Error('貼上識別碼無效或重複')
    allocated.add(id); idMap[key] = id
  }
  if (clipboard.mode === 'copy') {
    clipboard.nodes.forEach(n => allocate(dutyMapTargetKey(n.ref)))
    clipboard.chapterLinks.forEach(l => allocate('chapter-link:' + l.id))
    clipboard.methodLinks.forEach(l => allocate('method-link:' + l.id))
  }
  return {
    edit: { type: 'paste', clipboard, target: { ...target }, idMap },
    rootRefs: clipboard.rootRefs.map(ref => ({ kind: ref.kind, id: clipboard.mode === 'cut' ? ref.id : idMap[dutyMapTargetKey(ref)] })),
  }
}

/** Tabs express fixed department -> group -> duty levels; never flatten excess depth. */
export function buildDutyMapTextPasteCommand(text: string, target: DutyMapPasteTarget, makeId: () => string = () => crypto.randomUUID()): { edit: DutyMapEdit; rootRefs: DutyMapNodeRef[] } {
  const kinds = ['department', 'group', 'duty'] as const
  const base = target.kind === 'company' ? 0 : target.kind === 'department' ? 1 : 2
  const nodes: DutyMapClipboardNode[] = [], rootRefs: DutyMapNodeRef[] = [], stack: DutyMapNodeRef[] = []
  const orders = new Map<string, number>()
  for (const line of text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n').filter(line => line.trim())) {
    if (/^ +/.test(line)) throw new Error('階層縮排請使用 Tab，不能以空白混充縮排')
    const depth = line.match(/^\t*/)![0].length, title = line.slice(depth).trim()
    if (base + depth > 2 || depth > stack.length) throw new Error('貼上縮排超出部門／大項／細項層級，或跳過上層')
    const maxLength = kinds[base + depth] === 'duty' ? 120 : kinds[base + depth] === 'group' ? 500 : 300
    if (!title || title.length > maxLength) throw new Error(`貼上名稱需為 1～${maxLength} 個字`)
    const ref: DutyMapNodeRef = { kind: kinds[base + depth], id: 'outline-' + nodes.length }
    const parent = depth ? stack[depth - 1] : null, parentKey = parent ? dutyMapTargetKey(parent) : 'company'
    const order = orders.get(parentKey) ?? 0
    nodes.push({ ref, parent, title, order, description: null, planningStage: null })
    orders.set(parentKey, order + 10); stack.length = depth; stack.push(ref)
    if (!depth) rootRefs.push(ref)
  }
  if (!nodes.length) throw new Error('沒有可貼上的文字')
  const clipboard: DutyMapClipboard = freezeSnapshot({ schemaVersion: 1 as const, mode: 'copy' as const, versionId: '', rootRefs, nodes, chapterLinks: [], methodLinks: [], sourceStructureFingerprint: '' })
  return buildDutyMapPasteCommand(clipboard, target, makeId)
}
