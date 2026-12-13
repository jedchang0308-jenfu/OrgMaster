import { InlineSpinner } from './InlineSpinner'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { USERS_VERSION, USER_SYSTEMS, directoryUserLabel, userStatusLabel, userSystemName, type DirectoryUser, type UsersSnapshot, type UserSystemId } from '../governance/users'
import type { ProjedUserCommand, ProjedUsersSnapshot } from '../governance/projedUsers'
import { requestProjedUsers, ProjedUsersRequestFailure } from './GovernanceProjedUsers'
import './GovernanceUsers.css'
import { employeeIdentityKind, employeeIdentityLabel } from '../governance/employeeRelationship'

async function requestDirectory(system: 'all' | UserSystemId, signal?: AbortSignal): Promise<UsersSnapshot> {
  if (system === 'projed') {
    const value = await requestProjedUsers()
    return { contractVersion: USERS_VERSION, systems: [{ applicationId: 'projed', state: 'READY' }],
      users: value.users.map(account => ({
        id: account.principalId ? 'principal:' + account.principalId : 'projed:' + account.googleSubject,
        principalId: account.principalId, displayName: account.displayName, email: account.email,
        kind: employeeIdentityKind(account.employeeRelationship) === 'employee' ? 'employee' : 'nonemployee',
        employeeRelationship: account.employeeRelationship,
        systems: [{ applicationId: 'projed', status: !account.enabled ? 'DISABLED' : account.loginEligible ? 'ELIGIBLE' : 'INELIGIBLE', projed: account }],
      })) }
  }
  const response = await fetch('/api/orgmaster/users/v1' + (system === 'all' ? '' : '?applicationId=' + encodeURIComponent(system)), { credentials: 'same-origin', cache: 'no-store', signal })
  if (!response.ok) throw new Error(response.status === 401 ? '登入已失效，請重新登入。' : response.status === 403 ? '需要 OrgMaster 管理員權限。' : '目前無法讀取清單，請重新載入。')
  const value = await response.json() as UsersSnapshot
  if (value.contractVersion !== USERS_VERSION || !Array.isArray(value.users) || !Array.isArray(value.systems)
    || value.users.some(row => typeof row.id !== 'string' || !['employee', 'nonemployee'].includes(row.kind) || !Array.isArray(row.systems))) throw new Error('目前無法確認資料，請重新載入。')
  return value
}
// A one-use handoff between workspace hydration and the initial directory.
// Permission projections are per authenticated session and revision. No
// completed list survives a consumed handoff, invalidation or navigation.
const opening = new WeakMap<object, Promise<UsersSnapshot>>()
export function startOpeningDirectory(projection: object) {
  const controller = new AbortController()
  const request = requestDirectory('all', controller.signal)
  opening.set(projection, request)
  void request.catch(() => { if (opening.get(projection) === request) opening.delete(projection) })
  return () => {
    if (opening.get(projection) === request) {
      opening.delete(projection)
      controller.abort()
    }
  }
}

