import { DEFAULT_DUTY_MAP_VIEW, dutyMapTargetKey } from './dutyMap'
import type { DutyMapData, DutyMapNodeRef, DutyMapPoint, DutyMapProjection, DutyMapReviewFinding, DutyMapTarget, DutyMapViewState, DutyMethodSummary } from './dutyMap'

export const DUTY_MAP_COLORS = { blue: '#286eb5', orange: '#ac570e', green: '#26804c', purple: '#8151a0', teal: '#147b76' }
const chapterShortNames = ['策略治理', '客戶商務', '產品工程', '採購付款', '生產庫存', '品質管理', '安裝售後', '人力薪工', '設施環安', '資訊知識', '會計財務', '稽核改善']
export const dutyChapterShortName = (id: string, fallback: string) => chapterShortNames[Number(id) - 1] ?? fallback

export function dutyMapChapterLinks(projection: DutyMapProjection, target: DutyMapTarget, aggregate = false) {
  const map = projection.map
  const targets = new Set([dutyMapTargetKey(target)])
  if (aggregate && target.kind === 'group') map?.memberships.filter(m => m.groupId === target.id).forEach(m => targets.add('duty:' + m.dutyId))
  return map?.chapterLinks.filter(link => targets.has(dutyMapTargetKey(link.target))) ?? []
}

export function getDutyMapMethods(projection: DutyMapProjection, target: DutyMapTarget) {
  // Resolve only the server's readable summaries; absent documents never expose IDs or names.
  const ids = new Set(projection.map?.methodLinks.filter(link => link.target.kind === target.kind && link.target.id === target.id).map(link => link.methodId))
  return projection.methods.filter(method => ids.has(method.id))
}
export const dutyMapMethodLabel = (method: DutyMethodSummary) => (method.code ? `${method.code} · ` : '') + method.title

const deliveryShortLabels: Record<string, string> = {
  '客戶需求、工況與使用回饋': '需求與使用回饋',
  '改良／新品方案與驗證要求': '改良方案與驗證',
  '試作、現場驗證與使用回饋': '試作與驗證回饋',
  '驗證成果與產品應用方案': '驗證成果與應用',
  '組裝經驗、異常與採用回饋': '組裝與異常回饋',
  '核定組裝圖示與檢查依據': '組裝圖示與檢查',
  '成本分析與改善重點': '成本分析與改善',
  '實作成本與改善結果': '成本與改善成果',
}
/** Display-only summary; the editable full delivery text stays unchanged. */
export function getDutyMapRelationshipLabel(delivery: string) {
  const normalized = delivery.trim().replace(/\s+/g, ' ')
  const chars = [...(deliveryShortLabels[normalized] ?? normalized)]
  const text = chars.length > 12 ? chars.slice(0, 11).join('') + '…' : chars.join('')
  return { text, width: Math.ceil(Math.max(36, textWidth(text, 12) + 16)), height: 26 }
}

