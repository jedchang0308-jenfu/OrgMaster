import { InlineSpinner } from './InlineSpinner'
import { useEffect, useRef, useState } from 'react'
import { loadGovernanceAudit, type GovernanceApiSnapshot } from '../governance/apiClient'
import { formatGovernanceDateTime } from '../governance/governancePresentation'
import type { Employee } from '../types'

type Event = { id: string; occurredAt: string; action: string; entityId?: string | null; entityType?: string;
  actorPrincipalId?: string; actorName?: string; employeeId?: string; employeeName?: string; applicationId?: string;
  roleName?: string; reason?: string; commandResult?: { versionId?: string; change?: {applicationId:string;employeeId:string;roleName:string} } }
type Page = { items: Event[]; nextCursor: string | null }
type Version = GovernanceApiSnapshot['document']['publishedVersions'][number]
type ChangeDetail = { event: Event; version?: Version; system: string; role: string; target: string; action: string; actor: string }
const applications: Record<string, string> = { platform: '平台', orgmaster: 'OrgMaster', 'ai-pdm': 'AI-PDM', 'financial-management-system': 'JF-FMS', 'grease-trap': '油脂截留器' }
const actions: Record<string, string> = {
  UPSERT_ROLE_ASSIGNMENT: '新增／調整指派', REVOKE_ROLE_ASSIGNMENT: '撤銷指派', RESTORE_ROLE_ASSIGNMENT: '啟用指派', REMOVE_ROLE_ASSIGNMENT: '刪除指派',
  UPSERT_ROLE_DELEGATION: '設定代理', REVOKE_ROLE_DELEGATION: '撤銷代理', ADOPT_ROLE_CATALOG: '更新角色目錄', UPSERT_APPLICATION_ROLE: '新增／調整角色',
  grant_application_administrator: '指定管理員', grant_application_administrators_batch: '指定管理員', revoke_application_administrator: '撤銷管理員',
  grant_platform_super_admin: '指定平台超級管理員', revoke_platform_super_admin: '撤銷平台超級管理員',
  grant_platform_administrator: '指定平台超級管理員', revoke_platform_administrator: '撤銷平台超級管理員',
  PUBLISH_ASSIGNMENTS: '歷史發布', ACTIVATE_ASSIGNMENT_VERSION: '歷史版本啟用', GOVERNANCE_INITIALIZED: '初始化', ORGMASTER_SYSTEM_CATALOG_SYNCED: '更新系統角色目錄',
  financial_role_assignment_upsert:'新增／調整指派',financial_role_assignment_revoke:'撤銷指派',
}

