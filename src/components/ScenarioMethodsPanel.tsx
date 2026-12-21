import { InlineSpinner } from './InlineSpinner'
import { useEffect, useRef, useState } from 'react'
import { dutyMapTargetKey, type DutyMapTarget } from '../dutyMap'
import { scenarioErrorMessage, scenarioMethodsClient, ScenarioMethodsError, type ScenarioMethod, type ScenarioMethodCommand, type ScenarioMethodsView } from '../scenarioMethods'
import type { OrgDirectoryState } from '../types'
import type { EditorDocumentV1 } from '../managementMethods/types'
import { canonicalJson } from '../managementMethods/canonicalize'
import { ManagementMethodEditor } from './managementMethods/ManagementMethodEditor'
import './ScenarioMethodsPanel.css'

interface Props {
  versionId: string
  name: string
  editable: boolean
  state: OrgDirectoryState
  initialMethodId?: string
  onChanged: () => void
  onClose: () => void
}

const emptyBody: EditorDocumentV1 = { type: 'doc', content: [{ type: 'paragraph' }] }

export function ScenarioMethodsPanel({ versionId, name, editable, state, initialMethodId, onChanged, onClose }: Props) {
  const [view, setView] = useState<ScenarioMethodsView | null>(null)
  const [selection, setSelection] = useState<string | null>(initialMethodId ?? null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [busy, setBusy] = useState(false)
  const saving = useRef(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const [dirty, setDirty] = useState(false)
  const [createdId, setCreatedId] = useState<string | null>(null)
  const [discard, setDiscard] = useState(false)
  useEffect(() => {
    dialog.current?.showModal()
    const controller = new AbortController()
    setError('')
    void scenarioMethodsClient.get(versionId, controller.signal).then(value => {
      if (!controller.signal.aborted) setView(value)
    }).catch(reason => { if (!controller.signal.aborted) setError(scenarioErrorMessage(reason)) })
    return () => controller.abort()
  }, [versionId, retry])

  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  function close() {
    if (saving.current) return
    if (dirty) setDiscard(true)
    else onClose()
  }
  async function write(command: ScenarioMethodCommand) {
    const revision = view?.revision
    if (!editable || !revision || saving.current) return null
    saving.current = true
    setBusy(true)
    setError('')
    try {
      const next = await scenarioMethodsClient.mutate(versionId, revision, command)
      setView(next)
      onChanged()
      return next
    } catch (reason) {
      setError(scenarioErrorMessage(reason))
      if (reason instanceof ScenarioMethodsError && [401, 403].includes(reason.status)) setView(null)
      return null
    } finally {
      saving.current = false
      setBusy(false)
    }
  }
  const method = view?.methods.find(m => m.id === selection)
  return <dialog ref={dialog} className="scenario-methods" aria-label="組織草稿管理辦法" onCancel={event => { event.preventDefault(); close() }}>
    <header>{busy && (!method && selection !== 'new') && <span role="status"><InlineSpinner />儲存中…</span>}<strong>草稿・{name}</strong><button onClick={close} disabled={busy}>返回</button></header>
    {error && <p role="alert">{error} {!dirty && <button onClick={() => setRetry(r => r + 1)}>重新載入</button>}</p>}
    {discard && <p role="alert">有尚未儲存的辦法修改。 <button onClick={() => setDiscard(false)}>繼續編輯</button> <button onClick={onClose}>捨棄並返回</button></p>}
    {!view && !error && <p role="status"><InlineSpinner />載入草稿辦法…</p>}
    {view?.baselineStatus === 'missing' && <section><h3>尚未建立辦法基準</h3><p>可將現在可讀的辦法固定為這份草稿的比較起點。</p>{editable && view.canInitialize && <button disabled={busy} onClick={() => void write({ type: 'initialize' })}>固定目前辦法版本</button>}</section>}
    {view?.baselineStatus === 'fixed' && (selection === null ? <section>
      <h3>管理辦法</h3>
      {editable && view.canCreate && <button onClick={() => setSelection('new')}>新增辦法</button>}
      <ul className="scenario-methods__catalog">{view.methods.map(m => <li key={m.id}><button onClick={() => setSelection(m.id)}>{m.scenario.title}</button>{m.retired && '（擬停用）'}</li>)}</ul>
    </section> : method || selection === 'new' && editable && view.canCreate ? <ScenarioMethodForm
      key={selection} method={method} state={state} versionId={versionId}
      editable={editable && (method ? method.canEdit : view.canCreate)} busy={busy} justCreated={createdId === selection}
      setDirty={setDirty} write={write} onCreated={next => {
        const added = next.methods.find(m => !view.methods.some(prev => prev.id === m.id))
        setCreatedId(added?.id ?? null)
        setSelection(added?.id ?? null)
      }} /> : <p>此版本沒有可閱讀的對應辦法。</p>)}
  </dialog>
}

interface FormProps {
  versionId: string
  method?: ScenarioMethod
  state: OrgDirectoryState
  editable: boolean
  busy: boolean
  justCreated: boolean
  setDirty: (dirty: boolean) => void
  write: (command: ScenarioMethodCommand) => Promise<ScenarioMethodsView | null>
  onCreated: (next: ScenarioMethodsView) => void
}

function ScenarioMethodForm({ versionId, method, state, editable, busy, justCreated, setDirty, write, onCreated }: FormProps) {
  const [title, setTitle] = useState(method?.scenario.title ?? '')
  const [body, setBody] = useState(method?.scenario.body ?? emptyBody)
  const [links, setLinks] = useState<DutyMapTarget[]>(method?.links ?? [])
  const [query, setQuery] = useState('')
  const [saved, setSaved] = useState(justCreated)
  const bodyChanged = title.trim() !== (method?.scenario.title ?? '') || canonicalJson(body) !== canonicalJson(method?.scenario.body ?? emptyBody)
  const keys = new Set(links.map(dutyMapTargetKey))
  const linksChanged = (method?.links.length ?? 0) !== keys.size || method?.links.some(link => !keys.has(dutyMapTargetKey(link)))
  const changed = Boolean(bodyChanged || linksChanged)
  useEffect(() => { setDirty(changed); if (changed) setSaved(false) }, [changed, setDirty])
  const options = [
    ...(state.dutyMap?.groups ?? []).map(g => ({ target: { kind: 'group', id: g.id } as const, title: g.title })),
    ...state.duties.map(d => ({ target: { kind: 'duty', id: d.id } as const, title: d.title })),
  ]
  async function save() {
    if (!method) {
      const next = await write({ type: 'create', title: title.trim(), body, links })
      if (next) { setDirty(false); onCreated(next) }
      return
    }
    const result = bodyChanged
      ? await write({ type: 'edit', methodId: method.id, title: title.trim(), body, ...(linksChanged && { links }) })
      : await write({ type: 'links', methodId: method.id, links })
    if (result) setSaved(true)
  }
  return <section>
    <label>辦法名稱<input value={title} readOnly={!editable} disabled={busy} onChange={event => setTitle(event.target.value)} /></label>
    <ManagementMethodEditor methodId={method?.id ?? 'new'} body={body} onChange={setBody} disabled={!editable || busy}
      snapshotImageUrl={id => method ? scenarioMethodsClient.mediaUrl(versionId, method.id, id) : ''} />
    <details><summary>職掌連結（{links.length}）</summary>
      <input type="search" aria-label="搜尋職掌連結" placeholder="搜尋職掌" value={query} onChange={event => setQuery(event.target.value)} />
      <div className="scenario-methods__targets">{options.filter(o => o.title.includes(query) && (editable || keys.has(dutyMapTargetKey(o.target)))).map(o => {
        const key = dutyMapTargetKey(o.target)
        return <label key={key}><input type="checkbox" checked={keys.has(key)} disabled={!editable || busy} onChange={event => setLinks(event.target.checked ? [...links, o.target] : links.filter(link => dutyMapTargetKey(link) !== key))} />{o.title}</label>
      })}</div></details>
    <footer>{editable && <button disabled={!title.trim() || busy || !changed} onClick={() => void save()}>儲存至草稿</button>}
      {method && !method.scenarioOnly && editable && <button disabled={busy || changed} onClick={() => void write({ type: 'retire', methodId: method.id, retired: !method.retired })}>{method.retired ? '取消擬停用' : '標示擬停用'}</button>}
      <span role="status">{busy ? <><InlineSpinner />儲存中…</> : changed ? '尚未儲存' : saved ? '已存至草稿' : method?.retired ? '擬停用' : ''}</span></footer>
  </section>
}
