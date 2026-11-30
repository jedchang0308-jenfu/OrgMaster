/** @vitest-environment jsdom */
import { act, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useMindMapViewport } from './useMindMapViewport'
import type { MindMapViewport, MindMapViewportOptions } from './useMindMapViewport'
import { clientToWorld, worldToClient } from './mindMapCoordinateSystem'
import { derivePaddedMindMapLayout } from './mindMapViewportGeometry'

let width = 800, height = 600, renderCount = 0
let api: MindMapViewport, root: Root, host: HTMLDivElement
let options: MindMapViewportOptions, mounted = true
const frames = new Map<number, FrameRequestCallback>()
const observers = new Set<() => void>()
let frameId = 0
const clicked = vi.fn()

function Harness() {
  api = useMindMapViewport(options)
  renderCount++
  return mounted ? <div ref={api.viewportRef} tabIndex={0} onClick={clicked}
    onPointerDown={api.onPointerDown} onPointerMove={api.onPointerMove} onPointerUp={api.onPointerUp}
    onPointerCancel={api.onPointerCancel} onLostPointerCapture={api.onPointerCancel} onKeyDown={api.onKeyDown}>
    <div ref={api.stageRef} style={api.stageStyle}><div ref={api.sceneRef} style={api.sceneStyle}>
      <button>Node</button>
    </div></div>
  </div> : null
}
function render(patch: Partial<MindMapViewportOptions> = {}) {
  options = { ...options, ...patch }
  act(() => root.render(<StrictMode><Harness /></StrictMode>))
}
function frame() {
  const callbacks = [...frames.values()]
  frames.clear()
  act(() => { for (const callback of callbacks) callback(0) })
}
function resize(w: number, h: number) {
  width = w; height = h
  act(() => { for (const callback of observers) callback() })
  frame(); frame()
}
function pointer(type: string, x: number, y: number, extra: { button?: number; pointerId?: number; pointerType?: string; target?: Element } = {}) {
  const event = new MouseEvent(type, { clientX: x, clientY: y, button: extra.button ?? 0, bubbles: true, cancelable: true })
  Object.defineProperties(event, { pointerId: { value: extra.pointerId ?? 1 }, pointerType: { value: extra.pointerType ?? 'mouse' } })
  act(() => (extra.target ?? api.viewportRef.current!).dispatchEvent(event))
  return event
}
function wheel(deltaY: number, extra: WheelEventInit = {}) {
  const event = new WheelEvent('wheel', { deltaY, clientX: 300, clientY: 250, bubbles: true, cancelable: true, ...extra })
  act(() => api.viewportRef.current!.dispatchEvent(event))
  return event
}
function worldAt(x = width / 2, y = height / 2) {
  const saved = api.snapshot()
  const layout = derivePaddedMindMapLayout(options.scene, { width, height }, saved.scale)
  return clientToWorld({ x, y }, layout, { left: 0, top: 0, scrollLeft: saved.left, scrollTop: saved.top, clientWidth: width, clientHeight: height })
}
function clientOf(point: { x: number; y: number }) {
  const saved = api.snapshot()
  return worldToClient(point, derivePaddedMindMapLayout(options.scene, { width, height }, saved.scale),
    { left: 0, top: 0, scrollLeft: saved.left, scrollTop: saved.top, clientWidth: width, clientHeight: height })
}
function expectPoint(actual: { x: number; y: number }, expected: { x: number; y: number }) {
  expect(actual.x).toBeCloseTo(expected.x, 8)
  expect(actual.y).toBeCloseTo(expected.y, 8)
}