export function GovernanceChanges({ snapshot, employees, principalId }: { snapshot: GovernanceApiSnapshot; employees: Employee[]; principalId: string }) {
  const [events, setEvents] = useState<Event[]>([]), [grease, setGrease] = useState<Event[]>([])
  const [cursors, setCursors] = useState<[string | null, string | null]>([null, null])
  const [errors, setErrors] = useState<string[]>([]), [busy, setBusy] = useState(false)
  const [selectedDetail, setSelectedDetail] = useState<ChangeDetail | null>(null)
  const identity = useRef({ principalId })
  if (identity.current.principalId !== principalId) identity.current = { principalId }
  async function load(reset = false) {
    const expected = identity.current
    setBusy(true); setErrors([])
    const jobs = [
      reset || cursors[0] ? loadGovernanceAudit(100, reset ? null : cursors[0]).then(result => result.payload as Page) : Promise.resolve(null),
      reset || cursors[1] ? fetch('/api/orgmaster/grease-trap-qualifications/v1/changes' + (!reset && cursors[1] ? '?cursor=' + encodeURIComponent(cursors[1]) : ''), { credentials: 'same-origin', cache: 'no-store' }).then(async response => {
        if (!response.ok) throw new Error('油脂截留器變更紀錄載入失敗')
        const value = await response.json()
        if (value.contractVersion !== 'orgmaster.grease-trap-changes.v1' || !Array.isArray(value.items)) throw new Error('油脂截留器變更紀錄回應無效')
        return value as Page
      }) : Promise.resolve(null),
    ]
    const results = await Promise.allSettled(jobs)
    if (identity.current !== expected) return
    const next: [string | null, string | null] = reset ? [null, null] : [...cursors]
    const failures: string[] = []
    results.forEach((result, index) => {
      if (result.status === 'rejected') { failures.push(index === 0 ? '角色治理變更紀錄載入失敗' : '油脂截留器變更紀錄載入失敗'); return }
      if (!result.value) return
      const page = result.value
      const setter = index === 0 ? setEvents : setGrease
      setter(current => reset ? page.items : [...new Map([...current, ...page.items].map(event => [event.id,event])).values()])
      next[index] = page.nextCursor
    })
    setCursors(next); setErrors(failures); setBusy(false)
  }
  useEffect(() => {
    setEvents([]); setGrease([]); setCursors([null, null]); void load(true)
    return () => { identity.current = { ...identity.current } }
  }, [principalId])
  const versions = snapshot.document.publishedVersions
  const policies = versions.map(version => version.policy)
  const employeeName = (id?: string | null) => employees.find(employee => employee.id === id)?.name ?? '未記錄人員'
  const actorName = (event: Event) => event.actorName || employeeName(policies.flatMap(policy => policy.identityLinks).find(link => link.principalId === event.actorPrincipalId)?.employeeId)
  const covered = new Set(events.map(event => event.commandResult?.versionId ?? event.entityId))
  const historical: Event[] = snapshot.versions.filter(version => !covered.has(version.id)).map(version => ({
    id: 'version:' + version.id, entityId: version.id, entityType: 'assignmentVersion', occurredAt: version.publishedAt,
    action: 'PUBLISH_ASSIGNMENTS', reason: version.publishReason, actorPrincipalId: version.publishedByPrincipalId,
  }))
  const meaningfulEvents = events.filter(event => event.action !== 'PUBLISH_ASSIGNMENTS' || !events.some(other => other !== event && other.commandResult?.versionId === event.entityId))
  const records = [...meaningfulEvents, ...grease, ...historical].sort((left, right) => Date.parse(right.occurredAt) - Date.parse(left.occurredAt))
  return <section className="governance-section" aria-label="變更紀錄">
    <div className="governance-section-heading"><h2>變更紀錄</h2><button type="button" className="button" disabled={busy} onClick={() => void load(true)}>重新載入</button></div>
    {errors.map(error => <p key={error} role="alert">{error}</p>)}
    {busy && <p role="status"><InlineSpinner />載入變更紀錄…</p>}
    {!busy && !records.length && !errors.length && <p className="governance-empty">尚無變更紀錄</p>}
    {!!records.length && <div className="governance-table-wrap"><table className="governance-table governance-changes-table">
      <thead><tr><th>時間</th><th>系統</th><th>角色</th><th>指派對象</th><th>變更內容</th><th>操作者</th><th>明細</th></tr></thead>
      <tbody>{records.map(event => {
        const change = event.commandResult?.change
        const version = versions.find(version => version.id === (event.commandResult?.versionId ?? event.entityId))
        const policy = version?.policy
        const assignments = policy?.roleAssignments ?? policies.flatMap(value => value.roleAssignments)
        const assignment = assignments.find(value => value.id === event.entityId)
        const previous = version && versions.filter(value => value.versionNumber < version.versionNumber).sort((a,b) => b.versionNumber-a.versionNumber)[0]
        const grants = policy?.administration?.grants.filter(grant => JSON.stringify(grant) !== JSON.stringify(previous?.policy.administration?.grants.find(old => old.id === grant.id))) ?? []
        const system = change ? applications[change.applicationId] : event.applicationId ? applications[event.applicationId] : assignment ? applications[assignment.applicationId]
          : grants.length ? [...new Set(grants.map(grant => grant.applicationId ? applications[grant.applicationId] : '平台'))].join('、') : '角色治理'
        const role = change?.roleName ?? event.roleName ?? assignment?.roleNameSnapshot ?? (grants.length ? [...new Set(grants.map(grant => grant.roleCode === 'platform_super_admin' ? '平台超級管理員' : '管理員'))].join('、') : '')
        const target = change ? employeeName(change.employeeId) : event.employeeName || (event.employeeId || assignment?.employeeId ? employeeName(event.employeeId ?? assignment?.employeeId)
          : grants.length ? [...new Set(grants.map(grant => employeeName(grant.employeeId)))].join('、') : '—')
        const action = actions[event.action] ?? (event.applicationId === 'grease-trap' ? event.action : '治理設定變更')
        return <tr key={event.id}><td><time dateTime={event.occurredAt}>{formatGovernanceDateTime(event.occurredAt)}</time></td>
          <td>{system}</td><td>{role || '—'}</td><td>{target}</td><td>{action}</td>
          <td>{actorName(event)}</td><td><button type="button" className="governance-change-details-button" aria-haspopup="dialog" onClick={() => setSelectedDetail({event, version, system, role: role || '—', target, action, actor: actorName(event)})}>查看明細</button></td></tr>
      })}</tbody></table></div>}
    {(cursors[0] || cursors[1]) && <button type="button" className="button" disabled={busy} onClick={() => void load()}>載入更多</button>}
    <GovernanceChangeDetailsDialog detail={selectedDetail} employeeName={employeeName} onClose={() => setSelectedDetail(null)} />
  </section>
}

