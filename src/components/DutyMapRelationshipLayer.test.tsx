/** @vitest-environment jsdom */
import { act, StrictMode, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildDutyMapProjection, DEFAULT_DUTY_MAP_VIEW, dutyMapDataSchema } from '../dutyMap'
import type { DutyMapEdit } from '../dutyMapEditing'
import { buildDutyMapLayout, DUTY_MAP_COLORS } from '../dutyMapLayout'
import type { DutyMapLayout } from '../dutyMapLayout'
import { createDutyMapSeed } from '../dutyMapSeed'
import { screenshotOrganizationState } from '../screenshotData'
import { DutyMapRelationshipLayer } from './DutyMapRelationshipLayer'
import type { DutyMapRelationshipLayerProps } from './DutyMapRelationshipLayer'

let root: Root, host: HTMLDivElement
let props: Omit<DutyMapRelationshipLayerProps, 'viewportRef' | 'sceneRef'>
const commit = vi.fn<(edit: DutyMapEdit) => boolean>(() => true)
const selected = vi.fn()
const mainClick = vi.fn(), mainKey = vi.fn()
const zoom = 2
function fixture() {
  let id = 0
  const state = createDutyMapSeed({ ...screenshotOrganizationState, departments: [], duties: [], dutyPositionRelations: [], dutyMap: undefined }, () => 'relationship-fixture-' + ++id)
  return buildDutyMapProjection(state, { versionId: 'v1', versionName: '關係編輯', versionKind: 'draft', revision: 'r1' }, [], true)
}
function Harness() {
  const viewportRef = useRef<HTMLDivElement>(null), sceneRef = useRef<HTMLDivElement>(null)
  return <div ref={viewportRef} className="test-viewport" onClick={mainClick} onKeyDown={mainKey}>
    <div ref={sceneRef} className="test-scene duty-mind-map__scene" style={{ transform: `matrix(${zoom}, 0, 0, ${zoom}, 500, 600)` }}>
      {props.layout.nodes.map(node => <div key={node.key} data-duty-map-node={node.key}>{node.title}</div>)}
      <DutyMapRelationshipLayer {...props} viewportRef={viewportRef} sceneRef={sceneRef} />
    </div>
  </div>
}
function render(patch: Partial<typeof props> = {}) {
  props = { ...props, ...patch }
  act(() => root.render(<StrictMode><Harness /></StrictMode>))
}
const click = (element: Element) => act(() => element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })))
const key = (element: Element, value: string, extra: KeyboardEventInit = {}) => act(() => element.dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true, ...extra })))
function pointer(type: string, target: Element | Window, world: { x: number; y: number }, id = 1) {
  const x = 100 + world.x * zoom, y = 80 + world.y * zoom
  const event = new MouseEvent(type, { clientX: Number.isFinite(x) ? x : 0, clientY: Number.isFinite(y) ? y : 0, button: 0, bubbles: true, cancelable: true })
  if (!Number.isFinite(x)) Object.defineProperty(event, 'clientX', { value: x })
  if (!Number.isFinite(y)) Object.defineProperty(event, 'clientY', { value: y })
  Object.defineProperty(event, 'pointerId', { value: id })
  act(() => target.dispatchEvent(event))
}
function firstRow() { return props.layout.relationships[0] }
function label() { return host.querySelector<HTMLDivElement>(`[data-duty-map-relationship="${firstRow().relationship.id}"].duty-mind-map__delivery`)! }
function handle(kind: string) { return host.querySelector<HTMLButtonElement>(`[data-relationship-handle="${kind}"]`)! }
function path() { return host.querySelector<SVGPathElement>(`[data-relationship-path="${firstRow().relationship.id}"]`)! }
function choose() { click(host.querySelector(`[data-relationship-hit="${firstRow().relationship.id}"]`)!); selected.mockClear() }
const rightClick = (element: Element) => act(() => element.dispatchEvent(new MouseEvent('contextmenu', { button: 2, bubbles: true, cancelable: true })))
function menuItem(name: string) { return host.querySelector<HTMLButtonElement>(`[role="menuitem"][aria-label="${name}"]`)! }
function changeInput(value: string) {
  const input = host.querySelector<HTMLTextAreaElement>('textarea')!
  act(() => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })) })
  return input
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  commit.mockClear(); selected.mockClear(); mainClick.mockClear(); mainKey.mockClear()
  const projection = fixture(), flywheel = projection.map!.flywheels.find(f => f.presentation === 'cross-department')!
  const layout = buildDutyMapLayout(projection, { ...DEFAULT_DUTY_MAP_VIEW, flywheelIds: [flywheel.id] })
  props = { projection, layout, flywheel, editable: true, onCommit: commit, onSelect: selected, scale: .5, namespace: 'test-arrow' }
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function(this: HTMLElement) {
    const left = this.classList.contains('test-scene') ? 100 : 20, top = this.classList.contains('test-scene') ? 80 : 30
    return { left, top, right: left + 800, bottom: top + 600, width: 800, height: 600, x: left, y: top, toJSON() {} }
  })
  host = document.createElement('div'); host.dataset.canvasOverlayHost = ''; document.body.append(host); root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('DutyMapRelationshipLayer', () => {
  it('shows the original delivery before and after selection and offers actions in its context menu', () => {
    render()
    expect(label().querySelector('span')).toBeNull()
    expect(label().querySelector('strong')!.textContent).toBe(firstRow().relationship.delivery)
    const originalWidth = label().style.width
    key(label(), 'Enter')
    expect(label().textContent).toBe(firstRow().relationship.delivery)
    expect(label().style.width).toBe(originalWidth)
    expect(label().title).toContain(firstRow().relationship.delivery)
    expect(host.querySelector('[role=menu]')).toBeNull()
    expect(host.querySelectorAll('.duty-map-relationship-label.is-selected')).toHaveLength(1)
    expect(host.querySelector('textarea')).toBeNull()
    const other = host.querySelectorAll('.duty-map-relationship-label')[1]
    click(other)
    expect(label().querySelector('span')).toBeNull()
    expect(other.querySelector('span, button')).toBeNull()
    rightClick(other)
    expect(menuItem('編輯交付說明')).toBe(document.activeElement)
    key(menuItem('編輯交付說明'), 'End')
    expect(menuItem('刪除關係')).toBe(document.activeElement)
    key(menuItem('刪除關係'), 'Escape')
    expect(host.querySelector('[role=menu]')).toBeNull()
    expect(document.activeElement).toBe(other)
    key(other, 'Escape')
    expect(host.querySelectorAll('.duty-map-relationship-label.is-selected')).toHaveLength(0)
    expect(commit).not.toHaveBeenCalled()
  })
  it('hides passive labels while preserving colored selectable paths and editing a selected hidden label', () => {
    render({ showLabels: false })
    expect(host.querySelectorAll('.duty-mind-map__delivery')).toHaveLength(0)
    expect(host.querySelectorAll('[data-relationship-path]')).toHaveLength(4)
    expect(path().getAttribute('stroke')).toBe(DUTY_MAP_COLORS.blue)
    choose()
    expect(host.querySelectorAll('.duty-mind-map__delivery')).toHaveLength(1)
    expect(label().querySelector('strong')!.textContent).toBe(firstRow().relationship.delivery)
    rightClick(host.querySelector('[data-relationship-hit]')!)
    click(menuItem('編輯交付說明'))
    expect(host.querySelector('textarea')!.value).toBe(firstRow().relationship.delivery)
    const input = changeInput('隱藏標籤時仍可編輯完整說明')
    key(input, 'Enter')
    expect(commit).toHaveBeenCalledExactlyOnceWith({ type: 'update-relationship', id: firstRow().relationship.id, patch: { delivery: '隱藏標籤時仍可編輯完整說明' } })
  })
  it('renders only the current flywheel, retaining all nine IDs, independent directed pairs and colors', () => {
    const ids: string[] = []
    for (const flywheel of props.projection.map!.flywheels) {
      const layout = buildDutyMapLayout(props.projection, { ...DEFAULT_DUTY_MAP_VIEW, flywheelIds: [flywheel.id] })
      render({ flywheel, layout })
      const expected = flywheel.presentation === 'cross-department' ? layout.relationships.length : 0
      expect(host.querySelectorAll('.duty-mind-map__delivery')).toHaveLength(expected)
      for (const node of host.querySelectorAll('[data-relationship-path]')) {
        ids.push(node.getAttribute('data-relationship-path')!)
        expect(node.getAttribute('stroke')).toBe(DUTY_MAP_COLORS[flywheel.colorKey])
        expect(node.getAttribute('marker-end')).toBe(`url(#test-arrow-${flywheel.colorKey})`)
      }
    }
    expect(ids).toHaveLength(9)
    expect(new Set(ids).size).toBe(9)
    const r = props.projection.map!.relationships[0]
    props.projection.map!.relationships.push({ ...r, id: 'independent-same-pair' })
    const flywheel = props.projection.map!.flywheels.find(f => f.id === r.flywheelId)!
    render({ flywheel, layout: buildDutyMapLayout(props.projection, { ...DEFAULT_DUTY_MAP_VIEW, flywheelIds: [flywheel.id] }) })
    expect(host.querySelector('[data-relationship-path="independent-same-pair"]')).not.toBeNull()
    render({ flywheel: undefined })
    expect(host.querySelectorAll('[data-relationship-path]')).toHaveLength(0)
  })
  it('selects with a constant screen-space hit and prevents main click/Delete handling', () => {
    render()
    const hit = host.querySelector('[data-relationship-hit]')!
    expect(hit.getAttribute('stroke-width')).toBe('44')
    expect(hit.getAttribute('vector-effect')).toBe('non-scaling-stroke')
    expect(hit.hasAttribute('data-duty-map-relationship')).toBe(true)
    click(hit)
    expect(selected).toHaveBeenCalledOnce()
    expect(host.querySelectorAll('[data-relationship-handle]')).toHaveLength(4)
    expect(mainClick).not.toHaveBeenCalled()
    key(label(), 'Delete')
    expect(mainKey).not.toHaveBeenCalled()
    expect(commit).toHaveBeenCalledExactlyOnceWith({ type: 'delete-relationship', id: firstRow().relationship.id })
    pointer('pointerdown', host.querySelector('[data-duty-map-node]')!, { x: 0, y: 0 })
    expect(host.querySelectorAll('[data-relationship-handle]')).toHaveLength(0)
  })
  it('edits delivery by F2/Enter and double click; Escape and unchanged drafts commit nothing', () => {
    render(); choose()
    key(label(), 'F2')
    const input = changeInput('  新的交付成果  ')
    key(input, 'Enter')
    expect(commit).toHaveBeenCalledExactlyOnceWith({ type: 'update-relationship', id: firstRow().relationship.id, patch: { delivery: '新的交付成果' } })
    expect(host.querySelector('textarea')).toBeNull()
    commit.mockClear()
    act(() => label().dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
    changeInput('取消的交付'); key(host.querySelector('textarea')!, 'Escape')
    expect(host.querySelector('textarea')).toBeNull()
    expect(commit).not.toHaveBeenCalled()
    key(label(), 'Enter'); key(host.querySelector('textarea')!, 'Enter')
    expect(commit).not.toHaveBeenCalled()
    expect(mainKey).not.toHaveBeenCalled()
  })
  it('lets shared undo/redo/save bubble, protects IME Enter, and saves only after committed projection readback', () => {
    const save = vi.fn()
    render({ onSave: save }); choose()
    for (const shortcut of ['z', 'y', 's']) key(label(), shortcut, { ctrlKey: true })
    expect(mainKey).toHaveBeenCalledTimes(3)
    mainKey.mockClear()
    key(label(), 'F2')
    const input = changeInput('先更新，後儲存')
    key(input, 'Enter', { isComposing: true })
    expect(host.querySelector('textarea')).not.toBeNull()
    expect(commit).not.toHaveBeenCalled()
    key(input, 'z', { metaKey: true })
    expect(mainKey).toHaveBeenCalledOnce()
    mainKey.mockClear()
    key(input, 's', { ctrlKey: true })
    expect(commit).toHaveBeenCalledExactlyOnceWith({ type: 'update-relationship', id: firstRow().relationship.id, patch: { delivery: '先更新，後儲存' } })
    expect(save).not.toHaveBeenCalled()
    expect(mainKey).not.toHaveBeenCalled()
    const projection = structuredClone(props.projection)
    projection.map!.relationships.find(r => r.id === firstRow().relationship.id)!.delivery = '先更新，後儲存'
    render({ projection })
    expect(save).toHaveBeenCalledOnce()
    render({ projection: structuredClone(projection) })
    expect(save).toHaveBeenCalledOnce()
  })
  it('drags cubic controls with the live matrix and commits one scene-minus-offset geometry with basis', () => {
    render(); choose()
    const row = firstRow(), start = row.controlPoints[0], target = { x: start.x + 40, y: start.y - 30 }
    const element = handle('control-1')
    pointer('pointerdown', element, start)
    const notifications = selected.mock.calls.length
    pointer('pointermove', element, { x: start.x + 10, y: start.y - 10 })
    pointer('pointermove', element, target)
    expect(commit).not.toHaveBeenCalled()
    expect(path().getAttribute('d')).not.toBe(row.d)
    expect(parseFloat(label().style.left)).toBeCloseTo(row.label.x + 40 * 3 / 8, 4)
    expect(parseFloat(label().style.top)).toBeCloseTo(row.label.y - 30 * 3 / 8, 4)
    expect(selected.mock.calls.length).toBe(notifications)
    pointer('pointerup', element, target)
    expect(commit).toHaveBeenCalledTimes(1)
    const edit = commit.mock.calls[0][0]
    if (edit.type !== 'update-relationship') throw Error('Wrong edit')
    const geometry = edit.patch.geometry!, offset = props.layout.coordinateOffset
    expect(geometry.controlPoints![0].x).toBeCloseTo(target.x - offset.x, 7)
    expect(geometry.controlPoints![0].y).toBeCloseTo(target.y - offset.y, 7)
    const from = props.layout.nodes.find(n => n.ref.kind === 'department' && n.ref.id === row.relationship.fromDepartmentId)!
    expect(geometry.basis!.from.x).toBe(from.x + from.width / 2 - offset.x)
    expect(geometry.basis!.from.y).toBe(from.y + from.height / 2 - offset.y)
    props.projection.map!.relationships.find(r => r.id === row.relationship.id)!.geometry = geometry
    expect(dutyMapDataSchema.safeParse(props.projection.map).success).toBe(true)
    const rebuilt = buildDutyMapLayout(props.projection, { ...DEFAULT_DUTY_MAP_VIEW, flywheelIds: [props.flywheel!.id] })
    const next = rebuilt.relationships.find(r => r.relationship.id === row.relationship.id)!
    expect(next.controlPoints[0].x - rebuilt.coordinateOffset.x).toBeCloseTo(target.x - offset.x, 7)
    render({ layout: rebuilt })
    expect(path().getAttribute('d')).toBe(next.d)
  })
  it('bends the curve with its label and resets geometry in a single command', () => {
    render(); choose()
    const start = firstRow().label, target = { x: start.x + 65, y: start.y + 35 }
    pointer('pointerdown', label(), start); pointer('pointermove', label(), target)
    expect(path().getAttribute('d')).not.toBe(firstRow().d)
    expect(parseFloat(label().style.left)).toBeCloseTo(target.x, 4)
    expect(parseFloat(label().style.top)).toBeCloseTo(target.y, 4)
    expect(commit).not.toHaveBeenCalled()
    pointer('pointerup', label(), target)
    expect(commit).toHaveBeenCalledTimes(1)
    const edit = commit.mock.calls[0][0]
    if (edit.type !== 'update-relationship') throw Error('Wrong edit')
    expect(edit.patch.geometry!.labelPosition!.x).toBeCloseTo(target.x - props.layout.coordinateOffset.x, 7)
    commit.mockClear()
    // A fresh pointerdown clears the post-drag click guard for a new user action.
    key(label(), 'F10', { shiftKey: true })
    const reset = menuItem('重設曲線')
    pointer('pointerdown', reset, target); click(reset)
    expect(commit).toHaveBeenCalledExactlyOnceWith({ type: 'update-relationship', id: firstRow().relationship.id, patch: { geometry: undefined } })
  })
  it('retargets an endpoint only to a department while retaining the original directed relationship ID', () => {
    render(); choose()
    const row = firstRow(), target = props.layout.nodes.find(n => n.ref.kind === 'department' && n.ref.id !== row.relationship.fromDepartmentId && n.ref.id !== row.relationship.toDepartmentId)!
    const p = { x: target.x + target.width / 2, y: target.y + target.height / 2 }
    pointer('pointerdown', handle('to'), row.end)
    pointer('pointermove', handle('to'), p); pointer('pointerup', handle('to'), p)
    expect(commit).toHaveBeenCalledTimes(1)
    const edit = commit.mock.calls[0][0]
    if (edit.type !== 'update-relationship') throw Error('Wrong edit')
    expect(edit.id).toBe(row.relationship.id)
    expect(edit.patch.toDepartmentId).toBe(target.ref.id)
    expect(edit.patch.fromDepartmentId).toBe(row.relationship.fromDepartmentId)
    expect(edit.patch.geometry!.basis!.to).toEqual({ x: p.x - props.layout.coordinateOffset.x, y: p.y - props.layout.coordinateOffset.y })
    commit.mockClear()
    const group = props.layout.nodes.find(n => n.ref.kind === 'group')!, groupPoint = { x: group.x + group.width / 2, y: group.y + group.height / 2 }
    pointer('pointerdown', handle('to'), row.end); pointer('pointermove', handle('to'), groupPoint); pointer('pointerup', handle('to'), groupPoint)
    const groupEdit = commit.mock.calls[0][0]
    if (groupEdit.type !== 'update-relationship') throw Error('Wrong edit')
    expect(groupEdit.patch.toDepartmentId).toBe(row.relationship.toDepartmentId)
  })
  it.each(['Escape', 'pointercancel', 'lostpointercapture'])('cancels %s after preview with zero commits and releases capture', kind => {
    render(); choose()
    const element = handle('control-2'), start = firstRow().controlPoints[1], initial = path().getAttribute('d')
    const release = vi.fn()
    Object.assign(element, { setPointerCapture: vi.fn(), hasPointerCapture: () => true, releasePointerCapture: release })
    pointer('pointerdown', element, start); pointer('pointermove', element, { x: start.x + 100, y: start.y + 50 })
    expect(path().getAttribute('d')).not.toBe(initial)
    if (kind === 'Escape') key(element, 'Escape')
    else pointer(kind, element, start)
    expect(path().getAttribute('d')).toBe(initial)
    expect(commit).not.toHaveBeenCalled()
    expect(release).toHaveBeenCalledWith(1)
    pointer('pointerup', element, start)
    expect(commit).not.toHaveBeenCalled()
  })
  it('rejects self retarget and cancels when filtered layout changes or the layer unmounts', () => {
    render(); choose()
    const row = firstRow(), source = props.layout.nodes.find(n => n.ref.kind === 'department' && n.ref.id === row.relationship.fromDepartmentId)!
    const point = { x: source.x + source.width / 2, y: source.y + source.height / 2 }
    pointer('pointerdown', handle('to'), row.end); pointer('pointermove', handle('to'), point); pointer('pointerup', handle('to'), point)
    expect(commit).not.toHaveBeenCalled()
    pointer('pointerdown', handle('from'), row.start); pointer('pointermove', handle('from'), { x: row.start.x + 50, y: row.start.y + 50 })
    render({ layout: { ...props.layout, width: props.layout.width + 100 } })
    pointer('pointerup', window, point)
    expect(commit).not.toHaveBeenCalled()
    const element = handle('control-1'), release = vi.fn()
    Object.assign(element, { setPointerCapture: vi.fn(), hasPointerCapture: () => true, releasePointerCapture: release })
    pointer('pointerdown', element, row.controlPoints[0])
    act(() => root.render(null))
    expect(release).toHaveBeenCalledWith(1)
    pointer('pointerup', window, point)
    expect(commit).not.toHaveBeenCalled()
  })
  it('keeps a label drag through an equivalent autosave layout refresh', () => {
    render(); choose()
    const row = firstRow(), start = row.label
    pointer('pointerdown', label(), start)
    render({ layout: structuredClone(props.layout) })
    pointer('pointermove', window, { x: start.x + 42, y: start.y + 24 })
    pointer('pointerup', window, { x: start.x + 42, y: start.y + 24 })
    expect(commit).toHaveBeenCalledOnce()
    const edit = commit.mock.calls[0][0]
    if (edit.type !== 'update-relationship') throw Error('Wrong edit')
    expect(edit.id).toBe(row.relationship.id)
    expect(edit.patch.geometry!.labelPosition!.x).toBeCloseTo(start.x + 42 - props.layout.coordinateOffset.x, 7)
    expect(edit.patch.geometry!.labelPosition!.y).toBeCloseTo(start.y + 24 - props.layout.coordinateOffset.y, 7)
  })
  it('keeps readonly relationships selectable without mutation and ignores non-finite pointer input', () => {
    render({ editable: false }); choose()
    rightClick(label())
    expect(host.querySelector('[role=menu]')).toBeNull()
    key(label(), 'F2'); key(label(), 'Delete')
    expect(host.querySelector('textarea')).toBeNull()
    expect(host.querySelectorAll('[data-relationship-handle]')).toHaveLength(0)
    expect(commit).not.toHaveBeenCalled()
    render({ editable: true })
    const element = handle('control-1'), start = firstRow().controlPoints[0]
    pointer('pointerdown', element, start)
    pointer('pointermove', element, { x: Infinity, y: NaN })
    pointer('pointerup', element, start)
    expect(commit).not.toHaveBeenCalled()
  })
})
