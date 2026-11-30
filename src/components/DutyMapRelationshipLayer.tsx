import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Pencil, RotateCcw, Trash2 } from 'lucide-react'
import { DirectoryContextMenu } from './DirectoryContextMenu'
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, RefObject } from 'react'
import type { DutyMapData, DutyMapPoint, DutyMapProjection } from '../dutyMap'
import type { DutyMapEdit } from '../dutyMapEditing'
import { DUTY_MAP_COLORS, getDutyMapRelationshipLabel, makeDutyMapRelationship, shiftDutyMapCurveMiddle } from '../dutyMapLayout'
import type { DutyMapLayout, DutyMapLayoutNode, DutyMapRect } from '../dutyMapLayout'
import { createMindMapCoordinateMapper } from './mindMap/mindMapCoordinateSystem'
import './DutyMapRelationshipLayer.css'

// Direct adaptation of ProJED/src/components/MindMap/
// MindMapRelationshipInteractionLayer.tsx and MindMapRelationshipOverlay.tsx,
// source checkout edd88b1da2457d4cc353862518508b37346d4639.
// Retains 44 screen-pixel curve hits, selection/hover, label editing, two cubic
// controls, endpoint anchors and direction arms. SVG non-scaling stroke replaces
// sampled HTML hit buttons so node surfaces can stay above the entire hit layer.
// Commands are OrgMaster directed IDs; ProJED stores and pair dedup are not used.

type Relationship = DutyMapData['relationships'][number]
type Geometry = NonNullable<Relationship['geometry']>
type Handle = 'label' | 'from' | 'to' | 'control-1' | 'control-2'
type Row = DutyMapLayout['relationships'][number]
type Preview = { id: string; from: DutyMapLayoutNode; to: DutyMapLayoutNode; geometry: Geometry }
type Drag = {
  id: number; relationshipId: string; handle: Handle; target: HTMLElement
  layout: DutyMapLayout; world: DutyMapPoint; initial: Preview; preview: Preview
  moved: boolean; invalid: boolean
}
export interface DutyMapRelationshipLayerProps {
  layout: DutyMapLayout
  projection: DutyMapProjection
  flywheel: DutyMapData['flywheels'][number] | undefined
  editable: boolean
  showLabels?: boolean
  onCommit: (edit: DutyMapEdit) => boolean
  onSelect?: () => void
  onSave?: () => void
  viewportRef: RefObject<HTMLDivElement | null>
  sceneRef: RefObject<HTMLDivElement | null>
  scale: number
  namespace: string
}

const HIT_SCREEN_PX = 44
const center = (rect: DutyMapRect) => ({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 })
const plus = (a: DutyMapPoint, b: DutyMapPoint) => ({ x: a.x + b.x, y: a.y + b.y })
const minus = (a: DutyMapPoint, b: DutyMapPoint) => ({ x: a.x - b.x, y: a.y - b.y })
const finite = (value: number, fallback = 0) => Number.isFinite(value) ? Math.max(-1e6, Math.min(1e6, value)) : fallback
const point = (value: DutyMapPoint): DutyMapPoint => ({ x: finite(value.x), y: finite(value.y) })

