import { InlineSpinner } from './InlineSpinner'
import { useEffect, useRef, useState } from 'react'
import {
  GREASE_TRAP_QUALIFICATIONS_VERSION,
  type GreaseTrapCommand,
  type GreaseTrapQualification,
  type GreaseTrapQualifications,
} from '../governance/greaseTrap'

const endpoint = '/api/orgmaster/grease-trap-qualifications/v1'
class QualificationFailure extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}
export async function requestGreaseTrapQualifications(
  command?: GreaseTrapCommand,
): Promise<GreaseTrapQualifications> {
  const response = await fetch(endpoint, {
    credentials: 'same-origin',
    cache: 'no-store',
    ...(command
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(command),
        }
      : {}),
  })
  if (!response.ok)
    throw new QualificationFailure(
      response.status,
      response.status === 401
        ? '登入已失效，請重新登入。'
        : response.status === 403
          ? '請確認任免權限；指定管理員須由平台超級管理員操作。'
          : response.status === 409
            ? '資格或身分已變更，請重新載入。'
            : response.status < 500
              ? '請檢查期限及原因後重試。'
              : command ? '目前無法確認操作結果，請查詢後重送原操作。' : '目前無法載入油脂截留器使用資格。',
    )
  const value = (await response.json()) as GreaseTrapQualifications
  if (
    value.contractVersion !== GREASE_TRAP_QUALIFICATIONS_VERSION ||
    !Array.isArray(value.users)
  )
    throw new Error('資格回應無法確認。')
  return value
}
function dateInput(value: string | null) {
  if (!value) return ''
  const date = new Date(value)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16)
}
export function GovernanceGreaseTrap({
  canManage,
  principalId,
}: {
  canManage: boolean
  principalId: string
}) {
  const [administrators, setAdministrators] = useState<GreaseTrapQualification[]>([])
  const [canAppoint, setCanAppoint] = useState(false)
  const [role, setRole] = useState<'administrator' | 'user'>('user')
  function showDirectory(value: GreaseTrapQualifications) {
    setRows(value.users)
    setAdministrators(value.administrators ?? [])
    setCanAppoint(value.canAppointAdministrators === true)
  }
  const [rows, setRows] = useState<GreaseTrapQualification[]>([]),
    [loaded, setLoaded] = useState(false),
    [busy, setBusy] = useState(false)
  const [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [search, setSearch] = useState('')
  const [selected, setSelected] = useState<GreaseTrapQualification | null>(
      null,
    ),
    [validUntil, setValidUntil] = useState(''),
    [reason, setReason] = useState('')
  const [adding, setAdding] = useState(false)
  const [pending, setPending] = useState<GreaseTrapCommand | null>(null)
  const identity = useRef({ principalId }),
    inFlight = useRef(false),
    allowed = useRef(canManage)
  if (identity.current.principalId !== principalId)
    identity.current = { principalId }
  allowed.current = canManage
  async function load() {
    const expected = identity.current
    setBusy(true)
    setError('')
    try {
      const value = await requestGreaseTrapQualifications()
      if (identity.current === expected) {
        showDirectory(value)
        setLoaded(true)
      }
    } catch (failure) {
      if (identity.current === expected) setError((failure as Error).message)
    } finally {
      if (identity.current === expected) setBusy(false)
    }
  }
  useEffect(() => {
    setAdding(false)
    setRows([])
    setAdministrators([])
    setCanAppoint(false)
    setLoaded(false)
    setPending(null)
    setSelected(null)
    setNotice('')
    setError('')
    inFlight.current = false
    void load()
    return () => {
      identity.current = { ...identity.current }
    }
  }, [principalId])
  useEffect(() => {
    if (!canManage) { setAdding(false); setSelected(null) }
  }, [canManage])
  async function publish(command: GreaseTrapCommand, retry = false) {
    if (inFlight.current || !allowed.current) return
    const expected = identity.current
    inFlight.current = true
    setBusy(true)
    setError('')
    setNotice('')
    setPending(command)
    let sent = false
    try {
      if (retry) {
        const current = await requestGreaseTrapQualifications()
        if (identity.current !== expected || !allowed.current) return
        showDirectory(current)
      }
      if (identity.current !== expected || !allowed.current) return
      sent = true
      const result = await requestGreaseTrapQualifications(command)
      if (identity.current !== expected) return
      showDirectory(result)
      setAdding(false)
      setSelected(null)
      setPending(null)
      setNotice('已發布目前資格；受影響帳號需重新登入新版系統。')
    } catch (failure) {
      if (identity.current !== expected) return
      if (
        sent && failure instanceof QualificationFailure && failure.status < 500
      )
        setPending(null)
      setError((failure as Error).message)
    } finally {
      if (identity.current === expected) {
        inFlight.current = false
        setBusy(false)
      }
    }
  }
  function command(
    row: GreaseTrapQualification,
    status: 'active' | 'retired',
  ): GreaseTrapCommand {
    return {
      contractVersion: 'orgmaster.grease-trap-command.v1',
      ...(role === 'administrator' && { assignmentRole: 'administrator' as const }),
      commandId: crypto.randomUUID(),
      principalId: row.principalId,
      employeeId: row.employeeId,
      expectedRevision: row.revision,
      status,
      validFrom: new Date(row.validFrom ?? Date.now()).toISOString(),
      validUntil:
        status === 'retired'
          ? row.validUntil && new Date(row.validUntil).toISOString()
          : validUntil
            ? new Date(validUntil).toISOString()
            : null,
      reason: reason.trim(),
    }
  }
  const candidates = (role === 'administrator' ? administrators : rows).filter(row => row.status !== 'active' && row.identityActive &&
    [row.displayName, row.employeeId, row.email ?? ''].some(value =>
      value.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())))
  const dialog = useRef<HTMLDialogElement>(null)
  const editing = canManage && (adding || !!selected)
  useEffect(() => {
    if (editing && dialog.current && !dialog.current.open) dialog.current.showModal()
  }, [editing])

  function selectPerson(row: GreaseTrapQualification) {
    setSelected(row)
    setReason('')
    setValidUntil(dateInput(row.status === 'active' ? row.validUntil : null))
    setNotice('')
  }
  function closeEditor() {
    setAdding(false)
    setSelected(null)
    setSearch('')
  }
  const feedback = <>
    {error && <p role="alert">{error}</p>}
    {error && !pending && <button type="button" className="button" disabled={busy}
      onClick={() => { closeEditor(); void load() }}>重新載入</button>}
    {pending && !busy && <button type="button" className="button" disabled={!canManage}
      onClick={() => void publish(pending, true)}>查詢並重送原操作</button>}
  </>
  return <>
    <table className="governance-matrix">
      <caption>油脂截留器</caption>
      <thead><tr><th scope="col">角色</th><th scope="col">指派員工</th></tr></thead>
      <tbody>{(['administrator', 'user'] as const).map(rowRole => {
        const label = rowRole === 'administrator' ? '管理員' : '使用者'
        const editable = canManage && (rowRole === 'user' || canAppoint)
        const assigned = (rowRole === 'administrator' ? administrators : rows).filter(row => row.status === 'active')
        return <tr key={rowRole}><th scope="row">{label}</th><td>
        {loaded && rowRole === 'administrator' && !assigned.some(row => row.eligible) && <span className="governance-matrix__admin-warning" role="status">尚無有效管理員，請指定人選</span>}
        {busy && loaded && <span role="status"><InlineSpinner />處理中…</span>}{!loaded && !error && <span role="status"><InlineSpinner />載入資格中…</span>}
        {loaded && rowRole === 'user' && !assigned.length && <span className="governance-matrix__no-assignments">尚無指派員工</span>}
        {assigned.length > 0 && <ul className="governance-matrix__people">{assigned.map(row =>
          <li key={row.principalId} className="governance-matrix__person">
            {editable ? <button type="button" className="governance-matrix__person-name" disabled={busy || !!pending}
              onClick={() => {setRole(rowRole); selectPerson(row)}}>{row.displayName}</button> : <strong>{row.displayName}</strong>}
            <small className="governance-matrix__person-statuses">
              {row.eligible ? '有效' : !row.identityActive ? '身分無效' : '未生效或已到期'}
              {' · '}{row.validUntil ? new Date(row.validUntil).toLocaleString('zh-TW') + ' 截止' : '無截止日'}
            </small>
          </li>)}</ul>}
        {loaded && editable && <button type="button" className="governance-matrix__add"
          aria-label={`新增 油脂截留器${label} 指派`} disabled={busy || !!pending}
          onClick={() => { setRole(rowRole); setSearch(''); setNotice(''); setAdding(true) }}>＋ 新增</button>}
        {rowRole === 'user' && !editing && feedback}
        {rowRole === 'user' && notice && <p role="status">{notice}</p>}
      </td></tr>
      })}</tbody>
    </table>
    {editing && <dialog ref={dialog} className="governance-assignment-dialog governance-grease-trap-dialog" aria-labelledby="grease-trap-title"
      onCancel={event => { if (busy || pending) event.preventDefault(); else closeEditor() }}>
      <div className="governance-assignment-dialog__content">
        <header className="governance-assignment-dialog__header">
          <div><small>油脂截留器 · {role === 'administrator' ? '管理員' : '使用者'}</small><h2 id="grease-trap-title">{selected ? selected.displayName : '新增指派'}</h2></div>
          <button type="button" aria-label="關閉" className="governance-assignment-dialog__close"
            disabled={busy || !!pending} onClick={closeEditor}>×</button>
        </header>
        {feedback}
        {!selected ? <>
          <label className="governance-grease-trap-dialog__search">搜尋員工或 Email<input type="search" value={search} onChange={event => setSearch(event.target.value)} /></label>
          {candidates.length ? <ul className="governance-matrix__people">{candidates.map(row =>
            <li key={row.principalId}><button type="button" className="button" onClick={() => selectPerson(row)}>
              {row.displayName} · {row.email?.trim() || '未提供 Email'}
            </button></li>)}</ul> : <p>沒有符合條件的登入身分。</p>}
        </> : <form className="governance-assignment-form" aria-label="管理油脂截留器資格"
          onSubmit={event => { event.preventDefault(); if (!busy && !pending && selected.identityActive &&
            (!validUntil || Date.parse(validUntil) > Date.now())) void publish(command(selected, 'active')) }}>
          <div className="governance-grease-trap-dialog__account"><span>登入帳號</span><span>{selected.email?.trim() || '未提供 Email'}</span></div>
          <p className="governance-grease-trap-dialog__scope">{role === 'administrator' && '可管理使用者資格。'}可存取新版全部案件，含永久刪除案件。確認後立即發布。</p>
          <div className="governance-grease-trap-dialog__fields">
          <label>
            資格截止（可選）
            <input
              type="datetime-local"
              value={validUntil}
              onChange={(event) => setValidUntil(event.target.value)}
              disabled={busy}
            />
          </label>
          <label>
            變更原因（選填）
            <input
              maxLength={240}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              disabled={busy}
            />
          </label>
          </div>
          <footer className="governance-grease-trap-dialog__actions">
          {selected.status === 'active' && (
            <button
              type="button"
              className="button"
              disabled={busy || !!pending}
              onClick={() => void publish(command(selected, 'retired'))}
            >
              撤銷並發布
            </button>
          )}
          <button
            type="button"
            className="button"
            disabled={busy || !!pending}
            onClick={closeEditor}
          >
            取消
          </button>
          <button
            type="submit"
            className="button button--primary"
            disabled={
              busy ||
              !!pending ||
              !selected.identityActive ||
              (!!validUntil && Date.parse(validUntil) <= Date.now())
            }
          >
            {selected.status === 'active' ? '更新期限並發布' : '授予並發布'}
          </button>
          </footer>
        </form>}
      </div>
    </dialog>}
  </>
}
