/** @vitest-environment jsdom */
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildDutyMapProjection, DEFAULT_DUTY_MAP_VIEW } from '../dutyMap'
import type { DutyMapProjection, DutyMapViewState } from '../dutyMap'
import { invalidateOrgMasterPermissions } from '../auth/permissionInvalidation'
import { dutyMapClient } from '../dutyMapClient'
import { createDutyMapSeed, DutyMapSeedConflict } from '../dutyMapSeed'
import { screenshotOrganizationState } from '../screenshotData'
import { DutyMindMap } from './DutyMindMap'
import { editDutyMap } from '../dutyMapEditing'
import { renderWorkspacePanel } from './workspace/WorkspaceModuleSurfaces'

const mounts: Array<{ root: Root; host: HTMLDivElement }> = []
beforeEach(() => vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true))
afterEach(() => { for (const { root, host } of mounts.splice(0)) { act(() => root.unmount()); host.remove() }; vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals() })
function fixture() {
  let id = 0
  const state = createDutyMapSeed({ ...screenshotOrganizationState, departments: [], duties: [], dutyPositionRelations: [], dutyMap: undefined }, () => 'fixture-' + ++id)
  return buildDutyMapProjection(state, { versionId: 'v1', versionName: '完整規劃', versionKind: 'draft', revision: 'r1' }, [], true)
}
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve() })
function stubFrames() {
  let id = 0
  const frames = new Map<number, FrameRequestCallback>()
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.set(++id, callback); return id })
  vi.stubGlobal('cancelAnimationFrame', (key: number) => frames.delete(key))
  return () => act(() => { for (let pass = 0; pass < 4 && frames.size; pass++) { const next = [...frames.values()]; frames.clear(); next.forEach(callback => callback(0)) } })
}

async function mount(projection: DutyMapProjection, initial: DutyMapViewState = { ...DEFAULT_DUTY_MAP_VIEW }, create?: () => Promise<void>) {
  vi.spyOn(dutyMapClient, 'get').mockResolvedValue(projection)
  const host = document.createElement('div'); document.body.append(host)
  const root = createRoot(host); mounts.push({ root, host })
  let current = initial
  const open = vi.fn()
  function Harness({ version = 'v1', revision, unsaved = false }: {version?: string; revision?: string | null; unsaved?: boolean}) {
    const [context, setContext] = useState(initial); current = context
    return <DutyMindMap versionId={version} revision={revision} hasUnsavedChanges={unsaved} context={context} onContextChange={setContext} onOpenMethod={open} onCreateDraft={create} />
  }
  await act(async () => root.render(<Harness />)); await flush()
  return { host, root, open, current: () => current,
    switchVersion: async (version: string) => { await act(async () => root.render(<Harness version={version} />)); await flush() },
    switchUnsaved: async (unsaved: boolean) => { await act(async () => root.render(<Harness unsaved={unsaved} />)); await flush() },
    switchRevision: async (revision: string) => { await act(async () => root.render(<Harness revision={revision} />)); await flush() },
  }
}
function button(host: HTMLElement, text: string) { const found = [...host.querySelectorAll('button')].find(b => b.textContent === text || b.getAttribute('aria-label') === text); if (!found) throw Error('Button absent: ' + text); return found }
function click(element: Element, init: MouseEventInit = {}) { act(() => element.dispatchEvent(new MouseEvent('click', { bubbles: true, ...init }))) }
function select(host: HTMLElement, label: string, value: string) {
  const native = host.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)
  if (native) {
    act(() => { native.value = value; native.dispatchEvent(new Event('change', { bubbles: true })) })
    return
  }
  const trigger = button(host, label)
  if (trigger.getAttribute('aria-expanded') !== 'true') click(trigger)
  const choices = host.querySelector('.duty-mind-map__choices')!
  click(choices.querySelector('button[value=""]')!)
  if (value) click(choices.querySelector(`button[value="${value}"]`)!)
  click(trigger)
}

