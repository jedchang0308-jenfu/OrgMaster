/** @vitest-environment jsdom */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { executeOrganizationCommand, type OrganizationCommand } from '../organizationCommands'
import { screenshotOrganizationState } from '../screenshotData'
import type { DutyPositionRelation, OrgDirectoryState } from '../types'
import { DutyMapPositionEditor, DutyMapPositionSummary, type DutyMapPositionEditorProps } from './DutyMapPositionEditor'

const mounts: Array<{ root: Root; container: HTMLElement; host: HTMLElement }> = []
beforeEach(() => vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true))
afterEach(() => {
  mounts.splice(0).forEach(({ root, container, host }) => { act(() => root.unmount()); container.remove(); host.remove() })
  vi.restoreAllMocks(); vi.unstubAllGlobals()
})

function fixture(relations: DutyPositionRelation[] = []): OrgDirectoryState {
  const positions = screenshotOrganizationState.positions.slice(0, 4).map((position, index) => ({
    ...position, parentPositionId: null,
    title: ['會計專員', '研發主管', '總務專員', '停用職位'][index],
    departmentId: index === 0 ? 'finance' : index === 1 ? 'research' : null,
    status: index === 3 ? 'inactive' as const : 'active' as const,
  }))
  return { ...screenshotOrganizationState, employees: [], assignments: [], positions,
    members: positions.filter(position => position.status === 'active').map((position, order) => ({ id: position.id, order, childrenAxis: 'vertical' })),
    departments: [{ id: 'finance', name: '財務部', parentId: null }, { id: 'research', name: '研發部', parentId: null }],
    duties: [{ id: 'duty-test', title: '帳款管理', description: null }], dutyPositionRelations: relations,
    processes: [], processNodes: [], processEdges: [], processNodeDutyLinks: [], dutyMap: undefined,
  }
}
function relation(id: string, positionIndex: number, relationType: DutyPositionRelation['relationType'], primary = false): DutyPositionRelation {
  return { id, dutyId: 'duty-test', relationType, isPrimaryExecutor: primary, order: 0, target: { kind: 'position', positionId: fixture().positions[positionIndex].id } }
}
function pending(id = 'pending', type: DutyPositionRelation['relationType'] = 'review', primary = false): DutyPositionRelation {
  return { id, dutyId: 'duty-test', relationType: type, isPrimaryExecutor: primary, order: 0,
    target: { kind: 'pending-reassignment', formerPositionId: 'former', formerPositionTitle: '原主管', formerDepartmentId: 'old', formerDepartmentName: '舊部門' } }
}
const rect = (x: number, y: number, width: number, height: number) => ({ x, y, width, height, top: y, left: x, right: x + width, bottom: y + height, toJSON: () => ({}) })

function mount(initial = fixture(), props: Partial<DutyMapPositionEditorProps> = {}, summary = false) {
  const container = document.createElement('div'), host = document.createElement('section'), anchor = document.createElement('button')
  host.dataset.canvasOverlayHost = ''
  document.body.append(container, host); host.append(anchor); anchor.focus()
  vi.spyOn(host, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 1000, 700))
  vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue(rect(250, 160, 100, 40))
  const root = createRoot(container); mounts.push({ root, container, host })
  let state = initial
  const commands: OrganizationCommand[] = []
  let overrides = props
  const onCommand = vi.fn((command: OrganizationCommand) => {
    commands.push(command)
    const result = executeOrganizationCommand(state, command)
    if (result.status === 'applied') { state = result.state; render() }
    return result
  })
  const onClose = vi.fn()
  function render() {
    root.render(summary ? <DutyMapPositionSummary state={state} dutyId="duty-test" /> : <DutyMapPositionEditor state={state} dutyId="duty-test" host={host} anchor={anchor} onCommand={onCommand} onClose={onClose} {...overrides} />)
  }
  act(render)
  return { host, container, anchor, root, commands, onCommand, onClose, state: () => state,
    update(next: OrgDirectoryState, nextProps = overrides) { state = next; overrides = nextProps; act(render) },
  }
}
function button(host: HTMLElement, label: string) {
  const found = [...host.querySelectorAll<HTMLButtonElement>('button')].find(item => item.textContent === label || item.getAttribute('aria-label') === label)
  if (!found) throw new Error('Missing button: ' + label)
  return found
}
function click(element: HTMLElement) { act(() => element.click()) }
function chooseLane(host: HTMLElement, lane: string) {
  const labels: Record<string, string> = { 'primary-execute': '主執行', collaborate: '協作', review: '審核', countersign: '會簽' }
  click(button(host, labels[lane]))
}
function search(host: HTMLElement, value: string) {
  const input = host.querySelector<HTMLInputElement>('input')!
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
function assign(host: HTMLElement, title = '會計專員 · 財務部', lane = '主執行') { click(button(host, `配置${title}為${lane}`)) }
function key(element: HTMLElement, key: string, shiftKey = false) {
  const event = new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true })
  act(() => element.dispatchEvent(event)); return event
}

