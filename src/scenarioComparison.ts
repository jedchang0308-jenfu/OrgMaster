import { dutyMapTargetKey, DUTY_CHAPTERS, type DutyMapNodeRef } from './dutyMap'
import type { OrgDirectoryState } from './types'
import type { ScenarioMethodContent } from './scenarioMethods'
export { buildScenarioComparisonInput } from './scenarioComparisonInput'

export const comparisonGroups = [
  '組織', '人員與任用', '職掌', '職掌歸屬', '職位分工', '流程', '流程節點', '飛輪', '辦法連結', '管理辦法',
] as const
type Group = typeof comparisonGroups[number]

/** Latest readable values for one method change. null means absent, omitted current means no drift supplied. */
export interface ScenarioMethodDifference {
  methodId: string
  title: string
  kind: 'body' | 'added' | 'retirement'
  baseline: string | null
  draft: string | null
  current?: string | null
  retired?: boolean
  /** Authoritative content for rich differences, including formatting-only changes. */
  documents?: ScenarioComparisonDocuments
}

export interface ScenarioComparisonDocuments {
  versionId: string
  baseline: ScenarioMethodContent | null
  draft: ScenarioMethodContent
  current?: ScenarioMethodContent | null
}

export interface ScenarioComparisonInput {
  baseline: OrgDirectoryState
  draft: OrgDirectoryState
  current: OrgDirectoryState
  methodDifferences: readonly ScenarioMethodDifference[]
  /** Include readable methods with unchanged bodies to compare their links as well. */
  readableMethods?: readonly { id: string; title: string }[]
  methodBaselineMissing?: boolean
  orgBaselineMissing?: boolean
}

export interface ScenarioReference {
  target: DutyMapNodeRef
  label: string
  locatable: boolean
}

export interface ScenarioComparisonRow {
  id: string
  group: Group
  title: string
  change: string
  baseline: string | null
  draft: string | null
  /** Present only if current differs from the baseline, including removal (null). */
  current?: string | null
  target?: DutyMapNodeRef
  methodId?: string
  documents?: ScenarioComparisonDocuments
  references?: ScenarioReference[]
}

type Identity = string | number | boolean | null | readonly Identity[]
interface Field { value: Identity; text: string }
const field = (value: Identity, text = String(value ?? '未設定')): Field => ({ value, text })
type Fields = Record<string, Field>
interface Item { group: Group; title: string; fields: Fields; target?: DutyMapNodeRef }

function labels<T extends { id: string }>(items: T[], name: (item: T) => string) {
  const names = new Map(items.map(item => [item.id, name(item)]))
  return (id: string | null) => field(id, id === null ? '未設定' : names.get(id) ?? id)
}

