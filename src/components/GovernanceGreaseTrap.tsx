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
          ? '需要 OrgMaster 管理員資格。'
          : response.status === 409
            ? '資格或身分已變更，請重新載入。'
            : response.status < 500
              ? '請檢查期限及原因後重試。'
              : '目前無法確認操作結果，請查詢後重送原操作。',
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
        setRows(value.users)
        setLoaded(true)
      }
    } catch (failure) {
      if (identity.current === expected) setError((failure as Error).message)
    } finally {
      if (identity.current === expected) setBusy(false)
    }
  }
  useEffect(() => {
    setRows([])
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
    if (!canManage) setSelected(null)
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
        setRows(current.users)
      }
      if (identity.current !== expected || !allowed.current) return
      sent = true
      const result = await requestGreaseTrapQualifications(command)
      if (identity.current !== expected) return
      setRows(result.users)
      setSelected(null)
      setPending(null)
      setNotice('已發布目前資格；受影響帳號需重新登入新版系統。')
    } catch (failure) {
      if (identity.current !== expected) return
      if (
        !sent ||
        (failure instanceof QualificationFailure && failure.status < 500)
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
      commandId: crypto.randomUUID(),
      principalId: row.principalId,
      employeeId: row.employeeId,
      expectedRevision: row.revision,
      status,
      validFrom: row.validFrom ?? new Date().toISOString(),
      validUntil:
        status === 'retired'
          ? row.validUntil
          : validUntil
            ? new Date(validUntil).toISOString()
            : null,
      reason: reason.trim(),
    }
  }
  const filtered = rows.filter((row) =>
    [row.displayName, row.employeeId, row.principalId].some((value) =>
      value.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
    ),
  )
  return (
    <section className="governance-section" aria-labelledby="grease-trap-title">
      <h2 id="grease-trap-title">油脂截留器使用資格</h2>
      <p>
        獲授者共享新版全部案件，可建案、計算、保存、輸出報告及永久刪除案件。授予後立即發布；舊版資料獨立保留。
      </p>
      <div className="governance-assignment-form">
        <label>
          搜尋員工
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <button
          type="button"
          className="button"
          disabled={busy}
          onClick={() => void load()}
        >
          重新載入
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {pending && (
        <div role="status">
          <p>原操作結果待確認，已暫停其他變更。</p>
          <button
            type="button"
            className="button"
            disabled={busy || !canManage}
            onClick={() => void publish(pending, true)}
          >
            查詢並重送原操作
          </button>
        </div>
      )}
      {!loaded && !error && <p role="status">載入資格中…</p>}
      {loaded && (
        <div className="governance-table-wrap">
          <table className="governance-table">
            <thead>
              <tr>
                <th>員工</th>
                <th>資格</th>
                <th>截止</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((row) => (
                <tr key={row.principalId}>
                  <td>
                    {row.displayName}
                    <small>{row.employeeId}</small>
                  </td>
                  <td>
                    {row.eligible
                      ? '有效'
                      : row.status === 'unassigned'
                        ? '尚未授予'
                        : row.status === 'retired'
                          ? '已撤銷'
                          : !row.identityActive
                            ? '身分無效'
                            : '未生效或已到期'}
                  </td>
                  <td>
                    {row.validUntil
                      ? new Date(row.validUntil).toLocaleString('zh-TW')
                      : '—'}
                  </td>
                  <td>
                    {canManage && (
                      <button
                        type="button"
                        className="button"
                        disabled={busy || !!pending}
                        onClick={() => {
                          setSelected(row)
                          setReason('')
                          setValidUntil(dateInput(row.validUntil))
                          setNotice('')
                        }}
                      >
                        管理資格
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {loaded && !filtered.length && <p>沒有符合條件的員工登入身分。</p>}
      {selected && canManage && (
        <form
          className="governance-assignment-form"
          aria-label="管理油脂截留器資格"
          onSubmit={(event) => {
            event.preventDefault()
            void publish(command(selected, 'active'))
          }}
        >
          <strong>{selected.displayName}</strong>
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
            變更原因
            <input
              required
              maxLength={240}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              disabled={busy}
            />
          </label>
          <button
            type="submit"
            className="button button--primary"
            disabled={
              busy ||
              !!pending ||
              !selected.identityActive ||
              !reason.trim() ||
              (!!validUntil && Date.parse(validUntil) <= Date.now())
            }
          >
            授予並發布
          </button>
          {selected.status === 'active' && (
            <button
              type="button"
              className="button"
              disabled={busy || !!pending || !reason.trim()}
              onClick={() => void publish(command(selected, 'retired'))}
            >
              撤銷並發布
            </button>
          )}
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() => setSelected(null)}
          >
            取消
          </button>
        </form>
      )}
    </section>
  )
}