export function filterDutyMap(projection: DutyMapProjection, view: DutyMapViewState) {
  const map = projection.map
  const selectedRelationships = map?.relationships.filter(r => r.flywheelId === view.flywheelId) ?? []
  const methodId = view.methodId && projection.methods.some(method => method.id === view.methodId) ? view.methodId : null
  const departmentIds = new Set(view.departmentId ? [view.departmentId] : projection.departments.map(d => d.id))
  if (view.departmentId && view.flywheelId) selectedRelationships.forEach(r => {
    if (r.fromDepartmentId === view.departmentId) departmentIds.add(r.toDepartmentId)
    if (r.toDepartmentId === view.departmentId) departmentIds.add(r.fromDepartmentId)
  })
  const groups = (map?.groups ?? []).filter(group => departmentIds.has(group.departmentId)).flatMap(group => {
    const groupTarget = { kind: 'group' as const, id: group.id }
    const groupHasChapter = !view.chapterId || dutyMapChapterLinks(projection, groupTarget).some(l => l.chapterId === view.chapterId)
    const groupHasMethod = !methodId || Boolean(map?.methodLinks.some(link => link.target.kind === 'group' && link.target.id === group.id && link.methodId === methodId))
    const groupMatches = groupHasChapter && groupHasMethod
    const memberships = (map?.memberships ?? []).filter(m => m.groupId === group.id)
      .filter(m => {
        const dutyTarget = { kind: 'duty' as const, id: m.dutyId }
        const dutyHasChapter = !view.chapterId || groupHasChapter || dutyMapChapterLinks(projection, dutyTarget).some(l => l.chapterId === view.chapterId)
        const dutyHasMethod = !methodId || groupHasMethod || Boolean(map?.methodLinks.some(link => link.target.kind === 'duty' && link.target.id === m.dutyId && link.methodId === methodId))
        return groupMatches || dutyHasChapter && dutyHasMethod
      })
      .sort((a, b) => a.order - b.order)
    return groupMatches || memberships.length ? [{ ...group, memberships }] : []
  }).sort((a, b) => a.order - b.order)
  const hasDutyFilter = Boolean(view.chapterId || methodId)
  const departments = projection.departments.filter(d => departmentIds.has(d.id) && (!hasDutyFilter || groups.some(g => g.departmentId === d.id)))
  const visibleIds = new Set(departments.map(d => d.id))
  return { departments, groups, relationships: selectedRelationships.filter(r => visibleIds.has(r.fromDepartmentId) && visibleIds.has(r.toDepartmentId)) }
}

/** Explicit model references and registered chapter links only; no inferred gaps. */
export function dutyMapFindingRefs(projection: DutyMapProjection, finding: DutyMapReviewFinding) {
  const refs = new Map(finding.nodeRefs.map(ref => [dutyMapTargetKey(ref), ref]))
  projection.map?.relationships.filter(r => finding.relationshipIds.includes(r.id)).forEach(r => {
    refs.set('department:' + r.fromDepartmentId, { kind: 'department', id: r.fromDepartmentId })
    refs.set('department:' + r.toDepartmentId, { kind: 'department', id: r.toDepartmentId })
  })
  if (!finding.nodeRefs.length) projection.map?.chapterLinks.filter(l => finding.chapterIds.includes(l.chapterId)).forEach(l => refs.set(dutyMapTargetKey(l.target), l.target))
  return [...refs.values()]
}

export function revealDutyMapFindings(projection: DutyMapProjection, findings: DutyMapReviewFinding[]): DutyMapViewState {
  const refs = findings.flatMap(f => dutyMapFindingRefs(projection, f))
  const groups = new Set(refs.filter(r => r.kind === 'group').map(r => r.id))
  const duties = new Set(refs.filter(r => r.kind === 'duty').map(r => r.id))
  projection.map?.memberships.filter(m => duties.has(m.dutyId)).forEach(m => groups.add(m.groupId))
  return { ...DEFAULT_DUTY_MAP_VIEW, expandedGroupIds: [...groups], selectedNode: null }
}

export interface DutyMapRect { x: number; y: number; width: number; height: number }
export interface DutyMapLayoutNode extends DutyMapRect { key: string; ref: DutyMapNodeRef; title: string; titleWidth: number; side: 'left' | 'right'; parentKey: string; expanded?: boolean; childCount: number }
export interface DutyMapLayout {
  width: number
  height: number
  /** Content bounds in the returned, nonnegative scene coordinates (excluding scene padding). */
  bounds: DutyMapRect
  /** Final relationship/label normalization shift, excluded from persisted geometry. */
  coordinateOffset: DutyMapPoint
  company: DutyMapRect
  nodes: DutyMapLayoutNode[]
  branches: string[]
  cycles: Array<DutyMapRect & { departmentId: string }>
  relationships: Array<{ relationship: DutyMapData['relationships'][number]; d: string; label: DutyMapPoint; start: DutyMapPoint; end: DutyMapPoint; controlPoints: [DutyMapPoint, DutyMapPoint] }>
}
const center = (r: DutyMapRect): DutyMapPoint => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 })

