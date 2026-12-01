import { describe, expect, it } from 'vitest'
import { buildDutyMapProjection, DEFAULT_DUTY_MAP_VIEW, dutyMapDataSchema } from './dutyMap'
import { createDutyMapSeed } from './dutyMapSeed'
import { screenshotOrganizationState } from './screenshotData'
import { buildDutyMapLayout, dutyMapFindingRefs, filterDutyMap, getDutyMapMethods, getFlywheelLabelSize, intersectDutyMapRect, makeDutyMapRelationship, revealDutyMapFindings } from './dutyMapLayout'
import type { DutyMapLayout, DutyMapRect } from './dutyMapLayout'
import type { DutyMapReviewFinding, DutyMapViewState } from './dutyMap'

function fixture() {
  let id = 0
  const state = createDutyMapSeed({ ...screenshotOrganizationState, departments: [], duties: [], dutyPositionRelations: [], dutyMap: undefined }, () => `fixture-${++id}`)
  const projection = buildDutyMapProjection(state, { versionId: 'v1', versionName: '規劃一', versionKind: 'draft', revision: 'r1' }, [], true)
  return projection
}
const view = (patch: Partial<DutyMapViewState> = {}): DutyMapViewState => ({ ...DEFAULT_DUTY_MAP_VIEW, expandedGroupIds: [], ...patch })
const overlaps = (a: DutyMapRect, b: DutyMapRect) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
const labelBounds = (row: DutyMapLayout['relationships'][number]) => {
  const { width, height } = getFlywheelLabelSize(row.relationship.delivery)
  return { x: row.label.x - width / 2, y: row.label.y - height / 2, width, height }
}
const pathPoints = (d: string) => {
  const values = d.match(/-?\d+(?:\.\d+)?/g)!.map(Number)
  return [0, 2, 4, 6].map(i => ({ x: values[i], y: values[i + 1] }))
}
function expectInside(rect: DutyMapRect, bounds: DutyMapRect) {
  expect(rect.x).toBeGreaterThanOrEqual(bounds.x - .01)
  expect(rect.y).toBeGreaterThanOrEqual(bounds.y - .01)
  expect(rect.x + rect.width).toBeLessThanOrEqual(bounds.x + bounds.width + .01)
  expect(rect.y + rect.height).toBeLessThanOrEqual(bounds.y + bounds.height + .01)
}
function expectSceneInvariants(layout: DutyMapLayout) {
  for (const { d, label } of layout.relationships) {
    const [a, b, c, e] = pathPoints(d)
    for (const axis of ['x', 'y'] as const) {
      const midpoint = (a[axis] + 3 * b[axis] + 3 * c[axis] + e[axis]) / 8
      expect(Math.abs(label[axis] - midpoint)).toBeLessThan(.006) // SVG path rounds to 0.01.
    }
  }
  expectInside(layout.bounds, { x: 0, y: 0, width: layout.width, height: layout.height })
  const rects = [layout.company, ...layout.nodes, ...layout.cycles]
  rects.forEach(r => expectInside(r, layout.bounds))
  const collisions: number[][] = []
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) if (overlaps(rects[i], rects[j])) collisions.push([i, j])
  expect(collisions, 'overlapping rectangles').toEqual([])
  const outside: Array<{ d: string; t: number; x: number; y: number }> = []
  for (const d of [...layout.branches, ...layout.relationships.map(r => r.d)]) {
    const [a, b, c, e] = pathPoints(d)
    for (let step = 0; step <= 100; step++) {
      const t = step / 100, u = 1 - t
      const x = u ** 3 * a.x + 3 * u ** 2 * t * b.x + 3 * u * t ** 2 * c.x + t ** 3 * e.x
      const y = u ** 3 * a.y + 3 * u ** 2 * t * b.y + 3 * u * t ** 2 * c.y + t ** 3 * e.y
      if (x < layout.bounds.x - .01 || y < layout.bounds.y - .01 || x > layout.bounds.x + layout.bounds.width + .01 || y > layout.bounds.y + layout.bounds.height + .01) outside.push({ d, t, x, y })
    }
  }
  expect(outside, 'curve samples outside scene bounds').toEqual([])
}

