import { useBlockHeights } from './useBlockHeights'
import { memo, useMemo, useState } from 'react'
import { dutyAuditForSnapshot, filterDutyAuditRows, laneLabels, statusOptions, type DutyAuditRow } from '../dutyPlanningPresentation'
import type { DutyPlanningStatusFilter } from '../dutyPlanningRoute'
import type { OrgDirectoryState } from '../types'

interface DutyAuditViewProps {
  state: OrgDirectoryState
  query: string
  anomalyTypes: DutyPlanningStatusFilter[]
  onQueryChange: (value: string) => void
  onAnomalyTypesChange: (value: DutyPlanningStatusFilter[]) => void
  onClearFilters: () => void
  onSelectDuty: (dutyId: string) => void
}

const laneKeys = Object.keys(laneLabels) as (keyof typeof laneLabels)[]

function renderAssignments(row: DutyAuditRow, lane: typeof laneKeys[number]) {
  const values = row.assignments[lane]
  if (!values.length) return <td key={lane} className="duty-planning-empty-cell">—</td>
  if (values.length === 1) return <td key={lane}>{values[0].label}</td>
  return <td key={lane}><span className="duty-planning-assignment-list">{values.map(value => <span key={value.id}>{value.label}</span>)}</span></td>
}

const statusLabels = new Map(statusOptions.map(option => [option.id, option.label]))
const blockSize = 26
const AuditRows = memo(function AuditRows({ rows, start }: { rows: DutyAuditRow[]; start: number }) {
  return <>{rows.slice(start, start + blockSize).map((row, index) => {
    const statuses = row.anomalyTypes.map(type => statusLabels.get(type)!)
    return <tr key={row.dutyId} aria-rowindex={start + index + 2} data-duty-id={row.dutyId}>
      <th scope="row"><button type="button" data-workbench-row-id={row.dutyId} className="duty-planning-duty-link">{row.dutyTitle}</button></th>
      {laneKeys.map(lane => renderAssignments(row, lane))}
      <td>{statuses.length ? <button type="button" className="duty-planning-duty-link duty-planning-status-list"
        aria-label={`${row.dutyTitle}的規劃狀態：${statuses.join('、')}`}>
        {statuses.map(label => <span key={label}>{label}</span>)}
      </button> : <span className="muted">—</span>}</td>
    </tr>
  })}</>
})

// Retain measured heights for multiline assignments when their block leaves the viewport.
function AuditBody({ rows, showAll }: { rows: DutyAuditRow[]; showAll: boolean }) {
  const { first, blocks } = useBlockHeights<HTMLTableSectionElement>(rows.length, blockSize, 39, -1, showAll)
  return blocks.map(({ start, gap }, index) => {
    return <tbody key={start} data-start={gap ? undefined : start} ref={index ? undefined : first}>
      {gap
        ? <tr aria-hidden="true"><td className="audit-spacer" colSpan={6} style={{ height: gap }} /></tr>
        : <AuditRows rows={rows} start={start} />}
    </tbody>
  })
}

export function DutyAuditView({ state, query, anomalyTypes, onQueryChange, onAnomalyTypesChange, onClearFilters, onSelectDuty }: DutyAuditViewProps) {
  const audit = useMemo(() => dutyAuditForSnapshot(state), [state])
  const rows = useMemo(() => filterDutyAuditRows(audit, { query, anomalyTypes }), [anomalyTypes, query, audit])
  const [showAll, setShowAll] = useState(false)
  const hasFilters = Boolean(query.trim() || anomalyTypes.length)
  return <section className="duty-planning-view duty-planning-audit" aria-labelledby="duty-audit-heading">
    <div className="duty-planning-toolbar">
      <label className="duty-planning-search"><span>搜尋工作執掌</span><input value={query} onChange={(event) => onQueryChange(event.target.value)} placeholder="搜尋工作執掌" /></label>
      <fieldset className="duty-planning-status-filter"><legend>規劃狀態</legend>{statusOptions.map((option) => <label key={option.id}><input type="checkbox" checked={anomalyTypes.includes(option.id)} onChange={(event) => onAnomalyTypesChange(event.target.checked ? [...anomalyTypes, option.id] : anomalyTypes.filter((item) => item !== option.id))} />{option.label}</label>)}</fieldset>
      {rows.length > 6 * blockSize && <button type="button" className="secondary-button" onClick={() => setShowAll(!showAll)}>
        {showAll ? '分段顯示' : '顯示全部'}（{rows.length}）
      </button>}
      {hasFilters && <button type="button" className="secondary-button duty-planning-clear" onClick={onClearFilters}>清除條件</button>}
    </div>
    <div className="duty-planning-table-wrap" key={JSON.stringify([query, anomalyTypes])}>
      <table className="duty-planning-table" aria-rowcount={rows.length + 1} onClick={event => {
        const id = (event.target as Element).closest('button')?.closest('tr')?.dataset.dutyId
        if (id) onSelectDuty(id)
      }}>
        <caption id="duty-audit-heading" className="sr-only">責任盤點</caption>
        <thead><tr><th scope="col">工作執掌</th>{laneKeys.map(lane => <th scope="col" key={lane}>{laneLabels[lane]}</th>)}<th scope="col">規劃狀態</th></tr></thead>
        <AuditBody rows={rows} showAll={showAll} />
      </table>
    </div>
    {rows.length === 0 && <div className="duty-planning-empty" role="status">{state.duties.length === 0 ? '目前尚未建立工作執掌' : '沒有符合條件的工作執掌'}</div>}
  </section>
}