function snapshot(state: OrgDirectoryState, methodNames: Map<string, string>) {
  const items = new Map<string, Item>()
  const references = new Map<string, ScenarioReference[]>()
  const targets = new Set<string>()
  const map = state.dutyMap
  const department = labels(state.departments, d => d.name)
  const role = labels(state.roles, r => r.name)
  const employee = labels(state.employees, e => e.name)
  const position = labels(state.positions, p => p.title)
  const level = labels(state.organizationLevels, l => l.name)
  const duty = labels(state.duties, d => d.title)
  const process = labels(state.processes, p => p.title)
  const node = labels(state.processNodes, n => n.title)
  const group = labels(map?.groups ?? [], g => g.title)
  const flywheel = labels(map?.flywheels ?? [], f => f.title)
  const assignment = labels(state.assignments, a => position(a.positionId).text)
  const groupDepartments = new Map(map?.groups.map(g => [g.id, g.departmentId]))
  const dutyGroups = new Map(map?.memberships.map(m => [m.dutyId, m.groupId]))
  const add = (type: string, id: string, group: Group, title: string, fields: Fields, target?: DutyMapNodeRef) => {
    items.set(JSON.stringify([type, id]), { group, title, fields, target })
  }
  const flag = (yes: boolean) => field(yes, yes ? '是' : '否')
  const status = (value: 'active' | 'inactive') => field(value, value === 'active' ? '啟用' : '停用')
  for (const d of state.departments) {
    const target = { kind: 'department' as const, id: d.id }
    if (map) targets.add(dutyMapTargetKey(target))
    add('department', d.id, '組織', d.name, { 部門名稱: field(d.name), 上層部門: department(d.parentId) }, target)
  }
  for (const r of state.roles) add('role', r.id, '組織', r.name, { 角色名稱: field(r.name) })
  for (const l of state.organizationLevels) add('level', l.id, '組織', l.name, { 層級名稱: field(l.name), 順序: field(l.order) })
  for (const p of state.positions) {
    add('position', p.id, '組織', p.title, {
      職位名稱: field(p.title), 角色: role(p.roleId), 部門: department(p.departmentId), 上層職位: position(p.parentPositionId),
      層級: level(p.organizationLevelId), 狀態: status(p.status), 可多人任用: flag(p.allowMultipleAssignees),
    })
  }
  for (const m of state.members) add('member', m.id, '組織', position(m.id).text, {
    排列順序: field(m.order), 下層排列: field(m.childrenAxis, m.childrenAxis === 'vertical' ? '垂直' : '水平'),
  })
  add('org-layout', '', '組織', '組織圖配置', {
    排列方式: field(state.organizationLayout.mode, state.organizationLayout.mode === 'tree' ? '樹狀' : '依層級'),
    顯示層級線: flag(state.organizationLayout.showLevelGuides),
  })
  for (const r of state.roleCombinationRiskRules) {
    const pair = [r.roleAId, r.roleBId].sort()
    const names = pair.map(id => role(id).text).join('、')
    add('risk', r.id, '組織', names + '・兼任風險', { 角色組合: field(pair, names),
      風險: field(r.level, { low: '低', medium: '中', high: '高' }[r.level]), 原因: field(r.reason), 啟用: flag(r.enabled) })
  }
  for (const e of state.employees) {
    const ids = [...e.departmentIds].sort()
    add('employee', e.id, '人員與任用', e.name, {
      姓名: field(e.name), 狀態: status(e.status), 部門: field(ids, ids.map(id => department(id).text).join('、') || '未設定'),
      主要任用: assignment(e.primaryAssignmentId), 行政簽核主管: employee(e.administrativeApproverOverrideEmployeeId),
    })
  }
  for (const a of state.assignments) {
    add('assignment', a.id, '人員與任用', employee(a.employeeId).text + '・任用', {
      人員: employee(a.employeeId), 職位: position(a.positionId), 任用類型: field(a.assignmentType, a.assignmentType === 'acting' ? '代理' : '正式'),
      起日: field(a.validFrom), 迄日: field(a.validTo),
    })
  }
  for (const d of state.duties) {
    add('duty', d.id, '職掌', d.title, { 名稱: field(d.title), 說明: field(d.description) }, { kind: 'duty', id: d.id })
  }
  if (map) add('company', '', '組織', map.companyName, { 公司名稱: field(map.companyName) })
  for (const g of map?.groups ?? []) {
    const target = { kind: 'group' as const, id: g.id }
    targets.add(dutyMapTargetKey(target))
    add('group', g.id, '職掌', g.title, { 大項名稱: field(g.title) }, target)
    add('group-owner', g.id, '職掌歸屬', g.title, { 部門: department(g.departmentId), 順序: field(g.order) }, target)
  }
  for (const m of map?.memberships ?? []) {
    const target = { kind: 'duty' as const, id: m.dutyId }
    targets.add(dutyMapTargetKey(target))
    add('duty-owner', m.dutyId, '職掌歸屬', duty(m.dutyId).text, {
      部門: department(groupDepartments.get(m.groupId) ?? null), 大項: group(m.groupId), 順序: field(m.order),
    }, target)
    if (m.planningStage) add('stage', m.dutyId, '職掌', duty(m.dutyId).text, { 規劃階段: field(m.planningStage, '長期') }, target)
  }
  // Lane membership survives replacement of a relation ID and legacy collaboration encoding.
  const lanes = new Map<string, { dutyId: string; lane: string; positions: Field[] }>()
  for (const relation of state.dutyPositionRelations) {
    const lane = relation.relationType === 'execute' && relation.isPrimaryExecutor ? '主執行'
      : relation.relationType === 'review' ? '審核' : relation.relationType === 'countersign' ? '會簽' : '協作'
    const key = JSON.stringify([relation.dutyId, lane])
    const entry = lanes.get(key) ?? { dutyId: relation.dutyId, lane, positions: [] }
    const t = relation.target
    entry.positions.push(t.kind === 'position' ? position(t.positionId)
      : field(['pending', t.formerPositionId, t.formerDepartmentId, t.formerPositionTitle, t.formerDepartmentName],
        '待重新配置・' + [t.formerDepartmentName, t.formerPositionTitle].filter(Boolean).join('／')))
    lanes.set(key, entry)
  }
  for (const [key, { dutyId, lane, positions }] of lanes) {
    positions.sort((a, b) => JSON.stringify(a.value).localeCompare(JSON.stringify(b.value)))
    add('lane', key, '職位分工', duty(dutyId).text + '・' + lane, {
      [lane]: field(positions.map(p => p.value), positions.map(p => p.text).join('、')),
    }, { kind: 'duty', id: dutyId })
  }
  for (const p of state.processes) add('process', p.id, '流程', p.title, { 流程名稱: field(p.title), 說明: field(p.description), 順序: field(p.order) })
  for (const n of state.processNodes) add('node', n.id, '流程節點', n.title, {
    節點名稱: field(n.title), 流程: process(n.processId), 上層節點: node(n.parentNodeId), 順序: field(n.order),
  })
  for (const e of state.processEdges) add('edge', e.id, '流程', process(e.processId).text + '・交接', {
    流程: process(e.processId), 起點: node(e.fromNodeId), 終點: node(e.toNodeId),
  })
  for (const l of state.processNodeDutyLinks) add('node-duty', l.id, '流程節點', node(l.processNodeId).text, {
    節點: node(l.processNodeId), 職掌: duty(l.dutyId), 順序: field(l.order),
  }, { kind: 'duty', id: l.dutyId })
  for (const f of map?.flywheels ?? []) add('flywheel', f.id, '飛輪', f.title, {
    名稱: field(f.title), 類型: field(f.presentation, f.presentation === 'department-cycle' ? '部門循環' : '跨部門'),
    顏色: field(f.colorKey, { blue: '藍', green: '綠', orange: '橙', purple: '紫', teal: '藍綠' }[f.colorKey]),
    部門: department(f.departmentId), 步驟: field(f.steps, f.steps.join(' → ') || '無'),
  }, f.departmentId ? { kind: 'department', id: f.departmentId } : undefined)
  for (const r of map?.relationships ?? []) add('handoff', r.id, '飛輪', flywheel(r.flywheelId).text + '・交接', {
    飛輪: flywheel(r.flywheelId), 交付部門: department(r.fromDepartmentId), 承接部門: department(r.toDepartmentId), 交付內容: field(r.delivery),
  }, { kind: 'department', id: r.toDepartmentId })
  const targetName = (t: DutyMapNodeRef) => t.kind === 'group' ? group(t.id).text : duty(t.id).text
  for (const l of map?.chapterLinks ?? []) add('chapter', l.id, '職掌', targetName(l.target), {
    對象: field(dutyMapTargetKey(l.target), targetName(l.target)), 章節: field(l.chapterId, DUTY_CHAPTERS.find(c => c.chapterId === l.chapterId)?.displayName),
    歸章: field(l.kind, l.kind === 'primary' ? '主要' : '協作'), 說明: field(l.explanation),
  }, l.target)
  const linked = new Map<string, { target: DutyMapNodeRef; ids: string[] }>()
  for (const l of map?.methodLinks ?? []) {
    if (!methodNames.has(l.methodId)) continue
    const key = dutyMapTargetKey(l.target)
    const entry = linked.get(key) ?? { target: l.target, ids: [] }
    entry.ids.push(l.methodId)
    linked.set(key, entry)
    const refs = references.get(l.methodId) ?? []
    const groupId = l.target.kind === 'group' ? l.target.id : dutyGroups.get(l.target.id)
    const departmentId = groupId && groupDepartments.get(groupId)
    const path = [departmentId && department(departmentId).text, groupId && group(groupId).text]
    if (l.target.kind === 'duty') path.push(duty(l.target.id).text)
    refs.push({ target: l.target, label: path.filter(Boolean).join('／'), locatable: targets.has(key) })
    references.set(l.methodId, refs)
  }
  for (const [key, { target, ids }] of linked) {
    ids.sort()
    add('method-link', key, '辦法連結', targetName(target), {
      辦法: field(ids, ids.map(id => methodNames.get(id)).join('、')),
    }, target)
  }
  return { items, targets, references }
}

