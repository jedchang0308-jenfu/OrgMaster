import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, RefObject } from 'react'
import {
  clampMindMapScroll, clientToWorld, getAnchoredMindMapScroll, worldToClient,
} from './mindMapCoordinateSystem'
import type { MindMapClientPoint, MindMapSceneLayout, MindMapSceneSize, MindMapWorldPoint } from './mindMapCoordinateSystem'
import { cancelPendingAnimationFrameRef, scheduleCoalescedAnimationFrame } from './mindMapFrameScheduler'
import {
  applyMiddleMousePanFrame, clearMiddleMousePanTelemetry, createMiddleMousePanState,
  markMiddleMousePanActive, updateMiddleMousePanPointer,
} from './mindMapPan'
import type { MiddleMousePanState } from './mindMapPan'
import { clampZoom, getWheelZoomDelta, syncCommittedZoomTelemetry } from './mindMapZoom'
import { derivePaddedMindMapLayout } from './mindMapViewportGeometry'
import type { MindMapRect, MindMapViewportState } from './mindMapViewportGeometry'

export type { MindMapRect, MindMapViewportState } from './mindMapViewportGeometry'
export type { MindMapClientPoint, MindMapWorldPoint } from './mindMapCoordinateSystem'
export type MindMapViewportSnapshot = MindMapViewportState

export interface MindMapViewportOptions {
  scene: MindMapSceneSize
  bounds: MindMapRect
  center: MindMapWorldPoint
  resetKey: string
  anchorKey?: string
  anchorPoint?: MindMapWorldPoint
  /** Keep this scene point at the same screen position when the viewport resizes. */
  resizeAnchorPoint?: MindMapWorldPoint
}

export interface MindMapViewport {
  viewportRef: RefObject<HTMLDivElement | null>
  stageRef: RefObject<HTMLDivElement | null>
  sceneRef: RefObject<HTMLDivElement | null>
  /** Debounced display value. Use snapshot().scale for synchronous reads. */
  scale: number
  isPanning: boolean
  stageStyle: CSSProperties
  sceneStyle: CSSProperties
  zoomTo(value: number, clientAnchor?: MindMapClientPoint): void
  zoomBy(delta: number): void
  fit(): void
  centerOn(point: MindMapWorldPoint, scale?: number): void
  reveal(rect: MindMapRect): void
  snapshot(): MindMapViewportState
  restore(snapshot: MindMapViewportState): void
  onPointerDown(event: ReactPointerEvent<HTMLDivElement>): void
  onPointerMove(event: ReactPointerEvent<HTMLDivElement>): void
  onPointerUp(event: ReactPointerEvent<HTMLDivElement>): void
  onPointerCancel(event: ReactPointerEvent<HTMLDivElement>): void
  onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void
}

const stageStyle: CSSProperties = { position: 'relative', flexShrink: 0 }
// Width, height and the single matrix belong to the controller, never React render state.
const sceneStyle: CSSProperties = { position: 'absolute', left: 0, top: 0, transformOrigin: '0 0', willChange: 'transform' }
const editable = (target: EventTarget | null) => target instanceof Element
  && !!target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"]')
const interactive = (target: EventTarget | null) => target instanceof Element
  && !!target.closest('button,a,input,textarea,select,label,[contenteditable]:not([contenteditable="false"]),[role="button"],[role="slider"],[data-mindmap-no-pan]')
const safeZoom = (value: number, fallback = 1) => Number.isFinite(value) ? clampZoom(value) : fallback
type Model = { layout: MindMapSceneLayout; width: number; height: number; left: number; top: number }
type Drag = { id: number; x: number; y: number; left: number; top: number }
type Pinch = { distance: number; scale: number; world: MindMapWorldPoint }

/**
 * Viewport-only adaptation of ProJED MindMapView's coordinate/zoom/pan flow.
 * No business state or stores. Bind all three refs to viewport > stage > scene,
 * spread the returned pointer handlers on the viewport, and apply both styles.
 * See README.md for the viewport CSS and snapshot semantics.
 */
