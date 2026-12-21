/** @vitest-environment jsdom */
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { screenshotOrganizationState } from '../screenshotData'
import { buildScenarioComparison, buildScenarioComparisonInput, type ScenarioComparisonInput } from '../scenarioComparison'
import type { ScenarioMethodContent } from '../scenarioMethods'
import { ScenarioComparisonList } from './ScenarioComparisonList'

let root: Root, host: HTMLElement
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

function click(text: string) {
  const element = [...host.querySelectorAll('button')].find(b => b.textContent?.includes(text))
  expect(element, text).toBeDefined()
  act(() => element!.click())
}

function input(): ScenarioComparisonInput {
  const baseline = structuredClone(screenshotOrganizationState)
  baseline.departments = [{ id: 'dept', name: '管理部', parentId: null }]
  baseline.duties = [{ id: 'd', title: '點貨', description: null }]
  baseline.dutyMap = { schemaVersion: 1, companyName: '公司', groups: [{ id: 'g', title: '採購', departmentId: 'dept', order: 0 }],
    memberships: [{ dutyId: 'd', groupId: 'g', order: 0, planningStage: null }], departmentLayout: [], sourceBindings: [],
    methodLinks: [{ id: 'l', methodId: 'm', target: { kind: 'duty', id: 'd' } }], chapterLinks: [], flywheels: [], relationships: [] }
  return { baseline, draft: structuredClone(baseline), current: structuredClone(baseline), methodDifferences: [] }
}

it('從組織列或剩餘引用定位後，返回重新掛載的清單仍選取原列', () => {
  const props = input()
  props.draft.departments[0].name = '行政部'
  props.methodDifferences = [{ kind: 'retirement', methodId: 'm', title: '舊辦法', baseline: '有效', draft: '擬停用' }]
  const located = vi.fn()
  function Host() {
    const [selection, select] = useState<string | null>(null)
    const [canvas, showCanvas] = useState(false)
    if (canvas) return <button onClick={() => showCanvas(false)}>返回清單</button>
    return <ScenarioComparisonList {...props} selectedId={selection} onSelect={select}
      onLocate={(target, rowId) => { located(target, rowId); showCanvas(true) }} />
  }
  act(() => root.render(<Host />))
  click('行政部')
  expect(located).toHaveBeenCalledWith({ kind: 'department', id: 'dept' }, expect.any(String))
  click('返回清單')
  expect(host.querySelector('[aria-pressed="true"]')?.textContent).toContain('行政部')
  click('舊辦法')
  expect(host.textContent).toContain('剩餘引用')
  click('行政部／採購／點貨')
  expect(located).toHaveBeenLastCalledWith({ kind: 'duty', id: 'd' }, expect.any(String))
  click('返回清單')
  expect(host.querySelector('[aria-pressed="true"]')?.textContent).toContain('舊辦法')
  expect(host.textContent).toContain('剩餘引用')
})

it('未連結正文可展開閱讀三方內容，撤回該列後不殘留舊內容', () => {
  const props = input()
  props.methodDifferences = [{ kind: 'body', methodId: 'free', title: '未連結辦法', baseline: '原文', draft: '修訂內容', current: '現行內容' }]
  const select = vi.fn(), locate = vi.fn()
  const render = (id: string | null) => act(() => root.render(
    <ScenarioComparisonList {...props} selectedId={id} onSelect={select} onLocate={locate} />,
  ))
  render(null)
  expect(host.textContent).not.toContain('修訂內容')
  click('未連結辦法')
  const selectedId = select.mock.calls[0][0]
  render(selectedId)
  for (const text of ['原文', '修訂內容', '現行內容', '未連結職掌']) expect(host.textContent).toContain(text)
  expect(locate).not.toHaveBeenCalled()
  props.methodDifferences = []
  render(selectedId)
  expect(host.textContent).toBe('此草稿與建立時相同')
})

it('只有辦法基準時顯示缺漏，仍可查看未連結的三方富文字及各自的附件來源', () => {
  const states = input()
  const body = (mark: 'italic' | 'bold' | 'underline'): ScenarioMethodContent => ({
    title: '點貨辦法', revision: 'r', body: { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: '確認數量', marks: [{ type: mark }] }] },
      { type: 'methodImage', attrs: { mediaId: 'box', altText: '箱單' } },
    ] },
  })
  const props = buildScenarioComparisonInput({
    versionId: 'v1', versionName: '舊方案', revision: 'r1', orgBaseline: null, baselineAt: '2026-12-02T00:00:00Z',
    baselineStatus: 'fixed', canInitialize: false, canCreate: false,
    methods: [{ id: 'm', code: 'M1', scenarioOnly: false, baseline: body('italic'), scenario: body('bold'), current: body('underline'),
      baselineRetired: false, retired: false, baselineLinks: [], links: [], canEdit: false }],
  }, states.draft, states.current)
  const selected = buildScenarioComparison(props)[0].id
  act(() => root.render(<ScenarioComparisonList {...props} selectedId={selected} onSelect={vi.fn()} />))
  expect(host.textContent).toContain('缺少建立時的組織基準')
  expect(host.textContent).toContain('辦法固定基準')
  const documents = host.querySelectorAll('article')
  expect([...documents].map(d => d.querySelector('p')?.firstElementChild?.tagName)).toEqual(['EM', 'STRONG', 'U'])
  expect([...documents].map(d => d.querySelector('img')?.getAttribute('src'))).toEqual([
    '/api/orgmaster/scenario-methods/v1/media/m/box', '/api/orgmaster/scenario-methods/v1/media/m/box',
    '/api/orgmaster/management-methods/media/box?methodId=m&view=readable',
  ])
  expect(host.textContent).toContain('未連結職掌')
  act(() => root.render(<ScenarioComparisonList {...props} methodDifferences={[]} selectedId={null} onSelect={vi.fn()} />))
  expect(host.textContent).toContain('辦法與固定基準相同')
  expect(host.textContent).not.toContain('此草稿與建立時相同')
})
