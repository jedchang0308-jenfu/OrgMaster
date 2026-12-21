import { describe, expect, it } from 'vitest'
import { buildScenarioComparison, buildScenarioComparisonInput, type ScenarioComparisonInput, type ScenarioMethodDifference } from './scenarioComparison'
import type { ScenarioMethodContent, ScenarioMethod, ScenarioMethodsView } from './scenarioMethods'
import type { OrgDirectoryState } from './types'

function purchaseScenario(): ScenarioComparisonInput {
  const baseline: OrgDirectoryState = {
    departments: ['管理部', '生產部', '財務部'].map(name => ({ id: name, name, parentId: null })),
    duties: ['採購', '驗收'].map(title => ({ id: title, title, description: null })),
    positions: ['採購員', '生管'].map(title => ({ id: title, title, departmentId: null, roleId: '職員', parentPositionId: null,
      organizationLevelId: null, status: 'active', allowMultipleAssignees: false })),
    roles: [{ id: '職員', name: '職員' }], employees: [], assignments: [], members: [], roleCombinationRiskRules: [],
    organizationLevels: [], organizationLayout: { mode: 'tree', showLevelGuides: false },
    dutyPositionRelations: [{ id: '原配置', dutyId: '採購', target: { kind: 'position', positionId: '採購員' },
      relationType: 'execute', isPrimaryExecutor: true, order: 0 }],
    processes: [], processNodes: [], processEdges: [], processNodeDutyLinks: [],
    dutyMap: {
      schemaVersion: 1, companyName: '測試公司',
      groups: ['管理部', '生產部', '財務部'].map(departmentId => ({ id: departmentId + '-承辦', departmentId, title: '承辦', order: 0 })),
      memberships: ['採購', '驗收'].map((dutyId, order) => ({ dutyId, groupId: '管理部-承辦', order, planningStage: null })),
      methodLinks: ['採購', '驗收'].map(id => ({ id, target: { kind: 'duty', id }, methodId: 'old' })),
      chapterLinks: [], departmentLayout: [], sourceBindings: [], flywheels: [], relationships: [],
    },
  }
  return { baseline, draft: structuredClone(baseline), current: structuredClone(baseline), methodDifferences: [],
    readableMethods: [{ id: 'old', title: '採購辦法' }, { id: 'new', title: '組裝辦法' }] }
}

const retirement: ScenarioMethodDifference = {
  methodId: 'old', title: '採購辦法', kind: 'retirement', baseline: '有效', draft: '擬停用',
}