export function useMindMapViewport(options: MindMapViewportOptions): MindMapViewport {
  const viewportRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)
  const [isPanning, setIsPanning] = useState(false)
  const controller = useMemo(() => createController(viewportRef, stageRef, sceneRef, setScale, setIsPanning), [])

  // Runs on every commit so conditional panels and newly attached DOM refs are supported.
  useLayoutEffect(() => { controller.connect(options) })
  useLayoutEffect(() => () => controller.disconnect(), [controller])
  return { viewportRef, stageRef, sceneRef, scale, isPanning, stageStyle, sceneStyle, ...controller.api }
}

function createController(
  viewportRef: RefObject<HTMLDivElement | null>, stageRef: RefObject<HTMLDivElement | null>,
  sceneRef: RefObject<HTMLDivElement | null>, commitScale: (value: number) => void, commitPanning: (value: boolean) => void,
) {
  let surface: HTMLDivElement | null = null
  let detach: (() => void) | undefined
  let options: MindMapViewportOptions | undefined
  let applied: MindMapViewportOptions | undefined
  let model: Model | undefined
  let pendingRestore: MindMapViewportState | undefined
  let zoomTimer: number | undefined
  let committedScale = 1
  const frame = { current: null as number | null }
  const resizeFrame = { current: null as number | null }
  let middle: { id: number; pan: MiddleMousePanState } | undefined
  let drag: Drag | undefined
  let pinch: Pinch | undefined
  let space = false
  let panning = false
  let suppressClick = false
  const touches = new Map<number, MindMapClientPoint>()
  const captures = new Set<number>()
  const localViewport = (m: Model) => ({ left: 0, top: 0, scrollLeft: m.left, scrollTop: m.top, clientWidth: m.width, clientHeight: m.height })
  const visible = () => !!surface && surface.clientWidth > 0 && surface.clientHeight > 0
  const clamp = () => {
    if (!model) return
    Object.assign(model, clampMindMapScroll(model, model.layout, { width: model.width, height: model.height }))
  }
  function setPanning(value: boolean) {
    if (panning === value) return
    panning = value
    commitPanning(value)
  }
  function queuePaint() {
    if (surface) scheduleCoalescedAnimationFrame(frame, paint)
  }
  function queueScale() {
    window.clearTimeout(zoomTimer)
    zoomTimer = window.setTimeout(() => {
      zoomTimer = undefined
      if (!model || !surface) return
      syncCommittedZoomTelemetry(surface, null, model.layout.scale)
      committedScale = model.layout.scale
      commitScale(model.layout.scale)
    }, 120)
  }
  function paint() {
    if (!surface || !model || !visible()) return
    const { layout } = model
    const stage = stageRef.current, scene = sceneRef.current
    if (!stage || !scene) return
    stage.style.width = `${layout.stageWidth}px`
    stage.style.height = `${layout.stageHeight}px`
    scene.style.width = `${layout.sceneWidth}px`
    scene.style.height = `${layout.sceneHeight}px`
    scene.style.transform = `matrix(${layout.scale}, 0, 0, ${layout.scale}, ${layout.translateX}, ${layout.translateY})`
    surface.scrollLeft = model.left
    surface.scrollTop = model.top
    if (middle) {
      applyMiddleMousePanFrame(surface, middle.pan)
      model.left = surface.scrollLeft
      model.top = surface.scrollTop
      clamp()
      surface.scrollLeft = model.left
      surface.scrollTop = model.top
      queuePaint()
    }
  }
  function place(point: MindMapWorldPoint, client: MindMapClientPoint, scale: number) {
    if (!model || !options) return
    model.layout = derivePaddedMindMapLayout(options.scene, model, safeZoom(scale, model.layout.scale))
    Object.assign(model, getAnchoredMindMapScroll(point, client, model.layout, localViewport(model)))
    clamp()
    queuePaint()
    queueScale()
  }
  function reconcile() {
    if (!options || !surface || !visible()) return
    const width = surface.clientWidth, height = surface.clientHeight
    const reset = !model || applied?.resetKey !== options.resetKey
    const old = model
    const resized = !!old && (old.width !== width || old.height !== height)
    const resizeAnchorClient = resized && options.resizeAnchorPoint
      ? worldToClient(options.resizeAnchorPoint, old!.layout, localViewport(old!))
      : undefined
    const anchorChanged = applied?.anchorKey === options.anchorKey && applied?.anchorPoint && options.anchorPoint && (
      applied.anchorPoint.x !== options.anchorPoint.x || applied.anchorPoint.y !== options.anchorPoint.y
    )
    const changed = reset || !old || resized
      || applied?.scene.width !== options.scene.width || applied?.scene.height !== options.scene.height || anchorChanged
    if (changed) {
      const center = old ? clientToWorld({ x: old.width / 2, y: old.height / 2 }, old.layout, localViewport(old)) : options.center
      // Different keys select different anchors; switching selection never moves
      // the camera to match the previous selection's screen position.
      const anchorClient = !reset && old && anchorChanged && applied?.anchorPoint
        ? worldToClient(applied.anchorPoint, old.layout, localViewport(old)) : undefined
      model = { width, height, left: 0, top: 0, layout: derivePaddedMindMapLayout(options.scene, { width, height }, reset ? 1 : old!.layout.scale) }
      place(reset ? options.center : resizeAnchorClient ? options.resizeAnchorPoint! : anchorClient ? options.anchorPoint! : center,
        resizeAnchorClient ?? anchorClient ?? { x: width / 2, y: height / 2 }, model.layout.scale)
      // A stale pointer origin must not jump the viewport after layout/reset changes.
      stopGestures()
    }
    applied = options
    if (pendingRestore && model) {
      const saved = pendingRestore
      pendingRestore = undefined
      model.layout = derivePaddedMindMapLayout(options.scene, model, safeZoom(saved.scale, model.layout.scale))
      model.left = saved.left
      model.top = saved.top
      clamp()
      queuePaint()
      queueScale()
    }
  }
  function ready() { reconcile(); return visible() ? model : undefined }
  function localClient(point?: MindMapClientPoint) {
    const rect = surface!.getBoundingClientRect()
    return point ? { x: point.x - rect.left - surface!.clientLeft, y: point.y - rect.top - surface!.clientTop }
      : { x: model!.width / 2, y: model!.height / 2 }
  }
  function zoomTo(value: number, clientAnchor?: MindMapClientPoint) {
    const m = ready()
    if (!m) return
    const client = localClient(clientAnchor)
    place(clientToWorld(client, m.layout, localViewport(m)), client, safeZoom(value, m.layout.scale))
  }
  function centerOn(point: MindMapWorldPoint, scale?: number) {
    const m = ready()
    if (m) place(point, { x: m.width / 2, y: m.height / 2 }, scale ?? m.layout.scale)
  }
  function fit() {
    const m = ready(), bounds = options?.bounds
    if (!m || !bounds) return
    const scale = safeZoom(Math.min((m.width - 48) / Math.max(1, bounds.width), (m.height - 48) / Math.max(1, bounds.height)))
    centerOn({ x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }, scale)
  }
  function reveal(rect: MindMapRect) {
    const m = ready()
    if (!m) return
    const margin = 24
    const start = worldToClient(rect, m.layout, localViewport(m))
    const end = worldToClient({ x: rect.x + rect.width, y: rect.y + rect.height }, m.layout, localViewport(m))
    const shift = (a: number, b: number, size: number) => b - a > size - margin * 2 ? (a + b - size) / 2
      : a < margin ? a - margin : b > size - margin ? b - size + margin : 0
    m.left += shift(start.x, end.x, m.width)
    m.top += shift(start.y, end.y, m.height)
    clamp()
    queuePaint()
  }
  function snapshot(): MindMapViewportState {
    reconcile()
    if (pendingRestore) return { ...pendingRestore, scale: safeZoom(pendingRestore.scale) }
    return { scale: model?.layout.scale ?? 1, left: model?.left ?? 0, top: model?.top ?? 0 }
  }
  function restore(saved: MindMapViewportState) {
    if (![saved.scale, saved.left, saved.top].every(Number.isFinite)) return
    pendingRestore = { ...saved }
    reconcile()
  }
  function wheel(event: WheelEvent) {
    const m = ready()
    if (!m) return
    event.preventDefault()
    if (event.ctrlKey || event.metaKey) {
      const unitY = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? m.height : 1
      if (event.deltaY) zoomTo(m.layout.scale + getWheelZoomDelta(event.deltaY * unitY), { x: event.clientX, y: event.clientY })
    } else {
      const unitX = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? m.width : 1
      const unitY = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? m.height : 1
      m.left += (event.shiftKey && !event.deltaX ? event.deltaY : event.deltaX) * unitX
      m.top += (event.shiftKey && !event.deltaX ? 0 : event.deltaY) * unitY
      clamp()
      queuePaint()
    }
  }
  function capture(id: number) {
    try { surface?.setPointerCapture?.(id); captures.add(id) } catch { /* Already cancelled by the browser. */ }
  }
  function release(id: number) {
    try { if (surface?.hasPointerCapture?.(id)) surface.releasePointerCapture(id) } catch { /* DOM was detached. */ }
    captures.delete(id)
  }
  function stopGestures() {
    for (const id of captures) release(id)
    touches.clear()
    drag = undefined
    middle = undefined
    pinch = undefined
    space = false
    clearMiddleMousePanTelemetry(surface)
    setPanning(false)
  }
  function touchPair() {
    const [a, b] = [...touches.values()]
    return a && b ? { distance: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)), client: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } } : undefined
  }
  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    const m = ready()
    if (!m || !surface) return
    if (!drag && !middle && !touches.size) suppressClick = false
    if (event.pointerType === 'touch') {
      touches.set(event.pointerId, { x: event.clientX, y: event.clientY })
      const pair = touchPair()
      if (pair) {
        event.preventDefault()
        const client = localClient(pair.client)
        pinch = { distance: pair.distance, scale: m.layout.scale, world: clientToWorld(client, m.layout, localViewport(m)) }
        drag = undefined
        for (const id of touches.keys()) capture(id)
        suppressClick = true
        setPanning(true)
        return
      }
    }
    if (event.button === 1) {
      event.preventDefault()
      middle = { id: event.pointerId, pan: createMiddleMousePanState(event.clientX, event.clientY) }
      markMiddleMousePanActive(surface)
      suppressClick = true
    } else if (event.button === 0 && (space || !interactive(event.target))) {
      // Nodes can opt out using data-mindmap-no-pan; controls remain clickable.
      event.preventDefault()
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left: m.left, top: m.top }
    } else return
    capture(event.pointerId)
    surface.focus({ preventScroll: true })
    setPanning(true)
    queuePaint()
  }
  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!model) return
    if (touches.has(event.pointerId)) touches.set(event.pointerId, { x: event.clientX, y: event.clientY })
    const pair = touchPair()
    if (pinch && pair) {
      event.preventDefault()
      place(pinch.world, localClient(pair.client), pinch.scale * pair.distance / pinch.distance)
    } else if (middle?.id === event.pointerId) {
      updateMiddleMousePanPointer(middle.pan, event.clientX, event.clientY)
    } else if (drag?.id === event.pointerId) {
      event.preventDefault()
      const dx = event.clientX - drag.x, dy = event.clientY - drag.y
      if (Math.hypot(dx, dy) > 3) suppressClick = true
      model.left = drag.left - dx
      model.top = drag.top - dy
      clamp()
      queuePaint()
    }
  }
  function endPointer(event: { pointerId: number }, cancelled = false) {
    const wasPinch = !!pinch
    touches.delete(event.pointerId)
    release(event.pointerId)
    if (drag?.id === event.pointerId) drag = undefined
    if (middle?.id === event.pointerId) { middle = undefined; clearMiddleMousePanTelemetry(surface) }
    if (wasPinch) {
      const pair = touchPair()
      if (pair && model) pinch = { distance: pair.distance, scale: model.layout.scale, world: clientToWorld(localClient(pair.client), model.layout, localViewport(model)) }
      else {
        pinch = undefined
        const remaining = [...touches.entries()][0]
        if (remaining && model && !cancelled) drag = { id: remaining[0], x: remaining[1].x, y: remaining[1].y, left: model.left, top: model.top }
      }
    }
    setPanning(!!(drag || middle || pinch))
  }
  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement> | KeyboardEvent) {
    if ((event.code === 'Space' || event.key === ' ') && !editable(event.target)) {
      space = true
      if (event.target instanceof Node && surface?.contains(event.target)) event.preventDefault()
    }
  }
  function connect(next: MindMapViewportOptions) {
    options = { ...next, scene: { ...next.scene }, bounds: { ...next.bounds }, center: { ...next.center }, anchorPoint: next.anchorPoint && { ...next.anchorPoint } }
    if (surface !== viewportRef.current) {
      disconnect()
      surface = viewportRef.current
      if (surface) {
        const node = surface
        const previousTouchAction = node.style.touchAction
        node.style.touchAction = 'none'
        const resize = () => { if (surface === node) scheduleCoalescedAnimationFrame(resizeFrame, reconcile) }
        const scroll = () => {
          if (!model || !visible()) return
          if (node.clientWidth !== model.width || node.clientHeight !== model.height) { resize(); return }
          if (frame.current === null) { model.left = node.scrollLeft; model.top = node.scrollTop }
        }
        const click = (event: MouseEvent) => { if (suppressClick) { suppressClick = false; event.preventDefault(); event.stopPropagation() } }
        const keyup = (event: KeyboardEvent) => { if (event.code === 'Space' || event.key === ' ') space = false }
        const pointerup = (event: PointerEvent) => endPointer(event)
        const pointercancel = (event: PointerEvent) => endPointer(event, true)
        const blur = () => stopGestures()
        const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(resize)
        observer?.observe(node)
        node.addEventListener('wheel', wheel, { passive: false })
        node.addEventListener('scroll', scroll, { passive: true })
        node.addEventListener('click', click, true)
        window.addEventListener('resize', resize)
        window.addEventListener('keydown', onKeyDown)
        window.addEventListener('keyup', keyup)
        window.addEventListener('pointerup', pointerup)
        window.addEventListener('pointercancel', pointercancel)
        window.addEventListener('blur', blur)
        detach = () => {
          observer?.disconnect()
          node.removeEventListener('wheel', wheel)
          node.removeEventListener('scroll', scroll)
          node.removeEventListener('click', click, true)
          window.removeEventListener('resize', resize)
          window.removeEventListener('keydown', onKeyDown)
          window.removeEventListener('keyup', keyup)
          window.removeEventListener('pointerup', pointerup)
          window.removeEventListener('pointercancel', pointercancel)
          window.removeEventListener('blur', blur)
          node.style.touchAction = previousTouchAction
        }
      }
    }
    reconcile()
    if (surface && model && model.layout.scale !== committedScale && zoomTimer === undefined) queueScale()
    // Reapply imperative dimensions when a scene/stage is conditionally replaced.
    queuePaint()
  }
  function disconnect() {
    detach?.()
    detach = undefined
    stopGestures()
    cancelPendingAnimationFrameRef(frame)
    cancelPendingAnimationFrameRef(resizeFrame)
    window.clearTimeout(zoomTimer)
    zoomTimer = undefined
    surface = null
    // Keep the last measurable model: StrictMode replay and hidden panels reuse it.
  }
  return { connect, disconnect, api: {
    zoomTo, zoomBy: (delta: number) => zoomTo((model?.layout.scale ?? 1) + delta), fit, centerOn, reveal, snapshot, restore,
    onPointerDown, onPointerMove, onPointerUp: (event: ReactPointerEvent<HTMLDivElement>) => endPointer(event),
    onPointerCancel: (event: ReactPointerEvent<HTMLDivElement>) => endPointer(event, true), onKeyDown,
  } }
}
