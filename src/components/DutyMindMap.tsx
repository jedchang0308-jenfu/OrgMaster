import { dutyAuditForSnapshot } from '../dutyPlanningPresentation'
import { InlineSpinner } from './InlineSpinner'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, DragEvent as ReactDragEvent, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react'
import { flushSync } from 'react-dom'
import { getMindMapTitleTyping } from './mindMap/mindMapKeyboard'
import { getDropModeFromPointer } from './mindMap/mindMapDropPointer'
import { createDutyMapDropPreview, DutyMapDropPreview } from './DutyMapDropPreview'
import { Search, X, Maximize, Expand, Shrink, Focus, Minus, Plus, Info, ChevronLeft, ChevronRight, ListTree, Hand, MousePointer2, Copy, Scissors, ClipboardPaste, GitBranchPlus } from 'lucide-react'
import { useMindMapViewport } from './mindMap/useMindMapViewport'
import { getZoomPercentText, ZOOM_BUTTON_STEP } from './mindMap/mindMapZoom'
import type { DutyMapEdit } from '../dutyMapEditing'
import { dutyMapDropMode, planDutyMapDrop } from '../dutyMapDrop'
import { DutyMapPositionEditor, DutyMapPositionSummary } from './DutyMapPositionEditor'
import type { OrganizationCommand, OrganizationCommandResult } from '../organizationCommands'
import type { DutyConfigurationExactLane } from '../dutyConfigurationRoute'
import type { OrgDirectoryState } from '../types'
import { DutyMapRelationshipLayer } from './DutyMapRelationshipLayer'
import { DutyMapSelectableNode } from './DutyMapSelectableNode'
import { DutyPlanningTabs, type DutyWorkspaceView } from './DutyPlanningTabs'
import { createMindMapSelectionStore } from './mindMap/mindMapSelectionStore'
import { getClientRectBounds, hasReachedMindMapMarqueeThreshold, getMindMapMarqueeHits, getMindMapMarqueePrimary } from './mindMap/mindMapMarquee'
import type { MindMapMarqueeNodeCenter } from './mindMap/mindMapMarquee'
import { createDutyMapClipboard, getDutyMapClipboardText, buildDutyMapPasteCommand, buildDutyMapTextPasteCommand } from '../dutyMapClipboard'
import type { DutyMapClipboard } from '../dutyMapClipboard'
import { navigateDutyMap } from '../dutyMapNavigation'
import { subscribeOrgMasterPermissionInvalidation } from '../auth/permissionInvalidation'
import { DEFAULT_DUTY_MAP_VIEW, dutyMapTargetKey } from '../dutyMap'
import type { DutyMapFindingKind, DutyMapNodeRef, DutyMapProjection, DutyMapReviewFinding, DutyMapReviewResult, DutyMapTarget, DutyMapViewState } from '../dutyMap'
import { dutyMapClient, validateDutyMapReview } from '../dutyMapClient'
import { DutyMapSeedConflict } from '../dutyMapSeed'
import { buildDutyMapLayout, filterDutyMap, DUTY_MAP_COLORS, dutyChapterShortName, dutyMapChapterLinks, dutyMapFindingRefs, dutyMapMethodLabel, getDutyMapMethods, revealDutyMapFindings } from '../dutyMapLayout'
import type { DutyMapLayoutNode } from '../dutyMapLayout'
import './DutyMindMap.css'

type FilterCategory = 'department' | 'level' | 'flywheel' | 'method' | 'chapter'
const filterNames = { department: '篩選部門', level: '職掌顯示層級', flywheel: '篩選成長飛輪', method: '篩選管理辦法', chapter: '四部十二章篩選' }
function toggleChoice(ids: string[], id: string) {
  return ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id]
}

export interface DutyMindMapProps {
  versionId: string | null
  revision?: string | null
  methodRefresh?: number
  comparisonTarget?: DutyMapNodeRef
  onCompare?: () => void
  onReturnToComparison?: () => void
  context: DutyMapViewState
  onContextChange: (state: DutyMapViewState) => void
  onOpenMethod: (methodId: string) => void
  onCreateDraft?: () => Promise<void>
  onOpenDraftWorkspace?: (dutyId?: string) => void
  positionState?: OrgDirectoryState
  onPositionCommand?: (command: OrganizationCommand) => OrganizationCommandResult | null
  requestedDutyId?: string | null
  onRequestedDutyHandled?: (state: DutyMapViewState) => void
  editableState?: OrgDirectoryState
  onEdit?: (edit: DutyMapEdit) => boolean
  hasUnsavedChanges?: boolean
  onSave?: () => void
  onNavigate?: (view: DutyWorkspaceView) => void
}
const findingNames: Record<DutyMapFindingKind, string> = {
  'duty-unmapped': '待歸章', 'chapter-collaboration-only': '僅有跨章協作', 'chapter-no-duty': '尚無對應職掌',
  'handoff-gap': '交接待核對', 'mapping-suggestion': '歸章建議', 'needs-confirmation': '待確認',
}
const rectStyle = (rect: { x: number; y: number; width: number; height: number }): CSSProperties => ({ left: rect.x, top: rect.y, width: rect.width, minHeight: rect.height })
function nodeTitle(projection: DutyMapProjection, ref: DutyMapNodeRef) {
  return ref.kind === 'department' ? projection.departments.find(d => d.id === ref.id)?.name : ref.kind === 'group' ? projection.map?.groups.find(g => g.id === ref.id)?.title : projection.duties.find(d => d.id === ref.id)?.title
}
function nodeDepartmentId(projection: DutyMapProjection, ref: DutyMapNodeRef) {
  if (ref.kind === 'department') return ref.id
  const groupId = ref.kind === 'group' ? ref.id : projection.map?.memberships.find(item => item.dutyId === ref.id)?.groupId
  return projection.map?.groups.find(group => group.id === groupId)?.departmentId
}
function nodePath(projection: DutyMapProjection, ref: DutyMapNodeRef) {
  const group = projection.map?.groups.find(g => ref.kind === 'group' ? g.id === ref.id : projection.map?.memberships.some(m => m.dutyId === ref.id && m.groupId === g.id))
  const dept = projection.departments.find(d => d.id === (ref.kind === 'department' ? ref.id : group?.departmentId))
  return [dept?.name, ref.kind === 'duty' ? group?.title : null, ref.kind !== 'department' ? nodeTitle(projection, ref) : null].filter(Boolean).join(' › ')
}