export function intersectDutyMapRect(rect: DutyMapRect, toward: DutyMapPoint): DutyMapPoint {
  const c = center(rect), dx = toward.x - c.x, dy = toward.y - c.y
  const factor = Math.min(dx ? rect.width / 2 / Math.abs(dx) : Infinity, dy ? rect.height / 2 / Math.abs(dy) : Infinity)
  return Number.isFinite(factor) ? { x: c.x + dx * factor, y: c.y + dy * factor } : { x: c.x + rect.width / 2, y: c.y }
}

// Pure cubic path/point and horizontal branch math adapted from ProJED
// C:/Users/user/.codex/worktrees/projed-independent-dev/ProJED/src/components/MindMap/mindMapGeometry.ts
// (createLocalConnectorPath/getCubicPoint). No board state, deduplication or storage is reused.
function cubicPath(a: DutyMapPoint, c1: DutyMapPoint, c2: DutyMapPoint, b: DutyMapPoint) {
  return `M ${a.x.toFixed(2)} ${a.y.toFixed(2)} C ${c1.x.toFixed(2)} ${c1.y.toFixed(2)} ${c2.x.toFixed(2)} ${c2.y.toFixed(2)} ${b.x.toFixed(2)} ${b.y.toFixed(2)}`
}
function cubicMiddle(a: DutyMapPoint, c1: DutyMapPoint, c2: DutyMapPoint, b: DutyMapPoint) {
  return { x: (a.x + 3 * c1.x + 3 * c2.x + b.x) / 8, y: (a.y + 3 * c1.y + 3 * c2.y + b.y) / 8 }
}
function cubicPoint(a: DutyMapPoint, c1: DutyMapPoint, c2: DutyMapPoint, b: DutyMapPoint, t: number) {
  const s = 1 - t
  return { x: s ** 3 * a.x + 3 * s ** 2 * t * c1.x + 3 * s * t ** 2 * c2.x + t ** 3 * b.x,
    y: s ** 3 * a.y + 3 * s ** 2 * t * c1.y + 3 * s * t ** 2 * c2.y + t ** 3 * b.y }
}
function branchPath(from: DutyMapRect, to: DutyMapRect, side: 'left' | 'right') {
  const right = side === 'right'
  const a = { x: from.x + (right ? from.width : 0), y: center(from).y }
  const b = { x: to.x + (right ? 0 : to.width), y: center(to).y }
  const delta = Math.abs(b.x - a.x) * .5 * (right ? 1 : -1)
  return cubicPath(a, { x: a.x + delta, y: a.y }, { x: b.x - delta, y: b.y }, b)
}
function relationshipCurve(from: DutyMapRect, to: DutyMapRect, lane = 0, geometry?: DutyMapData['relationships'][number]['geometry']) {
  const a = center(from), b = center(to), distance = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y))
  // Reversed endpoints reverse the normal too: opposite arrows retain separate lanes.
  const offset = 110 + lane * 72
  const normal = { x: -(b.y - a.y) / distance * offset, y: (b.x - a.x) / distance * offset }
  const c1 = geometry?.controlPoints?.[0] ?? { x: a.x + (b.x - a.x) / 3 + normal.x, y: a.y + (b.y - a.y) / 3 + normal.y }
  const c2 = geometry?.controlPoints?.[1] ?? { x: a.x + (b.x - a.x) * 2 / 3 + normal.x, y: a.y + (b.y - a.y) * 2 / 3 + normal.y }
  const start = intersectDutyMapRect(from, geometry?.startAnchor ?? c1)
  const end = intersectDutyMapRect(to, geometry?.endAnchor ?? c2)
  return { c1, c2, label: geometry?.labelPosition ?? cubicMiddle(start, c1, c2, end), start, end }
}

export function makeDutyMapRelationship(from: DutyMapRect, to: DutyMapRect, lane = 0, geometry?: DutyMapData['relationships'][number]['geometry']) {
  const { c1, c2, ...points } = relationshipCurve(from, to, lane, geometry)
  return { ...points, controlPoints: [c1, c2] as [DutyMapPoint, DutyMapPoint], d: cubicPath(points.start, c1, c2, points.end) }
}