function GovernanceChangeDetailsDialog({detail, employeeName, onClose}: {detail: ChangeDetail | null; employeeName: (id?: string | null) => string; onClose: () => void}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (detail && !element.open) element.showModal()
    if (!detail && element.open) element.close()
  }, [detail])
  if (!detail) return <dialog ref={dialog} className="governance-change-dialog" aria-labelledby="governance-change-dialog-title" />
  const {event, version, system, role, target, action, actor} = detail
  return <dialog ref={dialog} className="governance-change-dialog" aria-labelledby="governance-change-dialog-title" onClose={onClose}
    onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close() }}>
    <div className="governance-change-dialog__content">
      <header className="governance-assignment-dialog__header"><div><small>變更紀錄</small><h2 id="governance-change-dialog-title">變更明細</h2></div>
        <button type="button" className="governance-assignment-dialog__close" aria-label="關閉變更明細" onClick={() => dialog.current?.close()}>×</button></header>
      <dl className="governance-change-dialog__summary">
        <div><dt>時間</dt><dd><time dateTime={event.occurredAt}>{formatGovernanceDateTime(event.occurredAt)}</time></dd></div>
        <div><dt>系統</dt><dd>{system}</dd></div><div><dt>角色</dt><dd>{role}</dd></div>
        <div><dt>指派對象</dt><dd>{target}</dd></div><div><dt>變更內容</dt><dd>{action}</dd></div>
        <div><dt>操作者</dt><dd>{actor}</dd></div>
        <div className="governance-change-dialog__reason"><dt>變更原因</dt><dd>{event.reason || '未填寫變更原因'}</dd></div>
      </dl>
      {version && <section className="governance-change-dialog__version" aria-label={`紀錄版本 ${version.versionNumber}`}>
        <h3>紀錄版本 {version.versionNumber}</h3>
        <ul>{version.policy.roleAssignments.map(value => <li key={value.id}>{employeeName(value.employeeId)} · {applications[value.applicationId] ?? value.applicationId} · {value.roleNameSnapshot} · {value.status === 'active' ? '有效' : '已撤銷'}</li>)}</ul>
      </section>}
      <footer className="governance-assignment-dialog__footer"><button type="button" className="button" onClick={() => dialog.current?.close()}>關閉</button></footer>
    </div>
  </dialog>
}