function changed(a?: Field, b?: Field) {
  return a?.value !== b?.value && JSON.stringify(a?.value) !== JSON.stringify(b?.value)
}

function describe(item: Item | undefined, keys: string[]) {
  if (!item) return null
  return keys.map(key => key + '：' + (item.fields[key]?.text || '（空白）')).join('\n')
}

export function buildScenarioComparison(input: ScenarioComparisonInput): ScenarioComparisonRow[] {
  const names = new Map(input.readableMethods?.map(m => [m.id, m.title]))
  const methodRows = new Map<string, ScenarioMethodDifference>()
  const added = new Set<string>()
  for (const m of input.methodDifferences) {
    names.set(m.methodId, m.title)
    methodRows.set(JSON.stringify(['method', m.methodId, m.kind]), m)
    if (m.kind === 'added') added.add(m.methodId)
  }
  const base = snapshot(input.baseline, names)
  const draft = snapshot(input.draft, names)
  let current: ReturnType<typeof snapshot> | undefined
  const rows: ScenarioComparisonRow[] = []
  for (const id of new Set([...base.items.keys(), ...draft.items.keys()])) {
    const before = base.items.get(id), after = draft.items.get(id)
    const item = after ?? before!
    const keys = Object.keys(item.fields)
    const draftChanged = (key: string) => changed(before?.fields[key], after?.fields[key])
    if (!keys.some(draftChanged)) continue
    current ??= snapshot(input.current, names)
    const live = current.items.get(id)
    const liveChanged = (key: string) => changed(before?.fields[key], live?.fields[key])
    const visible = keys.filter(key => draftChanged(key) || liveChanged(key))
    rows.push({
      id, group: item.group, title: item.title, change: !before ? '新增' : !after ? '移除' : '修改',
      baseline: describe(before, visible), draft: describe(after, visible),
      ...(keys.some(liveChanged) && { current: describe(live, visible) }),
      target: item.target && draft.targets.has(dutyMapTargetKey(item.target)) ? item.target : undefined,
    })
  }

  for (const [id, m] of methodRows) {
    if (m.kind === 'body' && (added.has(m.methodId) || (!m.documents && m.baseline === m.draft))) continue
    rows.push({
      id, group: '管理辦法', title: m.title,
      change: { body: '正文修改', added: '新增辦法', retirement: m.retired === false ? '取消擬停用' : '擬停用' }[m.kind],
      baseline: m.baseline, draft: m.draft, methodId: m.methodId, documents: m.documents,
      ...(m.current !== undefined && (m.documents || m.current !== m.baseline) && { current: m.current }),
      references: draft.references.get(m.methodId) ?? [],
    })
  }
  return rows.sort((a, b) => comparisonGroups.indexOf(a.group) - comparisonGroups.indexOf(b.group))
}