describe('DEV-073 三方比較', () => {
  it('將跨部門移轉與主執行改任各列一筆，呈現同職掌的現行漂移', () => {
    const input = purchaseScenario()
    input.draft.dutyMap!.memberships[0].groupId = '生產部-承辦'
    input.current.dutyMap!.memberships[0].groupId = '財務部-承辦'
    input.draft.dutyPositionRelations[0] = { ...input.draft.dutyPositionRelations[0], id: '新配置', target: { kind: 'position', positionId: '生管' } }
    input.current.duties[1].title = '現行版單獨更名'
    const saved = structuredClone(input)
    const rows = buildScenarioComparison(input)
    expect(rows.map(r => r.group)).toEqual(['職掌歸屬', '職位分工'])
    expect(rows[0]).toMatchObject({ title: '採購', baseline: expect.stringContaining('管理部'), draft: expect.stringContaining('生產部'),
      current: expect.stringContaining('財務部'), target: { kind: 'duty', id: '採購' } })
    expect(rows[1]).toMatchObject({ baseline: '主執行：採購員', draft: '主執行：生管' })
    expect(rows[1]).not.toHaveProperty('current')
    expect(input).toEqual(saved)
  })

  it('保留未連結的正文與現行刪除，重複修改的新辦法列一次，擬停用只連回剩餘引用', () => {
    const input = purchaseScenario()
    input.draft.dutyMap!.methodLinks[0].methodId = 'new'
    const created: ScenarioMethodDifference = { methodId: 'new', kind: 'added', title: '組裝辦法', baseline: null, draft: '新增原稿' }
    input.methodDifferences = [retirement, created, { ...created, draft: '最新條文' },
      { methodId: 'free', kind: 'body', title: '未連結辦法', baseline: '初稿', draft: '修訂', current: null }]
    const rows = buildScenarioComparison(input)
    expect(rows).toHaveLength(4)
    expect(rows[0]).toMatchObject({ group: '辦法連結', title: '採購', baseline: '辦法：採購辦法', draft: '辦法：組裝辦法' })
    expect(rows.find(r => r.change === '擬停用')?.references).toEqual([
      { target: { kind: 'duty', id: '驗收' }, label: '管理部／承辦／驗收', locatable: true },
    ])
    expect(rows.find(r => r.change === '新增辦法')).toMatchObject({ baseline: null, draft: '最新條文' })
    expect(rows.find(r => r.change === '正文修改')).toMatchObject({ references: [], current: null })
    input.methodDifferences = input.methodDifferences.filter(r => r !== retirement)
    expect(buildScenarioComparison(input).map(r => r.change)).toEqual(['修改', '新增辦法', '正文修改'])
  })

  it('忽略純現行修改、部門更名引起的關聯標籤變動及連結識別碼重建', () => {
    const input = purchaseScenario()
    input.current.departments[1].name = '製造部'
    input.draft.dutyMap!.methodLinks.reverse().forEach(l => { l.id = '新' + l.id })
    expect(buildScenarioComparison(input)).toEqual([])
    input.draft.departments[0].name = '行政部'
    expect(buildScenarioComparison(input).map(r => [r.group, r.title])).toEqual([['組織', '行政部']])
    input.draft.dutyMap = undefined
    expect(buildScenarioComparison(input).every(r => !r.target)).toBe(true)
  })

  it('移除職掌與分工時，仍可查閱原值，無法定位已移除的節點', () => {
    const input = purchaseScenario()
    input.draft.duties.shift()
    input.draft.dutyMap!.memberships.shift()
    input.draft.dutyPositionRelations = []
    input.draft.dutyMap!.methodLinks.shift()
    const rows = buildScenarioComparison(input)
    expect(rows.map(r => r.group)).toEqual(['職掌', '職掌歸屬', '職位分工', '辦法連結'])
    expect(rows.every(r => r.draft === null && r.baseline && !r.target)).toBe(true)
  })

  it('呈現組織、人員任用、流程交接、流程節點、節點職掌與飛輪', () => {
    const input = purchaseScenario()
    input.draft.positions[0].title = '採購專員'
    input.draft.employees.push({ id: 'e', name: '陳員', status: 'active', departmentIds: ['管理部'],
      primaryAssignmentId: 'a', administrativeApproverOverrideEmployeeId: null })
    input.draft.assignments.push({ id: 'a', employeeId: 'e', positionId: '採購員', assignmentType: 'acting', validFrom: '2026-12-01', validTo: null })
    input.draft.processes.push({ id: 'p', title: '進貨', description: null, order: 0 })
    input.draft.processNodes = ['叫貨', '驗收'].map((title, order) => ({ id: title, processId: 'p', title, parentNodeId: null, order }))
    input.draft.processEdges.push({ id: 'edge', processId: 'p', fromNodeId: '叫貨', toNodeId: '驗收' })
    input.draft.processNodeDutyLinks.push({ id: 'link', processNodeId: '叫貨', dutyId: '採購', order: 0 })
    input.draft.dutyMap!.flywheels.push({ id: 'f', title: '採購循環', colorKey: 'green', presentation: 'cross-department', departmentId: null, steps: [] })
    input.draft.dutyMap!.relationships.push({ id: 'r', flywheelId: 'f', fromDepartmentId: '管理部', toDepartmentId: '生產部', delivery: '料單' })
    const rows = buildScenarioComparison(input)
    expect(rows.map(r => r.group)).toEqual(['組織', '人員與任用', '人員與任用', '流程', '流程', '流程節點', '流程節點', '流程節點', '飛輪', '飛輪'])
    expect(rows.find(r => r.title.endsWith('・任用'))?.draft).toContain('採購專員')
    expect(rows.find(r => r.title === '進貨・交接')?.draft).toContain('終點：驗收')
    expect(rows.find(r => r.draft?.includes('料單'))?.target).toEqual({ kind: 'department', id: '生產部' })
  })

  it('比較連結時只呈現本次可讀的辦法', () => {
    const input = purchaseScenario()
    input.draft.dutyMap!.methodLinks[0].methodId = '不可讀的識別碼'
    input.readableMethods = []
    expect(buildScenarioComparison(input)).toEqual([])
  })
})

