import { useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { CanvasOverlayPortal } from './workspace/WorkspaceOverlayHosts'
import { dutyConfigurationIssueMessage, dutyConfigurationLaneLabels, resolveDutyConfigurationAssignmentCommand } from '../dutyConfiguration'
import type { DutyConfigurationExactLane } from '../dutyConfigurationRoute'
import { normalizeDutyRelations } from '../duties'
import type { OrganizationCommand, OrganizationCommandResult } from '../organizationCommands'
import type { DutyPositionRelation, OrgDirectoryState } from '../types'
import './DutyMapPositionEditor.css'

export interface DutyMapPositionSummaryProps {
  state: OrgDirectoryState
  dutyId: string
  onSelectLane?: (lane: DutyConfigurationExactLane) => void
}

export interface DutyMapPositionEditorProps extends DutyMapPositionSummaryProps {
  onCommand: (command: OrganizationCommand) => OrganizationCommandResult | null
  onClose: () => void
  anchor: HTMLElement | null
  /** The untransformed relationship-map section, including its fullscreen surface. */
  host: HTMLElement
  initialLane?: DutyConfigurationExactLane
}

const lanes: DutyConfigurationExactLane[] = ['primary-execute', 'collaborate', 'review', 'countersign']

function laneOf(relation: DutyPositionRelation): DutyConfigurationExactLane {
  return relation.relationType === 'execute' ? relation.isPrimaryExecutor ? 'primary-execute' : 'collaborate' : relation.relationType
}

function positionLabel(state: OrgDirectoryState, positionId: string) {
  const position = state.positions.find(item => item.id === positionId)
  const department = state.departments.find(item => item.id === position?.departmentId)
  return `${position?.title ?? '未知職位'} · ${department?.name ?? '未設定部門'}`
}

function relationLabel(state: OrgDirectoryState, relation: DutyPositionRelation) {
  return relation.target.kind === 'position'
    ? positionLabel(state, relation.target.positionId)
    : `${relation.target.formerPositionTitle} · ${relation.target.formerDepartmentName ?? '未設定部門'}（待重新分配）`
}

function RelationLanes({ state, dutyId, onRemove, onReassign, selectedLane, onSelectLane, searchInputId }: DutyMapPositionSummaryProps & {
  onRemove?: (relation: DutyPositionRelation) => void
  onReassign?: (relation: DutyPositionRelation) => void
  selectedLane?: DutyConfigurationExactLane
  onSelectLane?: (lane: DutyConfigurationExactLane) => void
  searchInputId?: string
}) {
  const relations = state.dutyPositionRelations.filter(item => item.dutyId === dutyId)
    .slice().sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
  return <dl className="duty-map-position-summary" aria-label="職責配置">
    {lanes.map(lane => {
      const grouped = relations.filter(item => laneOf(item) === lane)
      const configured = grouped.some(item => item.target.kind === 'position')
      return <div key={lane} className="duty-map-position-summary__lane">
        {onSelectLane && !onRemove
          ? <dd><button type="button" className="duty-map-position-summary__lane-button" aria-pressed={selectedLane === lane} aria-controls={searchInputId} onClick={() => onSelectLane(lane)}>
              <strong>{dutyConfigurationLaneLabels[lane]}</strong>
              {!configured && <span className="duty-map-position-summary__empty">＋ 選擇職位</span>}
              {grouped.map(relation => <span key={relation.id}>{relationLabel(state, relation)}</span>)}
            </button></dd>
          : <>
              <dt>{onSelectLane ? <button type="button" aria-pressed={selectedLane === lane} aria-controls={searchInputId} onClick={() => onSelectLane(lane)}>{dutyConfigurationLaneLabels[lane]}</button> : dutyConfigurationLaneLabels[lane]}</dt>
              <dd>
                {!configured && <span className="duty-map-position-summary__empty">未設定</span>}
                {grouped.length > 0 && <ul>{grouped.map(relation => <li key={relation.id}>
                  <span>{relationLabel(state, relation)}</span>
                  {(onRemove || (onReassign && relation.target.kind === 'pending-reassignment')) && <span className="duty-map-position-summary__actions">
                    {onReassign && relation.target.kind === 'pending-reassignment' && <button type="button" onClick={() => onReassign(relation)} aria-label={`重新分配${relationLabel(state, relation)}的${dutyConfigurationLaneLabels[lane]}`}>重新分配</button>}
                    {onRemove && <button type="button" onClick={() => onRemove(relation)} aria-label={`移除${relationLabel(state, relation)}的${dutyConfigurationLaneLabels[lane]}關係`}>移除</button>}
                  </span>}
                </li>)}</ul>}
              </dd>
            </>}
      </div>
    })}
  </dl>
}

export function DutyMapPositionSummary(props: DutyMapPositionSummaryProps) {
  if (!props.state.duties.some(item => item.id === props.dutyId)) return <p className="duty-map-position-summary__empty">找不到此工作事項</p>
  return <RelationLanes {...props} onSelectLane={props.onSelectLane} />
}

type Confirmation = { command: OrganizationCommand; signature: string; from: string; to: string; pending: boolean }

// Only inputs that affect the displayed decision invalidate a confirmation.
function decisionSignature(state: OrgDirectoryState, dutyId: string, command: OrganizationCommand) {
  const relations = state.dutyPositionRelations.filter(item => item.dutyId === dutyId)
  const ids = new Set(relations.flatMap(item => item.target.kind === 'position' ? [item.target.positionId] : []))
  if (command.type === 'TRANSFER_PRIMARY_DUTY_EXECUTOR') ids.add(command.targetPositionId)
  if (command.type === 'COMMIT_DUTY_PLANNING_CHANGE' && command.intent.kind === 'pending-reassignment' && command.intent.resolution?.kind === 'assign') ids.add(command.intent.resolution.targetPositionId)
  const positions = state.positions.filter(item => ids.has(item.id))
  const departments = state.departments.filter(item => positions.some(position => position.departmentId === item.id))
  return JSON.stringify([state.duties.find(item => item.id === dutyId), relations, positions, departments])
}

export function DutyMapPositionEditor(props: DutyMapPositionEditorProps) {
  // Switching duties must discard search, pending selection and confirmation.
  return <EditorSession key={props.dutyId} {...props} />
}

function EditorSession({ state, dutyId, onCommand, onClose, anchor, host, initialLane }: DutyMapPositionEditorProps) {
  const titleId = useId()
  const searchInputId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const wasConfirming = useRef(false)
  const latest = useRef({ onClose, anchor })
  latest.current = { onClose, anchor }
  const [query, setQuery] = useState('')
  const [lane, setLane] = useState<DutyConfigurationExactLane>(initialLane ?? 'primary-execute')
  const [sourceId, setSourceId] = useState<string | null>(null)
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [placement, setPlacement] = useState<{ style: CSSProperties; narrow: boolean }>({ style: { visibility: 'hidden' }, narrow: false })
  const duty = state.duties.find(item => item.id === dutyId)
  const source = state.dutyPositionRelations.find(item => item.id === sourceId && item.dutyId === dutyId && item.target.kind === 'pending-reassignment')
  const selectedLane = source ? laneOf(source) : lane

  useLayoutEffect(() => {
    if (!duty) return
    const panel = panelRef.current!
    const doc = host.ownerDocument
    const previous = doc.activeElement instanceof HTMLElement ? doc.activeElement : null
    searchRef.current?.focus({ preventScroll: true })
    // Capture before the map's fullscreen Escape handler and canvas shortcuts.
    const keyDown = (event: KeyboardEvent) => {
      if (!panel.contains(event.target as Node)) return
      if (event.key === 'Escape' && !event.isComposing) {
        event.preventDefault(); event.stopImmediatePropagation()
        const cancel = panel.querySelector<HTMLButtonElement>('[data-cancel-confirmation]')
        if (cancel) cancel.click()
        else latest.current.onClose()
      } else if (event.key === 'Tab') {
        const items = [...panel.querySelectorAll<HTMLElement>(':is(button, input, select):not(:disabled)')].filter(item => !item.closest('[hidden]'))
        const first = items[0], last = items[items.length - 1]
        if (event.shiftKey && (doc.activeElement === first || doc.activeElement === panel)) {
          event.preventDefault(); last?.focus()
        } else if (!event.shiftKey && (doc.activeElement === last || doc.activeElement === panel)) {
          event.preventDefault(); first?.focus()
        }
      }
    }
    doc.addEventListener('keydown', keyDown, true)
    return () => {
      doc.removeEventListener('keydown', keyDown, true)
      const target = latest.current.anchor?.isConnected ? latest.current.anchor : previous
      if (target?.isConnected) target.focus({ preventScroll: true })
    }
  }, [host, Boolean(duty)])

  useLayoutEffect(() => {
    if (!duty) return
    const panel = panelRef.current!
    const doc = host.ownerDocument, win = doc.defaultView!
    let frame = 0
    const place = () => {
      const bounds = host.getBoundingClientRect(), viewport = win.visualViewport
      const left = Math.max(bounds.left, viewport?.offsetLeft ?? 0) + 8
      const right = Math.min(bounds.right, (viewport?.offsetLeft ?? 0) + (viewport?.width ?? win.innerWidth)) - 8
      const top = Math.max(bounds.top, viewport?.offsetTop ?? 0) + 8
      const bottom = Math.min(bounds.bottom, (viewport?.offsetTop ?? 0) + (viewport?.height ?? win.innerHeight)) - 8
      const availableWidth = Math.max(0, right - left), availableHeight = Math.max(0, bottom - top)
      const narrow = availableWidth < 560
      const width = narrow ? availableWidth : Math.min(440, availableWidth), maxHeight = Math.min(680, availableHeight)
      const height = Math.min(panel.scrollHeight, maxHeight)
      const rect = anchor?.isConnected ? anchor.getBoundingClientRect() : null
      let x = rect ? rect.right + 10 : right - width
      if (x + width > right) x = rect ? rect.left - width - 10 : right - width
      const y = narrow ? bottom - height : Math.max(top, Math.min(rect?.top ?? top, bottom - height))
      // A containing block (for example the map's container query surface)
      // can make fixed coordinates local rather than viewport-relative.
      const previousLeft = panel.style.left, previousTop = panel.style.top
      panel.style.left = '0px'; panel.style.top = '0px'
      const origin = panel.getBoundingClientRect()
      panel.style.left = previousLeft; panel.style.top = previousTop
      const style: CSSProperties = { left: (narrow ? left : Math.max(left, Math.min(x, right - width))) - origin.left, top: y - origin.top, width, maxHeight, visibility: availableWidth > 0 && availableHeight > 0 ? 'visible' : 'hidden' }
      setPlacement(previous => JSON.stringify(previous) === JSON.stringify({ style, narrow }) ? previous : { style, narrow })
    }
    const schedule = () => { if (!frame) frame = win.requestAnimationFrame(() => { frame = 0; place() }) }
    place()
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null
    observer?.observe(host); observer?.observe(panel)
    if (anchor) observer?.observe(anchor)
    win.addEventListener('resize', schedule)
    doc.addEventListener('scroll', schedule, true)
    doc.addEventListener('fullscreenchange', schedule)
    win.visualViewport?.addEventListener('resize', schedule)
    win.visualViewport?.addEventListener('scroll', schedule)
    // Canvas pan/zoom uses transforms without a resize or scroll event.
    const mutations = typeof MutationObserver !== 'undefined' ? new MutationObserver(records => {
      if (records.some(record => record.target !== panel && !panel.contains(record.target))) schedule()
    }) : null
    mutations?.observe(host, { attributes: true, attributeFilter: ['style', 'class'], subtree: true })
    return () => {
      if (frame) win.cancelAnimationFrame(frame)
      observer?.disconnect(); mutations?.disconnect()
      win.removeEventListener('resize', schedule); doc.removeEventListener('scroll', schedule, true)
      doc.removeEventListener('fullscreenchange', schedule)
      win.visualViewport?.removeEventListener('resize', schedule); win.visualViewport?.removeEventListener('scroll', schedule)
    }
  }, [anchor, host, Boolean(duty), state, query, sourceId, confirmation, error])

  useLayoutEffect(() => {
    // Native browsers cannot focus the initially hidden measurement surface.
    if (placement.style.visibility === 'visible') searchRef.current?.focus({ preventScroll: true })
  }, [placement.style.visibility])

  useLayoutEffect(() => {
    if (confirmation) cancelRef.current?.focus({ preventScroll: true })
    else if (wasConfirming.current) searchRef.current?.focus({ preventScroll: true })
    wasConfirming.current = Boolean(confirmation)
  }, [confirmation])

  if (!duty) return null
  const cancelConfirmation = () => { setConfirmation(null); searchRef.current?.focus({ preventScroll: true }) }
  const dispatch = (command: OrganizationCommand) => {
    try {
      const result = onCommand(command)
      if (!result || result.status === 'rejected') {
        setError(result?.status === 'rejected' ? `配置未完成（${result.issue.code}），請確認目前資料後重試。` : '配置未完成，請確認編輯權限與目前資料後重試。')
        return
      }
      setError(null); setSourceId(null); setConfirmation(null)
      searchRef.current?.focus({ preventScroll: true })
    } catch {
      setError('配置未完成，請確認目前資料後重試。')
    }
  }
  const assign = (positionId: string) => {
    setError(null)
    if (sourceId && !source) { setError('待重新分配關係已變更，請重新選擇。'); setSourceId(null); return }
    let command: OrganizationCommand
    if (source) {
      command = { type: 'COMMIT_DUTY_PLANNING_CHANGE', intent: { kind: 'pending-reassignment', anomalyId: `relation:${source.id}`, dutyId, relationId: source.id, resolution: { kind: 'assign', targetPositionId: positionId } } }
    } else {
      const resolved = resolveDutyConfigurationAssignmentCommand({ ...state, dutyPositionRelations: normalizeDutyRelations(state.dutyPositionRelations) }, { dutyId, positionId, lane: selectedLane })
      if (resolved.status === 'invalid') { setError(dutyConfigurationIssueMessage(resolved.code)); return }
      if (resolved.status === 'noop') { setError('此職位已配置相同職責。'); return }
      command = resolved.command
    }
    const primary = state.dutyPositionRelations.find(item => item.dutyId === dutyId && item.relationType === 'execute' && item.isPrimaryExecutor && item.target.kind === 'position')
    if (command.type === 'TRANSFER_PRIMARY_DUTY_EXECUTOR' || (source?.isPrimaryExecutor && selectedLane === 'primary-execute')) {
      setConfirmation({ command, signature: decisionSignature(state, dutyId, command), from: relationLabel(state, primary ?? source!), to: positionLabel(state, positionId), pending: Boolean(source) })
    } else dispatch(command)
  }
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
  const positions = state.positions.filter(item => item.status === 'active' && terms.every(term => positionLabel(state, item.id).toLocaleLowerCase().includes(term)))
    .slice().sort((a, b) => a.title.localeCompare(b.title, 'zh-Hant') || a.id.localeCompare(b.id))

  return <CanvasOverlayPortal anchor={host}><div ref={panelRef} className={`duty-map-position-editor${placement.narrow ? ' duty-map-position-editor--bottom' : ''}`} style={placement.style}
    role="dialog" aria-modal="false" aria-labelledby={titleId} tabIndex={-1}
    onKeyDown={event => event.stopPropagation()} onKeyUp={event => event.stopPropagation()}
    onPointerDown={event => event.stopPropagation()} onPointerMove={event => event.stopPropagation()} onPointerUp={event => event.stopPropagation()}
    onClick={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()} onWheel={event => event.stopPropagation()} onContextMenu={event => event.stopPropagation()}>
    <header className="duty-map-position-editor__header"><h2 id={titleId}>{duty.title} · 職責配置</h2><button type="button" aria-label="關閉職責配置" onClick={onClose}>×</button></header>
    <div hidden={Boolean(confirmation)}>
      <RelationLanes state={state} dutyId={dutyId}
        selectedLane={selectedLane} searchInputId={searchInputId}
        onSelectLane={nextLane => {
          setLane(nextLane); setSourceId(null); setError(null)
          searchRef.current?.focus({ preventScroll: true })
        }}
        onRemove={relation => dispatch({ type: 'REMOVE_DUTY_RELATION', relationId: relation.id })}
        onReassign={relation => { setSourceId(relation.id); setQuery(''); setError(null); searchRef.current?.focus({ preventScroll: true }) }} />
      {source && <p className="duty-map-position-editor__pending">重新分配：{relationLabel(state, source)}<button type="button" onClick={() => setSourceId(null)}>取消重新分配</button></p>}
      <div className="duty-map-position-editor__search">
        <label>搜尋職位或部門<input id={searchInputId} ref={searchRef} type="search" value={query} onChange={event => setQuery(event.target.value)} /></label>
      </div>
      <ul className="duty-map-position-editor__positions" aria-label="有效職位">{positions.map(position => <li key={position.id}><button type="button" aria-label={`配置${positionLabel(state, position.id)}為${dutyConfigurationLaneLabels[selectedLane]}`} onClick={() => assign(position.id)}>{positionLabel(state, position.id)}</button></li>)}</ul>
      {positions.length === 0 && <p role="status">{state.positions.some(item => item.status === 'active') ? '沒有符合條件的有效職位' : '目前沒有有效職位'}</p>}
    </div>
    {confirmation && <section className="duty-map-position-editor__confirmation" aria-label="確認替換主執行">
      <h3>替換主執行？</h3><p>{confirmation.from}<span aria-hidden="true"> → </span><span className="duty-map-position-editor__sr-only">改為</span>{confirmation.to}</p>
      <p>{confirmation.pending ? '依既有重新分配規則合併；其他主執行保留為協作。' : '原主執行關係將移除。'}</p>
      <div><button ref={cancelRef} data-cancel-confirmation type="button" onClick={cancelConfirmation}>取消替換</button><button type="button" onClick={() => {
        if (decisionSignature(state, dutyId, confirmation.command) !== confirmation.signature) {
          cancelConfirmation(); setError('職責或職位資料已變更，請重新選擇並確認。'); return
        }
        dispatch(confirmation.command)
      }}>確認替換</button></div>
    </section>}
    {error && <p className="duty-map-position-editor__error" role="alert">{error}</p>}
  </div></CanvasOverlayPortal>
}