// ProJED-derived metrics: 14px titles, 260px maximum title box, 20px between
// levels and 12px between children. Topic padding is compacted to 3px/6px.
// No DOM or persisted layout state.
const SCENE_PADDING = 24, CHILD_GAP = 12, DEPARTMENT_GAP = 16, NODE_GAP = 20
const textWidth = (text: string, font: number) => [...text].reduce((sum, char) => sum + (/\p{Mark}/u.test(char) ? 0 : char === '\t' ? font * 2.4 : char.codePointAt(0)! > 255 ? font : font * .6), 0)
function textLines(text: string, width: number, font: number) {
  let lines = 1, used = 0
  // Keep Latin words together when possible, with overflow-wrap:anywhere for long tokens.
  for (const token of text.replace(/\r\n?/g, '\n').match(/\n|[!-~]+|[^\S\n]+|[^\x00-\x7f]/gu) ?? []) {
    if (token === '\n') { lines++; used = 0; continue }
    const size = textWidth(token, font)
    if (used && used + size > width) { lines++; used = 0 }
    if (/^\s+$/.test(token) && !used) continue
    for (const char of token) {
      const next = textWidth(char, font)
      if (used && used + next > width) { lines++; used = 0 }
      used += next
    }
  }
  return lines
}
function nodeSize(projection: DutyMapProjection, view: DutyMapViewState, ref: DutyMapNodeRef, title: string) {
  const department = ref.kind === 'department'
  const tags = !department && view.showChapters ? dutyMapChapterLinks(projection, ref as DutyMapTarget, ref.kind === 'group')
    .filter((link, index, links) => links.findIndex(l => l.chapterId === link.chapterId && l.kind === link.kind) === index)
    .flatMap(link => {
      const chapter = projection.chapters.find(c => c.chapterId === link.chapterId)
      return chapter ? [(link.kind === 'collaboration' ? '↗ ' : '') + dutyChapterShortName(chapter.chapterId, chapter.displayName)] : []
    }) : []
  // Annotations follow the title in one horizontal row. Reserve their complete
  // width so branches, adjacent topics and fit-to-view include readable methods.
  const labels = [...tags, ...(!department && view.showMethods ? getDutyMapMethods(projection, ref as DutyMapTarget).map(dutyMapMethodLabel) : [])]
  const titleWidth = Math.ceil(Math.max(18, Math.min(department ? 166 : 246, Math.max(...title.split('\n').map(line => textWidth(line, 14))))))
  const labelWidths = labels.map(label => Math.ceil(Math.min(246, textWidth(label, 11) + 10)))
  const annotationsWidth = labelWidths.reduce((sum, width) => sum + width, 0) + Math.max(0, labels.length - 1) * 2
  const annotationsHeight = Math.max(0, ...labels.map((label, i) => textLines(label, labelWidths[i] - 10, 11) * 18))
  return { titleWidth, width: titleWidth + 14 + (labels.length ? annotationsWidth + 6 : 0), height: Math.max(30, 8 + Math.max(textLines(title, titleWidth, 14) * 22, annotationsHeight)) }
}
const stackHeight = (heights: number[], gap: number) => heights.reduce((sum, height) => sum + height, 0) + Math.max(0, heights.length - 1) * gap
function unionRects(rects: DutyMapRect[]): DutyMapRect {
  const x = Math.min(...rects.map(r => r.x)), y = Math.min(...rects.map(r => r.y))
  return { x, y, width: Math.max(...rects.map(r => r.x + r.width)) - x, height: Math.max(...rects.map(r => r.y + r.height)) - y }
}
function curveBounds(curve: ReturnType<typeof relationshipCurve>): DutyMapRect {
  const { start, c1, c2, end } = curve
  // True cubic extrema keep the scene compact even when controls extend far outside it.
  const extent = (a: number, b: number, c: number, d: number) => {
    const qa = -a + 3 * b - 3 * c + d, qb = 2 * (a - 2 * b + c), qc = b - a
    const discriminant = qb * qb - 4 * qa * qc
    const roots = Math.abs(qa) < 1e-9 ? (Math.abs(qb) < 1e-9 ? [] : [-qc / qb])
      : discriminant < 0 ? [] : [(-qb + Math.sqrt(discriminant)) / (2 * qa), (-qb - Math.sqrt(discriminant)) / (2 * qa)]
    const values = [a, d, ...roots.filter(t => t > 0 && t < 1).map(t => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t ** 2 * c + t ** 3 * d)]
    return [Math.min(...values), Math.max(...values)]
  }
  const [left, right] = extent(start.x, c1.x, c2.x, end.x), [top, bottom] = extent(start.y, c1.y, c2.y, end.y)
  // Stroke and arrowhead clearance, including endpoints.
  return { x: left - 10, y: top - 10, width: right - left + 20, height: bottom - top + 20 }
}