function content(title: string, format?: 'bold' | 'italic'): ScenarioMethodContent {
  return { title, revision: 'v1', body: { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: '確認交付', marks: format ? [{ type: format }] : [] }] },
  ] } }
}
function sidecar(orgBaseline: OrgDirectoryState | null): ScenarioMethodsView {
  const method: ScenarioMethod = {
    id: 'old', code: 'M1', scenarioOnly: false, baseline: content('採購辦法'), scenario: content('採購辦法', 'bold'),
    current: content('採購辦法', 'italic'), baselineRetired: false, retired: true, canEdit: true,
    baselineLinks: [{ kind: 'duty', id: '採購' }, { kind: 'duty', id: '驗收' }], links: [{ kind: 'duty', id: '驗收' }],
  }
  return { versionId: 'draft-1', versionName: '試排', revision: 'v2', baselineStatus: 'fixed', baselineAt: '2026-12-02T00:00:00Z',
    orgBaseline, canInitialize: false, canCreate: true, methods: [method] }
}

describe('DEV-073 sidecar 轉接', () => {
  it('以可讀 sidecar 取代原始連結，保留純格式修訂與純格式現行漂移', () => {
    const { draft, current, baseline } = purchaseScenario()
    const view = sidecar(baseline)
    baseline.dutyMap!.methodLinks = []
    current.dutyMap!.methodLinks = []
    draft.dutyMap!.methodLinks.push({ id: 'hidden', methodId: '不可讀', target: { kind: 'group', id: '管理部-承辦' } })
    const before = structuredClone({ view, draft, current })
    const input = buildScenarioComparisonInput(view, draft, current)
    const rows = buildScenarioComparison(input)
    expect(rows.map(r => r.change)).toEqual(['移除', '正文修改', '擬停用'])
    expect(rows[0]).toMatchObject({ title: '採購', current: null, baseline: '辦法：採購辦法', draft: null })
    expect(rows[1].documents).toEqual({ versionId: view.versionId, baseline: view.methods[0].baseline,
      draft: view.methods[0].scenario, current: view.methods[0].current })
    expect(rows[1]).toHaveProperty('current')
    expect(rows[2].references?.map(r => r.target.id)).toEqual(['驗收'])
    expect(JSON.stringify(rows)).not.toContain('不可讀')
    expect({ view, draft, current }).toEqual(before)
  })

  it('舊草稿固定辦法基準後，保留辦法與連結差異，組織基準保持未知', () => {
    const { draft, current } = purchaseScenario()
    const view = sidecar(null)
    draft.duties[0].description = '未知何時改的說明'
    draft.departments[0].name = '草稿中的行政部'
    const input = buildScenarioComparisonInput(view, draft, current)
    expect(input.orgBaselineMissing).toBe(true)
    expect(input.methodBaselineMissing).toBe(false)
    expect(buildScenarioComparison(input).map(r => r.group)).toEqual(['辦法連結', '管理辦法', '管理辦法'])
    view.baselineStatus = 'missing'
    const missing = buildScenarioComparisonInput(view, draft, current)
    expect(missing.methodBaselineMissing).toBe(true)
    expect(buildScenarioComparison(missing)).toEqual([])
  })

  it('新增、衍生草稿、只改名稱與撤銷繼承的擬停用均依自己的固定基準判定', () => {
    const { draft, current, baseline } = purchaseScenario()
    const view = sidecar(baseline)
    const m = view.methods[0]
    m.scenarioOnly = true
    m.links = m.baselineLinks = []
    m.current = m.baseline = null
    m.retired = false
    const compare = () => buildScenarioComparison(buildScenarioComparisonInput(view, draft, current))
    expect(compare().map(r => r.change)).toEqual(['新增辦法'])
    m.baseline = structuredClone(m.scenario)
    m.scenario.revision = '只更新修訂號'
    expect(compare()).toEqual([])
    m.scenario.title = '新名稱'
    m.baselineRetired = true
    const rows = compare()
    expect(rows.map(r => r.change)).toEqual(['正文修改', '取消擬停用'])
    expect(rows[0].baseline).toContain('採購辦法')
    expect(rows[0].draft).toContain('新名稱')
    expect(rows[0]).not.toHaveProperty('current')
  })
})