export function DutyMindMap({ versionId, revision, methodRefresh, comparisonTarget, onCompare, onReturnToComparison, context, onContextChange, onOpenMethod, onCreateDraft, onOpenDraftWorkspace, positionState, onPositionCommand, requestedDutyId, onRequestedDutyHandled, editableState, onEdit, hasUnsavedChanges = false, onSave, onNavigate = () => undefined }: DutyMindMapProps) {
  useEffect(() => {
    if (!positionState || positionState.duties.length < 300 || typeof requestIdleCallback === 'undefined') return
    const id = requestIdleCallback(() => dutyAuditForSnapshot(positionState))
    return () => cancelIdleCallback(id)
  }, [positionState])

  const [loaded, setLoaded] = useState<{ requested: string | null; requestedRevision: string | null | undefined; projection: DutyMapProjection } | null>(null)
  const [interrupted, setInterrupted] = useState('')
  const [loadError, setLoadError] = useState(false), [retry, setRetry] = useState(0)
  useEffect(() => {
    if (!interrupted) return
    const timer = setTimeout(() => setRetry(n => n + 1), 60000)
    return () => clearTimeout(timer)
  }, [interrupted, retry])

  const [result, setResult] = useState<DutyMapReviewResult | null>(null)
  const [reviewing, setReviewing] = useState(false), [reviewError, setReviewError] = useState(false)
  const [findingFilter, setFindingFilter] = useState<DutyMapFindingKind | ''>('')
  const [selectedFinding, setSelectedFinding] = useState<string | null>(null)
  const [creating, setCreating] = useState(false), [createError, setCreateError] = useState<string | null>(null)
  const [nodeHeights, setNodeHeights] = useState<ReadonlyMap<string, number>>(() => new Map())
  const [collapsedDepartments, setCollapsedDepartments] = useState<string[]>([])
  const [positionDutyId, setPositionDutyId] = useState<string | null>(null)
  const [positionLane, setPositionLane] = useState<DutyConfigurationExactLane | undefined>()
  const [navigationNotice, setNavigationNotice] = useState('')
  const handledDuty = useRef<string | null>(null)
  const handledComparison = useRef<DutyMapNodeRef | undefined>(undefined)
  const [detailOpen, setDetailOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false), [query, setQuery] = useState(''), [searchIndex, setSearchIndex] = useState(-1)
  const [menu, setMenu] = useState<{ x: number; y: number; key: string } | null>(null)
  const [editing, setEditing] = useState<{ target: DutyMapNodeRef; selectAll?: boolean } | null>(null)
  const editSession = useRef<string | null>(null)
  const draftTitle = useRef('')
  const returnFocus = useRef<{ node?: string; input: boolean; start: number; end: number } | null>(null)
  const pendingSave = useRef(false)
  const [editError, setEditError] = useState<string | null>(null)
  const [dragging, setDragging] = useState<DutyMapNodeRef | null>(null)
  const [companyDropSide, setCompanyDropSide] = useState<'left'|'right'|null>(null)
  const [dropPreview] = useState(createDutyMapDropPreview)
  const dragForest = useRef<DutyMapNodeRef[]>([])
  const [selection] = useState(createMindMapSelectionStore)
  const [selectionCount, setSelectionCount] = useState(0)
  const [pointerTool, setPointerTool] = useState<'select' | 'pan'>('select')
  const [cutKeys, setCutKeys] = useState<string[]>([])
  const pasteLatest = useRef<(text: string) => void>(() => undefined)
  const [clipboard, setClipboard] = useState<DutyMapClipboard | null>(null)
  const [relationshipSource, setRelationshipSource] = useState<string | null | undefined>(undefined)
  const clipboardVersion = useRef<string | null>(null)
  const pendingSelection = useRef<{ keys: string[]; primary: string | null; expanded?: string[] } | null>(null)
  const marqueeOverlay = useRef<HTMLDivElement>(null)
  const marqueeFrame = useRef<number | null>(null)
  const suppressMarqueeClick = useRef(false), spaceHeld = useRef(false)
  const marquee = useRef<{ pointerId: number; start: {x:number;y:number}; current:{x:number;y:number}; centers: MindMapMarqueeNodeCenter[]; previous: readonly string[]; primary:string|null; additive:boolean; active:boolean } | null>(null)
  const [canvasSelection, setCanvasSelection] = useState<string | null>(null)
  const pendingFocus = useRef<string | null>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const [compact, setCompact] = useState(false), [filtersOpen, setFiltersOpen] = useState(false)
  const [filterCategory, setFilterCategory] = useState<FilterCategory | null>(null)
  const [creationFlywheel, setCreationFlywheel] = useState('')
  const [expandedCycleId, setExpandedCycleId] = useState<string | null>(null)
  const [viewReset, setViewReset] = useState(0)
  const rootElement = useRef<HTMLElement>(null)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const compactFilters = compact || isFullscreen
  const filtersRef = useRef<HTMLDetailsElement>(null)
  const fullscreenToggle = useRef<HTMLButtonElement>(null)
  const wasFullscreen = useRef(false)
  const inlineFilterWidth = useRef(0)
  const reviewController = useRef<AbortController | null>(null)
  const generation = useRef(0), requestLock = useRef(false)
  const latest = useRef({ versionId, revision, context, onContextChange }); latest.current = { versionId, revision, context, onContextChange }
  const restore = useRef<{ versionId: string; context: DutyMapViewState; viewport: { scale: number; left: number; top: number }; collapsed: string[]; detailOpen: boolean } | null>(null)
  const namespace = useId().replace(/:/g, '')
  const serverProjection = loaded?.requested === versionId ? loaded.projection : null
  const projection = useMemo(() => serverProjection && editableState && onEdit ? {
    ...serverProjection,
    map: editableState.dutyMap ? { ...editableState.dutyMap, methodLinks: serverProjection.map?.methodLinks ?? [] } : null,
    departments: editableState.departments,
    duties: editableState.duties,
  } : serverProjection, [serverProjection, editableState, !!onEdit])
  const [positionAnchor, setPositionAnchor] = useState<HTMLElement | null>(null)
  const activeResult = !hasUnsavedChanges && result && result.versionId === projection?.versionId && result.revision === projection.revision ? result : null
  const findings = activeResult?.findings.filter(f => !findingFilter || f.kind === findingFilter) ?? []
  const layout = useMemo(() => projection?.map ? buildDutyMapLayout(projection, context, { collapsedDepartmentIds: collapsedDepartments, nodeHeights }) : null, [projection, context.departmentIds.join('|'), context.chapterIds.join('|'), context.methodIds.join('|'), context.flywheelIds.join('|'), context.level, context.showChapters, context.showMethods, context.expandedGroupIds.join('\0'), collapsedDepartments, nodeHeights])
  useLayoutEffect(() => {
    const node = positionDutyId && [...(rootElement.current?.querySelectorAll<HTMLElement>('[data-duty-map-node]') ?? [])]
      .find(element => element.dataset.dutyMapNode === 'duty:' + positionDutyId)
    setPositionAnchor(node ? node.querySelector<HTMLElement>('.duty-mind-map__node-title') : null)
  }, [positionDutyId, layout])
  // Measure the rendered title even while the inline editor covers it. An
  // autosave refresh can rebuild the layout while the editor is still open.
  useLayoutEffect(() => {
    const root = rootElement.current
    if (!root || !layout) return
    const elements = [...root.querySelectorAll<HTMLElement>('[data-duty-map-node]')]
    const measure = () => {
      const heights = elements.flatMap(element => {
        const title = element.querySelector<HTMLElement>('.duty-mind-map__node-title')
        if (!title?.offsetHeight) return []
        const tags = element.querySelector<HTMLElement>('.duty-mind-map__tags')
        return [[element.dataset.dutyMapNode!, Math.max(30, Math.max(title.offsetHeight, tags?.offsetHeight ?? 0) + 8)] as const]
      })
      if (!heights.length) return
      setNodeHeights(previous => {
        if (heights.every(([key, height]) => previous.get(key) === height)) return previous
        const next = new Map(previous); heights.forEach(([key,height]) => next.set(key,height)); return next
      })
    }
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    for (const element of elements) for (const child of element.querySelectorAll('.duty-mind-map__node-title,.duty-mind-map__tags')) observer?.observe(child)
    return () => observer?.disconnect()
  }, [layout])
  const selectedKey = context.selectedNode ? dutyMapTargetKey(context.selectedNode) : canvasSelection
  // The company center is the origin before layout normalization. Keep that
  // reference fixed on screen so moving a selected topic cannot drag the camera.
  const companyCenter = layout && { x: layout.company.x + layout.company.width / 2, y: layout.company.y + layout.company.height / 2 }
  const resizeAnchorNode = layout && selectedKey && selectedKey !== 'company' ? layout.nodes.find(node => node.key === selectedKey) : undefined
  const resizeAnchorPoint = resizeAnchorNode
    ? { x: resizeAnchorNode.x + resizeAnchorNode.width / 2, y: resizeAnchorNode.y + resizeAnchorNode.height / 2 }
    : undefined
  const canvas = useMindMapViewport({
    scene: { width: layout?.width ?? 1, height: layout?.height ?? 1 },
    bounds: layout?.bounds ?? { x: 0, y: 0, width: 1, height: 1 },
    center: companyCenter ?? { x: 0, y: 0 },
    resetKey: [projection?.versionId, context.departmentIds.join('|'), context.chapterIds.join('|'), context.methodIds.join('|'), context.flywheelIds.join('|'), context.level, viewReset].join('|'),
    anchorKey: 'company',
    anchorPoint: companyCenter ?? undefined,
    resizeAnchorPoint,
  })
  const viewport = canvas.viewportRef
  useLayoutEffect(() => {
    if (isFullscreen !== wasFullscreen.current) fullscreenToggle.current?.focus({ preventScroll: true })
    wasFullscreen.current = isFullscreen
  }, [isFullscreen])
  useEffect(() => {
    const syncFullscreen = () => {
      setIsFullscreen(!!rootElement.current && document.fullscreenElement === rootElement.current)
      setFilterCategory(null)
      setFiltersOpen(false)
    }
    document.addEventListener('fullscreenchange', syncFullscreen)
    return () => document.removeEventListener('fullscreenchange', syncFullscreen)
  }, [])
  async function toggleFullscreen() {
    const area = rootElement.current
    if (!area) return false
    try {
      if (document.fullscreenElement === area) await document.exitFullscreen()
      else await area.requestFullscreen({ navigationUI: 'hide' })
      return true
    } catch {
      setEditError('瀏覽器無法切換畫布全螢幕模式。')
      return false
    }
  }
  async function openMethod(methodId: string) {
    if (projection?.versionKind !== 'draft' && rootElement.current && document.fullscreenElement === rootElement.current) {
      if (!await toggleFullscreen()) return
    }
    onOpenMethod(methodId)
  }
  async function openDraftWorkspace(dutyId?: string) {
    if (isFullscreen && !await toggleFullscreen()) return
    onOpenDraftWorkspace?.(dutyId)
  }
  useEffect(() => {
    if (!filterCategory && !(isFullscreen && filtersOpen)) return
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !filtersRef.current?.contains(event.target)) { setFilterCategory(null); setFiltersOpen(false) }
    }
    document.addEventListener('pointerdown', dismiss, true)
    return () => document.removeEventListener('pointerdown', dismiss, true)
  }, [isFullscreen, filtersOpen, filterCategory])
  const searchResults = useMemo(() => {
    if (!projection || !query.trim()) return []
    const q = query.trim().toLocaleLowerCase()
    return [
      ...(projection.map ? projection.departments : []).map(d => ({ ref: { kind: 'department' as const, id: d.id }, title: d.name })),
      ...(projection.map?.groups ?? []).map(g => ({ ref: { kind: 'group' as const, id: g.id }, title: g.title })),
      ...projection.duties.map(d => ({ ref: { kind: 'duty' as const, id: d.id }, title: d.title })),
    ].filter(n => n.title.toLocaleLowerCase().includes(q))
  }, [projection, query])
  useLayoutEffect(() => {
    const key = pendingFocus.current
    const rect = key === 'company' ? layout?.company : layout?.nodes.find(n => n.key === key)
    if (!key || !rect) return
    pendingFocus.current = null
    const revealedNode = layout?.nodes.find(n => n.key === key)
    if (revealedNode && (!context.selectedNode || dutyMapTargetKey(context.selectedNode) !== key)) onContextChange({ ...context, selectedNode: revealedNode.ref })
    canvas.reveal(rect)
    const element = key === 'company' ? viewport.current?.querySelector<HTMLElement>('[data-duty-map-company]') : [...(viewport.current?.querySelectorAll<HTMLElement>('[data-duty-map-node]') ?? [])].find(n => n.dataset.dutyMapNode === key)?.querySelector<HTMLElement>('.duty-mind-map__node-title')
    if (!positionDutyId) element?.focus({ preventScroll: true })
  }, [layout, selectedKey, canvas, viewport, positionDutyId])
  useLayoutEffect(() => {
    const pending = pendingSelection.current
    if (pending && projection) {
      const primary = pending.primary && layout?.nodes.find(n => n.key === pending.primary)
      if (!primary) return
      pendingSelection.current = null
      selection.setSelection(pending.keys, pending.primary); setSelectionCount(pending.keys.length)
      onContextChange({ ...context, selectedNode: primary.ref, ...(pending.expanded ? {expandedGroupIds:pending.expanded} : {}) })
      return
    }
    const primary = context.selectedNode ? dutyMapTargetKey(context.selectedNode) : null
    if (projection) {
      const valid = new Set([...projection.departments.map(d => 'department:'+d.id),...(projection.map?.groups.map(g => 'group:'+g.id) ?? []),...projection.duties.map(d => 'duty:'+d.id)])
      const keys = selection.getSelectedPlacementIds().filter(key => valid.has(key))
      if (keys.length !== selection.getSelectedPlacementIds().length) {
        const next = primary && keys.includes(primary) ? primary : keys[0] ?? null
        selection.setSelection(keys,next);setSelectionCount(keys.length)
        if (next !== primary) onContextChange({...context,selectedNode:layout?.nodes.find(n => n.key === next)?.ref ?? null})
        return
      }
    }
    if (selection.getPrimaryPlacementId() !== primary) {
      selection.setSelection(primary ? [primary] : [], primary); setSelectionCount(primary ? 1 : 0)
    }
  }, [selectedKey, layout, projection, selection])
  useEffect(() => () => selection.dispose(), [selection])
  useEffect(() => {
    const releaseSpace = (event?: KeyboardEvent) => { if (!event || event.code === 'Space' || event.key === ' ') spaceHeld.current = false }
    const blur = () => { releaseSpace(); cancelMarquee(true) }
    window.addEventListener('keyup', releaseSpace); window.addEventListener('blur', blur)
    return () => { window.removeEventListener('keyup', releaseSpace); window.removeEventListener('blur', blur); if (marqueeFrame.current !== null) cancelAnimationFrame(marqueeFrame.current) }
  }, [])
  useEffect(() => { if (!editing && pendingSave.current) { pendingSave.current = false; onSave?.() } }, [editing, editableState, onSave])
  useEffect(() => {
    setDragging(null)
    dropPreview.set(null)
    dragForest.current = []
    setCompanyDropSide(null)
  }, [versionId, Boolean(onEdit)])
  useEffect(() => {
    if (!projection || !context.methodIds.length) return
    const readable = context.methodIds.filter(id => projection.methods.some(m => m.id === id) && projection.map?.methodLinks.some(link => link.methodId === id))
    if (readable.length !== context.methodIds.length) onContextChange({ ...context, methodIds: readable })
  }, [projection, context, onContextChange])
  useEffect(() => { if (searchOpen) searchInput.current?.focus() }, [searchOpen])
  useEffect(() => {
    if (!menu) return
    rootElement.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus()
    const close = () => setMenu(null)
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [menu])

  useLayoutEffect(() => {
    const controller = new AbortController(), current = ++generation.current
    reviewController.current?.abort(); requestLock.current = false; restore.current = null
    if (loaded && loaded.requested !== versionId) { setLoaded(null); setPositionDutyId(null); setNavigationNotice(''); setCollapsedDepartments([]); setDetailOpen(false); setMenu(null); setCanvasSelection(null); selection.setSelection([]); setSelectionCount(0); pendingSelection.current = null; setClipboard(null); setRelationshipSource(undefined); setEditing(null); editSession.current = null; setEditError(null) }
    setInterrupted(''); setLoadError(false); setResult(null); setReviewing(false); setReviewError(false); setSelectedFinding(null); setFindingFilter(''); setCreateError(null)
    dutyMapClient.get(versionId, AbortSignal.any([controller.signal, AbortSignal.timeout(30000)])).then(value => {
      if (controller.signal.aborted || current !== generation.current) return
      if (versionId !== null && value.versionId !== versionId) { setLoadError(true); return }
      setLoaded({ requested: versionId, requestedRevision: revision, projection: value })
    }).catch(error => {
      if (controller.signal.aborted || current !== generation.current) return
      if (error?.status === 401 || error?.status === 403) { setLoaded(null); setLoadError(true) }
      else setInterrupted(error?.code === 'SERVICE_MAINTENANCE' ? 'OrgMaster 維護中'
        : error?.status === 429 ? '職掌圖讀取過於頻繁，請稍後再試'
        : error?.name === 'TimeoutError' ? '職掌圖讀取逾時'
        : error instanceof TypeError ? '職掌圖連線失敗'
        : '職掌圖暫時無法更新')
    })
    return () => { controller.abort(); reviewController.current?.abort(); generation.current++ }
  }, [versionId, revision, retry, methodRefresh])

  useEffect(() => {
    if (!hasUnsavedChanges) return
    reviewController.current?.abort(); requestLock.current = false; restore.current = null
    setReviewing(false); setResult(null); setSelectedFinding(null)
  }, [hasUnsavedChanges])

  // Capture only the active control. A fresh, authorized projection may replace its DOM node.
  useEffect(() => {
    const remember = () => {
      const element = document.activeElement
      if (!element || !rootElement.current?.contains(element)) return
      const node = element.closest<HTMLElement>('[data-duty-map-node]')?.dataset.dutyMapNode
      if (element !== searchInput.current && (!node || !element.matches('.duty-mind-map__node-title,.duty-mind-map__title-input'))) return
      const input = element instanceof HTMLInputElement
      returnFocus.current = { node, input, start: input ? element.selectionStart ?? 0 : 0,
        end: input ? element.selectionEnd ?? 0 : 0 }
    }
    const hidden = () => { if (document.hidden) remember() }
    window.addEventListener('pagehide', remember, true)
    document.addEventListener('visibilitychange', hidden, true)
    return () => {
      window.removeEventListener('pagehide', remember, true)
      document.removeEventListener('visibilitychange', hidden, true)
      returnFocus.current = null
    }
  }, [versionId])
  useLayoutEffect(() => {
    const target = returnFocus.current
    const root = rootElement.current
    if (!target || !projection || !root || document.hidden || root.closest('[hidden],[inert]')) return
    const control = target.node ? [...root.querySelectorAll<HTMLElement>('[data-duty-map-node]')]
      .find(element => element.dataset.dutyMapNode === target.node)
      ?.querySelector<HTMLElement>(target.input ? '.duty-mind-map__title-input' : '.duty-mind-map__node-title') : searchInput.current
    if (!control) return
    returnFocus.current = null
    if (document.activeElement !== document.body && document.activeElement !== control) return
    control.focus({ preventScroll: true })
    if (control instanceof HTMLInputElement) control.setSelectionRange(target.start, target.end)
  })

  useEffect(() => subscribeOrgMasterPermissionInvalidation(reason => {
    generation.current++; reviewController.current?.abort(); requestLock.current = false
    setLoaded(null); setResult(null); setReviewing(false); restore.current = null
    if (reason === 'permissions-changed') setRetry(n => n + 1)
    else { returnFocus.current = null; setLoadError(true) }
  }), [])

  const change = (patch: Partial<DutyMapViewState>) => onContextChange({ ...context, ...patch })
  const clear = () => { selection.setSelection([]); setSelectionCount(0); setRelationshipSource(undefined); setCollapsedDepartments([]); setCanvasSelection(null); setDetailOpen(false); setViewReset(value => value + 1); onContextChange({ ...DEFAULT_DUTY_MAP_VIEW, expandedGroupIds: [] }) }
  const showFinding = (finding: DutyMapReviewFinding, selectedNode = context.selectedNode) => {
    if (!projection) return
    setSelectedFinding(finding.id); setCollapsedDepartments([]); setDetailOpen(true)
    change({ departmentIds: [], chapterIds: [], methodIds: [], level: 'groups', selectedNode,
      expandedGroupIds: [...new Set([...context.expandedGroupIds, ...revealDutyMapFindings(projection, [finding]).expandedGroupIds])],
    })
  }
  const selectNode = (ref: DutyMapNodeRef, reveal = false, event?: ReactMouseEvent) => {
    if (relationshipSource !== undefined && onEdit && ref.kind === 'department' && targetFlywheel) {
      if (!relationshipSource) { setRelationshipSource(ref.id) }
      else if (relationshipSource !== ref.id) {
        if (applyEdit({ type: 'create-relationship', relationship: { id: crypto.randomUUID(), flywheelId: targetFlywheel.id, fromDepartmentId: relationshipSource, toDepartmentId: ref.id, delivery: '交付內容' } })) setRelationshipSource(undefined)
        return
      }
    }
    setCanvasSelection(null); setMenu(null)
    const key = dutyMapTargetKey(ref)
    let keys: readonly string[] = [key]
    if (event?.ctrlKey || event?.metaKey) keys = selection.isNodeSelected(key) ? selection.getSelectedPlacementIds().filter(k => k !== key) : [...selection.getSelectedPlacementIds(), key]
    else if (event?.shiftKey && layout) {
      const anchor = selection.getPrimaryPlacementId(), ids = layout.nodes.map(n => n.key), from = ids.indexOf(anchor ?? ''), to = ids.indexOf(key)
      if (from >= 0 && to >= 0) keys = ids.slice(Math.min(from,to),Math.max(from,to)+1)
    }
    const primary = keys.includes(key) ? key : keys[0] ?? null
    selection.setSelection(keys, primary); setSelectionCount(keys.length)
    if (reveal) pendingFocus.current = key
    const marked = nodeFindings.get(key)
    if (marked?.length) setSelectedFinding(marked[0].id)
    const primaryRef = primary && layout?.nodes.find(n => n.key === primary)?.ref
    change({ selectedNode: primaryRef || null })
  }
  const selectedRefs = () => selection.getSelectedPlacementIds().flatMap(key => {
    const node = layout?.nodes.find(n => n.key === key)
    return node ? [node.ref] : []
  })
  const paintMarquee = () => {
    const session = marquee.current, overlay = marqueeOverlay.current
    if (!session || !overlay || !hasReachedMindMapMarqueeThreshold(session.start,session.current)) return
    session.active = true
    const bounds = getClientRectBounds(session.start,session.current)
    const hits = getMindMapMarqueeHits(bounds,session.centers).map(n => n.placementId)
    const keys = [...new Set([...(session.additive ? session.previous : []),...hits])]
    const primary = getMindMapMarqueePrimary(keys,session.primary,layout?.nodes.map(n => n.key) ?? [])
    selection.setSelection(keys,primary)
    Object.assign(overlay.style,{display:'block',left:`${bounds.left}px`,top:`${bounds.top}px`,width:`${bounds.right-bounds.left}px`,height:`${bounds.bottom-bounds.top}px`})
  }
  const cancelMarquee = (restore: boolean) => {
    const session = marquee.current
    marquee.current = null
    if (marqueeFrame.current !== null) { cancelAnimationFrame(marqueeFrame.current); marqueeFrame.current = null }
    if (marqueeOverlay.current) marqueeOverlay.current.style.display = 'none'
    if (session) {
      if (restore) selection.setSelection(session.previous,session.primary)
      try { if (viewport.current?.hasPointerCapture?.(session.pointerId)) viewport.current.releasePointerCapture(session.pointerId) } catch { /* cancelled */ }
    }
  }
  const startPointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (pointerTool === 'pan' || spaceHeld.current || event.button !== 0 || event.pointerType === 'touch') { canvas.onPointerDown(event); return }
    if (editing || (event.target as Element).closest('button,a,input,select,[data-duty-map-node],[data-duty-map-company],[data-duty-map-relationship]')) return
    event.preventDefault(); setMenu(null); cancelMarquee(true)
    const centers = [...(viewport.current?.querySelectorAll<HTMLElement>('[data-duty-map-node]') ?? [])].map(element => {
      const rect = element.getBoundingClientRect(), key = element.dataset.dutyMapNode!
      return { placementId:key,nodeId:key,x:rect.left+rect.width/2,y:rect.top+rect.height/2 }
    })
    marquee.current = {pointerId:event.pointerId,start:{x:event.clientX,y:event.clientY},current:{x:event.clientX,y:event.clientY},centers,previous:selection.getSelectedPlacementIds(),primary:selection.getPrimaryPlacementId(),additive:event.ctrlKey||event.metaKey||event.shiftKey,active:false}
    try { event.currentTarget.setPointerCapture?.(event.pointerId) } catch { /* synthetic events */ }
    event.currentTarget.focus({preventScroll:true})
  }
  const movePointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    const session = marquee.current
    if (!session || session.pointerId !== event.pointerId) { canvas.onPointerMove(event); return }
    session.current = {x:event.clientX,y:event.clientY}
    if (marqueeFrame.current === null) marqueeFrame.current = requestAnimationFrame(() => {marqueeFrame.current=null;paintMarquee()})
  }
  const endPointer = (event: ReactPointerEvent<HTMLDivElement>, cancelled = false) => {
    const session = marquee.current
    if (!session || session.pointerId !== event.pointerId) { if (cancelled) canvas.onPointerCancel(event); else canvas.onPointerUp(event); return }
    if (cancelled) { cancelMarquee(true); return }
    session.current = {x:event.clientX,y:event.clientY}; paintMarquee()
    if (session.active) {
      suppressMarqueeClick.current = true
      const key = selection.getPrimaryPlacementId(), node = layout?.nodes.find(n => n.key === key)
      setSelectionCount(selection.getSelectedPlacementIds().length); change({selectedNode:node?.ref ?? null}); setCanvasSelection(null); setDetailOpen(false)
      event.preventDefault(); event.stopPropagation()
    }
    cancelMarquee(false)
  }
  const toggleNode = (ref: DutyMapNodeRef, expanded?: boolean) => {
    if (!projection?.map) return
    pendingFocus.current = dutyMapTargetKey(ref)
    if (ref.kind === 'department') {
      const collapsed = collapsedDepartments.includes(ref.id) || context.level === 'departments'
      setCollapsedDepartments(ids => context.level === 'departments' && (expanded ?? collapsed) ? projection.departments.filter(d => d.id !== ref.id).map(d => d.id) : (expanded ?? collapsed) ? ids.filter(id => id !== ref.id) : [...ids, ref.id])
      change({ selectedNode: ref, ...(context.level === 'departments' ? { level: 'groups' as const } : {}) })
    } else if (ref.kind === 'group') {
      const ids = context.level === 'details' ? projection.map.groups.map(g => g.id) : context.expandedGroupIds
      const open = expanded ?? !ids.includes(ref.id)
      change({ selectedNode: ref, level: 'groups', expandedGroupIds: open ? [...new Set([...ids, ref.id])] : ids.filter(id => id !== ref.id) })
    }
  }
  const expandAll = () => { setCollapsedDepartments([]); change({ level: 'details', expandedGroupIds: [] }) }
  const collapseAll = () => { setCollapsedDepartments([]); setDetailOpen(false); change({ level: 'departments', expandedGroupIds: [], selectedNode: null }); setCanvasSelection('company') }
  const openDetails = (ref: DutyMapNodeRef) => { selectNode(ref); setDetailOpen(true) }
  function revealTarget(target: DutyMapNodeRef): DutyMapViewState {
    const next = { ...context, selectedNode: target }
    if (!projection) return next
    const key = dutyMapTargetKey(target)
    if (layout?.nodes.some(node => node.key === key)) {
      pendingFocus.current = key
      return next
    }
    const map = projection.map
    const groupId = target.kind === 'duty' ? map?.memberships.find(item => item.dutyId === target.id)?.groupId : target.id
    if (target.kind === 'duty' && !groupId) {
      pendingFocus.current = null
      setDetailOpen(true)
      return next
    }
    const departmentId = nodeDepartmentId(projection, target)
    setCollapsedDepartments(ids => ids.filter(id => id !== departmentId))
    const filtered = filterDutyMap(projection, next)
    const visible = target.kind === 'department' ? filtered.departments.some(d => d.id === target.id)
      : filtered.groups.some(group => group.id === groupId && (target.kind === 'group' || group.memberships.some(item => item.dutyId === target.id)))
    if (!visible) {
      next.departmentIds = []
      next.chapterIds = []
      next.methodIds = []
    }
    if (next.level === 'departments' || (next.level === 'duties' && target.kind === 'group')) next.level = 'groups'
    if (target.kind === 'duty' && groupId && next.level === 'groups') next.expandedGroupIds = [...new Set([...next.expandedGroupIds, groupId])]
    pendingFocus.current = key
    return next
  }
  const revealSearch = (index: number) => {
    if (!searchResults.length) return
    const next = (index + searchResults.length) % searchResults.length
    setSearchIndex(next)
    onContextChange(revealTarget(searchResults[next].ref))
  }
  useEffect(() => {
    if (!requestedDutyId) { handledDuty.current = null; return }
    if (!projection || handledDuty.current === requestedDutyId) return
    handledDuty.current = requestedDutyId
    const duty = projection.duties.find(item => item.id === requestedDutyId)
    let next = context
    if (duty) {
      setNavigationNotice('')
      next = revealTarget({ kind: 'duty', id: duty.id })
      setMenu(null)
      if (onPositionCommand && positionState) setPositionDutyId(duty.id)
      else setDetailOpen(true)
    } else {
      setNavigationNotice('這個版本找不到指定的職掌。')
    }
    if (onRequestedDutyHandled) onRequestedDutyHandled(next)
    else onContextChange(next)
  }, [requestedDutyId, projection, onPositionCommand, positionState, onRequestedDutyHandled])
  useEffect(() => {
    if (!comparisonTarget) { handledComparison.current = undefined; return }
    if (!projection || handledComparison.current === comparisonTarget) return
    handledComparison.current = comparisonTarget
    onContextChange(revealTarget(comparisonTarget))
    setDetailOpen(true)
  }, [comparisonTarget, projection])
  const selectKey = (key: string) => {
    pendingFocus.current = key
    if (key === 'company') { setCanvasSelection('company'); change({ selectedNode: null }) }
    else { const node = layout?.nodes.find(n => n.key === key); if (node) selectNode(node.ref, true) }
  }
  const focusSelected = () => {
    const rect = layout?.nodes.find(n => n.key === selectedKey) ?? layout?.company
    if (rect) canvas.centerOn({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 })
  }
  const applyEdit = (edit: DutyMapEdit) => {
    if (!onEdit) return false
    try { const ok = onEdit(edit); setEditError(ok ? null : '目前無法編輯此版本'); return ok }
    catch (error) { setEditError(error instanceof Error ? error.message : '無法完成修改'); return false }
  }
  const selectedForestRefs = () => {
    const refs = selectedRefs(), keys = new Set(refs.map(dutyMapTargetKey))
    return refs.filter(ref => {
      if (ref.kind === 'department') return true
      const group = ref.kind === 'group' ? projection?.map?.groups.find(g => g.id === ref.id) : projection?.map?.groups.find(g => projection.map!.memberships.some(m => m.dutyId === ref.id && m.groupId === g.id))
      return !group || !keys.has('department:'+group.departmentId) && (ref.kind !== 'duty' || !keys.has('group:'+group.id))
    })
  }
  const captureClipboard = (mode: 'copy' | 'cut', event?: React.ClipboardEvent) => {
    if (!projection || mode === 'cut' && !onEdit) return
    const refs = selectedKey === 'company' ? projection.departments.map(d => ({kind:'department' as const,id:d.id})) : selectedRefs()
    if (!refs.length) return
    const value = createDutyMapClipboard(projection,refs,mode), text = getDutyMapClipboardText(value)
    setClipboard(value); clipboardVersion.current = versionId
    const copied = new Set(refs.map(dutyMapTargetKey))
    setCutKeys(mode === 'cut' ? (layout?.nodes.filter(n => copied.has(n.key) || copied.has(n.parentKey) || n.ref.kind === 'duty' && projection.map?.groups.some(g => copied.has('department:'+g.departmentId) && n.parentKey === 'group:'+g.id)).map(n => n.key) ?? []) : [])
    if (event) { event.preventDefault(); event.clipboardData.setData('text/plain',text) }
    else void navigator.clipboard?.writeText(text).catch(() => undefined)
    setMenu(null)
  }
  const pasteValue = (text: string) => {
    if (!onEdit || !projection) return
    try {
      const target = context.selectedNode ?? {kind:'company' as const}
      const internal = clipboard && (!text || text === getDutyMapClipboardText(clipboard)) ? clipboard : null
      if (internal?.mode === 'cut' && clipboardVersion.current !== versionId) throw new Error('版本已改變，請重新剪下')
      const plan = internal ? buildDutyMapPasteCommand(internal,target) : buildDutyMapTextPasteCommand(text,target)
      if (!applyEdit(plan.edit)) return
      const keys = plan.rootRefs.map(dutyMapTargetKey), primary = keys[0] ?? null
      const pastedGroups = plan.edit.type === 'paste' ? plan.edit.clipboard.nodes.filter(n => n.ref.kind === 'group').map(n => plan.edit.type === 'paste' && plan.edit.clipboard.mode === 'copy' ? plan.edit.idMap['group:'+n.ref.id] : n.ref.id) : []
      const expansion = [...new Set([...context.expandedGroupIds,...pastedGroups])]
      pendingSelection.current = {keys,primary,expanded:expansion}; pendingFocus.current = primary
      setCollapsedDepartments([]); setCanvasSelection(null); setDetailOpen(false); setMenu(null)
      if (internal?.mode === 'cut') {setClipboard(null);setCutKeys([])}
      const parentGroup = target.kind === 'group' ? target.id : target.kind === 'duty' ? projection.map?.memberships.find(m => m.dutyId === target.id)?.groupId : null
      change({level:'groups',selectedNode:plan.rootRefs[0] ?? null,expandedGroupIds:[...new Set([...context.expandedGroupIds,...plan.rootRefs.filter(r => r.kind === 'group').map(r => r.id),...(parentGroup?[parentGroup]:[])])]})
    } catch(error) { setEditError(error instanceof Error ? error.message : '無法貼上職掌') }
  }
  pasteLatest.current = pasteValue
  const pasteFromMenu = async () => {
    const version = versionId, targetKey = selectedKey
    try {
      const text = navigator.clipboard ? await navigator.clipboard.readText() : ''
      if (latest.current.versionId !== version || (latest.current.context.selectedNode ? dutyMapTargetKey(latest.current.context.selectedNode) : canvasSelection) !== targetKey) return
      pasteLatest.current(text)
    } catch { if (clipboard) pasteLatest.current(''); else setEditError('請在畫布按 Ctrl+V 貼上剪貼簿內容') }
  }
  const beginEdit = (target: DutyMapNodeRef, value?: string, selectAll = true) => {
    if (!onEdit || !projection) return
    editSession.current = dutyMapTargetKey(target)
    draftTitle.current = value ?? nodeTitle(projection, target) ?? ''
    setEditing({ target, selectAll })
    setMenu(null)
  }
  const commitTitle = (value: string) => {
    if (!editing || editSession.current !== dutyMapTargetKey(editing.target)) return false
    const ok = applyEdit({ type: 'rename', target: editing.target, title: value })
    if (ok) { editSession.current = null; setEditing(null); pendingFocus.current = dutyMapTargetKey(editing.target) }
    return ok
  }
  const insertTopic = (target: DutyMapNodeRef, child: boolean) => {
    if (!projection?.map || !onEdit) return
    let parent: DutyMapNodeRef | undefined
    if (child && target.kind !== 'duty') parent = target
    else if (target.kind === 'group') { const g = projection.map.groups.find(g => g.id === target.id); if (g) parent = { kind: 'department', id: g.departmentId } }
    else if (target.kind === 'duty') { const m = projection.map.memberships.find(m => m.dutyId === target.id); if (m) parent = { kind: 'group', id: m.groupId } }
    if (!parent) return
    const id = crypto.randomUUID(), title = parent.kind === 'department' ? '新職掌大項' : '新細部職掌'
    if (!applyEdit({ type: 'insert', parent, id, title, afterId: child ? undefined : target.id })) return
    const ref: DutyMapNodeRef = { kind: parent.kind === 'department' ? 'group' : 'duty', id }
    setCollapsedDepartments(ids => ids.filter(id => id !== parent!.id))
    pendingFocus.current = dutyMapTargetKey(ref)
    change({ selectedNode: ref, level: 'groups', expandedGroupIds: parent.kind === 'group' ? [...new Set([...context.expandedGroupIds, parent.id])] : context.expandedGroupIds })
    beginEdit(ref, title)
  }
  const removeTopic = (target: DutyMapNodeRef) => {
    const targets = selection.isNodeSelected(dutyMapTargetKey(target)) ? selectedForestRefs() : [target]
    if (applyEdit({ type: 'delete-forest', targets })) { selection.setSelection([]); setSelectionCount(0); setEditing(null); editSession.current = null; change({ selectedNode: null }); setMenu(null) }
  }
  const startTopicDrag = (event: ReactDragEvent<HTMLDivElement>, node: DutyMapLayoutNode) => {
    if (!onEdit) return
    const selected = selection.isNodeSelected(node.key)
    dragForest.current = selected ? selectedForestRefs() : [node.ref]
    setDragging(node.ref)
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('application/x-orgmaster-duty-map', node.key)
    if (!selected) selectNode(node.ref)
  }
  const clearDrag = () => {
    setDragging(null)
    dragForest.current = []
    dropPreview.set(null)
    setCompanyDropSide(null)
  }
  const previewTopicDrop = (event: ReactDragEvent<HTMLDivElement>, node: DutyMapLayoutNode) => {
    if (!dragging || !onEdit || !projection) return
    setCompanyDropSide(null)
    const forest = dragForest.current
    const mode = dutyMapDropMode(forest, node.ref, getDropModeFromPointer(event.currentTarget, event))
    if (!mode) { dropPreview.set(null); return }
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'move'
    const previous = dropPreview.get()
    if (previous?.key === node.key && previous.mode === mode) return
    let label = mode === 'child' ? `移入 ${node.title}` : `插入 ${node.title} ${mode === 'before' ? '上方' : '下方'}`
    const departmentId = nodeDepartmentId(projection, node.ref)
    const destination = projection.departments.find(department => department.id === departmentId)
    if (destination && node.ref.kind !== 'department' && forest.some(ref => nodeDepartmentId(projection, ref) !== departmentId)) {
      label += ` · 移至 ${destination.name}`
    }
    dropPreview.set({ key: node.key, mode, label })
  }
  const leaveTopicDrop = (event: ReactDragEvent<HTMLDivElement>, key: string) => {
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
    if (dropPreview.get()?.key === key) dropPreview.set(null)
  }
  const dropTopic = (event: ReactDragEvent<HTMLDivElement>, node: DutyMapLayoutNode) => {
    if (!dragging || !projection || !onEdit) return
    event.preventDefault()
    event.stopPropagation()
    const forest = dragForest.current
    const dropTarget = dropPreview.get()
    const mode = dropTarget?.key === node.key
      ? dropTarget.mode
      : dutyMapDropMode(forest, node.ref, getDropModeFromPointer(event.currentTarget, event))
    const plan = mode && planDutyMapDrop(projection, forest, node, mode)
    clearDrag()
    if (!plan || !applyEdit({ type: 'batch', edits: plan.edits })) return
    // Keep keyboard shortcuts available without scrolling to the moved topic.
    pendingFocus.current = null
    viewport.current?.focus({ preventScroll: true })
    const { parent } = plan
    if (parent) {
      pendingSelection.current = { keys:forest.map(dutyMapTargetKey), primary:dutyMapTargetKey(dragging) }
      setCollapsedDepartments(ids => ids.filter(id => id !== parent.id))
      if (parent.kind === 'group' && context.level !== 'details') change({ selectedNode: dragging, expandedGroupIds: [...new Set([...context.expandedGroupIds, parent.id])] })
      else change({ selectedNode: dragging })
    }
  }
  const companySide = (event: ReactDragEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    return event.clientX < rect.left + rect.width / 2 ? 'left' : 'right'
  }
  const previewCompanyDrop = (event: ReactDragEvent<HTMLButtonElement>) => {
    if (!dragging || !onEdit) return
    dropPreview.set(null)
    if (dragging.kind !== 'department' || dragForest.current.some(ref => ref.kind !== 'department')) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    setCompanyDropSide(companySide(event))
  }
  const dropOnCompany = (event: ReactDragEvent<HTMLButtonElement>) => {
    if (!dragging || !onEdit) return
    const forest = dragForest.current
    const side = companySide(event)
    clearDrag()
    if (!forest.length || forest.some(ref => ref.kind !== 'department')) return
    event.preventDefault()
    applyEdit({ type: 'batch', edits: forest.map(ref => ({ type: 'place-department', departmentId: ref.id, side })) })
  }
  const onCanvasKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('input,textarea,select,[contenteditable=true]') || !layout) return
    canvas.onKeyDown(e)
    if (e.code === 'Space' || e.key === ' ') spaceHeld.current = true
    const modifier = e.ctrlKey || e.metaKey
    if (!modifier || ['f', '0', '+', '=', '-'].includes(e.key.toLowerCase())) e.stopPropagation()
    if (modifier && e.key.toLowerCase() === 'a') { e.preventDefault(); e.stopPropagation(); const keys = layout.nodes.map(n => n.key); selection.setSelection(keys,keys[0]); setSelectionCount(keys.length); if (layout.nodes[0]) change({selectedNode:layout.nodes[0].ref}); return }
    if (modifier && ['c','x','v'].includes(e.key.toLowerCase())) { e.stopPropagation(); return }
    if (modifier && e.key.toLowerCase() === 'f') { e.preventDefault(); setSearchOpen(true); return }
    if (modifier && (e.key === '+' || e.key === '=' || e.key === '-')) { e.preventDefault(); canvas.zoomBy(e.key === '-' ? -ZOOM_BUTTON_STEP : ZOOM_BUTTON_STEP); return }
    if (modifier && e.key === '0') { e.preventDefault(); canvas.zoomTo(1); return }
    if (e.key === 'Home') { e.preventDefault(); selectKey('company'); canvas.centerOn({ x: layout.company.x + layout.company.width / 2, y: layout.company.y + layout.company.height / 2 }); return }
    if (e.key === 'Escape') { e.preventDefault(); if (marquee.current) { cancelMarquee(true); return } selection.setSelection([]); setSelectionCount(0); setRelationshipSource(undefined); if (clipboard?.mode === 'cut') {setClipboard(null);setCutKeys([])} setMenu(null); setSearchOpen(false); setDetailOpen(false); setSelectedFinding(null); setCanvasSelection(null); change({ selectedNode: null }); viewport.current?.focus(); return }
    const node = layout.nodes.find(n => n.key === selectedKey)
    if (node && (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))) {
      e.preventDefault()
      const bounds = (e.target as HTMLElement).getBoundingClientRect()
      showMenu(node.key, bounds.left, bounds.bottom)
      return
    }
    const typing = onEdit && node && !editing && selection.getSelectedPlacementIds().length === 1 && relationshipSource === undefined && e.key !== ' ' && !['+','=','-','*','/'].includes(e.key) ? getMindMapTitleTyping(e.nativeEvent) : null
    if (typing && node) {
      if (typing.composing) flushSync(() => beginEdit(node.ref,'',false))
      else {e.preventDefault();beginEdit(node.ref,typing.text,false)}
      return
    }
    if (onEdit && node && e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault()
      const groupOf = (id: string) => projection?.map?.memberships.find(m => m.dutyId === id)?.groupId
      const flatDuty = context.level === 'duties' && node.ref.kind === 'duty'
      const owner = flatDuty ? groupOf(node.ref.id) : undefined
      const siblings = layout.nodes.filter(n => n.parentKey === node.parentKey && (!flatDuty || groupOf(n.ref.id) === owner) && (node.ref.kind !== 'department' || n.side === node.side)), index = siblings.findIndex(n => n.key === node.key)
      const before = e.key === 'ArrowUp' ? siblings[index-1] : index < siblings.length-1 ? siblings[index+2] : node
      if (e.key === 'ArrowUp' && index === 0 || before?.key === node.key) return
      if (node.ref.kind === 'department') applyEdit({type:'place-department',departmentId:node.ref.id,side:node.side,beforeId:before?.ref.id})
      else if (owner) applyEdit({ type: 'move', target: node.ref, parent: { kind: 'group', id: owner }, beforeId: before?.ref.id })
      else {const parent=layout.nodes.find(n => n.key === node.parentKey);if(parent)applyEdit({type:'move',target:node.ref,parent:parent.ref,beforeId:before?.ref.id})}
      pendingFocus.current=node.key;return
    }
    if (onEdit && node && !modifier) {
      if (e.key === 'F2') { e.preventDefault(); beginEdit(node.ref); return }
      if (e.key === 'Tab' || e.key === 'Enter') { e.preventDefault(); insertTopic(node.ref, e.key === 'Tab'); return }
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeTopic(node.ref); return }
    }
    if (e.key.startsWith('Arrow')) {
      e.preventDefault()
      const direction = e.key.slice(5).toLowerCase() as 'left' | 'right' | 'up' | 'down'
      if (node && direction === node.side && node.ref.kind !== 'duty' && !layout.nodes.some(n => n.parentKey === node.key)) {
        toggleNode(node.ref, true); return
      }
      selectKey(navigateDutyMap(layout.nodes, selectedKey ?? 'company', direction)); return
    }
    if ((e.key === '+' || e.key === '=') && node) { e.preventDefault(); toggleNode(node.ref, true) }
    if (e.key === '-' && node) { e.preventDefault(); toggleNode(node.ref, false) }
    if (e.key === '*') { e.preventDefault(); expandAll() }
    if (e.key === '/') { e.preventDefault(); collapseAll() }
    if (e.key === 'Enter' && node) { e.preventDefault(); openDetails(node.ref) }
  }
  const showMenu = (key: string, clientX: number, clientY: number) => {
    if (key !== 'company') { const node = layout?.nodes.find(n => n.key === key); if (node) { if (!selection.isNodeSelected(key)) selectNode(node.ref); else { selection.setPrimaryPlacementId(key); change({selectedNode:node.ref}) } } }
    const rect = viewport.current?.getBoundingClientRect()
    if (rect) setMenu({ key, x: Math.max(8, Math.min(clientX - rect.left, rect.width - 196)), y: Math.max(8, Math.min(clientY - rect.top, rect.height - 240)) })
  }
  const openMenu = (event: ReactMouseEvent, key: string) => {
    event.preventDefault()
    event.stopPropagation()
    showMenu(key, event.clientX, event.clientY)
  }
  const closeReview = () => {
    reviewController.current?.abort(); reviewController.current = null; requestLock.current = false
    setReviewing(false); setResult(null); setReviewError(false); setSelectedFinding(null); setFindingFilter('')
    const snapshot = restore.current; restore.current = null
    if (snapshot && snapshot.versionId === projection?.versionId) {
      onContextChange(snapshot.context); setCollapsedDepartments(snapshot.collapsed); setDetailOpen(snapshot.detailOpen)
      requestAnimationFrame(() => canvas.restore(snapshot.viewport))
    }
  }
  const runReview = async () => {
    if (!projection?.canReview || !projection.map || hasUnsavedChanges || requestLock.current) return
    requestLock.current = true
    const controller = new AbortController(); reviewController.current = controller
    const started = generation.current
    const input = { versionId: projection.versionId, expectedVersionRevision: projection.revision, chapterCatalogVersion: projection.chapterCatalogVersion, requestId: crypto.randomUUID() }
    setReviewing(true); setReviewError(false)
    const timeout = setTimeout(() => { controller.abort(); if (started === generation.current && reviewController.current === controller) { setReviewing(false); setReviewError(true); requestLock.current = false } }, 60_000)
    controller.signal.addEventListener('abort', () => clearTimeout(timeout), { once: true })
    try {
      const response = await dutyMapClient.review(input, controller.signal)
      if (controller.signal.aborted || started !== generation.current || latest.current.versionId !== versionId || latest.current.revision !== revision || reviewController.current !== controller) return
      validateDutyMapReview(response, input, projection)
      const before = latest.current.context
      restore.current = { versionId: projection.versionId, context: { ...before, expandedGroupIds: [...before.expandedGroupIds] }, viewport: canvas.snapshot(), collapsed: [...collapsedDepartments], detailOpen }
      setCollapsedDepartments([]); setDetailOpen(true); setResult(response); setSelectedFinding(response.findings[0]?.id ?? null); setFindingFilter('')
      latest.current.onContextChange(revealDutyMapFindings(projection, response.findings))
    } catch {
      if (!controller.signal.aborted && started === generation.current) setReviewError(true)
    } finally {
      clearTimeout(timeout)
      if (started === generation.current && reviewController.current === controller) { setReviewing(false); requestLock.current = false }
    }
  }

  const nodeFindings = new Map<string, typeof findings>()
  for (const finding of findings) for (const ref of projection ? dutyMapFindingRefs(projection, finding) : []) {
    const keys = new Set([dutyMapTargetKey(ref)])
    const group = projection?.map?.groups.find(g => ref.kind === 'group' ? g.id === ref.id : ref.kind === 'duty' && projection.map?.memberships.some(m => m.groupId === g.id && m.dutyId === ref.id))
    if (group) { keys.add('group:' + group.id); keys.add('department:' + group.departmentId) }
    for (const key of keys) { const existing = nodeFindings.get(key) ?? []; if (!existing.some(f => f.id === finding.id)) nodeFindings.set(key, [...existing, finding]) }
  }
  const selected = context.selectedNode
  const selectedTitle = projection && selected ? nodeTitle(projection, selected) : null
  const selectedDuty = selected?.kind === 'duty' ? projection?.duties.find(d => d.id === selected.id) : null
  const openPositionEditor = (dutyId: string, lane?: DutyConfigurationExactLane) => {
    setPositionLane(lane)
    setPositionDutyId(dutyId)
  }
  const positionActions = selectedDuty && positionState && <>
    <DutyMapPositionSummary state={positionState} dutyId={selectedDuty.id}
      onSelectLane={onPositionCommand ? lane => openPositionEditor(selectedDuty.id, lane) : undefined} />
    {!onPositionCommand && onOpenDraftWorkspace && <button type="button" onClick={() => void openDraftWorkspace(selectedDuty.id)}>在草稿中配置</button>}
  </>
  const membership = selectedDuty ? projection?.map?.memberships.find(m => m.dutyId === selectedDuty.id) : null
  const shownFinding = findings.find(f => f.id === selectedFinding)
  const flywheels = projection?.map?.flywheels.filter(f => context.flywheelIds.includes(f.id)) ?? []
  const crossDepartment = flywheels.filter(f => f.presentation === 'cross-department')
  const targetFlywheel = crossDepartment.length === 1 ? crossDepartment[0] : crossDepartment.find(f => f.id === creationFlywheel)
  useEffect(() => { setRelationshipSource(undefined); setCreationFlywheel('') }, [context.flywheelIds.join('|')])
  useEffect(() => { setExpandedCycleId(null) }, [projection?.versionId, context.flywheelIds.join('|'), context.showFlywheelText])
  useEffect(() => {
    if (!expandedCycleId) return
    const outside = (event: PointerEvent) => { if (!(event.target as Element).closest('.duty-mind-map__cycle')) setExpandedCycleId(null) }
    window.addEventListener('pointerdown', outside, true)
    return () => window.removeEventListener('pointerdown', outside, true)
  }, [expandedCycleId])
  const filterableMethods = projection ? projection.methods.filter(method => projection.map?.methodLinks.some(link => link.methodId === method.id)) : []
  const levelIds = context.level === 'details' ? ['groups', 'duties'] : context.level === 'departments' ? [] : [context.level]
  const filterGroups = {
    department: { label: '部門', empty: '全部部門', ids: context.departmentIds, options: (projection?.departments ?? []).map(d => ({ id: d.id, label: d.name })) },
    level: { label: '職掌', empty: '收合職掌', ids: levelIds, options: [{ id: 'groups', label: '職掌大項' }, { id: 'duties', label: '細部職掌' }] },
    flywheel: { label: '飛輪', empty: '隱藏飛輪', ids: context.flywheelIds, options: (projection?.map?.flywheels ?? []).map(f => ({ id: f.id, label: f.title })) },
    method: { label: '管理辦法', empty: '全部辦法', ids: context.methodIds, options: filterableMethods.map(m => ({ id: m.id, label: dutyMapMethodLabel(m) })) },
  }
  const categories = ['department', 'level', 'flywheel', 'method'] as const
  type ChoiceGroup = typeof categories[number]
  function chooseFilter(category: ChoiceGroup, ids: string[]) {
    if (category === 'level') {
      setCollapsedDepartments([])
      change({ level: ids.length === 2 ? 'details' : ids.includes('groups') ? 'groups' : ids.includes('duties') ? 'duties' : 'departments', expandedGroupIds: [] })
    } else change({ [category + 'Ids']: ids })
  }
  const activeGroup = filterCategory && filterCategory !== 'chapter' ? filterGroups[filterCategory] : null
  const selectedNames = (category: ChoiceGroup) => filterGroups[category].options.filter(o => filterGroups[category].ids.includes(o.id)).map(o => o.label)
  const toggleChapter = (id: string) => change({ chapterIds: toggleChoice(context.chapterIds, id) })
  const tags = (target: DutyMapTarget) => {
    if (!projection) return null
    const links = context.showChapters ? dutyMapChapterLinks(projection, target, target.kind === 'group') : []
    const unique = links.filter((link, index) => links.findIndex(l => l.chapterId === link.chapterId && l.kind === link.kind) === index)
    const readable = context.showMethods ? getDutyMapMethods(projection, target) : []
    if (!unique.length && !readable.length) return null
    return <div className="duty-mind-map__tags" onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation() }}>{unique.map(link => {
      const chapter = projection.chapters.find(c => c.chapterId === link.chapterId)
      return chapter ? <button type="button" key={link.chapterId + link.kind} className="duty-mind-map__tag" aria-label={`${link.kind === 'collaboration' ? '跨章交接：' : '主要歸章：'}${chapter.displayName}`} title={chapter.displayName + (link.explanation ? ' · ' + link.explanation : '')} aria-pressed={context.chapterIds.includes(chapter.chapterId)} onClick={() => toggleChapter(chapter.chapterId)}>{link.kind === 'collaboration' ? '↗ ' : ''}{dutyChapterShortName(chapter.chapterId, chapter.displayName)}</button> : null
    })}{readable.map(method => <button key={`method:${method.id}`} type="button" className="duty-mind-map__method" aria-label={`開啟管理辦法：${dutyMapMethodLabel(method)}`} onClick={() => void openMethod(method.id)}>{dutyMapMethodLabel(method)}</button>)}</div>
  }
  const methods = (target: DutyMapTarget, label: string) => {
    if (!projection) return null
    const readable = getDutyMapMethods(projection, target)
    return <section className="duty-mind-map__methods" aria-label={label}><h4>{label}</h4>{readable.length ? <ul>{readable.map(method => <li key={method.id}><button type="button" onClick={() => void openMethod(method.id)}>{dutyMapMethodLabel(method)}</button></li>)}</ul> : <p>目前沒有可供閱讀的明確對應辦法</p>}</section>
  }
  const showHeaderActions = Boolean((projection?.canReview && projection.map && !activeResult) || activeResult || reviewing)
  const activeFilterCount = [
    context.departmentIds.length, context.flywheelIds.length, context.chapterIds.length, context.methodIds.length,
    context.level !== DEFAULT_DUTY_MAP_VIEW.level, context.showMethods !== DEFAULT_DUTY_MAP_VIEW.showMethods,
    context.showChapters !== DEFAULT_DUTY_MAP_VIEW.showChapters,
    context.showFlywheelText === false,
  ].filter(Boolean).length
  const canResetView = activeFilterCount > 0 || context.expandedGroupIds.length > 0 || collapsedDepartments.length > 0 || Boolean(context.selectedNode) || Boolean(canvasSelection) || selectionCount > 0 || relationshipSource !== undefined
  const chapterNames = projection?.chapters.filter(c => context.chapterIds.includes(c.chapterId)).map(c => c.displayName) ?? []
  const selectedChapter = chapterNames.length > 1 ? chapterNames.length + ' 項' : chapterNames[0]
  const emptyConditions = [...selectedNames('department'), ...chapterNames, ...selectedNames('method')]

  useLayoutEffect(() => {
    const root = rootElement.current
    const toolbar = root?.querySelector<HTMLElement>('.duty-workspace-toolbar')
    const tabs = toolbar?.querySelector<HTMLElement>('.duty-workspace-tabs')
    const tools = toolbar?.querySelector<HTMLElement>('.duty-mind-map__tools')
    if (!root || !toolbar || !tabs || isFullscreen) return
    const measure = () => {
      if (!root.clientWidth || document.fullscreenElement === root) return
      // Remember the unshrunk inline width while the same controls live in the
      // compact popover. Its wrapped width must not trigger a resize loop.
      if (!compact && tools?.offsetWidth) inlineFilterWidth.current = tools.offsetWidth
      const px = (value: string) => parseFloat(value) || 0
      const style = getComputedStyle(toolbar), tabStyle = getComputedStyle(tabs)
      const tabWidth = [...tabs.children].reduce((sum, child) => sum + (child as HTMLElement).offsetWidth, 0)
        + Math.max(0, tabs.children.length - 1) * px(tabStyle.columnGap)
      const actionsWidth = [...toolbar.children].filter(child => child !== tabs && !child.matches('details'))
        .reduce((sum, child) => sum + (child as HTMLElement).offsetWidth, 0)
      const needed = inlineFilterWidth.current ? inlineFilterWidth.current + tabWidth + actionsWidth
        + px(style.paddingLeft) + px(style.paddingRight) + Math.max(0, toolbar.children.length - 1) * px(style.columnGap) : 1080
      setCompact(root.clientWidth < Math.ceil(needed))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure); return () => window.removeEventListener('resize', measure)
    }
    const observer = new ResizeObserver(measure)
    for (const element of [root, tabs, tools, ...toolbar.children]) if (element) observer.observe(element)
    return () => observer.disconnect()
  }, [compact, isFullscreen, Boolean(projection?.map), canResetView, selectedChapter, showHeaderActions, reviewing, Boolean(activeResult), Boolean(onOpenDraftWorkspace), Boolean(onEdit)])

  const errorBanner = editError && <p role="alert" className="duty-mind-map__error">{editError}<button type="button" aria-label="關閉編輯提示" onClick={() => setEditError(null)}>×</button></p>
  const fullscreenButton = <button ref={fullscreenToggle} type="button" aria-label={isFullscreen ? '離開全螢幕' : '畫布全螢幕'} title={isFullscreen ? '離開全螢幕（Esc）' : '畫布全螢幕'} onClick={() => void toggleFullscreen()}>{isFullscreen ? <Shrink size={16} /> : <Expand size={16} />}</button>
  const clearFiltersButton = projection?.map && canResetView && <button type="button" className="duty-mind-map__reset" aria-label="清除篩選" onClick={clear}>清除</button>
  const directorySearch = <form className="duty-mind-map__directory-search" role="search" onSubmit={event => { event.preventDefault(); revealSearch(searchIndex + 1) }}>
    <input type="search" aria-label="搜尋全部部門與職掌" placeholder="搜尋職掌" value={query} onChange={e => { setQuery(e.target.value); setSearchIndex(-1) }} />
    <button type="submit" disabled={!searchResults.length}>下一個搜尋結果</button>
    {query && <output aria-live="polite">{searchResults.length} 筆</output>}
  </form>
  return <section ref={rootElement} data-canvas-overlay-host="" className={`duty-mind-map${compactFilters ? ' is-compact' : ''}`} aria-label="部門職掌與管理辦法心智圖" onKeyDownCapture={event => {
    if (event.key === 'Escape' && filterCategory && filtersRef.current?.contains(event.target as Node)) {
      event.preventDefault(); event.stopPropagation()
      filtersRef.current.querySelector<HTMLElement>(`[aria-label="${filterNames[filterCategory]}"]`)?.focus()
      setFilterCategory(null)
      return
    }
    if (!isFullscreen || event.key !== 'Escape' || event.defaultPrevented || (event.target as Element).closest('input,textarea,[contenteditable=true],[role=menu],[role=dialog]')) return
    event.preventDefault(); event.stopPropagation()
    if (filtersOpen) {
      setFiltersOpen(false)
      filtersRef.current?.querySelector('summary')?.focus()
    } else void toggleFullscreen()
  }}>
    <DutyPlanningTabs view="map" onNavigate={onNavigate}>
      {(onReturnToComparison || onCompare) && <button type="button" onClick={onReturnToComparison ?? onCompare}>{onReturnToComparison ? '返回差異清單' : '比較'}</button>}
      {projection?.map && <details ref={filtersRef} className="duty-mind-map__filters" open={!compactFilters || filtersOpen || filterCategory !== null} onToggle={event => { if (compactFilters) setFiltersOpen(event.currentTarget.open); if (!event.currentTarget.open) setFilterCategory(null) }}>
        <summary aria-label={activeFilterCount ? `關係圖篩選，已套用${activeFilterCount}項` : '關係圖篩選'}>篩選{activeFilterCount > 0 && <span className="duty-mind-map__filter-count" aria-hidden="true">{activeFilterCount}</span>}</summary>
        <div className="duty-mind-map__filter-content">
          <div className="duty-mind-map__tools" aria-label="關係圖篩選">
            {categories.map(key => {
              const group = filterGroups[key], names = selectedNames(key)
              const summary = names.length > 1 ? names.length + ' 項' : names[0] ?? group.empty
              return <button type="button" key={key} className="duty-mind-map__filter-trigger" aria-label={filterNames[key]}
                aria-expanded={filterCategory === key} aria-controls={namespace + '-filter-choices'} title={names.join('、') || group.empty}
                onClick={() => setFilterCategory(filterCategory === key ? null : key)}>{group.label} · <span>{summary}</span></button>
            })}
            <label><input type="checkbox" checked={context.showChapters} onChange={e => change({ showChapters: e.target.checked })} />章節標記</label>
            <label><input type="checkbox" checked={context.showMethods} onChange={e => change({ showMethods: e.target.checked })} />辦法標記</label>
            <label><input type="checkbox" aria-label="顯示飛輪文字" checked={context.showFlywheelText !== false} onChange={e => change({ showFlywheelText: e.target.checked })} />飛輪文字</label>
            <button type="button" className="duty-mind-map__chapter-toggle" aria-label="四部十二章篩選" aria-expanded={filterCategory === 'chapter'} aria-controls={`${namespace}-chapter-filters`} onClick={() => setFilterCategory(filterCategory === 'chapter' ? null : 'chapter')}>章節{selectedChapter && <span> · {selectedChapter}</span>}</button>
            {isFullscreen && clearFiltersButton}
            {showHeaderActions && <div className="duty-mind-map__review-actions">
              {projection.canReview && projection.map && !activeResult && <button type="button" className="duty-mind-map__review" disabled={reviewing || hasUnsavedChanges} title={hasUnsavedChanges ? '請先儲存目前版本再盤點' : undefined} onClick={runReview}>{reviewing ? <><InlineSpinner />AI 盤點中…</> : '請 AI 盤點'}</button>}
              {(activeResult || reviewing) && <button type="button" onClick={closeReview}>{reviewing ? '取消盤點' : '關閉 AI 結果'}</button>}
            </div>}
          </div>
          {activeGroup && filterCategory && filterCategory !== 'chapter' && <div id={namespace + '-filter-choices'} className="duty-mind-map__choices" role="group" aria-label={activeGroup.label + '選項'}>
            <button type="button" value="" aria-pressed={!activeGroup.ids.length} onClick={() => chooseFilter(filterCategory, [])}>{activeGroup.empty}</button>
            {filterCategory === 'flywheel' && <button type="button" aria-pressed={!!activeGroup.options.length && activeGroup.ids.length === activeGroup.options.length}
              onClick={() => chooseFilter('flywheel', activeGroup.options.map(o => o.id))}>全部飛輪</button>}
            {activeGroup.options.map(option => <button key={option.id} value={option.id} type="button" aria-pressed={activeGroup.ids.includes(option.id)}
              onClick={() => chooseFilter(filterCategory, toggleChoice(activeGroup.ids, option.id))}>{option.label}</button>)}
          </div>}
          <nav id={`${namespace}-chapter-filters`} className="duty-mind-map__chapters" aria-label="四部十二章篩選" hidden={filterCategory !== 'chapter'}>
            <button type="button" className="duty-mind-map__all-chapters" aria-pressed={!context.chapterIds.length} onClick={() => change({ chapterIds: [] })}>全部章節</button>
            {[...new Set(projection.chapters.map(c => c.groupId))].map(groupId => <section key={groupId} aria-label={projection.chapters.find(c => c.groupId === groupId)!.groupName}><h3>{projection.chapters.find(c => c.groupId === groupId)!.groupName}</h3>{projection.chapters.filter(c => c.groupId === groupId).sort((a, b) => a.sortOrder - b.sortOrder).map(chapter => {
            const marked = findings.filter(f => f.chapterIds.includes(chapter.chapterId))
            return <div key={chapter.chapterId} className="duty-mind-map__chapter-row"><button type="button" aria-pressed={context.chapterIds.includes(chapter.chapterId)} onClick={() => toggleChapter(chapter.chapterId)}>{chapter.displayName}</button>{!!marked.length && <button type="button" className="duty-mind-map__ai-mark" aria-label={`AI 盤點：${chapter.displayName}`} onClick={() => showFinding(marked[0])}>AI {marked.length}</button>}</div>
          })}</section>)}</nav>
        </div>
      </details>}
      {isFullscreen ? fullscreenButton : clearFiltersButton}
      {projection?.map && !onEdit && onOpenDraftWorkspace && <button type="button" className="duty-mind-map__edit-draft" onClick={() => void openDraftWorkspace()}>草稿編輯</button>}
    </DutyPlanningTabs>
    {navigationNotice && <p role="status">{navigationNotice}</p>}
    {interrupted && <div role="alert">{interrupted}，請保留目前輸入。<button type="button" onClick={() => setRetry(n => n + 1)}>重試讀取</button></div>}
    {loadError ? <div role="alert" className="duty-mind-map__empty">職掌關係圖讀取失敗<button type="button" onClick={() => setRetry(n => n + 1)}>重新載入</button></div> : !projection ? interrupted ? null : <p role="status"><InlineSpinner />正在載入職掌關係圖…</p> : !projection.map ? <div className="duty-mind-map__empty"><p>此版本尚未建立部門職掌對應</p>{!!projection.duties.length && directorySearch}{onCreateDraft && <button type="button" disabled={creating} onClick={async () => { setCreating(true); setCreateError(null); try { await onCreateDraft() } catch (error) { setCreateError(error instanceof DutyMapSeedConflict ? error.message : '草稿建立結果未確認，請重新載入版本清單') } finally { setCreating(false) } }}>{creating ? <><InlineSpinner />建立中…</> : '建立職掌規劃草稿'}</button>}{createError && <p role="alert">{createError}</p>}</div> : <>
      {errorBanner}
      {reviewError && <p role="alert" className="duty-mind-map__error">本次 AI 盤點未完成</p>}
      {reviewing && <p role="status" className="duty-mind-map__status"><InlineSpinner />正在盤點此版本的全公司職掌</p>}
      {activeResult && <section className="duty-mind-map__results" aria-label="本次 AI 盤點"><strong>AI 盤點 · 全公司 · {activeResult.versionKind === 'draft' ? '草稿' : '現行版'} · {activeResult.versionName}</strong>{activeResult.findings.length ? <><label>本次發現<select aria-label="篩選 AI 盤點結果" value={findingFilter} onChange={e => { setFindingFilter(e.target.value as DutyMapFindingKind | ''); setSelectedFinding(null) }}><option value="">全部發現</option>{Object.entries(findingNames).map(([kind, name]) => <option key={kind} value={kind}>{name}</option>)}</select></label><div className="duty-mind-map__findings">{findings.map(f => <button type="button" key={f.id} aria-pressed={f.id === selectedFinding} onClick={() => showFinding(f)}>{findingNames[f.kind]} · {f.summary}</button>)}</div>{!findings.length && <p>本次沒有此類發現</p>}</> : <p>本次 AI 未提出發現</p>}</section>}
      {layout && !layout.nodes.length ? <div className="duty-mind-map__empty" role="status"><p>沒有符合{emptyConditions.map(name => `「${name}」`).join('、')}的職掌</p><button type="button" onClick={clear}>清除條件</button>{directorySearch}</div> : layout && <div className="duty-mind-map__reading">
        <div className="duty-mind-map__canvas-column">
          <div className="duty-mind-map__canvas-shell" data-canvas-overlay-host="">
          <div ref={viewport} className={`duty-mind-map__viewport${canvas.isPanning ? ' is-panning' : ''}`} tabIndex={0} role="region" aria-label="職掌圖畫布，可捲動或拖曳平移" onPointerDown={startPointer} onPointerMove={movePointer} onPointerUp={e => endPointer(e)} onPointerCancel={e => endPointer(e,true)} onLostPointerCapture={e => endPointer(e,true)} onWheelCapture={() => cancelMarquee(true)} onAuxClick={e => { if (e.button === 1) e.preventDefault() }} onKeyDown={onCanvasKeyDown} onCopy={e => {if (!(e.target as Element).closest('input,textarea,[contenteditable=true]')) captureClipboard('copy',e)}} onCut={e => {if (!(e.target as Element).closest('input,textarea,[contenteditable=true]')) captureClipboard('cut',e)}} onPaste={e => {if (!(e.target as Element).closest('input,textarea,[contenteditable=true]') && onEdit) {e.preventDefault();pasteValue(e.clipboardData.getData('text/plain'))}}} onClick={e => { if (suppressMarqueeClick.current) { suppressMarqueeClick.current = false; e.preventDefault(); return } if (!(e.target as Element).closest('button,[data-duty-map-node],[data-duty-map-company]')) { selection.setSelection([]); setSelectionCount(0); setCanvasSelection(null); setDetailOpen(false); change({ selectedNode: null }) } }} onContextMenu={e => openMenu(e, 'company')}>
            <div ref={canvas.stageRef} className="duty-mind-map__stage" style={canvas.stageStyle}><div ref={canvas.sceneRef} role="tree" aria-label="部門職掌心智圖" className="duty-mind-map__scene" style={{ width: layout.width, height: layout.height, ...canvas.sceneStyle }}>
              <svg width={layout.width} height={layout.height} className="duty-mind-map__lines" aria-hidden="true"><defs>{Object.entries(DUTY_MAP_COLORS).map(([name, color]) => <marker key={name} id={`${namespace}-${name}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="2.8" markerHeight="2.8" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill={color} /></marker>)}</defs>{layout.branches.map((d, i) => <path key={i} d={d} className="duty-mind-map__branch-line" />)}</svg>
              <button type="button" role="treeitem" aria-level={1} aria-selected={selectedKey === 'company'} data-duty-map-company data-side-drop={companyDropSide ?? undefined} className={`duty-mind-map__company${selectedKey === 'company' ? ' is-selected' : ''}`} style={rectStyle(layout.company)} onDragOver={previewCompanyDrop} onDrop={dropOnCompany} onDragLeave={() => setCompanyDropSide(null)} onClick={() => selectKey('company')} onDoubleClick={() => { canvas.centerOn({ x: layout.company.x + layout.company.width / 2, y: layout.company.y + layout.company.height / 2 }); canvas.zoomTo(1) }}>{projection.map.companyName}</button>
              {layout.nodes.map(node => {
                const marked = nodeFindings.get(node.key) ?? []
                const emphasized = shownFinding && marked.some(f => f.id === shownFinding.id)
                const dutyDescription = node.ref.kind === 'duty'
                  ? projection.duties.find(duty => duty.id === node.ref.id)?.description?.trim()
                  : undefined
                const descriptionTooltipId = `${namespace}-duty-description-${node.ref.id}`
                const expanded = node.ref.kind === 'department' ? context.level !== 'departments' && !collapsedDepartments.includes(node.ref.id) : node.expanded
                const childCount = node.ref.kind === 'department' ? projection.map!.groups.filter(g => g.departmentId === node.ref.id).length : node.ref.kind === 'group' ? projection.map!.memberships.filter(m => m.groupId === node.ref.id).length : 0
                const titleEdit = onEdit && editing && dutyMapTargetKey(editing.target) === node.key ? editing : null
                return <DutyMapSelectableNode key={node.key} selection={selection} preview={dropPreview} nodeKey={node.key} data-duty-map-node={node.key} data-parent-key={node.parentKey} data-side={node.side} className={`duty-mind-map__node duty-mind-map__node--${node.ref.kind}${dutyDescription ? ' has-description' : ''}${emphasized ? ' is-finding' : ''}${cutKeys.includes(node.key) ? ' is-cut' : ''}${relationshipSource === node.ref.id ? ' is-relationship-source' : ''}${dragging && dutyMapTargetKey(dragging) === node.key ? ' is-dragging' : ''}${query.trim() && node.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()) ? ' is-search-match' : ''}`} style={rectStyle(node)} draggable={!!onEdit && !editing} onDragStart={event => startTopicDrag(event, node)} onDragEnd={clearDrag} onDragOver={event => previewTopicDrop(event, node)} onDragLeave={event => leaveTopicDrop(event, node.key)} onDrop={event => dropTopic(event, node)} onContextMenu={e => openMenu(e, node.key)}>{selected => <>
                  <span className="duty-mind-map__title-slot" style={{ width: node.titleWidth }}>
                    <button
                      type="button"
                      role="treeitem"
                      aria-level={node.ref.kind === 'department' ? 2 : node.parentKey.startsWith('department:') ? 3 : 4}
                      className="duty-mind-map__node-title"
                      tabIndex={selected && !titleEdit ? 0 : -1}
                      aria-hidden={titleEdit ? true : undefined}
                      aria-expanded={childCount ? expanded : undefined}
                      aria-selected={selected}
                      aria-pressed={selected}
                      onClick={event => selectNode(node.ref, false, event)}
                      onDoubleClick={() => onEdit ? beginEdit(node.ref) : openDetails(node.ref)}
                    >{node.title}</button>
                    {titleEdit && <input
                      className="duty-mind-map__title-input"
                      aria-label="編輯職掌名稱"
                      defaultValue={draftTitle.current}
                      onInput={event => { draftTitle.current = event.currentTarget.value }}
                      autoFocus={!returnFocus.current}
                      ref={element => {
                        if (!element || element.dataset.initialized) return
                        element.dataset.initialized = 'true'
                        if (titleEdit.selectAll !== false) element.select()
                        else element.setSelectionRange(element.value.length, element.value.length)
                      }}
                      onBlur={event => {
                        if (!document.hidden && !event.currentTarget.closest('[hidden],[inert]')) commitTitle(event.currentTarget.value)
                      }}
                      onKeyDown={event => {
                        event.stopPropagation()
                        if (event.nativeEvent.isComposing) return
                        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
                          event.preventDefault()
                          pendingSave.current = true
                          if (!commitTitle(event.currentTarget.value)) pendingSave.current = false
                        } else if (event.key === 'Escape') {
                          editSession.current = null
                          setEditing(null)
                          pendingFocus.current = node.key
                        } else if (event.key === 'Enter' || event.key === 'Tab') {
                          event.preventDefault()
                          commitTitle(event.currentTarget.value)
                        }
                      }}
                    />}
                  </span>
                  {node.ref.kind !== 'department' && tags(node.ref as DutyMapTarget)}
                  {dutyDescription && <>
                    <button
                      type="button"
                      className="duty-mind-map__description-help"
                      aria-label={`查看職掌說明：${node.title}`}
                      aria-describedby={descriptionTooltipId}
                      onClick={event => event.stopPropagation()}
                      onDoubleClick={event => event.stopPropagation()}
                    >?</button>
                    <span id={descriptionTooltipId} className="duty-mind-map__description-tooltip" role="tooltip">{dutyDescription}</span>
                  </>}
                  {!!childCount && <button type="button" className="duty-mind-map__fold" aria-label={`${expanded ? '收合' : '展開'}${node.title}`} aria-expanded={expanded} onClick={() => toggleNode(node.ref)}>{expanded ? <Minus size={12} aria-hidden="true" /> : childCount}</button>}
                  {!!marked.length && <button type="button" className="duty-mind-map__ai-mark" aria-label={`AI 盤點：${node.title}`} onClick={() => showFinding(marked[0], node.ref)}>AI {marked.length}</button>}
                </>}</DutyMapSelectableNode>
              })}
              {crossDepartment.map(flywheel => <DutyMapRelationshipLayer key={flywheel.id} layout={layout} projection={projection} flywheel={flywheel} editable={!!onEdit} showLabels={context.showFlywheelText !== false} onCommit={applyEdit} onSave={onSave} viewportRef={viewport} sceneRef={canvas.sceneRef} scale={canvas.scale} namespace={namespace} onSelect={() => { setMenu(null); selection.setSelection([]); setSelectionCount(0); setCanvasSelection(null); setDetailOpen(false); change({selectedNode:null}) }} />)}
              {context.showFlywheelText !== false && flywheels.filter(f => f.presentation === 'department-cycle').map(currentFlywheel => {
                const cycle = layout.cycles.find(c => c.flywheelId === currentFlywheel.id)
                const expanded = expandedCycleId === currentFlywheel.id
                return cycle ? <button key={currentFlywheel.id} type="button" className={`duty-mind-map__cycle${expanded ? ' is-expanded' : ''}`} aria-label={currentFlywheel.title} aria-expanded={expanded} onClick={() => setExpandedCycleId(expanded ? null : currentFlywheel.id)} onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') setExpandedCycleId(null) }} onWheelCapture={event => { if (!event.ctrlKey && !event.metaKey && event.currentTarget.scrollHeight > event.currentTarget.clientHeight) event.stopPropagation() }} style={{ left: cycle.x, top: cycle.y, width: expanded ? 270 : cycle.width, color: DUTY_MAP_COLORS[currentFlywheel.colorKey] }}><strong>{currentFlywheel.title}</strong>{expanded && <p>{currentFlywheel.steps.join(' → ')} → {currentFlywheel.steps[0]}</p>}</button> : null
              })}
            </div></div>
          </div>
          <div ref={marqueeOverlay} className="duty-mind-map__marquee" aria-hidden="true" />
          <DutyMapDropPreview store={dropPreview} companySide={companyDropSide} />
          {selectionCount > 1 && <output className="duty-mind-map__selection-count" aria-live="polite">{selectionCount} 個主題</output>}
          <div className="duty-mind-map__canvas-top-actions">
            <button type="button" aria-label={pointerTool === 'select' ? '平移工具' : '框選工具'} title={pointerTool === 'select' ? '切換平移工具；Space 可暫時平移' : '切換框選工具'} onClick={() => setPointerTool(tool => tool === 'select' ? 'pan' : 'select')}>{pointerTool === 'select' ? <Hand size={16} /> : <MousePointer2 size={16} />}</button>
            {onEdit && relationshipSource !== undefined && crossDepartment.length > 1 && <select aria-label="新增關係所屬飛輪" value={creationFlywheel} onChange={e => { setCreationFlywheel(e.target.value); setRelationshipSource(null) }}>
              <option value="">選擇關係所屬飛輪</option>{crossDepartment.map(f => <option key={f.id} value={f.id}>{f.title}</option>)}
            </select>}
            {onEdit && crossDepartment.length > 0 && <button type="button" aria-label="新增飛輪關聯線" title={relationshipSource === undefined ? '選擇起點及終點部門' : relationshipSource ? '選擇交付的終點部門；Escape 取消' : '選擇交付的起點部門；Escape 取消'} aria-pressed={relationshipSource !== undefined} onClick={() => setRelationshipSource(source => source === undefined ? null : undefined)}><GitBranchPlus size={16} /></button>}
            <button type="button" aria-label="搜尋職掌" title="搜尋職掌（Ctrl+F）" onClick={() => setSearchOpen(open => !open)}><Search size={16} /></button>
            {selected && <button type="button" aria-label="開啟職掌明細" title="職掌明細（Enter）" aria-pressed={detailOpen} onClick={() => setDetailOpen(open => !open)}><Info size={16} /></button>}
            {!isFullscreen && fullscreenButton}
          </div>
          {searchOpen && <div className="duty-mind-map__search" role="search" onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') { setSearchOpen(false); viewport.current?.focus() } }}>
            <Search size={15} aria-hidden="true" /><input ref={searchInput} aria-label="搜尋全部部門與職掌" placeholder="搜尋部門與職掌" value={query} onChange={e => { setQuery(e.target.value); setSearchIndex(-1) }} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); revealSearch(searchIndex < 0 ? (e.shiftKey ? searchResults.length - 1 : 0) : searchIndex + (e.shiftKey ? -1 : 1)) } }} />
            <output aria-live="polite">{query ? searchResults.length ? `${Math.max(0, searchIndex + 1)}/${searchResults.length}` : '0/0' : ''}</output>
            <button type="button" aria-label="上一個搜尋結果" disabled={!searchResults.length} onClick={() => revealSearch(searchIndex - 1)}><ChevronLeft size={15} /></button><button type="button" aria-label="下一個搜尋結果" disabled={!searchResults.length} onClick={() => revealSearch(searchIndex + 1)}><ChevronRight size={15} /></button><button type="button" aria-label="關閉搜尋" onClick={() => setSearchOpen(false)}><X size={15} /></button>
          </div>}
          <div className="duty-mind-map__zoom" aria-label="畫布控制"><button type="button" title="全圖" aria-label="全圖" onClick={canvas.fit}><Maximize size={15} /></button><button type="button" title="聚焦選定主題" aria-label="聚焦選定主題" onClick={focusSelected}><Focus size={15} /></button><span className="duty-mind-map__control-separator" /><button type="button" aria-label="縮小關係圖" onClick={() => canvas.zoomBy(-ZOOM_BUTTON_STEP)}><Minus size={15} /></button><button type="button" aria-label="100%" title="實際大小（Ctrl+0）" onClick={() => canvas.zoomTo(1)}><output aria-label="縮放比例">{getZoomPercentText(canvas.scale)}</output></button><button type="button" aria-label="放大關係圖" onClick={() => canvas.zoomBy(ZOOM_BUTTON_STEP)}><Plus size={15} /></button></div>
          {menu && <div className="duty-mind-map__context-menu" role="menu" aria-label="心智圖操作" style={{ left: menu.x, top: menu.y }} onPointerDown={e => e.stopPropagation()} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') { setMenu(null); viewport.current?.focus() } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) { e.preventDefault(); const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role=menuitem]')]; const i = items.indexOf(document.activeElement as HTMLButtonElement); items[e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus() } }}>
            {menu.key.startsWith('duty:') && onPositionCommand && positionState && <button type="button" role="menuitem" onClick={() => { openPositionEditor(menu.key.slice(5)); setMenu(null) }}>配置職位…</button>}
            {(selected || selectedKey === 'company') && <button type="button" role="menuitem" onClick={() => captureClipboard('copy')}><Copy size={15} />複製<span>Ctrl+C</span></button>}
            {selected && onEdit && <button type="button" role="menuitem" onClick={() => captureClipboard('cut')}><Scissors size={15} />剪下<span>Ctrl+X</span></button>}
            {onEdit && <button type="button" role="menuitem" onClick={() => {void pasteFromMenu()}}><ClipboardPaste size={15} />貼上<span>Ctrl+V</span></button>}
            {selected && onEdit && <><button type="button" role="menuitem" onClick={() => beginEdit(selected)}>重新命名<span>F2</span></button><button type="button" role="menuitem" onClick={() => { insertTopic(selected, true); setMenu(null) }}>新增子職掌<span>Tab</span></button>{selected.kind !== 'department' && <button type="button" role="menuitem" onClick={() => { insertTopic(selected, false); setMenu(null) }}>新增同層職掌<span>Enter</span></button>}{selected.kind !== 'department' && <button type="button" role="menuitem" onClick={() => removeTopic(selected)}>刪除職掌<span>Delete</span></button>}</>}
            {selected && <><button type="button" role="menuitem" onClick={() => { openDetails(selected); setMenu(null) }}><Info size={15} />職掌明細<span>Enter</span></button><button type="button" role="menuitem" onClick={() => { toggleNode(selected); setMenu(null) }}><ListTree size={15} />展開／收合分支</button></>}
            <button type="button" role="menuitem" onClick={() => { focusSelected(); setMenu(null) }}><Focus size={15} />聚焦主題</button><button type="button" role="menuitem" onClick={() => { expandAll(); setMenu(null) }}>展開全部<span>*</span></button><button type="button" role="menuitem" onClick={() => { collapseAll(); setMenu(null) }}>收合全部<span>/</span></button><button type="button" role="menuitem" onClick={() => { canvas.fit(); setMenu(null) }}><Maximize size={15} />全圖</button>
          </div>}
          </div>
        </div>
        {((detailOpen && selectedTitle) || shownFinding) && <aside className="duty-mind-map__detail" aria-label="職掌與盤點明細">
          {shownFinding && <section aria-label="AI 盤點理由"><h3>AI 盤點 · {findingNames[shownFinding.kind]}</h3><strong>{shownFinding.summary}</strong><ul>{dutyMapFindingRefs(projection, shownFinding).map(ref => <li key={dutyMapTargetKey(ref)}>{nodePath(projection, ref)}{ref.kind !== 'department' && <ul aria-label="已登錄章節對應">{dutyMapChapterLinks(projection, ref as DutyMapTarget, ref.kind === 'group').map(link => <li key={link.id}>{link.kind === 'collaboration' ? '跨章交接' : '主要歸章'}：{projection.chapters.find(c => c.chapterId === link.chapterId)?.displayName}{link.explanation ? ` · ${link.explanation}` : ''}</li>)}</ul>}</li>)}{shownFinding.chapterIds.map(id => <li key={id}>{projection.chapters.find(c => c.chapterId === id)?.displayName}</li>)}</ul><dl><dt>已登錄事實</dt><dd>{shownFinding.observed}</dd><dt>建議</dt><dd>{shownFinding.suggestion}</dd><dt>理由</dt><dd>{shownFinding.reason}</dd></dl></section>}
          {selected && selectedTitle && <section aria-label="選定職掌明細"><header>
            {selectedDuty && onEdit
              ? <textarea className="duty-mind-map__detail-title" aria-label="編輯職掌名稱" defaultValue={selectedTitle} key={selectedDuty.id + ':' + selectedTitle} rows={1}
                  ref={element => { if (element) { element.style.height = 'auto'; element.style.height = element.scrollHeight + 'px' } }}
                  onInput={event => { const element = event.currentTarget; element.style.height = 'auto'; element.style.height = element.scrollHeight + 'px' }}
                  onBlur={event => { const title = event.currentTarget.value.trim(); if (title && title !== selectedTitle) { pendingSave.current = true; if (!applyEdit({ type: 'rename', target: selected, title })) pendingSave.current = false } }}
                  onKeyDown={event => { event.stopPropagation(); if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur() } if (event.key === 'Escape') { event.currentTarget.value = selectedTitle; event.currentTarget.blur() } }} />
              : <h3>{selectedTitle}</h3>}
            <button type="button" aria-label="關閉職掌明細" onClick={() => { setDetailOpen(false); setSelectedFinding(null); viewport.current?.focus() }}>×</button>
          </header>{membership?.planningStage === 'long-term' && <p className="duty-mind-map__planning">中長期規劃</p>}
            {selectedDuty && (onEdit
              ? <textarea className="duty-mind-map__detail-description-editor" aria-label="編輯職掌說明" defaultValue={selectedDuty.description ?? ''} key={selectedDuty.id + ':' + (selectedDuty.description ?? '')} maxLength={2000} rows={1}
                  ref={element => { if (element) { element.style.height = 'auto'; element.style.height = Math.max(44, element.scrollHeight) + 'px' } }}
                  onInput={event => { const element = event.currentTarget; element.style.height = 'auto'; element.style.height = Math.max(44, element.scrollHeight) + 'px' }}
                  onBlur={event => { const description = event.currentTarget.value; if (description !== (selectedDuty.description ?? '')) { pendingSave.current = true; if (!applyEdit({ type: 'describe-duty', dutyId: selectedDuty.id, description })) pendingSave.current = false } }}
                  onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') { event.currentTarget.value = selectedDuty.description ?? ''; event.currentTarget.blur() } }}
                />
              : <p className="duty-mind-map__description">{selectedDuty.description || '尚未提供職掌說明'}</p>)}{positionActions}{selected.kind !== 'department' && <><dl>{dutyMapChapterLinks(projection, selected as DutyMapTarget).map(link => <div key={link.id}><dt>{link.kind === 'collaboration' ? '↗ 跨章交接' : '主要歸章'} · {projection.chapters.find(c => c.chapterId === link.chapterId)?.displayName}</dt>{link.explanation && <dd>{link.explanation}</dd>}</div>)}</dl>{methods(selected as DutyMapTarget, selected.kind === 'duty' ? '本細項辦法' : '本大項共通辦法')}{selected.kind === 'duty' && membership && methods({ kind: 'group', id: membership.groupId }, '所屬大項共通辦法')}</>}</section>}
        </aside>}
      </div>}
    </>}
    {projection && !loadError && (!projection.map || !layout?.nodes.length) && detailOpen && selectedDuty && <aside className="duty-mind-map__fallback-detail" aria-label="選定職掌明細">
      <header><h3>{selectedDuty.title}</h3><button type="button" aria-label="關閉職掌明細" onClick={() => setDetailOpen(false)}>×</button></header>
      <p>{selectedDuty.description || '尚未提供職掌說明'}</p>{positionActions}
    </aside>}
    {projection && !loadError && positionDutyId && positionState && onPositionCommand && rootElement.current && <DutyMapPositionEditor
      state={positionState} dutyId={positionDutyId} initialLane={positionLane} onCommand={onPositionCommand} host={rootElement.current}
      anchor={positionAnchor}
      onClose={() => setPositionDutyId(null)} />}
  </section>
}