describe('duty map filtering and layout', () => {
  it('renders zero-position duties once and uses the complete version rather than assignments', () => {
    const p = fixture(), layout = buildDutyMapLayout(p, view({ level: 'details' }))
    expect(layout.nodes.filter(n => n.ref.kind === 'department')).toHaveLength(6)
    expect(layout.nodes.filter(n => n.ref.kind === 'group')).toHaveLength(33)
    expect(layout.nodes.filter(n => n.ref.kind === 'duty')).toHaveLength(116)
    expect(new Set(layout.nodes.map(n => n.key)).size).toBe(155)
    expect(layout.nodes.every(n => n.x >= 0 && n.y >= 0 && n.x + n.width <= layout.width && n.y + n.height <= layout.height)).toBe(true)
  })
  it('intersects departments and explicit primary/collaborative chapter links', () => {
    const p = fixture(), finance = p.departments.find(d => d.name === '財務部')!
    const all = filterDutyMap(p, view({ chapterIds: ['04'] }))
    expect(all.departments.map(d => d.name).sort()).toEqual(['生產部', '研發部', '管理部', '財務部'].sort())
    const financeOnly = filterDutyMap(p, view({ departmentIds: [finance.id], chapterIds: ['04'] }))
    expect(financeOnly.departments.map(d => d.name)).toEqual(['財務部'])
    expect(financeOnly.groups.flatMap(g => g.memberships).map(m => p.duties.find(d => d.id === m.dutyId)?.title)).toEqual(['付款排程與支付對象核實'])
    expect(filterDutyMap(p, view({ departmentIds: [finance.id], chapterIds: ['03'] })).departments).toHaveLength(0)
  })
  it('retains immediate flywheel neighbors, endpoint intersection, side and order and restores positions', () => {
    const p = fixture(), production = p.departments.find(d => d.name === '生產部')!
    const full = buildDutyMapLayout(p, view())
    const filtered = buildDutyMapLayout(p, view({ departmentIds: [production.id], flywheelIds: ['flywheel-knowledge'] }))
    expect(filtered.nodes.filter(n => n.ref.kind === 'department').map(n => n.title)).toEqual(['生產部', '研發部'])
    expect(filtered.relationships).toHaveLength(2)
    for (const node of filtered.nodes.filter(n => n.ref.kind === 'department')) expect(node.side).toBe(full.nodes.find(n => n.key === node.key)?.side)
    expect(filtered.height).toBeLessThan(full.height)
    expect(filtered.relationships[0].label).not.toEqual(filtered.relationships[1].label)
    for (const relationship of filtered.relationships) {
      expect(overlaps(labelBounds(relationship), filtered.company)).toBe(false)
    }
    expect(new Set(filtered.relationships.map(r => r.relationship.id)).size).toBe(2)
    expect(buildDutyMapLayout(p, view())).toEqual(full)
    expect(filterDutyMap(p, view({ departmentIds: [production.id], chapterIds: ['05'], flywheelIds: ['flywheel-knowledge'] })).relationships).toHaveLength(0)
  })
  it('expands multiple groups independently and hiding tags retains expanded duty membership', () => {
    const p = fixture(), ids = p.map!.groups.slice(0, 2).map(g => g.id)
    const expanded = buildDutyMapLayout(p, view({ expandedGroupIds: ids }))
    const withoutTags = buildDutyMapLayout(p, view({ expandedGroupIds: ids, showChapters: false }))
    expect(expanded.nodes.filter(n => n.ref.kind === 'duty').map(n => n.key)).toEqual(withoutTags.nodes.filter(n => n.ref.kind === 'duty').map(n => n.key))
    expect(expanded.nodes.filter(n => n.ref.kind === 'group' && n.expanded)).toHaveLength(2)
  })
  it('sizes only visible content and restores group expansion after department collapse', () => {
    const p = fixture(), before = structuredClone(p), ids = p.departments.map(d => d.id)
    const details = view({ level: 'details' })
    const expanded = buildDutyMapLayout(p, details), groups = buildDutyMapLayout(p, view())
    const collapsed = buildDutyMapLayout(p, details, { collapsedDepartmentIds: ids })
    expect(collapsed.width).toBeLessThan(groups.width)
    expect(groups.width).toBeLessThan(expanded.width)
    expect(collapsed.width).toBeLessThan(800)
    expect(collapsed.height).toBeLessThan(groups.height)
    expect(groups.height).toBeLessThan(expanded.height)
    expect(collapsed.nodes).toHaveLength(6)
    expect(collapsed.nodes.every(n => n.ref.kind === 'department' && !n.expanded && n.childCount > 0)).toBe(true)
    expect(buildDutyMapLayout(p, view({ level: 'departments' }))).toEqual(collapsed)
    expect(buildDutyMapLayout(p, details)).toEqual(expanded)
    const dept = p.departments[0], partial = buildDutyMapLayout(p, details, { collapsedDepartmentIds: [dept.id] })
    const hiddenGroups = new Set(p.map!.groups.filter(g => g.departmentId === dept.id).map(g => 'group:' + g.id))
    expect(partial.nodes.some(n => hiddenGroups.has(n.key) || hiddenGroups.has(n.parentKey))).toBe(false)
    const group = expanded.nodes.find(n => n.ref.kind === 'group')!
    expect(group.childCount).toBe(expanded.nodes.filter(n => n.parentKey === group.key).length)
    for (const layout of [collapsed, groups, expanded, partial]) expectSceneInvariants(layout)
    expect(p).toEqual(before)
  })
  it('uses dynamic text metrics, tight subtree packing and side-edge connectors', () => {
    const p = fixture(), dept = p.departments[0], group = p.map!.groups.find(g => g.departmentId === dept.id)!
    const duty = p.duties.find(d => p.map!.memberships.some(m => m.groupId === group.id && m.dutyId === d.id))!
    const v = view({ departmentIds: [dept.id], level: 'details', showChapters: false })
    dept.name = '部門名稱'.repeat(12); group.title = 'Group'; duty.title = 'Duty'
    const short = buildDutyMapLayout(p, v)
    group.title = '職掌標題'.repeat(20); duty.title = '細項內容'.repeat(30)
    const long = buildDutyMapLayout(p, v)
    for (const kind of ['group', 'duty'] as const) {
      const id = kind === 'group' ? group.id : duty.id
      const a = short.nodes.find(n => n.ref.id === id)!, b = long.nodes.find(n => n.ref.id === id)!
      expect(a.width).toBeLessThan(110); expect(b.width).toBe(260); expect(b.height).toBeGreaterThan(a.height)
    }
    expect(long.nodes.find(n => n.ref.kind === 'department')!.width).toBe(180)
    expect(long.company.width).toBe(190); expect(long.company.height).toBe(64)
    expect(short.width).toBeLessThan(long.width)
    for (const [index, node] of long.nodes.entries()) {
      const parent = node.parentKey === 'company' ? long.company : long.nodes.find(n => n.key === node.parentKey)!
      const gap = node.side === 'right' ? node.x - parent.x - parent.width : parent.x - node.x - node.width
      expect(gap).toBe(node.ref.kind === 'department' ? 48 : 20)
      const [start, , , end] = pathPoints(long.branches[index])
      expect(start.x).toBeCloseTo(parent.x + (node.side === 'right' ? parent.width : 0), 2)
      expect(start.y).toBeCloseTo(parent.y + parent.height / 2, 2)
      expect(end.x).toBeCloseTo(node.x + (node.side === 'left' ? node.width : 0), 2)
      expect(end.y).toBeCloseTo(node.y + node.height / 2, 2)
    }
    const leaves = long.nodes.filter(n => n.parentKey === 'group:' + group.id)
    for (let i = 1; i < leaves.length; i++) expect(leaves[i].y - leaves[i - 1].y - leaves[i - 1].height).toBe(12)
    expectSceneInvariants(long)
  })
  it('reserves a horizontal chapter row after the title and explicit title line breaks', () => {
    const p = fixture(), group = p.map!.groups[0]
    group.title = 'A'
    p.map!.chapterLinks = ['01', '02', '03'].map(id => ({ id, target: { kind: 'group' as const, id: group.id }, chapterId: id, kind: 'primary' as const, explanation: '' }))
    const getNode = (showChapters = true) => buildDutyMapLayout(p, view({ showChapters })).nodes.find(n => n.ref.id === group.id)!
    const threeTags = getNode(), hidden = getNode(false)
    expect(threeTags.width).toBe(204)
    expect(threeTags.titleWidth).toBe(18)
    expect(threeTags.height).toBe(30) // 8 padding/border + max(22px title, 18px inline tags)
    expect(hidden.height).toBe(30)
    p.map!.chapterLinks.push({ ...p.map!.chapterLinks[0], id: 'duplicate' })
    expect(getNode().height).toBe(threeTags.height)
    p.map!.chapterLinks = p.map!.chapterLinks.slice(0, 2)
    expect(getNode().height).toBe(30)
    group.title = 'A\nB\nC'
    expect(getNode(false).height).toBe(74)
    p.chapters.push({ chapterId: 'custom', displayName: '特別章節名稱'.repeat(20), groupId: 'custom', groupName: '自訂', sortOrder: 99 })
    p.map!.chapterLinks = [{ ...p.map!.chapterLinks[0], chapterId: 'custom' }]
    expect(getNode().width).toBe(284)
    expect(getNode().height).toBe(116) // Six wrapped tag lines share a row with the title.
    expectSceneInvariants(buildDutyMapLayout(p, view()))
  })
  it('includes only linked readable methods in each horizontal topic without changing the duty tree', () => {
    const p = fixture(), group = p.map!.groups[0], v = view({ level: 'details', showChapters: false })
    const plain = buildDutyMapLayout(p, v)
    p.methods = [{ id: 'readable', code: 'MP-0001', title: '組裝指引'.repeat(40) }]
    p.map!.methodLinks = [{ id: 'link', target: { kind: 'group', id: group.id }, methodId: 'readable' }, { id: 'hidden-link', target: { kind: 'group', id: group.id }, methodId: 'private-method' }]
    const before = structuredClone(p), linked = buildDutyMapLayout(p, v)
    const original = plain.nodes.find(n => n.ref.id === group.id)!, row = linked.nodes.find(n => n.ref.id === group.id)!
    expect(row.titleWidth).toBe(original.titleWidth)
    expect(row.width).toBe(original.width + 6 + 246)
    expect(row.height).toBeGreaterThan(original.height)
    expect(linked.nodes.map(n => n.key)).toEqual(plain.nodes.map(n => n.key))
    expectSceneInvariants(linked)
    expect(p).toEqual(before)
    p.map!.methodLinks.pop()
    expect(buildDutyMapLayout(p, v)).toEqual(linked)
  })
  it('keeps configured side/order and has no empty opposite-side columns', () => {
    const p = fixture()
    p.map!.departmentLayout = p.departments.map((d, i) => ({ departmentId: d.id, side: 'left', order: 10 - i }))
    const layout = buildDutyMapLayout(p, view({ level: 'departments' }))
    expect(layout.nodes.map(n => n.ref.id)).toEqual(p.departments.map(d => d.id).reverse())
    expect(layout.nodes.every(n => n.side === 'left')).toBe(true)
    expect(layout.width).toBe(layout.company.x + layout.company.width + 24)
    expect(layout.width).toBeLessThan(450)
    const dept = p.departments[1], single = buildDutyMapLayout(p, view({ level: 'departments', departmentIds: [dept.id] }))
    expect(single.nodes[0].side).toBe('left')
    expect(single.height).toBeLessThan(layout.height)
    expectSceneInvariants(layout)
  })
  it('places the complete wrapped cycle title below descendants', () => {
    const p = fixture(), cycle = p.map!.flywheels.find(f => f.presentation === 'department-cycle')!
    cycle.title = '部門改善'.repeat(15); cycle.steps = Array.from({ length: 8 }, () => '共通改善流程與支援作業'.repeat(5))
    for (const level of ['departments', 'groups', 'details'] as const) for (const collapse of [false, true]) {
      const v = view({ level, flywheelIds: [cycle.id] })
      const layout = buildDutyMapLayout(p, v, { collapsedDepartmentIds: collapse ? [cycle.departmentId!] : [] })
      expect(layout.cycles).toHaveLength(1)
      const rect = layout.cycles[0], dept = layout.nodes.find(n => n.ref.id === cycle.departmentId)!
      const groupKeys = new Set(layout.nodes.filter(n => n.parentKey === dept.key).map(n => n.key))
      const descendants = layout.nodes.filter(n => n.key === dept.key || n.parentKey === dept.key || groupKeys.has(n.parentKey))
      expect(rect.departmentId).toBe(cycle.departmentId)
      expect(rect.y).toBeGreaterThanOrEqual(Math.max(...descendants.map(n => n.y + n.height)) + 12)
      expect(rect.height).toBeGreaterThan(26)
      expect(rect).toMatchObject(getFlywheelLabelSize(cycle.title))
      expectSceneInvariants(layout)
    }
    const filtered = buildDutyMapLayout(p, view({ departmentIds: [p.departments.find(d => d.id !== cycle.departmentId)!.id], flywheelIds: [cycle.id] }))
    expect(filtered.cycles).toEqual([])
  })
  it('remaps stored geometry with filtered endpoints and normalizes negative curve/label bounds', () => {
    const p = fixture(), relationship = p.map!.relationships[0]
    const baseline = buildDutyMapLayout(p, view()), originalFrom = baseline.nodes.find(n => n.ref.id === relationship.fromDepartmentId)!, originalTo = baseline.nodes.find(n => n.ref.id === relationship.toDepartmentId)!
    const geometry = {
      startAnchor: { x: originalFrom.x + 800, y: originalFrom.y + 30 }, endAnchor: { x: originalTo.x - 800, y: originalTo.y + 20 },
      controlPoints: [{ x: -600, y: -1200 }, { x: -350, y: -800 }] as [{ x: number; y: number }, { x: number; y: number }], labelPosition: { x: -500, y: -900 },
    }
    relationship.geometry = geometry
    const before = structuredClone(p)
    for (const departmentId of [null, relationship.fromDepartmentId]) {
      const layout = buildDutyMapLayout(p, view({ departmentIds: departmentId ? [departmentId] : [], flywheelIds: [relationship.flywheelId] }))
      const r = layout.relationships.find(r => r.relationship.id === relationship.id)!
      const from = layout.nodes.find(n => n.ref.id === relationship.fromDepartmentId)!, to = layout.nodes.find(n => n.ref.id === relationship.toDepartmentId)!
      const deltaA = { x: from.x - originalFrom.x, y: from.y - originalFrom.y }, deltaB = { x: to.x - originalTo.x, y: to.y - originalTo.y }
      const [, c1, c2] = pathPoints(r.d)
      expect(c1.x).toBeCloseTo(geometry.controlPoints[0].x + deltaA.x, 2)
      expect(c1.y).toBeCloseTo(geometry.controlPoints[0].y + deltaA.y, 2)
      expect(c2.x).toBeCloseTo(geometry.controlPoints[1].x + deltaB.x, 2)
      expect(c2.y).toBeCloseTo(geometry.controlPoints[1].y + deltaB.y, 2)
      const start = intersectDutyMapRect(from, { x: geometry.startAnchor.x + deltaA.x, y: geometry.startAnchor.y + deltaA.y })
      const end = intersectDutyMapRect(to, { x: geometry.endAnchor.x + deltaB.x, y: geometry.endAnchor.y + deltaB.y })
      expect(r.start.x).toBeCloseTo(start.x, 6); expect(r.start.y).toBeCloseTo(start.y, 6)
      expect(r.end.x).toBeCloseTo(end.x, 6); expect(r.end.y).toBeCloseTo(end.y, 6)
      expectInside(labelBounds(r), layout.bounds)
      expectSceneInvariants(layout)
    }
    expect(p).toEqual(before)
  })
  it('keeps long deliveries intact while placing full wrapped labels clear of topics', () => {
    const p = fixture(), relationship = p.map!.relationships[0]
    relationship.delivery = '交接'.repeat(300)
    const layout = buildDutyMapLayout(p, view({ level: 'departments', flywheelIds: [relationship.flywheelId] }))
    const labels = layout.relationships.map(labelBounds)
    expect(relationship.delivery).toBe('交接'.repeat(300))
    expect(labelBounds(layout.relationships.find(r => r.relationship.id === relationship.id)!)).toMatchObject({ width: 240, height: 8 + 18 * Math.ceil(600 / 18) })
    for (const [index, label] of labels.entries()) {
      expectInside(label, layout.bounds)
      for (const obstacle of [layout.company, ...layout.nodes, ...labels.filter((_, i) => i !== index)]) expect(overlaps(label, obstacle)).toBe(false)
    }
    expectSceneInvariants(layout)
  })
  it('remaps control-only geometry through chapter filters with collapsed endpoints', () => {
    const p = fixture(), relationship = p.map!.relationships[0], endpoints = [relationship.fromDepartmentId, relationship.toDepartmentId]
    // Make an explicit chapter-filter case with both endpoints, independent of seed chapters.
    const groups = endpoints.map(id => p.map!.groups.find(g => g.departmentId === id)!)
    p.map!.chapterLinks = groups.map((group, i) => ({ id: 'chapter-' + i, target: { kind: 'group' as const, id: group.id }, chapterId: '01', kind: 'primary' as const, explanation: '' }))
    relationship.geometry = { controlPoints: [{ x: -400, y: 120 }, { x: -200, y: 180 }] }
    const options = { collapsedDepartmentIds: endpoints }, baseline = buildDutyMapLayout(p, view(), options)
    const v = view({ chapterIds: ['01'], flywheelIds: [relationship.flywheelId] })
    const layout = buildDutyMapLayout(p, v, options), rendered = layout.relationships.find(r => r.relationship.id === relationship.id)!
    expect(layout.nodes).toHaveLength(2)
    expect(layout.nodes.every(n => !n.expanded && n.childCount === 1)).toBe(true)
    const [start, c1, c2, end] = pathPoints(rendered.d)
    for (const [i, point] of [c1, c2].entries()) {
      const originalNode = baseline.nodes.find(n => n.ref.id === endpoints[i])!, node = layout.nodes.find(n => n.ref.id === endpoints[i])!
      expect(point.x).toBeCloseTo(relationship.geometry.controlPoints![i].x + node.x - originalNode.x, 2)
      expect(point.y).toBeCloseTo(relationship.geometry.controlPoints![i].y + node.y - originalNode.y, 2)
    }
    expect(rendered.label.x).toBeCloseTo((start.x + 3 * c1.x + 3 * c2.x + end.x) / 8, 2)
    expect(rendered.label.y).toBeCloseTo((start.y + 3 * c1.y + 3 * c2.y + end.y) / 8, 2)
    expectSceneInvariants(layout)
    p.map!.chapterLinks.pop()
    expect(buildDutyMapLayout(p, v, options).relationships).toEqual([])
  })
  it('returns a compact company-only scene for an empty projection/filter', () => {
    const p = fixture()
    p.map = null; p.departments = []; p.duties = []
    const layout = buildDutyMapLayout(p, view({ level: 'details' }))
    expect(layout.nodes).toEqual([]); expect(layout.cycles).toEqual([]); expect(layout.relationships).toEqual([]); expect(layout.branches).toEqual([])
    expect(layout.bounds).toEqual(layout.company)
    expect(layout.width).toBe(238); expect(layout.height).toBe(112)
    expectSceneInvariants(layout)
  })
  it('intersects directional curves with node borders and preserves manual control points', () => {
    const a = { x: 0, y: 0, width: 100, height: 60 }, b = { x: 200, y: 300, width: 100, height: 60 }
    expect(intersectDutyMapRect(a, { x: 500, y: 30 })).toEqual({ x: 100, y: 30 })
    const forward = makeDutyMapRelationship(a, b), reverse = makeDutyMapRelationship(b, a)
    expect(forward.label).not.toEqual(reverse.label)
    const onBoundary = (p: {x:number;y:number}, r: typeof a) => Math.abs(p.x - r.x) < .001 || Math.abs(p.x - r.x - r.width) < .001 || Math.abs(p.y - r.y) < .001 || Math.abs(p.y - r.y - r.height) < .001
    expect(onBoundary(forward.start, a)).toBe(true); expect(onBoundary(forward.end, b)).toBe(true)
    const waypoint = { x: 130, y: 140 }
    const routed = makeDutyMapRelationship(a, b, 0, { labelPosition: waypoint })
    expect(routed.label.x).toBeCloseTo(waypoint.x, 8)
    expect(routed.label.y).toBeCloseTo(waypoint.y, 8)
    const controls: [typeof waypoint, typeof waypoint] = [{ x: 120, y: 90 }, { x: 150, y: 180 }]
    expect(makeDutyMapRelationship(a, b, 0, { controlPoints: controls, labelPosition: waypoint }))
      .toEqual(makeDutyMapRelationship(a, b, 0, { controlPoints: controls }))
  })
  it('round trips basis geometry without accumulating final normalization offsets', () => {
    const p = fixture(), relationship = p.map!.relationships[0], v = view({ flywheelIds: [relationship.flywheelId] })
    const initial = buildDutyMapLayout(p, v), row = initial.relationships.find(r => r.relationship.id === relationship.id)!
    const store = (point: { x: number; y: number }, layout: DutyMapLayout) => ({ x: point.x - layout.coordinateOffset.x, y: point.y - layout.coordinateOffset.y })
    const nodeCenter = (layout: DutyMapLayout, id: string) => { const node = layout.nodes.find(n => n.ref.kind === 'department' && n.ref.id === id)!; return { x: node.x + node.width / 2, y: node.y + node.height / 2 } }
    relationship.geometry = {
      controlPoints: [{ x: -4500, y: -3500 }, store(row.controlPoints[1], initial)],
      startAnchor: store(row.start, initial), endAnchor: store(row.end, initial),
      basis: { from: store(nodeCenter(initial, relationship.fromDepartmentId), initial), to: store(nodeCenter(initial, relationship.toDepartmentId), initial) },
    }
    const expected = structuredClone(relationship.geometry), before = buildDutyMapLayout(p, v)
    expect(before.coordinateOffset.x).toBeGreaterThan(1000)
    for (let i = 0; i < 5; i++) {
      const layout = buildDutyMapLayout(p, v), r = layout.relationships.find(r => r.relationship.id === relationship.id)!
      relationship.geometry = {
        controlPoints: [store(r.controlPoints[0], layout), store(r.controlPoints[1], layout)],
        startAnchor: store(r.start, layout), endAnchor: store(r.end, layout), labelPosition: store(r.label, layout),
        basis: { from: store(nodeCenter(layout, relationship.fromDepartmentId), layout), to: store(nodeCenter(layout, relationship.toDepartmentId), layout) },
      }
      const actualPoints = [...relationship.geometry.controlPoints!, relationship.geometry.startAnchor!, relationship.geometry.endAnchor!, relationship.geometry.labelPosition!, relationship.geometry.basis!.from, relationship.geometry.basis!.to]
      const expectedLabel = before.relationships.find(r => r.relationship.id === relationship.id)!.label
      const expectedPoints = [...expected.controlPoints!, expected.startAnchor!, expected.endAnchor!, store(expectedLabel, before), expected.basis!.from, expected.basis!.to]
      actualPoints.forEach((point, index) => {
        expect(point.x).toBeCloseTo(expectedPoints[index].x, 7)
        expect(point.y).toBeCloseTo(expectedPoints[index].y, 7)
      })
      expectSceneInvariants(layout)
    }
    const reopened = buildDutyMapLayout(p, v)
    expect(reopened.relationships.map(r => r.d)).toEqual(before.relationships.map(r => r.d))
    expect(reopened.coordinateOffset).toEqual(before.coordinateOffset)
    expect(reopened.nodes).toEqual(before.nodes)
  })
  it('tracks endpoint-relative basis geometry across filters, disclosure, heights and reopen', () => {
    const p = fixture(), relationship = p.map!.relationships[0], endpoints = [relationship.fromDepartmentId, relationship.toDepartmentId]
    const groups = endpoints.map(id => p.map!.groups.find(g => g.departmentId === id)!)
    p.map!.chapterLinks = groups.map((group, i) => ({ id: 'basis-chapter-' + i, target: { kind: 'group' as const, id: group.id }, chapterId: '01', kind: 'primary' as const, explanation: '' }))
    relationship.geometry = {
      basis: { from: { x: 120, y: 300 }, to: { x: 800, y: 700 } },
      controlPoints: [{ x: -200, y: 250 }, { x: 1200, y: 800 }],
      labelPosition: { x: 450, y: -500 }, startAnchor: { x: 300, y: 500 }, endAnchor: { x: 600, y: 400 },
    }
    const before = structuredClone(p)
    for (const level of ['departments', 'groups', 'details'] as const) for (const departmentId of [null, endpoints[0]]) {
      const layout = buildDutyMapLayout(p, view({ level, departmentIds: departmentId ? [departmentId] : [], chapterIds: ['01'], flywheelIds: [relationship.flywheelId] }), {
        collapsedDepartmentIds: level === 'details' ? endpoints : [], nodeHeights: new Map([['department:' + endpoints[0], 160]]),
      })
      const row = layout.relationships.find(r => r.relationship.id === relationship.id)!
      const from = layout.nodes.find(n => n.ref.kind === 'department' && n.ref.id === endpoints[0])!, to = layout.nodes.find(n => n.ref.kind === 'department' && n.ref.id === endpoints[1])!
      const centers = [from, to].map(n => ({ x: n.x + n.width / 2, y: n.y + n.height / 2 }))
      for (const [index, control] of row.controlPoints.entries()) {
        const basis = index ? relationship.geometry.basis!.to : relationship.geometry.basis!.from
        expect(control.x - centers[index].x).toBeCloseTo(relationship.geometry.controlPoints![index].x - basis.x, 7)
        expect(control.y - centers[index].y).toBeCloseTo(relationship.geometry.controlPoints![index].y - basis.y, 7)
      }
      expectSceneInvariants(layout)
    }
    expect(p).toEqual(before)
    const v = view({ flywheelIds: [relationship.flywheelId] })
    expect(buildDutyMapLayout(JSON.parse(JSON.stringify(p)), v)).toEqual(buildDutyMapLayout(p, v))
    p.map!.chapterLinks.pop()
    expect(buildDutyMapLayout(p, view({ chapterIds: ['01'], flywheelIds: [relationship.flywheelId] })).relationships).toEqual([])
  })
  it('validates optional finite basis while retaining legacy geometry and all direction IDs', () => {
    const p = fixture(), map = p.map!, relationship = map.relationships[0]
    expect(map.relationships).toHaveLength(9)
    expect(new Set(map.relationships.map(r => r.id)).size).toBe(9)
    relationship.geometry = { controlPoints: [{ x: 1, y: 2 }, { x: 3, y: 4 }] }
    expect(dutyMapDataSchema.safeParse(map).success).toBe(true)
    relationship.geometry.basis = { from: { x: 100, y: 200 }, to: { x: -300, y: 400 } }
    expect(dutyMapDataSchema.parse(map).relationships[0].geometry?.basis).toEqual(relationship.geometry.basis)
    relationship.geometry.basis.to.y = Infinity
    expect(dutyMapDataSchema.safeParse(map).success).toBe(false)
  })
  it('unions each category and intersects method and chapter matches on the same duty', () => {
    const p = fixture(), map = p.map!, group = map.groups[0]
    const members = map.memberships.filter(m => m.groupId === group.id).slice(0, 3)
    expect(members).toHaveLength(3)
    p.methods = ['A', 'B', 'C'].map(id => ({ id, code: id, title: id }))
    map.methodLinks = members.map((m, i) => ({ id: 'm' + i, target: { kind: 'duty', id: m.dutyId }, methodId: p.methods[i].id }))
    map.chapterLinks = members.map((m, i) => ({ id: 'c' + i, target: { kind: 'duty', id: m.dutyId }, chapterId: ['01','02','03'][i], kind: 'primary', explanation: '' }))
    const visible = (methodIds: string[], chapterIds: string[]) => filterDutyMap(p, view({ methodIds, chapterIds })).groups.flatMap(g => g.memberships.map(m => m.dutyId))
    expect(visible(['A','B'], ['02','03'])).toEqual([members[1].dutyId])
    expect(visible(['A','B'], ['01','02'])).toEqual(members.slice(0,2).map(m => m.dutyId))
  })
  it('filters by common and direct methods, intersects chapters and reclaims hidden label width', () => {
    const p = fixture(), map = p.map!, group = map.groups[0]
    const siblings = map.memberships.filter(item => item.groupId === group.id)
    expect(siblings.length).toBeGreaterThan(1)
    p.methods = [{ id: 'common', code: 'MP-0001', title: '共通辦法' }, { id: 'direct', code: 'MP-0002', title: '專項辦法' }]
    map.methodLinks = [
      { id: 'common-link', target: { kind: 'group', id: group.id }, methodId: 'common' },
      { id: 'direct-link', target: { kind: 'duty', id: siblings[0].dutyId }, methodId: 'direct' },
      { id: 'private-link', target: { kind: 'duty', id: siblings[1].dutyId }, methodId: 'private' },
    ]
    const before = structuredClone(p)
    const combined = filterDutyMap(p, view({ methodIds: ['common', 'direct'] }))
    expect(combined.groups.find(g => g.id === group.id)?.memberships).toHaveLength(siblings.length)
    const common = filterDutyMap(p, view({ methodIds: ['common'] }))
    expect(common.groups.map(item => item.id)).toEqual([group.id])
    expect(common.groups[0].memberships).toHaveLength(siblings.length)
    expect(common.departments.map(item => item.id)).toEqual([group.departmentId])
    expect(filterDutyMap(p, view({ methodIds: ['direct'] })).groups[0].memberships.map(item => item.dutyId)).toEqual([siblings[0].dutyId])
    map.chapterLinks = [{ id: 'chapter-link', target: { kind: 'duty', id: siblings[1].dutyId }, chapterId: '03', kind: 'primary', explanation: '' }]
    expect(filterDutyMap(p, view({ methodIds: ['direct'], chapterIds: ['03'] })).groups).toEqual([])
    expect(filterDutyMap(p, view({ methodIds: ['common'], chapterIds: ['03'] })).groups[0].memberships.map(item => item.dutyId)).toEqual([siblings[1].dutyId])
    p.map!.chapterLinks = before.map!.chapterLinks
    const marked = buildDutyMapLayout(p, view({ methodIds: ['common'] }))
    const hidden = buildDutyMapLayout(p, view({ methodIds: ['common'], showMethods: false }))
    expect(hidden.nodes.map(item => item.key)).toEqual(marked.nodes.map(item => item.key))
    expect(hidden.nodes.find(item => item.key === 'group:' + group.id)!.width).toBeLessThan(marked.nodes.find(item => item.key === 'group:' + group.id)!.width)
    expect(p).toEqual(before)
  })
  it('resolves only readable methods and marks chapter-only findings without inventing links', () => {
    const p = fixture(), group = p.map!.groups[0], duty = p.map!.memberships.find(m => m.groupId === group.id)!
    p.methods = [{ id: 'readable', code: 'MP-0001', title: '共通辦法' }]
    p.map!.methodLinks.push({ id: 'link1', target: { kind: 'group', id: group.id }, methodId: 'readable' }, { id: 'link2', target: { kind: 'duty', id: duty.dutyId }, methodId: 'private' })
    expect(getDutyMapMethods(p, { kind: 'group', id: group.id }).map(m => m.title)).toEqual(['共通辦法'])
    expect(getDutyMapMethods(p, { kind: 'duty', id: duty.dutyId })).toEqual([])
    const finding: DutyMapReviewFinding = { id: 'f1', kind: 'chapter-collaboration-only', nodeRefs: [], chapterIds: ['04'], relationshipIds: [], summary: '核對', observed: '已有交接', suggestion: '請核對', reason: '依提供資料' }
    const before = structuredClone(p.map)
    expect(dutyMapFindingRefs(p, finding).length).toBeGreaterThan(0)
    expect(revealDutyMapFindings(p, [finding]).departmentIds).toEqual([])
    expect(revealDutyMapFindings(p, [finding]).expandedGroupIds.length).toBeGreaterThan(0)
    p.map!.chapterLinks = p.map!.chapterLinks.filter(l => l.chapterId !== '04')
    expect(dutyMapFindingRefs(p, finding)).toEqual([])
    expect(before?.methodLinks).toHaveLength(2)
  })
})