describe('DutyMapPositionSummary', () => {
  it('shows all four lanes, assigned positions/departments, legacy collaboration and unset lanes without controls', () => {
    const { container } = mount(fixture([relation('primary', 0, 'execute', true), relation('legacy', 1, 'collaborate')]), {}, true)
    expect([...container.querySelectorAll('dt')].map(item => item.textContent)).toEqual(['主執行', '協作', '審核', '會簽'])
    expect(container.textContent).toContain('會計專員 · 財務部')
    expect(container.textContent).toContain('研發主管 · 研發部')
    expect(container.querySelectorAll('.duty-map-position-summary__empty')).toHaveLength(2)
    expect(container.querySelector('button,input,select')).toBeNull()
  })
  it('keeps pending snapshots visible and distinguishes them from a configured position', () => {
    const { container } = mount(fixture([pending()]), {}, true)
    expect(container.textContent).toContain('原主管 · 舊部門（待重新分配）')
    expect(container.querySelectorAll('.duty-map-position-summary__empty')).toHaveLength(4)
  })
})

describe('DutyMapPositionEditor commands', () => {
  it.each([['primary-execute', '主執行', 'execute', true], ['collaborate', '協作', 'execute', false], ['review', '審核', 'review', false], ['countersign', '會簽', 'countersign', false]])('assigns %s through the real command rules', (lane, label, type, primary) => {
    const m = mount(); chooseLane(m.host, lane as string); assign(m.host, undefined, label as string)
    expect(m.commands).toHaveLength(1)
    expect(m.commands[0]).toMatchObject({ type: 'UPSERT_DUTY_RELATION', relation: { relationType: type, isPrimaryExecutor: primary } })
    expect(m.state().dutyPositionRelations).toHaveLength(1)
    expect(m.host.querySelector('dl')?.textContent).toContain('會計專員 · 財務部')
  })
  it('searches title and department together, excludes inactive positions and supports no-department positions', () => {
    const m = mount()
    expect(m.host.querySelector('[aria-label="有效職位"]')?.textContent).not.toContain('停用職位')
    search(m.host, '財務 會計')
    expect(m.host.querySelectorAll('[aria-label="有效職位"] button')).toHaveLength(1)
    search(m.host, '未設定部門'); expect(m.host.querySelector('[aria-label="有效職位"]')?.textContent).toBe('總務專員 · 未設定部門')
    search(m.host, '不存在'); expect(m.host.querySelector('[role="status"]')?.textContent).toBe('沒有符合條件的有效職位')
  })
  it('removes the exact existing relation using one command', () => {
    const m = mount(fixture([relation('review', 0, 'review')]))
    click(button(m.host, '移除會計專員 · 財務部的審核關係'))
    expect(m.commands).toEqual([{ type: 'REMOVE_DUTY_RELATION', relationId: 'review' }])
    expect(m.state().dutyPositionRelations).toHaveLength(0)
  })
  it('requires explicit old → new confirmation and transfers atomically into an existing collaboration', () => {
    const m = mount(fixture([relation('primary', 0, 'execute', true), relation('collab', 1, 'execute')]))
    assign(m.host, '研發主管 · 研發部')
    expect(m.commands).toHaveLength(0)
    const confirmation = m.host.querySelector('[aria-label="確認替換主執行"]')!
    expect(confirmation.textContent).toContain('會計專員 · 財務部 → 改為研發主管 · 研發部')
    expect(document.activeElement).toBe(button(m.host, '取消替換'))
    click(button(m.host, '確認替換'))
    expect(m.commands).toEqual([{ type: 'TRANSFER_PRIMARY_DUTY_EXECUTOR', dutyId: 'duty-test', sourceRelationId: 'primary', targetPositionId: m.state().positions[1].id, targetRelationId: 'collab' }])
    expect(m.state().dutyPositionRelations).toEqual([expect.objectContaining({ id: 'collab', isPrimaryExecutor: true })])
  })
  it('cancels a primary replacement with Escape without closing or dispatching', () => {
    const m = mount(fixture([relation('primary', 0, 'execute', true)]))
    assign(m.host, '研發主管 · 研發部'); key(button(m.host, '取消替換'), 'Escape')
    expect(m.host.querySelector('[aria-label="確認替換主執行"]')).toBeNull()
    expect(m.onClose).not.toHaveBeenCalled(); expect(m.commands).toHaveLength(0)
  })
  it('rejects a stale confirmation after target deactivation', () => {
    const m = mount(fixture([relation('primary', 0, 'execute', true)]))
    assign(m.host, '研發主管 · 研發部')
    m.update({ ...m.state(), positions: m.state().positions.map((item, index) => index === 1 ? { ...item, status: 'inactive' } : item) })
    click(button(m.host, '確認替換')); expect(m.commands).toHaveLength(0)
    expect(m.host.querySelector('[role="alert"]')?.textContent).toContain('資料已變更')
  })
  it('restores a pending relation and merges an already configured target atomically', () => {
    const m = mount(fixture([pending(), relation('review', 0, 'review')]))
    click(button(m.host, '重新分配原主管 · 舊部門（待重新分配）的審核'))
    expect(button(m.host, '審核').getAttribute('aria-pressed')).toBe('true')
    expect(m.host.querySelector('select')).toBeNull()
    assign(m.host, undefined, '審核')
    expect(m.commands[0]).toMatchObject({ type: 'COMMIT_DUTY_PLANNING_CHANGE', intent: { relationId: 'pending', resolution: { kind: 'assign' } } })
    expect(m.state().dutyPositionRelations).toEqual([expect.objectContaining({ id: 'review' })])
  })
  it('confirms a pending primary replacement and uses the existing demotion rule in one command', () => {
    const m = mount(fixture([pending('pending', 'execute', true), relation('primary', 0, 'execute', true)]))
    click(button(m.host, '重新分配原主管 · 舊部門（待重新分配）的主執行'))
    assign(m.host, '研發主管 · 研發部'); expect(m.commands).toHaveLength(0)
    click(button(m.host, '確認替換'))
    expect(m.commands).toHaveLength(1)
    expect(m.state().dutyPositionRelations).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'primary', isPrimaryExecutor: false }),
      expect.objectContaining({ id: 'pending', isPrimaryExecutor: true, target: { kind: 'position', positionId: m.state().positions[1].id } }),
    ]))
  })
  it('blocks a stale pending selection rather than accidentally creating a new assignment', () => {
    const m = mount(fixture([pending()]))
    click(button(m.host, '重新分配原主管 · 舊部門（待重新分配）的審核'))
    m.update({ ...m.state(), dutyPositionRelations: [] })
    assign(m.host); expect(m.commands).toHaveLength(0)
    expect(m.host.querySelector('[role="alert"]')?.textContent).toContain('待重新分配關係已變更')
  })
  it.each(['null', 'rejected', 'throw'])('retains state and gives a local error when the owner returns %s', mode => {
    const state = fixture()
    const m = mount(state, { onCommand: () => {
      if (mode === 'throw') throw Error('owner failure')
      return mode === 'null' ? null : { status: 'rejected', state, issue: { code: 'DUTY_RELATION_TARGET_INVALID', positionIds: [], departmentIds: [], dutyIds: [], processIds: [], processNodeIds: [] } }
    } })
    assign(m.host); expect(m.state().dutyPositionRelations).toHaveLength(0)
    expect(m.host.querySelector('[role="alert"]')?.textContent).toContain('配置未完成')
  })
  it('does not toggle off an already assigned primary or legacy collaboration', () => {
    const m = mount(fixture([relation('primary', 0, 'execute', true), relation('legacy', 1, 'collaborate')]))
    assign(m.host); chooseLane(m.host, 'collaborate'); assign(m.host, '研發主管 · 研發部', '協作')
    expect(m.commands).toHaveLength(0); expect(m.state().dutyPositionRelations).toHaveLength(2)
  })
})

