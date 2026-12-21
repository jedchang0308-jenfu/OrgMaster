import { InlineSpinner } from './InlineSpinner'
import { useEffect, useRef, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { loadAdministrationWorkspace, type AdministrationWorkspace } from '../governance/apiClient'
import { ADMINISTRATIVE_APPLICATION_IDS } from '../governance/administrationContract'
import type { AdministrativeGrantV1 } from '../governance/types'
import type { Employee } from '../types'
import { GovernanceAdministrators } from './GovernanceAdministrators'

export type AdministratorScope = 'platform' | typeof ADMINISTRATIVE_APPLICATION_IDS[number]
export type AdministratorTarget = { applicationId: AdministratorScope; employeeId?: string }
const systemNames: Record<AdministratorScope, string> = { 'erp-hcm': 'ERP/HCM', platform: '平台', orgmaster: 'OrgMaster', 'ai-pdm': 'AI-PDM', 'financial-management-system': 'JF-FMS', projed: 'ProJet', 'grease-trap': '油脂截留器' }

export function GovernanceAdministratorRow({ applicationId, grants, employeeName, canManage, unavailable = false, at = Date.now(), onOpen }: {
  applicationId: AdministratorScope; grants: AdministrativeGrantV1[]; employeeName: (id: string) => string
  canManage: boolean; unavailable?: boolean; at?: number; onOpen: (target: AdministratorTarget) => void
}) {
  const assignees = [...new Set(grants.filter(grant =>
    (applicationId === 'platform' ? grant.roleCode === 'platform_super_admin' : grant.roleCode === 'application_system_admin' && grant.applicationId === applicationId)
    && grant.status === 'active' && Date.parse(grant.validFrom) <= at && (!grant.validTo || at < Date.parse(grant.validTo))
  ).map(grant => grant.employeeId))]
  const inherited = applicationId === 'platform' ? [] : [...new Set(grants.filter(grant =>
    grant.roleCode === 'platform_super_admin' && grant.status === 'active'
    && Date.parse(grant.validFrom) <= at && (!grant.validTo || at < Date.parse(grant.validTo))
  ).map(grant => grant.employeeId))]
  const role = applicationId === 'platform' ? '平台超級管理員' : '管理員'
  return <tr><th scope="row">{role}</th><td>
    {unavailable ? <span role="status">管理員名單尚未載入</span> : assignees.length ? <ul className="governance-matrix__people">{assignees.map(id =>
      <li key={id}>{canManage ? <button type="button" className="governance-matrix__person-name" onClick={() => onOpen({ applicationId, employeeId: id })}>{employeeName(id)}</button> : employeeName(id)}</li>
    )}</ul> : inherited.length ? <span>尚無直接任用的本站管理員</span> : <span className="governance-matrix__admin-warning" role="status"><AlertTriangle size={14} aria-hidden="true" />{applicationId === 'platform' ? '尚無有效平台超級管理員' : '尚無有效管理員，請指定人選'}</span>}
    {!unavailable && applicationId === 'platform' && assignees.length > 0 && <small>平台超級管理員 · 全系統全部權限</small>}
    {!unavailable && inherited.length > 0 && <div><small>繼承自平台超管 · {inherited.map(employeeName).join('、')}。移除本站任用不會取消超管權限。</small></div>}
    {canManage && !unavailable && <button type="button" className="governance-matrix__add" aria-label={applicationId === 'platform' ? '新增 平台超級管理員指派' : `新增 ${systemNames[applicationId]} ${role}指派`} onClick={() => onOpen({ applicationId })}>＋ 新增</button>}
  </td></tr>
}

export function GovernanceAdministratorDialog({ target, employees, canManage, onChanged, onClose }: {
  target: AdministratorTarget; employees: Employee[]; canManage: boolean; onChanged: () => void; onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [closeBlocked, setCloseBlocked] = useState(false)
  const previousFocus = useRef<HTMLElement | null>(null)
  useEffect(() => {
    previousFocus.current = document.activeElement as HTMLElement
    dialog.current?.showModal()
    return () => { previousFocus.current?.focus() }
  }, [])
  return <dialog ref={dialog} className="governance-assignment-dialog governance-administrator-dialog" aria-labelledby="administrator-dialog-title" onCancel={event => { event.preventDefault(); if (!closeBlocked) onClose() }}>
    <div className="governance-assignment-dialog__content">
      <header className="governance-assignment-dialog__header"><div><small>{systemNames[target.applicationId]}</small><h2 id="administrator-dialog-title">{target.applicationId === 'platform' ? '平台超級管理員' : '管理員'}設定</h2></div><button type="button" className="governance-assignment-dialog__close" aria-label="關閉管理員設定" disabled={closeBlocked} onClick={onClose}>×</button></header>
      <GovernanceAdministrators employees={employees} initialApplicationId={target.applicationId} context={{ employeeId: target.employeeId }} canMutate={canManage} onCloseBlocked={setCloseBlocked} onChanged={onChanged} />
    </div>
  </dialog>
}

/** The independent appointment entry only reads administration metadata. */
export function GovernanceAdministrationAssignments() {
  const [workspace, setWorkspace] = useState<AdministrationWorkspace | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const readFlight = useRef<Promise<AdministrationWorkspace> | null>(null)
  const [error, setError] = useState(''), [target, setTarget] = useState<AdministratorTarget | null>(null)
  const [mobile, setMobile] = useState(false), [at, setAt] = useState(Date.now())
  useEffect(() => { const timer = window.setInterval(() => setAt(Date.now()), 60_000); return () => window.clearInterval(timer) }, [])
  async function refresh() {
    const flight = readFlight.current ??= loadAdministrationWorkspace().then(result => result.payload)
    setError('')
    setRefreshing(true)
    try { setWorkspace(await flight) }
    catch { setError('無法讀取管理員名單，請重新載入。') }
    finally { setRefreshing(false); if (readFlight.current === flight) readFlight.current = null }
  }
  useEffect(() => { void refresh() }, [])
  useEffect(() => {
    const media = window.matchMedia('(max-width: 767px)'), update = () => setMobile(media.matches)
    update(); media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  const canManage = Boolean(workspace?.initialized && workspace.admission.mutate && !mobile)
  const employeeName = (id: string) => workspace?.eligiblePrincipals?.find(person => person.employeeId === id)?.employeeName || '員工'
  return <section className="governance-section" aria-label="角色指派">
    {error && <p role="alert">{error}<button type="button" className="button" onClick={() => void refresh()}>重新載入</button></p>}
    {!workspace && !error && <p role="status"><InlineSpinner />載入管理員名單…</p>}
    {workspace && !workspace.initialized && <p role="status">平台管理員尚未初始化，需由 owner 執行一次性初始化。</p>}
    {mobile && <p role="status">手機僅供閱讀</p>}
    {workspace && <div className="governance-matrix-scroll" role="region" aria-label="各系統角色指派" tabIndex={0}>{(['platform', ...ADMINISTRATIVE_APPLICATION_IDS] as const).filter(id=>id!=='erp-hcm'||!!workspace.catalogBindings['erp-hcm']).map(applicationId =>
      <table key={applicationId} className="governance-matrix" aria-label={systemNames[applicationId]}><caption>{systemNames[applicationId]}</caption><thead><tr><th>角色</th><th>指派員工</th></tr></thead><tbody><GovernanceAdministratorRow applicationId={applicationId} grants={workspace.grants} at={at} employeeName={employeeName} canManage={canManage} onOpen={setTarget} /></tbody></table>
    )}</div>}
    {target && <GovernanceAdministratorDialog key={target.applicationId + ':' + target.employeeId} target={target} employees={[]} canManage={canManage} onChanged={() => void refresh()} onClose={() => setTarget(null)} />}
  </section>
}