const externalLabels = { NONE: '無', PENDING: '待核准', ACTIVE: '有效', INACTIVE: '已停用', REJECTED: '已拒絕', WITHDRAWN: '已撤回' }
const identityLabels = { UNREGISTERED: '尚未首次登入', ACTIVE: '有效', INACTIVE: '已停用' }
const commandLabels = { disable: '停用 ProJED', restore: '恢復 ProJED', 'link-employee': '連結員工關係', 'unlink-employee': '停用員工關係' }
export type UserIdentityLink = {
  id: string; principalId: string; employeeId: string; employeeName: string; employeeActive: boolean
  subjectHint: string; issuer: string; status: 'active' | 'inactive'; accountType: string; canChangeStatus: boolean
}
type Props = {
  projection?: object; canManage: boolean; principalId: string; initialSystem?: 'all' | UserSystemId; onExternal: () => void; onRoles: () => void
  identityLinks?: UserIdentityLink[]; identityBusy?: boolean; onOpenEmployee?: (id: string) => void
  onIdentityStatus?: (link: UserIdentityLink) => void
}
const emptyLinks: UserIdentityLink[] = []
// Every user still has a real row. A block is only a browser layout boundary.
const rowsPerBlock = 32
function employeeRelationshipLabel(row: DirectoryUser) {
  return row.employeeRelationship?.status === 'ACTIVE' ? '員工關係有效'
    : row.employeeRelationship?.status === 'NONE' ? '無有效員工關係'
    : row.employeeRelationship?.status === 'CONFLICT' ? '關係衝突' : '無法確認'
}
export function GovernanceUsers({ projection, canManage, principalId, initialSystem = 'all', onExternal, onRoles, identityLinks = emptyLinks, identityBusy = false, onOpenEmployee, onIdentityStatus }: Props) {
  const [snapshot, setSnapshot] = useState<UsersSnapshot | null>(null)
  const [system, setSystem] = useState<'all' | UserSystemId>(initialSystem)
  const [search, setSearch] = useState(''), [kind, setKind] = useState('all'), [status, setStatus] = useState('all')
  const [selected, setSelected] = useState<string | null>(null), [confirm, setConfirm] = useState<ProjedUserCommand | null>(null)
  const [pending, setPending] = useState<ProjedUserCommand | null>(null), [busy, setBusy] = useState(false)
  const [error, setError] = useState(''), [notice, setNotice] = useState('')
  const dialog = useRef<HTMLDialogElement>(null), focusBefore = useRef<HTMLElement | null>(null)
  const actor = useRef({ principalId }), allowed = useRef(canManage), inFlight = useRef(false), loadGeneration = useRef(0)
  if (actor.current.principalId !== principalId) actor.current = { principalId }
  allowed.current = canManage
  const pendingRead = useRef<{ system: typeof system; controller: AbortController } | null>(null)
  const load = useCallback(async (requestedSystem = system, initial = false) => {
    if (pendingRead.current?.system === requestedSystem) return
    pendingRead.current?.controller.abort()
    const controller = new AbortController()
    pendingRead.current = { system: requestedSystem, controller }
    const prefetched = initial && requestedSystem === 'all' && projection ? opening.get(projection) : undefined
    if (prefetched && projection) opening.delete(projection)
    const expected = actor.current, generation = ++loadGeneration.current
    setError('')
    try {
      const value = await (prefetched ?? requestDirectory(requestedSystem, controller.signal))
      if (actor.current === expected && generation === loadGeneration.current) setSnapshot(value)
    } catch (failure) {
      if (actor.current === expected && generation === loadGeneration.current) { setSnapshot(null); setError((failure as Error).message) }
    } finally {
      if (pendingRead.current?.controller === controller) pendingRead.current = null
    }
  }, [system, projection])
  useEffect(() => {
    setSnapshot(null); setSelected(null); setPending(null); setConfirm(null); setNotice(''); setBusy(false); inFlight.current = false
    return () => {
      actor.current = { ...actor.current }
    }
  }, [principalId])
  useEffect(() => {
    setSnapshot(null)
    void load(system, true)
    return () => {
      pendingRead.current?.controller.abort()
      pendingRead.current = null
      ++loadGeneration.current
    }
  }, [principalId, projection])
  useEffect(() => { if (!canManage) setConfirm(null) }, [canManage])
  useEffect(() => { if (notice) { const timer = window.setTimeout(() => setNotice(''), 4000); return () => window.clearTimeout(timer) } }, [notice])
  // Match only exact Principals; an equal email never joins two accounts.
  const byPrincipal = useMemo(() => {
    const groups = new Map<string, UserIdentityLink[]>()
    for (const link of identityLinks) {
      const group = groups.get(link.principalId)
      if (group) group.push(link)
      else groups.set(link.principalId, [link])
    }
    return groups
  }, [identityLinks])
  const users = useMemo(() => {
    // Independently authorized bindings remain inspectable if the system
    // directory is unavailable. They do not imply any login eligibility.
    const native = snapshot?.users ?? []
    const present = new Set(native.map(user => user.principalId))
    const additional: DirectoryUser[] = []
    for (const [id, links] of byPrincipal) {
      if (!present.has(id)) additional.push({ id: 'principal:' + id, principalId: id,
        displayName: links[0].employeeName, email: null, kind: 'nonemployee', systems: [] })
    }
    return additional.length ? native.concat(additional) : native
  }, [snapshot, byPrincipal])
  const current = selected ? users.find(row => row.id === selected) : undefined
  const currentLinks = current?.principalId ? byPrincipal.get(current.principalId) ?? emptyLinks : emptyLinks
  useEffect(() => {
    const node = dialog.current
    if (current && node && !node.open) node.showModal()
    else if (!current && node?.open) { node.close(); focusBefore.current?.focus() }
  }, [current])
  function applyProjed(value: ProjedUsersSnapshot) {
    const records = new Map(value.users.map(row => [row.googleSubject, row]))
    setSnapshot(previous => previous && { ...previous, users: previous.users.map(row => {
      const latestAccount = row.systems.flatMap(app => app.projed ? [records.get(app.projed.googleSubject)] : []).find(Boolean)
      return { ...row, employeeRelationship: latestAccount ? latestAccount.employeeRelationship : row.employeeRelationship,
        systems: row.systems.flatMap(app => {
          if (app.applicationId !== 'projed' || !app.projed) return [app]
          const latest = records.get(app.projed.googleSubject)
          return latest ? [{ ...app, projed: latest, status: !latest.enabled ? 'DISABLED' as const : latest.loginEligible ? 'ELIGIBLE' as const : 'INELIGIBLE' as const }] : []
        }) }
      }) })
  }
  async function decide(command: ProjedUserCommand, retry = false) {
    if (!allowed.current || inFlight.current) return
    const expected = actor.current
    inFlight.current = true; ++loadGeneration.current
    setBusy(true); setError(''); setNotice(''); setConfirm(null); setPending(command)
    let sent = false
    try {
      if (retry) {
        const readback = await requestProjedUsers()
        if (actor.current !== expected || !allowed.current) return
        applyProjed(readback)
      }
      if (actor.current !== expected || !allowed.current) return
      sent = true
      const value = await requestProjedUsers(command)
      if (actor.current !== expected) return
      applyProjed(value); setPending(null)
      const row = value.users.find(item => item.googleSubject === command.googleSubject)
      setNotice(command.action === 'link-employee' ? row?.employeeLink?.status === 'ACTIVE'
        ? '員工關係已確認。請重新登入 ProJED，原帳號與資料保留。' : '原操作已確認；目前員工關係未生效。'
        : command.action === 'unlink-employee' ? row?.employeeLink?.status === 'INACTIVE'
        ? '員工關係已停用，原帳號與資料保留。' : '原操作已確認；請依目前員工關係狀態操作。'
        : row ? row.enabled ? 'ProJED 已啟用；需重新登入，原已撤銷的協作資格不會恢復。' : 'ProJED 已停用；其他子系統不受影響。' : '原操作已確認；目前清單已無此 ProJED 帳號。')
    } catch (failure) {
      if (actor.current !== expected) return
      if (sent && failure instanceof ProjedUsersRequestFailure && failure.status < 500) setPending(null)
      setError(failure instanceof ProjedUsersRequestFailure ? failure.message : '連線中斷，目前無法確認操作結果。')
    } finally { if (actor.current === expected) { inFlight.current = false; setBusy(false) } }
  }
  const unavailable = useMemo(() => USER_SYSTEMS.filter(app => !snapshot?.systems.some(source =>
    source.applicationId === app.id && source.state === 'READY')), [snapshot])
  const ready = useCallback((id: UserSystemId) => !unavailable.some(app => app.id === id), [unavailable])
  const changeSystem = useCallback((next: 'all' | UserSystemId) => {
    if (next === system) return
    setSystem(next)
    setSnapshot(null); setSelected(null); setConfirm(null)
    void load(next)
  }, [system, load])
  const query = search.trim().toLocaleLowerCase()
  // Own row elements only for the current response. Keep stable block keys
  // while typing or filtering so unaffected rows and buttons stay mounted.
  const table = useMemo(() => {
    const entries = []
    for (const row of users) {
      const apps = row.systems.filter(app => ready(app.applicationId) && (system === 'all' || system === app.applicationId))
      if (system !== 'all' && !apps.length) continue
      const label = directoryUserLabel(row)
      const listed = system === 'all' ? apps.filter(app => app.status === 'ELIGIBLE' || app.applicationId === 'projed') : apps
      const element = <tr key={row.id}>
        <td><strong>{label}</strong>{row.email && row.email !== label && <small>{row.email}</small>}{!row.email && row.principalId && row.principalId !== label && <small>{row.principalId}</small>}</td>
        <td>{employeeIdentityLabel(row.employeeRelationship)}</td>
        <td>{employeeRelationshipLabel(row)}</td>
        <td>{system === 'all' ? <div className="users-apps">{listed.length ? listed.map(app =>
          <button className="users-link" key={app.applicationId} onClick={() => { changeSystem(app.applicationId); setStatus('all') }}>
            {userSystemName(app.applicationId)}{app.status === 'DISABLED' ? '（已停用）' : app.status === 'INELIGIBLE' ? '（不具資格）' : ''}
          </button>) : '無已確認資格'}</div>
          : listed.map(app => <span key={app.applicationId}>{userStatusLabel(app.status)}</span>)}</td>
        <td><button className="users-link" aria-label={`查看 ${label}`} onClick={() => {
          focusBefore.current = document.activeElement as HTMLElement
          setSelected(row.id); setConfirm(null)
        }}>查看</button></td>
      </tr>
      entries.push({ row, apps, element })
    }
    return entries
  }, [users, system, ready, changeSystem])
  const rows = useMemo(() => {
    const blocks = []
    for (let start = 0; start < table.length; start += rowsPerBlock) {
      const visible = []
      for (let i = start; i < start + rowsPerBlock && i < table.length; ++i) {
        const { row, apps, element } = table[i]
        if (kind !== 'all' && employeeIdentityKind(row.employeeRelationship) !== kind) continue
        if (status !== 'all' && !apps.some(app => app.status === status)) continue
        if (query && ![row.displayName, row.email, row.principalId, row.id,
          ...(byPrincipal.get(row.principalId ?? '') ?? []).flatMap(link => [link.subjectHint, link.employeeName])
        ].some(value => value?.toLocaleLowerCase().includes(query))) continue
        visible.push(element)
      }
      if (visible.length) blocks.push(
        <tbody key={start} style={{ '--directory-rows': visible.length } as React.CSSProperties}>{visible}</tbody>
      )
    }
    return blocks
  }, [table, byPrincipal, kind, status, query])
  const tabs = [{ id: 'all' as const, name: '全部' }, ...USER_SYSTEMS]
  function close() { setSelected(null); setConfirm(null) }
  const feedback = <>{error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    {pending && !busy && <p role="status">ProJED 操作結果尚未確認。{canManage && <button className="button" onClick={() => void decide(pending, true)}>查詢並重送原操作</button>}</p>}</>
  return <section className="governance-section governance-users" aria-label="使用者管理" aria-busy={busy || identityBusy || (!snapshot && !error)}>
    <div className="governance-section-heading"><h2>使用者管理</h2><button className="button" disabled={busy || identityBusy} onClick={() => void load()}>重新載入</button></div>
    <div className="users-tabs" role="tablist" aria-label="子系統">{tabs.map((tab, index) => <button key={tab.id} role="tab" aria-selected={system === tab.id} tabIndex={system === tab.id ? 0 : -1} onClick={() => changeSystem(tab.id)} onKeyDown={event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
      event.preventDefault()
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length
      changeSystem(tabs[next].id); (event.currentTarget.parentElement?.children[next] as HTMLElement).focus()
    }}>{tab.name}</button>)}</div>
    <div className="governance-inline-form users-filters">
      <label>搜尋<input type="search" placeholder="姓名、Email 或 Principal" value={search} onChange={event => setSearch(event.target.value)} /></label>
      <label>身分類型<select value={kind} onChange={event => setKind(event.target.value)}><option value="all">全部類型</option><option value="employee">員工</option><option value="nonemployee">非員工</option><option value="unknown">待確認</option></select></label>
      <label>登入資格<select value={status} onChange={event => setStatus(event.target.value)}><option value="all">全部狀態</option><option value="ELIGIBLE">具登入資格</option><option value="INELIGIBLE">不具登入資格</option><option value="DISABLED">已停用</option></select></label>
    </div>
    {system === 'projed' && <button className="users-link users-review" onClick={onExternal}>外部協作資格審核 →</button>}
    {snapshot && (busy || identityBusy) && <p role="status"><InlineSpinner />處理中…</p>}{snapshot && unavailable.filter(app => system === 'all' || system === app.id).map(app => <p role="status" key={app.id}>{app.name}：無法取得資格資料。<button className="users-link" disabled={busy} onClick={() => void load()}>重新載入</button></p>)}
    {!current && feedback}
    {users.some(row => !row.employeeRelationship || row.employeeRelationship.status === 'UNAVAILABLE') && <p role="status">中央員工關係目前無法確認，請重新載入。</p>}
    {users.some(row => row.employeeRelationship?.status === 'CONFLICT') && <p role="status">中央員工關係有衝突，請確認綁定。</p>}
    {!snapshot && !error && <p role="status"><InlineSpinner />載入中…</p>}
    {snapshot && !rows.length && <p>{users.length ? '沒有符合條件的使用者。' : '尚無使用者。'}</p>}
    {!!rows.length && <div className="users-table"><table><thead><tr><th scope="col">使用者</th><th scope="col">身分類型</th><th scope="col">員工關係</th><th scope="col">{system === 'all' ? '子系統資格' : '登入資格'}</th><th scope="col"><span className="users-sr-only">操作</span></th></tr></thead>{rows}</table></div>}
    <dialog ref={dialog} className="users-dialog" aria-labelledby="users-detail-title" onCancel={event => { event.preventDefault(); close() }}>
      {current && <><div className="users-detail-heading"><div><h2 id="users-detail-title">{directoryUserLabel(current)}</h2><small>{current.email}</small></div><button className="users-link" aria-label="關閉使用者明細" onClick={close}>關閉</button></div>
        <p>中央員工身分：{employeeIdentityLabel(current.employeeRelationship)}</p>
        {current.employeeRelationship?.status === 'ACTIVE' && current.employeeRelationship.source && <p>員工關係來源：{current.employeeRelationship.source === 'CENTRAL' ? '中央員工關係' : '管理員確認連結'}</p>}
        {current.employeeRelationship?.status === 'ACTIVE' && current.employeeRelationship.employeeId && onOpenEmployee && <button className="users-link" onClick={() => { close(); onOpenEmployee(current.employeeRelationship!.employeeId!) }}>查看員工</button>}
        {!!currentLinks.length && <h3>帳號綁定設定</h3>}
        {currentLinks.map(link => <div className="users-account-detail" key={link.id}>
          <dl>
            <div><dt>登入帳號</dt><dd>{current.email || '未提供 Email'}</dd></div>
            <div><dt>綁定員工</dt><dd>{onOpenEmployee ? <button className="users-link" onClick={() => { close(); onOpenEmployee(link.employeeId) }}>{link.employeeName}</button> : link.employeeName}</dd></div>
            <div><dt>帳號類型</dt><dd>{link.accountType}</dd></div>
            <div><dt>設定狀態</dt><dd>{link.status === 'active' ? '啟用' : '停用'}{link.canChangeStatus && onIdentityStatus && <button className="users-link" disabled={busy || identityBusy || !!pending} onClick={() => onIdentityStatus(link)}>{link.status === 'active' ? '停用身分連結' : '重新啟用身分連結'}</button>}</dd></div>
          </dl>
        </div>)}
        {current.principalId && <details className="users-account-identifiers"><summary>帳號識別資訊</summary><small>Principal · {current.principalId}</small>{current.systems.map(app => app.projed?.accountId ? <small key={app.applicationId}>ProJED UUID · {app.projed.accountId}</small> : null)}{currentLinks.map(link => <small key={link.id}>Issuer · {link.issuer}</small>)}</details>}
        <h3>子系統登入資格</h3>
        {USER_SYSTEMS.map(app => {
          const entry = current.systems.find(item => item.applicationId === app.id), account = entry?.projed
          return <div className="users-app-detail" key={app.id}><div className="users-app-detail-heading"><strong>{app.name}</strong><span>{!ready(app.id) ? '無法取得' : entry ? userStatusLabel(entry.status) : '未登錄'}</span>
            {ready(app.id) && account && canManage && <button className="button" disabled={busy || !!pending} onClick={() => setConfirm({ commandId: crypto.randomUUID(), googleSubject: account.googleSubject, expectedRevision: account.revision, action: account.enabled ? 'disable' : 'restore' })}>{account.enabled ? '停用' : '恢復'}</button>}
            {ready(app.id) && entry && app.id !== 'projed' && <button className="users-link" onClick={() => { close(); onRoles() }}>查看角色</button>}</div>
            {ready(app.id) && account && <dl><div><dt>身分狀態</dt><dd>{identityLabels[account.identityStatus]}</dd></div><div><dt>外部協作資格</dt><dd>{externalLabels[account.externalStatus]}</dd></div></dl>}
            {ready(app.id) && account && current.employeeRelationship?.status === 'ACTIVE' && current.employeeRelationship.source === 'CENTRAL'
              ? <p>ProJED 登入自動套用，無需重複確認。</p>
              : ready(app.id) && account?.employeeLink && <div>
              <p>ProJED 員工連結：{account.employeeLink.employeeName} {account.employeeLink.employeeNumber} · {account.employeeLink.status === 'ACTIVE' ? '關係有效' : account.employeeLink.status === 'AVAILABLE' ? '待確認關係' : '關係已停用'}</p>
              {canManage && <button className="button" disabled={busy || !!pending || !account.enabled}
                onClick={() => setConfirm({ commandId: crypto.randomUUID(), googleSubject: account.googleSubject,
                  expectedRevision: account.revision, employeeId: account.employeeLink!.employeeId, linkRevision: account.employeeLink!.revision,
                  action: account.employeeLink!.status === 'ACTIVE' ? 'unlink-employee' : 'link-employee' })}>
                {account.employeeLink.status === 'ACTIVE' ? '停用員工關係' : '確認員工關係'}
              </button>}
            </div>}
          </div>
        })}
        {feedback}
        {confirm && canManage && <div className="users-confirm" role="group" aria-label="確認 ProJED 操作"><strong>{commandLabels[confirm.action]}？</strong><p>{confirm.action === 'link-employee' || confirm.action === 'unlink-employee'
          ? '原帳號、成員角色與資料保留；既有 ProJED 登入將失效，需重新登入。'
          : confirm.action === 'disable' ? '只停用此帳號的 ProJED 登入資格，既有 ProJED 登入將失效；其他子系統不受影響。' : '恢復後需重新登入 ProJED，原已撤銷的邀請與協作資格不會恢復。'}</p><button className="button" autoFocus disabled={busy || !!pending} onClick={() => void decide(confirm)}>{confirm.action === 'disable' ? '確認停用' : confirm.action === 'restore' ? '確認恢復' : '確認' + commandLabels[confirm.action]}</button><button className="button" onClick={() => setConfirm(null)}>取消</button></div>}
      </>}
    </dialog>
  </section>
}
