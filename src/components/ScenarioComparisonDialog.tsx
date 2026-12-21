import { InlineSpinner } from './InlineSpinner'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { DutyMapNodeRef } from '../dutyMap'
import { buildScenarioComparisonInput } from '../scenarioComparisonInput'
import { scenarioErrorMessage, scenarioMethodsClient, type ScenarioMethodsView } from '../scenarioMethods'
import type { OrgDirectoryState } from '../types'
import { ScenarioComparisonList } from './ScenarioComparisonList'

interface Props {
  versionId: string
  versionName: string
  draft: OrgDirectoryState
  selectedId: string | null
  onSelect: (row: string) => void
  onLocate: (target: DutyMapNodeRef, row: string) => void
  onClose: () => void
}

export function ScenarioComparisonDialog({ versionId, versionName, draft, selectedId, onSelect, onLocate, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [data, setData] = useState<{ view: ScenarioMethodsView; current: OrgDirectoryState } | null>(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    dialog.current?.showModal()
    const controller = new AbortController()
    setError('')
    setData(null)
    void scenarioMethodsClient.compare(versionId, controller.signal).then(result => {
      if (!controller.signal.aborted) setData(result)
    }).catch(reason => { if (!controller.signal.aborted) setError(scenarioErrorMessage(reason)) })
    return () => controller.abort()
  }, [versionId, retry])
  const input = useMemo(() => data && buildScenarioComparisonInput(data.view, draft, data.current), [data, draft])
  return <dialog ref={dialog} className="scenario-methods" aria-label="比較組織草稿" onCancel={event => { event.preventDefault(); onClose() }}>
    <header><strong>{versionName}・差異清單</strong><button onClick={onClose}>關閉</button></header>
    {error ? <p role="alert">{error} <button onClick={() => setRetry(n => n + 1)}>重試</button></p>
      : !data ? <p role="status"><InlineSpinner />載入版本與辦法差異…</p>
      : input && <ScenarioComparisonList {...input} selectedId={selectedId} onSelect={onSelect} onLocate={onLocate} />}
  </dialog>
}