describe('DutyMapPositionEditor surface and keyboard', () => {
  it.each(['主執行', '協作', '審核', '會簽'])('selects %s by its row name and focuses the shared search without dispatching', label => {
    const m = mount(), input = m.host.querySelector<HTMLInputElement>('input')!
    search(m.host, '會計')
    chooseLane(m.host, label === '審核' ? 'collaborate' : 'review')
    const trigger = button(m.host, label)
    trigger.focus()
    expect(trigger.type).toBe('button')
    click(trigger)
    expect(document.activeElement).toBe(input)
    expect(input.value).toBe('會計')
    expect(trigger.getAttribute('aria-pressed')).toBe('true')
    expect(trigger.getAttribute('aria-controls')).toBe(input.id)
    expect(m.host.querySelectorAll('dt button[aria-pressed="true"]')).toHaveLength(1)
    expect(m.host.querySelectorAll('dt button')).toHaveLength(4)
    expect(m.host.querySelector('select')).toBeNull()
    expect(m.commands).toHaveLength(0)
    expect(m.host.querySelector('[aria-label="有效職位"] button')?.getAttribute('aria-label')).toBe(`配置會計專員 · 財務部為${label}`)
  })

  it('ends pending reassignment when a responsibility row starts a new assignment', () => {
    const m = mount(fixture([pending()]))
    click(button(m.host, '重新分配原主管 · 舊部門（待重新分配）的審核'))
    expect(m.host.querySelector('.duty-map-position-editor__pending')).not.toBeNull()
    click(button(m.host, '會簽'))
    expect(m.host.querySelector('.duty-map-position-editor__pending')).toBeNull()
    expect(document.activeElement).toBe(m.host.querySelector('input'))
    assign(m.host, undefined, '會簽')
    expect(m.commands).toEqual([expect.objectContaining({ type: 'UPSERT_DUTY_RELATION', relation: expect.objectContaining({ relationType: 'countersign' }) })])
    expect(m.state().dutyPositionRelations.some(relation => relation.id === 'pending' && relation.target.kind === 'pending-reassignment')).toBe(true)
  })

  it('portals into the fullscreen-capable host, focuses search, wraps Tab and restores trigger on unmount', () => {
    const m = mount(), panel = m.host.querySelector<HTMLElement>('[role="dialog"]')!
    expect(panel.parentElement).toBe(m.host); expect(m.container.childElementCount).toBe(0)
    expect(document.activeElement).toBe(m.host.querySelector('input'))
    const buttons = [...panel.querySelectorAll<HTMLButtonElement>('button')], last = buttons[buttons.length - 1]
    last.focus(); expect(document.activeElement).toBe(last)
    expect(key(last, 'Tab').defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(button(m.host, '關閉職責配置'))
    key(document.activeElement as HTMLElement, 'Tab', true); expect(document.activeElement).toBe(last)
    act(() => m.root.unmount()); expect(document.activeElement).toBe(m.anchor)
  })
  it('traps focus within visible confirmation controls and consumes Escape before fullscreen ancestors', () => {
    const m = mount(fixture([relation('primary', 0, 'execute', true)])), ancestor = vi.fn()
    m.host.addEventListener('keydown', ancestor, true)
    assign(m.host, '研發主管 · 研發部')
    button(m.host, '確認替換').focus(); key(button(m.host, '確認替換'), 'Tab'); expect(document.activeElement).toBe(button(m.host, '關閉職責配置'))
    key(button(m.host, '取消替換'), 'Escape'); expect(ancestor).not.toHaveBeenCalledWith(expect.objectContaining({ key: 'Escape' }))
    const input = m.host.querySelector<HTMLInputElement>('input')!
    input.focus(); expect(key(input, 'Escape').defaultPrevented).toBe(true); expect(m.onClose).toHaveBeenCalledOnce()
  })
  it('uses node-adjacent coordinates and a bounded bottom surface when the host narrows', () => {
    const m = mount(), panel = m.host.querySelector<HTMLElement>('[role="dialog"]')!
    expect(panel.style.left).toBe('360px'); expect(panel.style.top).toBe('160px')
    vi.mocked(m.host.getBoundingClientRect).mockReturnValue(rect(0, 0, 390, 600))
    m.update({ ...m.state() })
    expect(panel.classList.contains('duty-map-position-editor--bottom')).toBe(true)
    expect(panel.style.width).toBe('374px'); expect(panel.style.left).toBe('8px')
    expect(Number.parseFloat(panel.style.maxHeight)).toBeLessThanOrEqual(584)
  })
  it('supports a missing anchor and dismisses with the close button', () => {
    const m = mount(fixture(), { anchor: null })
    expect(m.host.querySelector<HTMLElement>('[role="dialog"]')?.style.left).toBe('552px')
    click(button(m.host, '關閉職責配置')); expect(m.onClose).toHaveBeenCalledOnce()
  })
  it('discards a pending decision on duty change and renders no editor for a removed duty', () => {
    const m = mount(fixture([relation('primary', 0, 'execute', true)]))
    assign(m.host, '研發主管 · 研發部')
    const next = { ...m.state(), duties: [...m.state().duties, { id: 'second', title: '第二職掌', description: null }] }
    m.update(next, { dutyId: 'second' })
    expect(m.host.querySelector('[aria-label="確認替換主執行"]')).toBeNull()
    m.update({ ...next, duties: [] }, { dutyId: 'second' }); expect(m.host.querySelector('[role="dialog"]')).toBeNull()
  })
})