/** One edit per completed drag. Escape, pointercancel and changed geometry commit nothing. */
export function DutyMapRelationshipLayer(props: DutyMapRelationshipLayerProps) {
  const { layout, projection, flywheel, editable, namespace, scale, showLabels = true } = props
  const latest = useRef(props)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [editing, setEditing] = useState<{ id: string; draft: string } | null>(null)
  const editingRef = useRef(editing)
  const composing = useRef(false)
  const pendingSave = useRef<{ versionId: string; id: string; delivery: string } | null>(null)
  const [saveRequest, setSaveRequest] = useState(0)
  const dragRef = useRef<Drag | null>(null)
  const labelRefs = useRef(new Map<string, HTMLDivElement>())
  const inputRef = useRef<HTMLInputElement>(null)
  const layerRef = useRef<HTMLDivElement>(null)
  const previousContext = useRef('')
  const suppressClick = useRef(false)
  const rows = flywheel?.presentation === 'cross-department'
    ? layout.relationships.filter(row => row.relationship.flywheelId === flywheel.id) : []
  const canEdit = editable && flywheel?.presentation === 'cross-department'
  const inverse = 1 / Math.max(.01, Number.isFinite(scale) ? scale : 1)
  const color = DUTY_MAP_COLORS[flywheel?.colorKey ?? 'blue']

  function select(id: string, focus = false) {
    setMenu(null)
    setSelectedId(id)
    latest.current.onSelect?.()
    if (focus) labelRefs.current.get(id)?.focus({ preventScroll: true })
  }

  function openMenu(id: string, x: number, y: number) {
    const rect = props.viewportRef.current?.getBoundingClientRect()
    if (!canEdit || !rect) return
    cancelDrag()
    suppressClick.current = false
    select(id)
    setMenu({ id, x: Math.max(rect.left, Math.min(x, rect.right - 236)),
      y: Math.max(rect.top, Math.min(y, rect.bottom - 126)) })
  }

  function release(session: Drag) {
    try { if (session.target.hasPointerCapture?.(session.id)) session.target.releasePointerCapture(session.id) } catch { /* Detached/cancelled pointer. */ }
  }
  function cancelDrag(render = true) {
    const session = dragRef.current
    dragRef.current = null
    if (session) release(session)
    if (render) setPreview(null)
  }
  function sameDragGeometry(previous: DutyMapLayout, next: DutyMapLayout, id: string) {
    const snapshot = (value: DutyMapLayout) => ({ width: value.width, height: value.height, offset: value.coordinateOffset,
      departments: value.nodes.filter(n => n.ref.kind === 'department').map(n => [n.key, n.x, n.y, n.width, n.height]),
      relationship: value.relationships.find(row => row.relationship.id === id),
    })
    return JSON.stringify(snapshot(previous)) === JSON.stringify(snapshot(next))
  }
  function liveMapper() {
    const { sceneRef, viewportRef, layout, scale } = latest.current
    const scene = sceneRef.current, viewport = viewportRef.current
    if (!scene || !viewport) return null
    const sceneRect = scene.getBoundingClientRect(), viewportRect = viewport.getBoundingClientRect()
    // Read the actual imperative matrix, not the hook's debounced display scale.
    const matrix = scene.style.transform.match(/^matrix\(([^)]+)\)$/)?.[1].split(',').map(Number)
    const actualScale = matrix?.length === 6 && Number.isFinite(matrix[0]) && matrix[0] > 0 ? matrix[0]
      : scene.offsetWidth > 0 && sceneRect.width > 0 ? sceneRect.width / scene.offsetWidth : scale
    const zoom = Number.isFinite(actualScale) && actualScale > 0 ? actualScale : 1
    const left = viewportRect.left + viewport.clientLeft, top = viewportRect.top + viewport.clientTop
    return createMindMapCoordinateMapper(scene, {
      scale: zoom, translateX: sceneRect.left - left + viewport.scrollLeft,
      translateY: sceneRect.top - top + viewport.scrollTop,
      sceneWidth: layout.width, sceneHeight: layout.height, stageWidth: layout.width * zoom, stageHeight: layout.height * zoom,
    }, { left, top, scrollLeft: viewport.scrollLeft, scrollTop: viewport.scrollTop, clientWidth: viewport.clientWidth, clientHeight: viewport.clientHeight })
  }
  function persisted(session: Preview) {
    const offset = latest.current.layout.coordinateOffset
    const store = (p: DutyMapPoint) => point(minus(p, offset))
    const geometry = session.geometry
    return {
      startAnchor: geometry.startAnchor && store(geometry.startAnchor),
      endAnchor: geometry.endAnchor && store(geometry.endAnchor),
      controlPoints: geometry.controlPoints && [store(geometry.controlPoints[0]), store(geometry.controlPoints[1])] as Geometry['controlPoints'],
      labelPosition: store(makeDutyMapRelationship(session.from, session.to, 0, geometry).label),
      basis: { from: store(center(session.from)), to: store(center(session.to)) },
    }
  }
  function startDrag(event: ReactPointerEvent<HTMLElement>, row: Row, handle: Handle) {
    event.stopPropagation()
    if (!canEdit || event.button !== 0 || editingRef.current) return
    const mapper = liveMapper()
    const from = layout.nodes.find(node => node.ref.kind === 'department' && node.ref.id === row.relationship.fromDepartmentId)
    const to = layout.nodes.find(node => node.ref.kind === 'department' && node.ref.id === row.relationship.toDepartmentId)
    if (!mapper || !from || !to) return
    event.preventDefault()
    cancelDrag()
    select(row.relationship.id)
    suppressClick.current = false
    const initial: Preview = { id: row.relationship.id, from, to, geometry: {
      startAnchor: { ...row.start }, endAnchor: { ...row.end },
      controlPoints: [{ ...row.controlPoints[0] }, { ...row.controlPoints[1] }],
    } }
    dragRef.current = {
      id: event.pointerId, relationshipId: row.relationship.id, handle, target: event.currentTarget, layout,
      world: mapper.clientToWorld({ x: event.clientX, y: event.clientY }), initial, preview: initial, moved: false, invalid: false,
    }
    event.currentTarget.focus({ preventScroll: true })
    try { event.currentTarget.setPointerCapture?.(event.pointerId) } catch { /* Window listeners also finish/cancel the drag. */ }
  }
  function moveDrag(event: { pointerId: number; clientX: number; clientY: number }) {
    const session = dragRef.current, mapper = liveMapper()
    if (!session || session.id !== event.pointerId || !mapper || session.layout !== latest.current.layout) return
    if (![event.clientX, event.clientY].every(Number.isFinite)) return
    const current = point(mapper.clientToWorld({ x: event.clientX, y: event.clientY }))
    const delta = minus(current, session.world), initial = session.initial
    if (Math.hypot(delta.x, delta.y) * mapper.layout.scale > 3) session.moved = true
    if (!session.moved) return
    const geometry: Geometry = { ...initial.geometry, controlPoints: [...initial.geometry.controlPoints!] }
    let from = initial.from, to = initial.to
    session.invalid = false
    if (session.handle === 'label') {
      geometry.controlPoints = shiftDutyMapCurveMiddle(initial.geometry.controlPoints!, delta)
    } else if (session.handle === 'control-1' || session.handle === 'control-2') {
      const index = session.handle === 'control-1' ? 0 : 1
      geometry.controlPoints![index] = point(plus(initial.geometry.controlPoints![index], delta))
    } else {
      const target = session.layout.nodes.find(node => node.ref.kind === 'department' && current.x >= node.x && current.x <= node.x + node.width && current.y >= node.y && current.y <= node.y + node.height)
      const opposite = session.handle === 'from' ? to : from
      if (target?.key === opposite.key) session.invalid = true
      if (target && !session.invalid) {
        const previous = session.handle === 'from' ? from : to
        const shift = minus(center(target), center(previous))
        const index = session.handle === 'from' ? 0 : 1
        geometry.controlPoints![index] = point(plus(initial.geometry.controlPoints![index], shift))
        if (session.handle === 'from') from = target
        else to = target
      }
      if (session.handle === 'from') geometry.startAnchor = current
      else geometry.endAnchor = current
    }
    session.preview = { id: session.relationshipId, from, to, geometry }
    setPreview(session.preview)
  }
  function finishDrag(event: { pointerId: number; clientX: number; clientY: number }) {
    const session = dragRef.current
    if (!session || session.id !== event.pointerId) return
    moveDrag(event)
    dragRef.current = null // release can synchronously dispatch lostpointercapture.
    release(session)
    setPreview(null)
    if (!session.moved) return
    suppressClick.current = true
    const current = latest.current
    if (session.invalid || !current.editable || session.layout !== current.layout) return
    const relationship = current.projection.map?.relationships.find(r => r.id === session.relationshipId)
    if (!relationship || relationship.flywheelId !== current.flywheel?.id || current.flywheel.presentation !== 'cross-department') return
    current.onCommit({ type: 'update-relationship', id: relationship.id, patch: {
      geometry: persisted(session.preview), fromDepartmentId: session.preview.from.ref.id, toDepartmentId: session.preview.to.ref.id,
    } })
  }
  function beginLabelEdit(row: Row) {
    if (!canEdit) return
    cancelDrag()
    select(row.relationship.id)
    const value = { id: row.relationship.id, draft: row.relationship.delivery }
    composing.current = false
    editingRef.current = value
    setEditing(value)
  }
  function cancelLabelEdit() { editingRef.current = null; composing.current = false; setEditing(null) }
  function commitLabelEdit() {
    const value = editingRef.current
    if (!value || composing.current) return false
    const delivery = value.draft.trim()
    if (!delivery) return false
    editingRef.current = null // Enter followed by blur must not create a second undo step.
    const original = latest.current.projection.map?.relationships.find(r => r.id === value.id)
    if (delivery === original?.delivery || latest.current.editable && latest.current.onCommit({ type: 'update-relationship', id: value.id, patch: { delivery } })) {
      setEditing(null)
      return true
    }
    editingRef.current = value
    return false
  }
  function keyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if ((event.ctrlKey || event.metaKey) && ['z', 'y', 's'].includes(event.key.toLowerCase())) return
    event.stopPropagation() // Never let main's topic Delete/navigation handle a relationship key.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (event.key === 'Escape') {
      event.preventDefault(); cancelDrag(); cancelLabelEdit(); setSelectedId(null); return
    }
    if ((event.target as Element).closest('input,textarea')) return
    const id = (event.target as Element).closest('[data-relationship-id]')?.getAttribute('data-relationship-id') ?? selectedId
    const row = rows.find(row => row.relationship.id === id)
    if (!row) return
    if (event.key === 'ContextMenu' || event.shiftKey && event.key === 'F10') {
      event.preventDefault()
      const rect = (event.target as Element).getBoundingClientRect()
      openMenu(row.relationship.id, rect.left + rect.width / 2, rect.top + rect.height / 2)
      return
    }
    if (event.key === ' ' || event.key === 'Enter' && selectedId !== id) { event.preventDefault(); select(id!, true); return }
    if (event.key === 'F2' || event.key === 'Enter') { event.preventDefault(); beginLabelEdit(row) }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      if (canEdit) { cancelDrag(); cancelLabelEdit(); props.onCommit({ type: 'delete-relationship', id: row.relationship.id }) }
    }
  }

  useLayoutEffect(() => { latest.current = props })
  useLayoutEffect(() => {
    const context = `${projection.versionId}\0${flywheel?.id ?? ''}`
    if (previousContext.current !== context || selectedId && !rows.some(r => r.relationship.id === selectedId)) {
      cancelDrag(); cancelLabelEdit(); setSelectedId(null); setHoveredId(null); setMenu(null)
    } else if (dragRef.current) {
      if (!canEdit || !sameDragGeometry(dragRef.current.layout, layout, dragRef.current.relationshipId)) cancelDrag()
      else dragRef.current.layout = layout // A matching autosave readback keeps the active pointer origin.
    }
    if (!canEdit) { cancelLabelEdit(); setMenu(null) }
    previousContext.current = context
  }, [layout, projection.versionId, flywheel?.id, editable])
  useLayoutEffect(() => { if (editing) { inputRef.current?.focus(); inputRef.current?.select() } }, [editing?.id])
  useLayoutEffect(() => {
    if (!showLabels) { cancelDrag(); cancelLabelEdit(); setSelectedId(null); setMenu(null) }
  }, [showLabels])
  useEffect(() => {
    const request = pendingSave.current
    if (!request) return
    if (request.versionId !== projection.versionId) { pendingSave.current = null; return }
    const relationship = projection.map?.relationships.find(r => r.id === request.id)
    if (!relationship) { pendingSave.current = null; return }
    // onCommit can update the parent asynchronously. Save only the committed props.
    if (relationship.delivery === request.delivery) {
      pendingSave.current = null
      props.onSave?.()
    }
  }, [projection, props.onSave, saveRequest])
  useLayoutEffect(() => {
    const move = (event: PointerEvent) => moveDrag(event)
    const up = (event: PointerEvent) => finishDrag(event)
    const cancel = (event: PointerEvent) => { if (dragRef.current?.id === event.pointerId) cancelDrag() }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && dragRef.current) { event.preventDefault(); event.stopPropagation(); cancelDrag() }
    }
    const blur = () => cancelDrag()
    const outside = (event: PointerEvent) => {
      if (dragRef.current) return
      if (event.target instanceof Node && !layerRef.current?.contains(event.target) && !menuRef.current?.contains(event.target)) {
        setSelectedId(null); setMenu(null); cancelLabelEdit()
      }
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('keydown', escape, true)
    window.addEventListener('blur', blur)
    window.addEventListener('pointerdown', outside, true)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('keydown', escape, true)
      window.removeEventListener('blur', blur)
      window.removeEventListener('pointerdown', outside, true)
      cancelDrag(false)
    }
  }, [])

  const rendered = rows.map(row => {
    if (preview?.id !== row.relationship.id) return row
    return { ...row, ...makeDutyMapRelationship(preview.from, preview.to, 0, preview.geometry), relationship: {
      ...row.relationship, fromDepartmentId: preview.from.ref.id, toDepartmentId: preview.to.ref.id,
    } }
  })
  const selected = rendered.find(row => row.relationship.id === selectedId)
  const menuHost = props.viewportRef.current?.parentElement
  function closeMenu() {
    setMenu(null)
    if (selectedId) labelRefs.current.get(selectedId)?.focus({ preventScroll: true })
  }
  const handleStyle = (p: DutyMapPoint): CSSProperties => ({ left: p.x, top: p.y, width: 24 * inverse, height: 24 * inverse, borderWidth: 2 * inverse, color })
  return <div ref={layerRef} className="duty-map-relationship-layer" data-duty-map-relationship-layer onKeyDown={keyDown}
    onContextMenu={event => {
      event.stopPropagation()
      const target = event.target as Element
      const id = target.closest('[data-relationship-id]')?.getAttribute('data-relationship-id')
      if (!id || !canEdit || target.closest('input')) return
      event.preventDefault()
      openMenu(id, event.clientX, event.clientY)
    }}
    onPointerDownCapture={() => { suppressClick.current = false }}
    onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}
    onClickCapture={event => { if (suppressClick.current) { suppressClick.current = false; event.preventDefault(); event.stopPropagation() } }}
    onLostPointerCapture={event => { event.stopPropagation(); if (dragRef.current?.id === event.pointerId) cancelDrag() }}>
    <svg className="duty-map-relationship-paths" width={layout.width} height={layout.height} aria-label="飛輪方向關係">
      {rendered.map(row => {
        const id = row.relationship.id, active = selectedId === id || hoveredId === id
        return <g key={id} data-relationship-id={id} data-selected={selectedId === id} data-hovered={hoveredId === id}>
          <path d={row.d} className="duty-map-relationship-hit" fill="none" stroke="transparent" strokeWidth={HIT_SCREEN_PX} vectorEffect="non-scaling-stroke"
            role="button" tabIndex={0} aria-label={`選取關係：${row.relationship.delivery}`} aria-pressed={selectedId === id}
            data-relationship-hit={id} data-duty-map-relationship={id} data-hit-screen-px={HIT_SCREEN_PX}
            onPointerEnter={() => setHoveredId(id)} onPointerLeave={() => setHoveredId(null)}
            onClick={() => select(id, true)} onDoubleClick={() => beginLabelEdit(row)} />
          <path d={row.d} className="duty-map-relationship-path" stroke={color} strokeWidth={active ? 3.5 : 2.5} fill="none"
            markerEnd={`url(#${namespace}-${flywheel?.colorKey ?? 'blue'})`} data-relationship-path={id} />
        </g>
      })}
      {selected && canEdit && <g className="duty-map-relationship-arms" aria-hidden="true">
        <line x1={selected.start.x} y1={selected.start.y} x2={selected.controlPoints[0].x} y2={selected.controlPoints[0].y} />
        <line x1={selected.end.x} y1={selected.end.y} x2={selected.controlPoints[1].x} y2={selected.controlPoints[1].y} />
      </g>}
    </svg>
    {rendered.filter(row => showLabels || row.relationship.id === selectedId).map(row => {
      const r = row.relationship, selected = selectedId === r.id
      const summary = getDutyMapRelationshipLabel(r.delivery)
      return <div key={r.id} ref={node => { if (node) labelRefs.current.set(r.id, node); else labelRefs.current.delete(r.id) }}
        className={`duty-mind-map__delivery duty-map-relationship-label${selected ? ' is-selected' : ''}`} data-relationship-id={r.id} data-duty-map-relationship={r.id}
        role="group" tabIndex={0} aria-haspopup={canEdit ? 'menu' : undefined} aria-label={`交付關係：${r.delivery}`}
        title={`${projection.departments.find(d => d.id === r.fromDepartmentId)?.name} → ${projection.departments.find(d => d.id === r.toDepartmentId)?.name}\n${r.delivery}`}
        style={{ left: row.label.x, top: row.label.y, width: editing?.id === r.id ? 224 : summary.width, color }}
        onClick={() => select(r.id)} onDoubleClick={() => { if (!editingRef.current) beginLabelEdit(row) }}
        onPointerEnter={() => setHoveredId(r.id)} onPointerLeave={() => setHoveredId(null)}
        onPointerDown={event => { if (!(event.target as Element).closest('button,input')) startDrag(event, row, 'label') }}>
        {editing?.id === r.id ? <input ref={inputRef} aria-label="編輯交付說明" value={editing.draft} maxLength={3000}
          onCompositionStart={() => { composing.current = true }} onCompositionEnd={() => { composing.current = false }}
          onChange={event => { const value = { id: r.id, draft: event.target.value }; editingRef.current = value; setEditing(value) }}
          onBlur={commitLabelEdit} onKeyDown={event => {
            if ((event.ctrlKey || event.metaKey) && ['z', 'y', 's'].includes(event.key.toLowerCase())) {
              if (event.key.toLowerCase() !== 's') return
              event.preventDefault(); event.stopPropagation()
              const value = editingRef.current
              if (value && commitLabelEdit()) {
                pendingSave.current = { versionId: projection.versionId, id: value.id, delivery: value.draft.trim() }
                setSaveRequest(value => value + 1)
              }
              return
            }
            event.stopPropagation()
            if (event.nativeEvent.isComposing || event.keyCode === 229 || composing.current) return
            if (event.key === 'Enter') { event.preventDefault(); if (commitLabelEdit()) labelRefs.current.get(r.id)?.focus() }
            if (event.key === 'Escape') { event.preventDefault(); cancelLabelEdit(); labelRefs.current.get(r.id)?.focus() }
          }} /> : <strong>{summary.text}</strong>}
      </div>
    })}
    {menuHost && canEdit && selected && menu?.id === selected.relationship.id && createPortal(
      <div ref={menuRef}>
        <DirectoryContextMenu x={menu.x} y={menu.y} label="飛輪關係操作" onClose={closeMenu} items={[
          { id: 'edit', label: '編輯交付說明', icon: <Pencil size={15} />, shortcut: 'F2', onSelect: () => beginLabelEdit(selected) },
          { id: 'reset', label: '重設曲線', icon: <RotateCcw size={15} />, onSelect: () => {
            closeMenu(); props.onCommit({ type: 'update-relationship', id: menu.id, patch: { geometry: undefined } })
          } },
          { id: 'delete', label: '刪除關係', icon: <Trash2 size={15} />, shortcut: 'Delete', danger: true, onSelect: () => {
            setMenu(null); props.viewportRef.current?.focus({ preventScroll: true })
            props.onCommit({ type: 'delete-relationship', id: menu.id })
          } },
        ]} />
      </div>, menuHost)}
    {selected && canEdit && (['from', 'to', 'control-1', 'control-2'] as const).map(handle => {
      const p = handle === 'from' ? selected.start : handle === 'to' ? selected.end : selected.controlPoints[handle === 'control-1' ? 0 : 1]
      const label = { from: '調整關係起點或拖到另一部門', to: '調整關係終點或拖到另一部門', 'control-1': '調整關係起點方向', 'control-2': '調整關係終點方向' }[handle]
      return <button key={handle} type="button" className={`duty-map-relationship-handle${handle.startsWith('control') ? ' is-control' : ''}`}
        aria-label={label} style={handleStyle(p)} data-relationship-id={selected.relationship.id} data-duty-map-relationship={selected.relationship.id} data-relationship-handle={handle}
        onPointerDown={event => startDrag(event, selected, handle)} />
    })}
  </div>
}
