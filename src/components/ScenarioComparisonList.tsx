import { useMemo } from 'react'
import { dutyMapTargetKey, type DutyMapNodeRef } from '../dutyMap'
import { buildScenarioComparison, comparisonGroups, type ScenarioComparisonInput, type ScenarioComparisonRow } from '../scenarioComparison'
import { ScenarioComparisonDocument } from './ScenarioComparisonDocument'
import './ScenarioComparisonList.css'

export interface ScenarioComparisonListProps extends ScenarioComparisonInput {
  /** Keep this ID in the scenario host while navigating to and from the canvas. */
  selectedId: string | null
  onSelect: (rowId: string) => void
  onLocate?: (target: DutyMapNodeRef, rowId: string) => void
}

function Values({ row }: { row: ScenarioComparisonRow }) {
  const value = (side: 'baseline' | 'draft' | 'current') => {
    const content = row.documents?.[side]
    return content && row.methodId && row.documents
      ? <ScenarioComparisonDocument content={content} methodId={row.methodId} versionId={row.documents.versionId} live={side === 'current'} />
      : row[side] ?? '無此項目'
  }
  return <dl className="scenario-comparison-values">
    <div><dt>{row.methodId || row.group === '辦法連結' ? '辦法固定基準' : '建立時基準'}</dt><dd>{value('baseline')}</dd></div>
    <div><dt>草稿</dt><dd>{value('draft')}</dd></div>
    {row.current !== undefined && <div><dt>現行版已變更</dt><dd>{value('current')}</dd></div>}
  </dl>
}

export function ScenarioComparisonList({ baseline, draft, current, methodDifferences, readableMethods, methodBaselineMissing, orgBaselineMissing,
  selectedId, onSelect, onLocate }: ScenarioComparisonListProps) {
  const rows = useMemo(() => buildScenarioComparison({ baseline, draft, current, methodDifferences, readableMethods }),
    [baseline, draft, current, methodDifferences, readableMethods])
  if (!rows.length && !methodBaselineMissing && !orgBaselineMissing) return <p>此草稿與建立時相同</p>
  return <section className="scenario-comparison" aria-label="草稿差異清單">
    {orgBaselineMissing && <p>缺少建立時的組織基準，無法比較組織變更。</p>}
    {methodBaselineMissing && <p>尚未建立辦法基準</p>}
    {!rows.length && !orgBaselineMissing && <p>組織資料與建立時相同</p>}
    {!rows.length && !methodBaselineMissing && <p>辦法與固定基準相同</p>}
    {comparisonGroups.map(group => {
      const members = rows.filter(row => row.group === group)
      if (!members.length) return null
      return <section key={group} aria-label={group}>
        <h3>{group}</h3>
        <ul>{members.map(row => {
          const selected = selectedId === row.id
          return <li key={row.id} className={selected ? 'is-selected' : undefined}>
            <button className="scenario-comparison-select" type="button" aria-pressed={selected}
              onClick={() => {
                onSelect(row.id)
                if (row.target) onLocate?.(row.target, row.id)
              }}>
              <strong>{row.title}</strong><span>{row.change}</span>
              {row.methodId && !selected && row.current !== undefined && <span>現行版已變更</span>}
            </button>
            {(!row.methodId || selected) && <Values row={row} />}
            {selected && row.references && <div className="scenario-comparison-refs">
              <strong>{row.change === '擬停用' ? '剩餘引用' : '引用職掌'}</strong>
              {row.references.length === 0 ? <span>未連結職掌</span> : row.references.map(ref =>
                onLocate && ref.locatable
                  ? <button type="button" key={dutyMapTargetKey(ref.target)} onClick={() => onLocate(ref.target, row.id)}>{ref.label}</button>
                  : <span key={dutyMapTargetKey(ref.target)}>{ref.label}</span>,
              )}
            </div>}
          </li>
        })}</ul>
      </section>
    })}
  </section>
}