export function buildDutyMapLayout(projection: DutyMapProjection, view: DutyMapViewState, options: { collapsedDepartmentIds?: readonly string[]; nodeHeights?: ReadonlyMap<string, number> } = {}): DutyMapLayout {
  const filtered = filterDutyMap(projection, view), map = projection.map
  const nodes: DutyMapLayoutNode[] = [], cycles: DutyMapLayout['cycles'] = []
  const hub: DutyMapRect = { x: -95, y: -32, width: 190, height: 64 }
  const collapsed = new Set(options.collapsedDepartmentIds), dutiesById = new Map(projection.duties.map(d => [d.id, d]))
  const sides = new Map(projection.departments.map((d, index) => [d.id, map?.departmentLayout.find(l => l.departmentId === d.id) ?? { side: index % 2 ? 'right' as const : 'left' as const, order: index }]))
  type Tree = { node: DutyMapLayoutNode; children: Tree[]; contentHeight: number; height: number; cycle?: DutyMapLayout['cycles'][number] }
  const tree = (ref: DutyMapNodeRef, title: string, side: 'left' | 'right', parentKey: string, children: Tree[], childCount: number, expanded?: boolean): Tree => {
    const node = { key: dutyMapTargetKey(ref), ref, title, side, parentKey, expanded, childCount, x: 0, y: 0, ...nodeSize(projection, view, ref, title) }
    node.height = Math.max(30, options.nodeHeights?.get(node.key) ?? node.height)
    const contentHeight = Math.max(node.height, stackHeight(children.map(c => c.height), CHILD_GAP))
    return { node, children, contentHeight, height: contentHeight }
  }
  const departments = filtered.departments.map(dept => {
    const side = sides.get(dept.id)!.side, groups = filtered.groups.filter(g => g.departmentId === dept.id)
    const expanded = view.level !== 'departments' && !collapsed.has(dept.id)
    const children = expanded ? groups.map(group => {
      const groupExpanded = view.level === 'details' || view.expandedGroupIds.includes(group.id)
      const duties = group.memberships.flatMap(m => { const duty = dutiesById.get(m.dutyId); return duty ? [duty] : [] })
      return tree({ kind: 'group', id: group.id }, group.title, side, 'department:' + dept.id,
        groupExpanded ? duties.map(d => tree({ kind: 'duty', id: d.id }, d.title, side, 'group:' + group.id, [], 0)) : [], duties.length, groupExpanded)
    }) : []
    const result = tree({ kind: 'department', id: dept.id }, dept.name, side, 'company', children, groups.length, expanded && groups.length > 0)
    const cycle = map?.flywheels.find(f => f.id === view.flywheelId && f.presentation === 'department-cycle' && f.departmentId === dept.id)
    if (cycle) {
      const { width, height } = getDutyMapRelationshipLabel(cycle.title)
      result.cycle = { departmentId: dept.id, x: 0, y: 0, width, height }
      result.height += CHILD_GAP + height
    }
    return result
  })
  const place = (item: Tree, parent: DutyMapRect, top: number, gap: number) => {
    const { node } = item
    node.x = node.side === 'right' ? parent.x + parent.width + gap : parent.x - gap - node.width
    node.y = top + (item.contentHeight - node.height) / 2
    nodes.push(node)
    let childY = top + (item.contentHeight - stackHeight(item.children.map(c => c.height), CHILD_GAP)) / 2
    for (const child of item.children) { place(child, node, childY, NODE_GAP); childY += child.height + CHILD_GAP }
    if (item.cycle) {
      item.cycle.x = node.side === 'right' ? node.x : node.x + node.width - item.cycle.width
      item.cycle.y = top + item.contentHeight + CHILD_GAP
      cycles.push(item.cycle)
    }
  }
  for (const side of ['left', 'right'] as const) {
    const items = departments.filter(d => d.node.side === side).sort((a, b) => sides.get(a.node.ref.id)!.order - sides.get(b.node.ref.id)!.order)
    let top = -stackHeight(items.map(d => d.height), DEPARTMENT_GAP) / 2
    for (const item of items) { place(item, hub, top, 48); top += item.height + DEPARTMENT_GAP }
  }
  const moveRect = (rect: DutyMapRect, dx: number, dy: number) => { rect.x += dx; rect.y += dy }
  // Establish the same tree coordinate frame used by stored/manual relationship geometry.
  const treeBounds = unionRects([hub, ...nodes, ...cycles])
  for (const rect of [hub, ...nodes, ...cycles]) moveRect(rect, SCENE_PADDING - treeBounds.x, SCENE_PADDING - treeBounds.y)
  const baselineNodes = (view.departmentId || view.chapterId || view.methodId) && filtered.relationships.some(r => r.geometry && !r.geometry.basis)
    ? buildDutyMapLayout(projection, { ...view, departmentId: null, chapterId: null, methodId: null, flywheelId: null }, options).nodes : nodes
  const labelRects: DutyMapRect[] = []
  const curves: Array<{ relationship: DutyMapData['relationships'][number]; curve: ReturnType<typeof relationshipCurve> }> = []
  for (const [index, relationship] of filtered.relationships.entries()) {
    const from = nodes.find(n => n.key === 'department:' + relationship.fromDepartmentId), to = nodes.find(n => n.key === 'department:' + relationship.toDepartmentId)
    if (!from || !to) continue
    let geometry = relationship.geometry
    if (geometry?.basis || geometry && baselineNodes !== nodes) {
      const originalFrom = baselineNodes.find(n => n.key === from.key) ?? from, originalTo = baselineNodes.find(n => n.key === to.key) ?? to
      // New geometry binds to endpoint centers in the tree frame. It survives
      // normalization changes, disclosure and filters without a recursive baseline.
      // Geometry without a basis retains the original filter-only behavior.
      const deltaA = geometry.basis ? { x: center(from).x - geometry.basis.from.x, y: center(from).y - geometry.basis.from.y }
        : { x: from.x - originalFrom.x, y: center(from).y - center(originalFrom).y }
      const deltaB = geometry.basis ? { x: center(to).x - geometry.basis.to.x, y: center(to).y - geometry.basis.to.y }
        : { x: to.x - originalTo.x, y: center(to).y - center(originalTo).y }
      const moved = (point: DutyMapPoint, delta: DutyMapPoint) => ({ x: point.x + delta.x, y: point.y + delta.y })
      geometry = { ...geometry,
        startAnchor: geometry.startAnchor && moved(geometry.startAnchor, deltaA), endAnchor: geometry.endAnchor && moved(geometry.endAnchor, deltaB),
        controlPoints: geometry.controlPoints && [moved(geometry.controlPoints[0], deltaA), moved(geometry.controlPoints[1], deltaB)],
        labelPosition: geometry.labelPosition && moved(geometry.labelPosition, { x: (deltaA.x + deltaB.x) / 2, y: (deltaA.y + deltaB.y) / 2 }),
      }
    }
    const { width: labelWidth, height: labelHeight } = getDutyMapRelationshipLabel(relationship.delivery)
    if (!geometry?.labelPosition && !geometry?.controlPoints) {
      // Retain the original automatic route through the central free space,
      // using only a compact label's footprint. A same-side reverse curve must
      // not hide behind the department's topic branches or orphan its label.
      const a = center(from), b = center(to), x = center(hub).x, preferredY = (a.y + b.y) / 2
      const obstacles = [hub, ...nodes, ...cycles, ...labelRects].filter(o => o.x < x + labelWidth / 2 + 10 && o.x + o.width > x - labelWidth / 2 - 10)
      const intervals = obstacles.map(o => ({ top: o.y - labelHeight / 2 - 10, bottom: o.y + o.height + labelHeight / 2 + 10 }))
      const y = [preferredY, ...intervals.flatMap(i => [i.top, i.bottom])].sort((a, b) => Math.abs(a - preferredY) - Math.abs(b - preferredY))
        .find(y => intervals.every(i => y <= i.top || y >= i.bottom))!
      const dx = (x - (a.x + b.x) / 2) / .75, dy = (y - (a.y + b.y) / 2) / .75
      geometry = { ...geometry, labelPosition: { x, y }, controlPoints: [
        { x: a.x + (b.x - a.x) / 3 + dx, y: a.y + (b.y - a.y) / 3 + dy },
        { x: a.x + (b.x - a.x) * 2 / 3 + dx, y: a.y + (b.y - a.y) * 2 / 3 + dy },
      ] }
    }
    const curve = relationshipCurve(from, to, Math.floor(index / 2), geometry)
    const labelRect = (p: DutyMapPoint) => ({ x: p.x - labelWidth / 2, y: p.y - labelHeight / 2, width: labelWidth, height: labelHeight })
    if (!geometry?.labelPosition) {
      const obstacles = [hub, ...nodes, ...cycles, ...labelRects]
      const free = (p: DutyMapPoint) => {
        const r = labelRect(p)
        return obstacles.every(o => r.x + r.width + 10 <= o.x || r.x >= o.x + o.width + 10 || r.y + r.height + 10 <= o.y || r.y >= o.y + o.height + 10)
      }
      // Prefer open points on the actual curve. Automatic label placement never
      // rewrites control points or a manually saved label position.
      const candidates = [.5, .35, .65, .2, .8].map(t => cubicPoint(curve.start, curve.c1, curve.c2, curve.end, t))
      const nearby = candidates.find(free)
      if (nearby) curve.label = nearby
      else {
        const x = curve.label.x, preferredY = curve.label.y
        const intervals = obstacles.filter(o => o.x < x + labelWidth / 2 + 10 && o.x + o.width > x - labelWidth / 2 - 10)
          .map(o => ({ top: o.y - labelHeight / 2 - 10, bottom: o.y + o.height + labelHeight / 2 + 10 }))
        const y = [preferredY, ...intervals.flatMap(i => [i.top, i.bottom])].sort((a, b) => Math.abs(a - preferredY) - Math.abs(b - preferredY))
          .find(y => free({ x, y }))!
        curve.label = { x, y }
      }
    }
    labelRects.push(labelRect(curve.label))
    curves.push({ relationship, curve })
  }
  const rawBounds = unionRects([hub, ...nodes, ...cycles, ...labelRects, ...curves.map(c => curveBounds(c.curve))])
  const dx = SCENE_PADDING - rawBounds.x, dy = SCENE_PADDING - rawBounds.y
  for (const rect of [hub, ...nodes, ...cycles]) moveRect(rect, dx, dy)
  const relationships = curves.map(({ relationship, curve }) => {
    const move = (p: DutyMapPoint) => ({ x: p.x + dx, y: p.y + dy })
    const start = move(curve.start), end = move(curve.end)
    const controlPoints: [DutyMapPoint, DutyMapPoint] = [move(curve.c1), move(curve.c2)]
    return { relationship, start, end, controlPoints, label: move(curve.label), d: cubicPath(start, ...controlPoints, end) }
  })
  const byKey = new Map(nodes.map(n => [n.key, n]))
  const branches = nodes.map(node => branchPath(node.parentKey === 'company' ? hub : byKey.get(node.parentKey)!, node, node.side))
  const bounds = { ...rawBounds, x: SCENE_PADDING, y: SCENE_PADDING }
  return { width: Math.ceil(bounds.width + 2 * SCENE_PADDING), height: Math.ceil(bounds.height + 2 * SCENE_PADDING), bounds, coordinateOffset: { x: dx, y: dy }, company: hub, nodes, branches, cycles, relationships }
}