describe('DutyMindMap RD UI checks', () => {
  it('renders the map without the removed AI review action', async () => {
    const { host } = await mount(fixture())
    expect(host.querySelector('.duty-mind-map__company')).not.toBeNull()
    expect([...host.querySelectorAll('button')].some(button => button.textContent?.includes('請 AI 盤點'))).toBe(false)
  })

  it('wraps focus in the topic menu and returns to the canvas on Escape', async () => {
    const { host } = await mount(fixture())
    const node = host.querySelector('.duty-mind-map__node--group')!
    act(() => node.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })))
    const items = host.querySelectorAll('[aria-label="心智圖操作"] [role="menuitem"]')
    expect(items.length).toBeGreaterThan(1)
    expect(document.activeElement).toBe(items[0])
    act(() => items[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })))
    expect(document.activeElement).toBe(items[items.length - 1])
    act(() => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(host.querySelector('[aria-label="心智圖操作"]')).toBeNull()
    expect(document.activeElement).toBe(host.querySelector('.duty-mind-map__viewport'))
  })

  it('combines chapters across sections and clears only the chapter choices', async () => {
    const p = fixture(), { host, current } = await mount(p)
    const department = p.departments.find(d => d.name === '財務部')!
    select(host, '篩選部門', department.id)
    click(button(host, '四部十二章篩選'))
    const first = button(host, '供應商、採購與付款管理')
    const second = button(host, '會計、財務與稅務管理')
    click(first); click(second)
    expect(current().chapterIds).toEqual(['04', '11'])
    expect(first.getAttribute('aria-pressed')).toBe('true')
    expect(second.getAttribute('aria-pressed')).toBe('true')
    click(first)
    expect(current().chapterIds).toEqual(['11'])
    click(button(host, '全部章節'))
    expect(current().chapterIds).toEqual([])
    expect(current().departmentIds).toEqual([department.id])
  })
  it('canvas selection, fold and detail actions remain separate', async () => {
    const { host } = await mount(fixture())
    const node = host.querySelector('.duty-mind-map__node--group')!
    click(node.querySelector('.duty-mind-map__node-title')!)
    expect(node.classList.contains('is-selected')).toBe(true)
    expect(host.querySelectorAll('.duty-mind-map__node--duty')).toHaveLength(0)
    expect(host.querySelector('.duty-mind-map__detail')).toBeNull()
    click(node.querySelector('.duty-mind-map__fold')!)
    expect(host.querySelectorAll('.duty-mind-map__node--duty').length).toBeGreaterThan(0)
    click(host.querySelector('[aria-label="開啟職掌明細"]')!)
    expect(host.querySelector('.duty-mind-map__detail')).not.toBeNull()
  })

  it('uses ProJED multi selection and copies both forests without changing source data', async () => {
    const p = fixture(), original = structuredClone(p), { host, current } = await mount(p)
    const nodes = host.querySelectorAll('.duty-mind-map__node--group')
    click(nodes[0].querySelector('.duty-mind-map__node-title')!)
    click(nodes[1].querySelector('.duty-mind-map__node-title')!, {ctrlKey:true})
    expect(host.querySelectorAll('.duty-mind-map__node.is-selected')).toHaveLength(2)
    const text = new Map<string,string>()
    const event = new Event('copy',{bubbles:true,cancelable:true})
    Object.defineProperty(event,'clipboardData',{value:{setData:(kind:string,value:string)=>text.set(kind,value)}})
    act(() => host.querySelector('.duty-mind-map__viewport')!.dispatchEvent(event))
    expect(event.defaultPrevented).toBe(true)
    expect(text.get('text/plain')).toContain(nodes[0].querySelector('.duty-mind-map__node-title')!.textContent)
    expect(text.get('text/plain')).toContain(nodes[1].querySelector('.duty-mind-map__node-title')!.textContent)
    expect(current().selectedNode?.kind).toBe('group')
    expect(p).toEqual(original)
  })
  it('marquee selects hit centers and cancellation restores the previous selection', async () => {
    const {host}=await mount(fixture())
    const view=host.querySelector('.duty-mind-map__viewport')!, nodes=host.querySelectorAll('.duty-mind-map__node--group')
    const rect=(x:number,y:number)=>({left:x,top:y,width:80,height:30,right:x+80,bottom:y+30,x,y,toJSON(){}})
    vi.spyOn(nodes[0],'getBoundingClientRect').mockReturnValue(rect(20,20))
    vi.spyOn(nodes[1],'getBoundingClientRect').mockReturnValue(rect(120,70))
    const pointer=(type:string,x:number,y:number)=>{const e=new MouseEvent(type,{bubbles:true,cancelable:true,clientX:x,clientY:y,button:0});Object.defineProperties(e,{pointerId:{value:1},pointerType:{value:'mouse'}});act(()=>view.dispatchEvent(e))}
    pointer('pointerdown',10,10);pointer('pointermove',230,120);pointer('pointerup',230,120)
    expect(host.querySelectorAll('.duty-mind-map__node.is-selected')).toHaveLength(2)
    click(nodes[0].querySelector('.duty-mind-map__node-title')!)
    pointer('pointerdown',110,60);pointer('pointermove',230,120);pointer('pointercancel',230,120)
    expect(nodes[0].classList.contains('is-selected')).toBe(true)
    expect(nodes[1].classList.contains('is-selected')).toBe(false)
  })
  it('shows descriptions, long-term marker only in detail, direct and parent readable method groups', async () => {
    const p = fixture(), duty = p.duties.find(d => d.title === '進料與委外品質驗收')!, membership = p.map!.memberships.find(m => m.dutyId === duty.id)!
    duty.description = '依原始規格逐項驗收\n保存查驗紀錄'; membership.planningStage = 'long-term'
    p.methods = [{ id: 'direct', code: 'MP-0002', title: '委外驗收說明' }, { id: 'common', code: 'MP-0001', title: '品質共通辦法' }]
    p.map!.methodLinks.push({ id: 'l1', target: { kind: 'duty', id: duty.id }, methodId: 'direct' }, { id: 'l2', target: { kind: 'group', id: membership.groupId }, methodId: 'common' }, { id: 'l3', target: { kind: 'duty', id: duty.id }, methodId: 'hidden-secret-id' })
    const { host, open } = await mount(p, { ...DEFAULT_DUTY_MAP_VIEW, expandedGroupIds: [membership.groupId] })
    expect(host.textContent).not.toContain('中長期規劃')
    const inline = host.querySelector(`[data-duty-map-node="duty:${duty.id}"] .duty-mind-map__method`)!
    expect(inline.textContent).toBe('MP-0002 · 委外驗收說明')
    expect(inline.closest('.duty-mind-map__tags')?.previousElementSibling?.querySelector('.duty-mind-map__node-title')?.textContent).toBe(duty.title)
    click(inline); expect(open).toHaveBeenCalledWith('direct')
    expect(host.querySelector('.duty-mind-map__detail')).toBeNull()
    act(() => host.querySelector(`[data-duty-map-node="duty:${duty.id}"] .duty-mind-map__node-title`)!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
    expect(host.querySelector('.duty-mind-map__detail')?.textContent).toContain(duty.description)
    expect(host.querySelector('.duty-mind-map__detail')?.textContent).toContain('中長期規劃')
    expect(host.querySelector('[aria-label="本細項辦法"]')?.textContent).toContain('委外驗收說明')
    expect(host.querySelector('[aria-label="所屬大項共通辦法"]')?.textContent).toContain('品質共通辦法')
    click(button(host, 'MP-0001 · 品質共通辦法')); expect(open).toHaveBeenCalledWith('common')
    expect(host.textContent).not.toContain('hidden-secret-id'); expect(host.textContent).not.toContain(duty.id)
  })
  it('hides method labels independently of filtering and preserves direct method access in detail', async () => {
    const p = fixture(), group = p.map!.groups[0]
    p.methods = [{ id: 'common', code: 'MP-0001', title: '共通辦法' }]
    p.map!.methodLinks = [{ id: 'common-link', target: { kind: 'group', id: group.id }, methodId: 'common' }]
    const { host, current, open } = await mount(p)
    select(host, '篩選管理辦法', 'common')
    expect(host.querySelectorAll('.duty-mind-map__node--group')).toHaveLength(1)
    const labels = () => host.querySelectorAll('.duty-mind-map__method')
    expect(labels()).toHaveLength(1)
    click([...host.querySelectorAll('label')].find(item => item.textContent === '辦法標記')!.querySelector('input')!)
    expect(labels()).toHaveLength(0)
    expect(current()).toMatchObject({ methodIds: ['common'], showMethods: false })
    expect(host.querySelectorAll('.duty-mind-map__node--group')).toHaveLength(1)
    act(() => host.querySelector('.duty-mind-map__node--group .duty-mind-map__node-title')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
    click(button(host, 'MP-0001 · 共通辦法'))
    expect(open).toHaveBeenCalledWith('common')
    click(button(host, '清除篩選'))
    expect(current()).toMatchObject({ methodIds: [], showMethods: true })
    expect(host.querySelectorAll('.duty-mind-map__node--group')).toHaveLength(33)
    expect(labels()).toHaveLength(1)
  })
  it('toggles flywheel text without changing paths and shows the full cycle title with expandable steps', async () => {
    const p = fixture()
    const cycleTitle = '各部門共通資源與制度執行回饋改善循環'
    p.map!.flywheels.find(f => f.id === 'flywheel-administration')!.title = cycleTitle
    const original = structuredClone(p.map)
    const { host, current } = await mount(p, { ...DEFAULT_DUTY_MAP_VIEW, flywheelIds: ['flywheel-customer'] })
    const paths = () => [...host.querySelectorAll('[data-relationship-path]')].map(node => node.getAttribute('d'))
    const before = paths()
    const toggle = host.querySelector<HTMLInputElement>('input[aria-label="顯示飛輪文字"]')!
    expect(toggle.checked).toBe(true)
    expect(host.querySelectorAll('.duty-mind-map__delivery')).toHaveLength(4)
    click(toggle)
    expect(current()).toMatchObject({ flywheelIds: ['flywheel-customer'], showFlywheelText: false })
    expect(host.querySelectorAll('.duty-mind-map__delivery')).toHaveLength(0)
    expect(paths()).toEqual(before)
    select(host, '篩選成長飛輪', 'flywheel-administration')
    expect(host.querySelector('.duty-mind-map__cycle')).toBeNull()
    click(toggle)
    const cycle = host.querySelector<HTMLButtonElement>('.duty-mind-map__cycle')!
    expect(cycle.querySelector('strong')!.textContent).toBe(cycleTitle)
    expect(cycle.getAttribute('aria-expanded')).toBe('false')
    expect(cycle.querySelector('p')).toBeNull()
    click(cycle)
    expect(cycle.querySelector('strong')!.textContent).toBe(cycleTitle)
    expect(cycle.getAttribute('aria-expanded')).toBe('true')
    expect(cycle.querySelector('p')!.textContent).toContain('→')
    click(button(host, '清除篩選'))
    expect(current().showFlywheelText).toBe(true)
    expect(p.map).toEqual(original)
  })
  it('keeps multiple disclosures when selecting another duty, department or chapter and toggling tags', async () => {
    const p = fixture(), ids = p.map!.groups.slice(0, 2).map(g => g.id)
    const initial = { ...DEFAULT_DUTY_MAP_VIEW, expandedGroupIds: ids }
    const { host, current } = await mount(p, initial)
    const detail = host.querySelector('.duty-mind-map__node--duty button')!
    click(detail); expect(current().expandedGroupIds).toEqual(ids)
    click(host.querySelector('.duty-mind-map__node--department button')!); expect(current().expandedGroupIds).toEqual(ids)
    click(host.querySelector('input[type="checkbox"]')!); expect(current().expandedGroupIds).toEqual(ids)
    click(button(host, '策略、治理、風險與法遵管理')); expect(current().expandedGroupIds).toEqual(ids)
    expect(host.querySelectorAll('.duty-mind-map__node--group .duty-mind-map__fold[aria-expanded="true"]')).toHaveLength(2)
  })












  it('separates legacy empty maps and load failure, and only supplied creation action is rendered', async () => {
    const p = fixture(), create = vi.fn().mockResolvedValue(undefined)
    const empty = await mount({ ...p, map: null })
    expect(empty.host.textContent).toContain('此版本尚未建立部門職掌對應')
    expect(empty.host.textContent).not.toContain('建立職掌規劃草稿')
    const supplied = await mount({ ...p, map: null }, { ...DEFAULT_DUTY_MAP_VIEW }, create)
    click(button(supplied.host, '建立職掌規劃草稿')); await flush(); expect(create).toHaveBeenCalledTimes(1)
  })

  it('finds an existing duty by name before the version has a map', async () => {
    const duty = { id: 'unplaced', title: '設備驗收交接', description: '交付試車紀錄' }
    const { host, current } = await mount({ ...fixture(), duties: [duty], map: null })
    const input = host.querySelector<HTMLInputElement>('input[type=search]')!
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '設備驗收')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    act(() => input.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    expect(current().selectedNode).toEqual({ kind: 'duty', id: duty.id })
    expect(host.querySelector('[aria-label="選定職掌明細"]')?.textContent).toContain(duty.description)
    expect(host.querySelector('[data-duty-map-node]')).toBeNull()
  })
  it('restores uncommitted group input and selection only after a successful map recheck', async () => {
    const projection = fixture()
    const get = vi.spyOn(dutyMapClient, 'get').mockResolvedValue(projection)
    const edit = vi.fn(() => true)
    const host = document.createElement('div'); document.body.append(host)
    const root = createRoot(host); mounts.push({ root, host })
    const view = (allowed: boolean) => <DutyMindMap versionId="v1" context={DEFAULT_DUTY_MAP_VIEW}
      onContextChange={() => undefined} onOpenMethod={() => undefined} onEdit={allowed ? edit : undefined} />
    await act(async () => root.render(view(true)))
    act(() => host.querySelector('.duty-mind-map__node--group .duty-mind-map__node-title')!
      .dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
    const field = () => host.querySelector<HTMLInputElement>('.duty-mind-map__title-input')
    const input = field()!
    input.focus()
    input.value = '保留這個新標題'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.setSelectionRange(1, 4)
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))
    host.hidden = true
    act(() => input.blur())
    await act(async () => root.render(view(false)))
    await act(async () => invalidateOrgMasterPermissions('permissions-changed'))
    expect(field()).toBeNull()
    host.hidden = false
    await act(async () => root.render(view(true)))
    expect(field()?.value).toBe('保留這個新標題')
    expect(document.activeElement).toBe(field())
    expect([field()?.selectionStart, field()?.selectionEnd]).toEqual([1, 4])
    expect(edit).not.toHaveBeenCalled()
    expect(get).toHaveBeenCalledTimes(2)
    await act(async () => invalidateOrgMasterPermissions('forbidden'))
    expect(field()).toBeNull()
    expect(host.querySelector('[data-duty-map-node]')).toBeNull()
    expect(get).toHaveBeenCalledTimes(2)
  })

  it.each([true, false])('keeps live duty descriptions across maintenance and unrelated read failures, writable=%s', async writable => {
    let id = 0
    const initial = createDutyMapSeed({ ...screenshotOrganizationState, departments: [], duties: [], dutyPositionRelations: [], dutyMap: undefined }, () => 'fixture-' + ++id)
    const duty = { id: 'dev021-duty', title: 'DEV021 測試職掌', description: '原職掌說明' }
    initial.duties = [...initial.duties, duty]
    const p = buildDutyMapProjection(initial, { versionId: 'v1', versionName: '原草稿', versionKind: 'draft', revision: 'r1' }, [], true)
    const read = vi.fn(async () => Response.json(p))
    vi.stubGlobal('fetch',read)
    const host = document.createElement('div'); document.body.append(host)
    const root = createRoot(host); mounts.push({ root, host })
    let latest = initial
    function Harness({refresh = 0}) {
      const [state, setState] = useState(initial), [context, setContext] = useState<DutyMapViewState>({ ...DEFAULT_DUTY_MAP_VIEW })
      latest = state
      return <DutyMindMap methodRefresh={refresh} versionId="v1" context={context} onContextChange={setContext} onOpenMethod={() => undefined}
        editableState={writable ? state : undefined} onEdit={writable ? edit => { setState(editDutyMap(state, edit)); return true } : undefined} />
    }
    await act(async () => root.render(<Harness />)); await flush()
    click(button(host, '搜尋職掌'))
    const search = host.querySelector<HTMLInputElement>('[aria-label="搜尋全部部門與職掌"]')!
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, duty.title)
      search.dispatchEvent(new Event('input', { bubbles: true }))
    })
    act(() => search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })))
    expect(host.querySelector('[aria-label="選定職掌明細"]')?.textContent).toContain(duty.description)
    if (writable) {
      const textarea = host.querySelector<HTMLTextAreaElement>('[aria-label="編輯職掌說明"]')!
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(textarea, '更新職掌說明')
        textarea.dispatchEvent(new Event('input', { bubbles: true }))
      })
      let refresh = 0
      for (const [response, expected] of [
        [new Response('系統維護中，請稍後重新整理。\n',{status:503}),'維護中'],
        [Response.json({code:'SERVICE_MAINTENANCE'},{status:503}),'維護中'],
        [Response.json({error:'TEMPORARY'},{status:503}),'暫時無法更新'],
        [new Response('slow',{status:429}),'過於頻繁'],
        [new Response('<html>error</html>'),'暫時無法更新'],
        [new DOMException('timeout','TimeoutError'),'逾時'],
        [new TypeError('offline'),'連線'],
      ] as const) {
        if (response instanceof Response) read.mockResolvedValueOnce(response)
        else read.mockRejectedValueOnce(response)
        await act(async () => root.render(<Harness refresh={++refresh} />))
        expect(host.querySelector('[role="alert"]')?.textContent).toContain(expected)
        expect(host.querySelector('[aria-label="編輯職掌說明"]')).toBe(textarea)
        expect(textarea.value).toBe('更新職掌說明')
      }
      await act(async () => root.render(<Harness refresh={++refresh} />))
      expect(host.querySelector('[role="alert"]')).toBeNull()
      act(() => textarea.dispatchEvent(new FocusEvent('focusout', { bubbles: true })))
      expect(host.querySelector('[role="alert"]')).toBeNull()
      expect(host.querySelector('[aria-label="選定職掌明細"]')?.textContent).toContain('更新職掌說明')
      expect(latest).toEqual({ ...initial, duties: initial.duties.map(d => d.id === duty.id ? { ...d, description: '更新職掌說明' } : d) })
    } else {
      expect([...host.querySelectorAll('button')].some(b => b.textContent === '編輯說明')).toBe(false)
      expect(latest).toEqual(initial)
    }
    expect(latest.dutyMap).toEqual(initial.dutyMap)
  })



  it('DEV071 viewport: compact controls open in a panel while the toolbar stays one row', async () => {
    let width = 188
    const observers = new Set<() => void>()
    vi.stubGlobal('ResizeObserver', class { constructor(private callback: () => void) { observers.add(callback) } observe() {} disconnect() { observers.delete(this.callback) } })
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width)
    const { host } = await mount(fixture())
    const filters = host.querySelector('details')!
    expect(host.querySelector('.duty-mind-map.is-compact')).not.toBeNull()
    expect(filters.open).toBe(false)
    expect(filters.querySelector('summary')?.textContent).toContain('篩選')
    act(() => { filters.open = true; filters.dispatchEvent(new Event('toggle')) })
    expect(filters.open).toBe(true)
    click(button(host, '供應商、採購與付款管理'))
    expect(host.querySelectorAll('.duty-mind-map__node--department')).toHaveLength(4)
    expect(filters.open).toBe(true)
    act(() => { filters.open = false; filters.dispatchEvent(new Event('toggle')) })
    const clear = button(host, '清除篩選')
    expect(clear.parentElement?.classList.contains('duty-workspace-toolbar')).toBe(true)
    click(clear)
    expect(host.querySelectorAll('.duty-mind-map__node--department')).toHaveLength(6)
    width = 1200
    act(() => observers.forEach(notify => notify()))
    expect(host.querySelector('.duty-mind-map.is-compact')).toBeNull()
    expect(filters.open).toBe(true)
    expect(host.querySelectorAll('.duty-mind-map__chapters > section')).toHaveLength(4)
    expect(host.querySelectorAll('.duty-mind-map__chapter-row')).toHaveLength(12)
    expect(dutyMapClient.get).toHaveBeenCalledTimes(1)
  })
  it('DEV071 viewport: a hidden panel centers the hub when measurable and preserves its center across split resizing', async () => {
    let width = 0, height = 0
    const observers = new Set<() => void>()
    vi.stubGlobal('ResizeObserver', class { constructor(private callback: () => void) { observers.add(callback) } observe() {} disconnect() { observers.delete(this.callback) } })
    const flushFrames = stubFrames()
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function(this: HTMLElement) { return this.classList.contains('duty-mind-map__viewport') ? width : 600 })
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => height)
    const { host } = await mount(fixture())
    flushFrames()
    const viewport = host.querySelector('.duty-mind-map__viewport') as HTMLElement
    const company = host.querySelector('.company-spirit-card') as HTMLElement
    const companyX = parseFloat(company.style.left) + parseFloat(company.style.width) / 2
    const companyY = parseFloat(company.style.top) + 21
    expect(viewport.scrollTop).toBe(0)
    width = 600; height = 360
    act(() => observers.forEach(notify => notify())); flushFrames()
    expect(viewport.scrollLeft + width / 2).toBeCloseTo(companyX + Number((viewport.querySelector<HTMLElement>('.duty-mind-map__scene')!.style.transform.match(/matrix\(([^)]+)\)/)?.[1].split(',') ?? [])[4] ?? 0))
    expect(viewport.scrollTop + height / 2).toBeCloseTo(companyY + Number((viewport.querySelector<HTMLElement>('.duty-mind-map__scene')!.style.transform.match(/matrix\(([^)]+)\)/)?.[1].split(',') ?? [])[5] ?? 0))
    width = 188; height = 260
    act(() => observers.forEach(notify => notify())); flushFrames()
    expect(viewport.scrollLeft + width / 2).toBeCloseTo(companyX + Number((viewport.querySelector<HTMLElement>('.duty-mind-map__scene')!.style.transform.match(/matrix\(([^)]+)\)/)?.[1].split(',') ?? [])[4] ?? 0))
    expect(viewport.scrollTop + height / 2).toBeCloseTo(companyY + Number((viewport.querySelector<HTMLElement>('.duty-mind-map__scene')!.style.transform.match(/matrix\(([^)]+)\)/)?.[1].split(',') ?? [])[5] ?? 0))
    width = 0; height = 0
    act(() => observers.forEach(notify => notify())); flushFrames()
    viewport.scrollLeft = 0; viewport.scrollTop = 0
    width = 600; height = 400
    act(() => observers.forEach(notify => notify())); flushFrames()
    expect(viewport.scrollLeft + width / 2).toBeCloseTo(companyX + Number((viewport.querySelector<HTMLElement>('.duty-mind-map__scene')!.style.transform.match(/matrix\(([^)]+)\)/)?.[1].split(',') ?? [])[4] ?? 0))
    expect(viewport.scrollTop + height / 2).toBeCloseTo(companyY + Number((viewport.querySelector<HTMLElement>('.duty-mind-map__scene')!.style.transform.match(/matrix\(([^)]+)\)/)?.[1].split(',') ?? [])[5] ?? 0))
    expect(dutyMapClient.get).toHaveBeenCalledTimes(1)
  })

  it('DEV071 creation: seed conflicts retain source path and reason while unknown rejection details stay private', async () => {
    const p = fixture(), sourcePath = '鉦富機械／研發部／品質策劃、檢驗與放行／進料與委外品質驗收'
    const create = vi.fn().mockRejectedValueOnce(new DutyMapSeedConflict(sourcePath, '找到同名節點，請先核對實際 ID'))
      .mockRejectedValueOnce(new Error('private-provider-credential-detail'))
    const { host } = await mount({ ...p, map: null }, { ...DEFAULT_DUTY_MAP_VIEW }, create)
    click(button(host, '建立職掌規劃草稿')); await flush()
    expect(host.querySelector('[role="alert"]')?.textContent).toContain(sourcePath)
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('找到同名節點，請先核對實際 ID')
    click(button(host, '建立職掌規劃草稿')); await flush()
    expect(host.querySelector('[role="alert"]')?.textContent).toBe('草稿建立結果未確認，請重新載入版本清單')
    expect(host.textContent).not.toContain('private-provider-credential-detail')
  })
  it('DEV071 structural: finance to clear and flywheel changes center the new hub while local disclosure preserves pan', async () => {
    const observers = new Set<() => void>()
    vi.stubGlobal('ResizeObserver', class { constructor(private callback: () => void) { observers.add(callback) } observe() {} disconnect() { observers.delete(this.callback) } })
    const flushFrames = stubFrames()
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => 188)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => 400)
    const p = fixture(), { host } = await mount(p)
    flushFrames()
    const viewport = host.querySelector('.duty-mind-map__viewport') as HTMLElement
    const centered = () => {
      flushFrames()
      const company = host.querySelector('.company-spirit-card') as HTMLElement
      expect(viewport.scrollLeft + 94).toBeCloseTo(parseFloat(company.style.left) + parseFloat(company.style.width) / 2 + Number((viewport.querySelector<HTMLElement>('.duty-mind-map__scene')!.style.transform.match(/matrix\(([^)]+)\)/)?.[1].split(',') ?? [])[4] ?? 0))
      expect(viewport.scrollTop + 200).toBeCloseTo(parseFloat(company.style.top) + 21 + Number((viewport.querySelector<HTMLElement>('.duty-mind-map__scene')!.style.transform.match(/matrix\(([^)]+)\)/)?.[1].split(',') ?? [])[5] ?? 0))
    }
    const filters = host.querySelector('details')!
    act(() => { filters.open = true; filters.dispatchEvent(new Event('toggle')) })
    select(host, '篩選部門', p.departments.find(d => d.name === '財務部')!.id)
    viewport.scrollTop = 0 // Native scrolling clamps to zero when the filtered scene becomes short.
    click(button(host, '清除篩選'))
    act(() => { filters.open = false; filters.dispatchEvent(new Event('toggle')); observers.forEach(notify => notify()) })
    centered()
    for (const flywheel of ['flywheel-customer', 'flywheel-knowledge', 'flywheel-cost']) {
      select(host, '篩選成長飛輪', flywheel)
      centered()
    }
    click(button(host, '清除篩選')); flushFrames()
    viewport.scrollLeft = 444; viewport.scrollTop = 111; viewport.dispatchEvent(new Event('scroll'))
    click(host.querySelector('.duty-mind-map__node--group .duty-mind-map__node-title')!)
    act(() => observers.forEach(notify => notify())); flushFrames()
    expect(viewport.scrollLeft).toBe(444); expect(viewport.scrollTop).toBe(111)
    click(button(host, '清除篩選')) // Also resets a disclosure when structural filters were already default.
    centered()
    expect(dutyMapClient.get).toHaveBeenCalledTimes(1)
  })
})