beforeEach(() => {
  width = 800; height = 600; renderCount = 0; mounted = true; frameId = 0
  frames.clear(); observers.clear(); clicked.mockClear()
  options = { scene: { width: 9000, height: 6000 }, bounds: { x: 100, y: 100, width: 3000, height: 2000 }, center: { x: 500, y: 400 }, resetKey: 'company' }
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.set(++frameId, callback); return frameId })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
  vi.stubGlobal('ResizeObserver', class {
    constructor(private callback: () => void) {}
    observe() { observers.add(this.callback) }
    disconnect() { observers.delete(this.callback) }
  })
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => height)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 100, top: 80, right: 900, bottom: 680, width: 800, height: 600, x: 100, y: 80, toJSON() {} })
  host = document.createElement('div'); document.body.append(host); root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  // jsdom queues a zero-delay selectionchange timer when focus() is used.
  act(() => vi.advanceTimersByTime(0))
  expect(frames.size).toBe(0)
  expect(observers.size).toBe(0)
  expect(vi.getTimerCount()).toBe(0)
  host.remove()
  vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals()
})

describe('useMindMapViewport', () => {
  it('centers at scale 1 after late ref attachment and retains stable fresh methods', () => {
    mounted = false; render()
    const zoom = api.zoomBy, fit = api.fit, refs = [api.viewportRef, api.stageRef, api.sceneRef]
    expect(observers.size).toBe(0)
    mounted = true; render(); frame()
    expect(worldAt()).toEqual(options.center)
    expect(api.snapshot().scale).toBe(1)
    expect([api.viewportRef, api.stageRef, api.sceneRef]).toEqual(refs)
    expect(api.zoomBy).toBe(zoom)
    render({ bounds: { x: 1000, y: 900, width: 400, height: 200 } })
    act(() => fit()); frame()
    expect(worldAt()).toEqual({ x: 1200, y: 1000 })
    act(() => zoom(.05))
    expect(api.snapshot().scale).toBe(1.93)
  })
  it('coalesces cursor-anchored Ctrl/Cmd wheel zoom and debounces only scale text', () => {
    render(); frame()
    const anchor = worldAt(200, 170), renders = renderCount
    for (let i = 0; i < 10; i++) expect(wheel(-120, { ctrlKey: true }).defaultPrevented).toBe(true)
    expect(api.snapshot().scale).toBe(1.3)
    expectPoint(worldAt(200, 170), anchor)
    expect(frames.size).toBe(1)
    expect(renderCount).toBe(renders)
    frame()
    expect(api.sceneRef.current!.style.transform).toContain('matrix(1.3,')
    expect(api.scale).toBe(1)
    act(() => vi.advanceTimersByTime(120))
    expect(api.scale).toBe(1.3)
    expect(wheel(120, { metaKey: true }).defaultPrevented).toBe(true)
    expect(api.snapshot().scale).toBe(1.27)
  })
  it('fine wheel input keeps the cursor anchor and normalizes line and page units', () => {
    render(); frame()
    const anchor = worldAt(200, 170)
    wheel(-1, { ctrlKey: true })
    expect(api.snapshot().scale).toBe(1.0003)
    expectPoint(worldAt(200, 170), anchor)
    wheel(1, { ctrlKey: true })
    expect(api.snapshot().scale).toBe(1)
    wheel(-3, { ctrlKey: true, deltaMode: 1 })
    expect(api.snapshot().scale).toBe(1.012)
    wheel(1, { ctrlKey: true, deltaMode: 2 })
    expect(api.snapshot().scale).toBe(.922)
    expectPoint(worldAt(200, 170), anchor)
  })
  it('normalizes wheel pan units and keeps scroll reads in sync with the browser', () => {
    render(); frame()
    const before = api.snapshot()
    expect(wheel(2, { deltaX: 1, deltaMode: 1 }).defaultPrevented).toBe(true)
    frame()
    expect(api.snapshot()).toEqual({ ...before, left: before.left + 16, top: before.top + 32 })
    wheel(20, { shiftKey: true }); frame()
    expect(api.snapshot().left).toBe(before.left + 36)
    act(() => { api.viewportRef.current!.scrollLeft = 1234; api.viewportRef.current!.dispatchEvent(new Event('scroll')) })
    expect(api.snapshot().left).toBe(1234)
  })
  it('pans backgrounds, preserves node clicks, and suppresses the click after a drag', () => {
    render(); frame()
    const start = api.snapshot(), node = host.querySelector('button')!
    pointer('pointerdown', 200, 200, { target: node }); pointer('pointermove', 150, 150, { target: node })
    expect(api.isPanning).toBe(false)
    pointer('pointerdown', 200, 200); pointer('pointermove', 150, 170); pointer('pointerup', 150, 170); frame()
    expect(api.snapshot()).toEqual({ ...start, left: start.left + 50, top: start.top + 30 })
    act(() => api.viewportRef.current!.click())
    expect(clicked).not.toHaveBeenCalled()
    act(() => node.click())
    expect(clicked).toHaveBeenCalledOnce()
  })
  it('allows Space+drag over controls and cancels lost capture without movement afterwards', () => {
    render(); frame()
    const node = host.querySelector('button')!, start = api.snapshot()
    act(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ' })))
    pointer('pointerdown', 300, 300, { target: node }); pointer('pointermove', 270, 260, { target: node })
    expect(api.isPanning).toBe(true)
    pointer('lostpointercapture', 270, 260)
    expect(api.isPanning).toBe(false)
    pointer('pointermove', 10, 10); frame()
    expect(api.snapshot()).toEqual({ ...start, left: start.left + 30, top: start.top + 40 })
  })
  it('uses ProJED middle velocity pan and stops on cancellation/blur', () => {
    render(); frame()
    const start = api.snapshot()
    pointer('pointerdown', 200, 200, { button: 1 })
    pointer('pointermove', 224, 200, { button: 1 }); frame(); frame()
    expect(api.snapshot().left).toBeCloseTo(start.left + 2.4)
    expect(api.viewportRef.current!.dataset.mindmapMiddlePanMode).toBe('velocity')
    act(() => window.dispatchEvent(new Event('blur')))
    frame()
    expect(api.isPanning).toBe(false)
    expect(api.viewportRef.current!.dataset.mindmapMiddlePanMode).toBeUndefined()
    expect(frames.size).toBe(0)
  })
  it('pinches around a moving touch midpoint and continues with one finger', () => {
    render(); frame()
    const anchor = worldAt(200, 120)
    pointer('pointerdown', 200, 200, { pointerId: 1, pointerType: 'touch' })
    pointer('pointerdown', 400, 200, { pointerId: 2, pointerType: 'touch' })
    pointer('pointermove', 600, 200, { pointerId: 2, pointerType: 'touch' }); frame()
    expect(api.snapshot().scale).toBe(2)
    expect(worldAt(300, 120)).toEqual(anchor)
    pointer('pointerup', 600, 200, { pointerId: 2, pointerType: 'touch' })
    const before = api.snapshot()
    pointer('pointermove', 180, 190, { pointerId: 1, pointerType: 'touch' }); frame()
    expect(api.snapshot().left).toBe(before.left + 20)
    pointer('pointercancel', 180, 190, { pointerId: 1, pointerType: 'touch' })
    expect(api.isPanning).toBe(false)
  })
  it('preserves the world center through hidden panels, resize and DOM remounts', () => {
    render(); frame()
    act(() => api.centerOn({ x: 2500, y: 1800 }, 1.4)); frame()
    resize(0, 0)
    act(() => { api.viewportRef.current!.scrollLeft = 0; api.viewportRef.current!.scrollTop = 0; api.viewportRef.current!.dispatchEvent(new Event('scroll')) })
    resize(500, 400)
    expectPoint(worldAt(), { x: 2500, y: 1800 })
    mounted = false; render()
    expect(frames.size).toBe(0)
    mounted = true; render(); frame()
    expectPoint(worldAt(), { x: 2500, y: 1800 })
    expect(api.snapshot().scale).toBe(1.4)
  })
  it('keeps fold anchors fixed and gives resetKey precedence at scale 1', () => {
    const oldPoint = { x: 700, y: 500 }
    render({ anchorKey: 'company', anchorPoint: oldPoint }); frame()
    act(() => api.zoomTo(1.5)); frame()
    const before = clientOf(oldPoint)
    const newPoint = { x: 1100, y: 900 }
    render({ anchorKey: 'company', anchorPoint: newPoint, scene: { width: 10000, height: 8000 } }); frame()
    expect(clientOf(newPoint)).toEqual(before)
    const beforeSelect = api.snapshot(), selected = { x: 1800, y: 1400 }, selectedClient = clientOf(selected)
    render({ anchorKey: 'selected-node', anchorPoint: selected }); frame()
    expect(api.snapshot()).toEqual(beforeSelect)
    expectPoint(clientOf(selected), selectedClient)
    const beforeResize = worldAt()
    render({ anchorKey: 'another-node', anchorPoint: { x: 2200, y: 1800 } })
    resize(700, 500)
    expectPoint(worldAt(), beforeResize)
    render({ resetKey: 'new-company', center: { x: 1400, y: 1200 }, anchorKey: 'again', anchorPoint: { x: 0, y: 0 } }); frame()
    expect(worldAt()).toEqual({ x: 1400, y: 1200 })
    expect(api.snapshot().scale).toBe(1)
  })
  it('restores scale and scroll together after hidden dimensions become measurable', () => {
    mounted = false; width = 0; height = 0; render()
    act(() => api.restore({ scale: 2, left: 10000, top: 8000 }))
    mounted = true; render(); resize(800, 600)
    expect(api.snapshot()).toEqual({ scale: 2, left: 10000, top: 8000 })
    expect(api.viewportRef.current!.scrollLeft).toBe(10000)
    expect(api.sceneRef.current!.style.transform).toContain('matrix(2,')
    act(() => api.restore({ scale: 100, left: 1e9, top: -9 })); frame()
    expect(api.snapshot()).toEqual({ scale: 4, left: 36800, top: 0 })
    const before = api.snapshot()
    act(() => api.restore({ scale: NaN, left: 0, top: 0 }))
    expect(api.snapshot()).toEqual(before)
  })
  it('reveals offscreen rectangles, leaves visible ones in place and fits current bounds', () => {
    render(); frame()
    const before = api.snapshot()
    act(() => api.reveal({ x: 500, y: 400, width: 20, height: 20 }))
    expect(api.snapshot()).toEqual(before)
    const rect = { x: 4000, y: 3000, width: 100, height: 100 }
    act(() => api.reveal(rect)); frame()
    expect(clientOf(rect).x).toBeGreaterThanOrEqual(24)
    expect(clientOf({ x: 4100, y: 3100 }).x).toBeLessThanOrEqual(width - 24)
    act(() => api.fit()); frame()
    expectPoint(worldAt(), { x: 1600, y: 1100 })
    expect(api.snapshot().scale).toBe(.2507)
  })
  it('removes listeners, releases pointer captures and cancels scheduled work on detach', () => {
    render(); frame()
    const node = api.viewportRef.current!, captured = new Set<number>()
    node.setPointerCapture = vi.fn(id => { captured.add(id) })
    node.hasPointerCapture = id => captured.has(id)
    node.releasePointerCapture = vi.fn(id => { captured.delete(id) })
    pointer('pointerdown', 100, 100); wheel(-120, { ctrlKey: true })
    mounted = false; render()
    expect(captured.size).toBe(0)
    expect(node.releasePointerCapture).toHaveBeenCalledWith(1)
    act(() => vi.advanceTimersByTime(0))
    expect(vi.getTimerCount()).toBe(0)
    expect(frames.size).toBe(0)
    const event = new WheelEvent('wheel', { deltaY: -120, ctrlKey: true, cancelable: true })
    node.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(false)
  })
  it('ignores late ResizeObserver delivery after detach and refreshes scale text on remount', () => {
    render(); frame()
    const lateCallback = [...observers][0]
    act(() => api.zoomTo(1.7))
    mounted = false; render()
    act(() => lateCallback())
    expect(frames.size).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
    mounted = true; render(); frame()
    act(() => vi.advanceTimersByTime(120))
    expect(api.scale).toBe(1.7)
  })
})
