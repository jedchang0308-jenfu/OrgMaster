import { InlineSpinner } from './InlineSpinner'
import {useEffect,useRef,useState} from 'react'
import {commitAdministration,GovernanceApiError,loadAdministrationCommand,loadAdministrationWorkspace,previewAdministration,type AdministrationCommandReceipt,type AdministrationPreview,type AdministrationWorkspace} from '../governance/apiClient'
import {ADMINISTRATION_BATCH_COMMAND_CONTRACT,ADMINISTRATION_COMMAND_CONTRACT,ADMINISTRATIVE_APPLICATION_IDS} from '../governance/administrationContract'
import type {AdministrationCommand} from '../governance/administration'
import { matchesFullAccessDefinition } from '../governance/administrativeDefinitions'
import type {Employee} from '../types'
import type {AdministrativeGrantV1} from '../governance/types'
const labels={'erp-hcm':'ERP/HCM 管理員',orgmaster:'OrgMaster 管理員','ai-pdm':'AI-PDM 管理員','financial-management-system':'JF-FMS 管理員',platform:'平台超級管理員',projed:'ProJet 管理員','grease-trap':'油脂截留器管理員'}
const REAUTH_RESUME_KEY='orgmaster.governance.administration.reauth.v1'
const localDateTime=(value:string)=>value?new Date(Date.parse(value)-new Date(value).getTimezoneOffset()*60000).toISOString().slice(0,-1):''
export function GovernanceAdministrators({employees,onChanged,initialApplicationId='orgmaster',context=null,canMutate=true,onCloseBlocked}:{employees:Employee[];onChanged?:()=>void;initialApplicationId?:keyof typeof labels;context?:{employeeId?:string}|null;canMutate?:boolean;onCloseBlocked?:(blocked:boolean)=>void}) {
 const [workspace,setWorkspace]=useState<AdministrationWorkspace|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('')
 const [needsReauth,setNeedsReauth]=useState(false)
 const [principalId,setPrincipalId]=useState(''),[employeeId,setEmployeeId]=useState(context?.employeeId ?? ''),[application,setApplication]=useState<string>(initialApplicationId),[reason,setReason]=useState('')
 const [pending,setPending]=useState<AdministrationCommand|null>(null),[preview,setPreview]=useState<AdministrationPreview|null>(null),[receipt,setReceipt]=useState<AdministrationCommandReceipt|null>(null),[unknown,setUnknown]=useState(false)
 const [replacement,setReplacement]=useState<AdministrativeGrantV1|null>(null),[validFrom,setValidFrom]=useState(''),[validTo,setValidTo]=useState('')
 const mutationAllowed=canMutate&&workspace?.admission.mutate===true
 const readFlight=useRef<Promise<AdministrationWorkspace>|null>(null)
 useEffect(()=>{onCloseBlocked?.(busy||unknown)},[busy,unknown,onCloseBlocked])
 const report=(error:unknown)=>{const recent=error instanceof GovernanceApiError&&error.code==='AUTH_RECENT_REQUIRED';if(recent){setNeedsReauth(true);if(pending&&preview&&typeof window!=='undefined')window.sessionStorage.setItem(REAUTH_RESUME_KEY,JSON.stringify({pending,preview}))}setError(error instanceof GovernanceApiError?error.code==='LAST_PLATFORM_ADMIN'?'不可撤銷最後一位平台超級管理員。':`${error.code}：${recent?'請回鉦富管理平台重新驗證一次，再返回完成確認。':'請重新載入或查詢原操作結果。'}`:'平台管理授權目前無法讀取。')}
 async function refresh(){
  const flight=readFlight.current??=loadAdministrationWorkspace().then(result=>result.payload)
  setError('')
  try{setWorkspace(await flight)}catch(error){report(error)}finally{if(readFlight.current===flight)readFlight.current=null}
 }
 useEffect(()=>{if(typeof window!=='undefined'){try{const raw=window.sessionStorage.getItem(REAUTH_RESUME_KEY);if(raw){const value=JSON.parse(raw) as {pending?:AdministrationCommand;preview?:AdministrationPreview};if(value.pending&&value.preview&&(!context || !value.preview.diff.applicationIds?.length && (value.preview.diff.applicationId??null)===(initialApplicationId==='platform'?null:initialApplicationId) && (!context.employeeId||value.preview.diff.employeeId===context.employeeId))){setPending(value.pending);setPreview(value.preview);setError('已恢復待確認的管理授權預覽，請重新確認套用。')}}}catch{/* malformed resume is ignored */}}void refresh()},[])
 const name=(id:string)=>{const value=employees.find(employee=>employee.id===id)?.name??workspace?.eligiblePrincipals?.find(value=>value.employeeId===id)?.employeeName;return value&&/\p{Script=Han}/u.test(value)?value:'員工'}
 const eligibleEmployees=[...new Set((workspace?.eligiblePrincipals??[]).map(value=>value.employeeId))].map(id=>({id,name:name(id)})).filter(value=>value.name!=='員工')
 function clearResume(){if(typeof window!=='undefined')window.sessionStorage.removeItem(REAUTH_RESUME_KEY)}
 function startReauthentication(){if(typeof window==='undefined')return;if(pending&&preview)window.sessionStorage.setItem(REAUTH_RESUME_KEY,JSON.stringify({pending,preview}));const returnTo=`${window.location.pathname}${window.location.search}`;window.location.assign(`/api/auth/jenfu-sso/start?reauth=1&returnTo=${encodeURIComponent(returnTo)}`)}
 async function makePreview(grant?:AdministrativeGrantV1){
  if(!workspace||!mutationAllowed||busy||unknown)return;setBusy(true);setError('');setReceipt(null)
  const batch=application==='all-applications'
  const commandId=crypto.randomUUID(),normalizedReason=reason.normalize('NFC').trim()
  const expected={governanceRevision:workspace.governanceRevision,organizationRevision:workspace.organizationRevision,administrationVersion:workspace.administrationVersion}
  const target=grant?null:{principalId,employeeId,applicationId:application==='platform'||batch?null:application as typeof ADMINISTRATIVE_APPLICATION_IDS[number],validFrom:validFrom?new Date(validFrom).toISOString():new Date().toISOString(),validTo:application!=='platform'&&validTo?new Date(validTo).toISOString():null}
  const command:AdministrationCommand=batch
   ?{contractVersion:ADMINISTRATION_BATCH_COMMAND_CONTRACT,commandId,operation:'grant_application_administrators_batch',target:target!,grantId:null,applications:ADMINISTRATIVE_APPLICATION_IDS.filter(id=>id!=='erp-hcm'||!!workspace.catalogBindings[id]),reason:normalizedReason,expected,catalogBindings:workspace.catalogBindings}
   :{contractVersion:ADMINISTRATION_COMMAND_CONTRACT,commandId,operation:grant?grant.roleCode==='platform_super_admin'?'revoke_platform_administrator':'revoke_application_administrator':replacement?'replace_application_administrator':application==='platform'?'grant_platform_administrator':'grant_application_administrator',target,grantId:grant?.id??replacement?.id??null,reason:normalizedReason,expected,catalogBindings:workspace.catalogBindings}
  try{setPending(command);setPreview((await previewAdministration(command)).payload);setNeedsReauth(false);clearResume()}catch(error){report(error)}finally{setBusy(false)}
 }
 function editLifetime(grant:AdministrativeGrantV1){setReplacement(grant);setPrincipalId(grant.principalId);setEmployeeId(grant.employeeId);setApplication(grant.applicationId!);setValidFrom(grant.validFrom);setValidTo(grant.validTo??'');setPreview(null);setReceipt(null)}
 async function confirm(){if(!pending||!preview||busy||!mutationAllowed)return;setBusy(true);setError('')
  try{const result=(await commitAdministration({...pending,previewHash:preview.previewHash})).payload;setReceipt(result);setPreview(null);setUnknown(false);setNeedsReauth(false);clearResume();await refresh();onChanged?.()}
  catch(error){report(error);if(!(error instanceof GovernanceApiError)||error.status>=500)setUnknown(true)}finally{setBusy(false)}
 }
 async function recover(){if(!pending||busy)return;setBusy(true);setError('')
  try{setReceipt((await loadAdministrationCommand(pending.commandId)).payload);setPreview(null);setUnknown(false);await refresh();onChanged?.()}catch(error){report(error)}finally{setBusy(false)}
 }
 return <section className="governance-section" aria-label={context ? labels[initialApplicationId]+'設定' : '管理員任免'}>{!context&&<h2>管理員任免</h2>}
 {error&&<p role="alert">{error}{needsReauth?<button type="button" onClick={startReauthentication}>前往平台重新驗證並返回</button>:<button type="button" disabled={busy} onClick={()=>void refresh()}>重新載入</button>}</p>}
 {!workspace&&!error&&<p role="status"><InlineSpinner />載入管理授權…</p>}
 {busy && workspace && <p role="status"><InlineSpinner />處理中…</p>}{workspace&&!workspace.initialized&&<p role="status">平台管理員尚未初始化，需由 owner 執行一次性初始化。</p>}
 {workspace&&<><div className="governance-table-wrap"><table className="governance-table"><thead><tr><th>管理身分</th><th>員工</th><th>狀態</th><th>任期</th><th>操作</th></tr></thead><tbody>{workspace.grants.filter(grant => grant.status !== 'revoked' && (!context || (initialApplicationId === 'platform' ? grant.roleCode === 'platform_super_admin' : grant.applicationId === initialApplicationId) && (!context.employeeId || grant.employeeId === context.employeeId))).map(grant=><tr key={grant.id}><td>{grant.roleCode==='platform_super_admin'?'平台超級管理員（全系統全部權限）':labels[grant.applicationId!]}</td><td>{name(grant.employeeId)}</td><td>{Date.parse(grant.validFrom)>Date.now()?'尚未生效':grant.validTo&&Date.parse(grant.validTo)<=Date.now()?'已到期':'有效'}</td><td>{grant.validFrom && new Date(grant.validFrom).toLocaleString()} 至 {grant.validTo ? new Date(grant.validTo).toLocaleString() : '無期限'}</td><td>{mutationAllowed&&grant.status==='active'&&<><button type="button" disabled={busy||unknown||!reason.trim()} onClick={()=>void makePreview(grant)}>預覽撤銷</button>{grant.applicationId&&<button type="button" disabled={busy||unknown} onClick={()=>editLifetime(grant)}>{matchesFullAccessDefinition(grant.applicationId,grant.catalogBinding)?'調整期限':'升級為全權管理員'}</button>}</>}</td></tr>)}</tbody></table></div>
 {workspace.initialized&&mutationAllowed&&!workspace.catalogBindings['financial-management-system']&&<p role="status">FMS 管理目錄尚未由系統發布流程採用；目前不能授予 FMS 系統管理員，無需由使用者另行安裝。</p>}
 {workspace.initialized&&mutationAllowed&&<form className="governance-assignment-form governance-administration-form" onSubmit={event=>{event.preventDefault();if (!context?.employeeId || replacement) void makePreview()}}>
 {(!context?.employeeId || replacement) && <><label>員工<select value={employeeId} disabled={!!replacement} onChange={event=>{setEmployeeId(event.target.value);const choices=workspace.eligiblePrincipals?.filter(value=>value.employeeId===event.target.value)??[];setPrincipalId(choices.length===1?choices[0].principalId:'');setPreview(null)}} required><option value="">選擇員工</option>{eligibleEmployees.map(employee=><option key={employee.id} value={employee.id}>{employee.name}</option>)}</select></label>
 <label>登入身分<select value={principalId} disabled={!!replacement} onChange={event=>{setPrincipalId(event.target.value);setPreview(null)}} required><option value="">選擇登入身分</option>{workspace.eligiblePrincipals?.filter(value=>value.employeeId===employeeId).map((value,index)=><option key={value.principalId} value={value.principalId}>{value.accountType==='human_personal'?'日常帳號':'特權帳號'}{index>0?` ${index+1}`:''}</option>)}</select></label>
 {!context&&<label>管理身分<select value={application} disabled={!!replacement || !!context} onChange={event=>{setApplication(event.target.value);setPreview(null)}}><option value="all-applications" disabled={ADMINISTRATIVE_APPLICATION_IDS.some(id=>id!=='erp-hcm'&&!workspace.catalogBindings[id])}>全部應用系統管理員</option><option value="platform">平台超級管理員</option>{Object.entries(labels).filter(([id])=>id!=='platform'&&(id!=='erp-hcm'||!!workspace.catalogBindings['erp-hcm'])).map(([id,label])=><option key={id} value={id} disabled={!workspace.catalogBindings[id as typeof ADMINISTRATIVE_APPLICATION_IDS[number]]}>{label}</option>)}</select></label>}
 </>}
 <label className="governance-administration-form__reason">原因<input value={reason} onChange={event=>{setReason(event.target.value);setPreview(null)}} required maxLength={240}/></label>
 {(!context?.employeeId || replacement) && <><label>生效時間（空白為現在）<input type="datetime-local" step="0.001" value={localDateTime(validFrom)} onChange={event=>{setValidFrom(event.target.value?new Date(event.target.value).toISOString():'');setPreview(null)}}/></label>
 {application!=='platform'&&<label>到期時間（空白為無期限）<input type="datetime-local" step="0.001" value={localDateTime(validTo)} onChange={event=>{setValidTo(event.target.value?new Date(event.target.value).toISOString():'');setPreview(null)}}/></label>}
 </>}
 {(!context?.employeeId || replacement) && <button type="submit" className="button button--primary" disabled={busy||unknown}>預覽管理授權</button>}
 {replacement&&<button type="button" disabled={busy||unknown} onClick={()=>{setReplacement(null);setValidFrom('');setValidTo('');setPreview(null)}}>取消期限調整</button>}
 </form>}
 {preview&&!unknown&&<div role="status"><p>{name(preview.diff.employeeId??employeeId)} · {preview.diff.applicationIds?.length?'全部應用系統管理員':preview.diff.applicationId?labels[preview.diff.applicationId]:'平台超級管理員（全系統全部權限）'} · {preview.diff.operation?.startsWith('revoke_')?'撤銷':'授予'}</p><p>{preview.diff.result==='no_change'?'現有授權相同，不新增發布。':pending?.target && (pending.target.applicationId || pending.operation==='grant_application_administrators_batch')?'將直接授予所選系統的全部功能與業務權限。':'管理授權將直接發布。'}</p><button type="button" className="button button--primary" disabled={busy||!mutationAllowed} onClick={()=>void confirm()}>確認並發布</button><button type="button" disabled={busy} onClick={()=>{setPreview(null);setPending(null);clearResume()}}>取消</button></div>}
 {unknown&&<p role="status">操作結果待確認。<button type="button" disabled={busy} onClick={()=>void recover()}>查詢操作結果</button></p>}
 {receipt&&<p role="status">管理授權已提交（版本 {receipt.administrationVersion}），{receipt.activation==='acknowledged'?'已生效':'尚待各系統生效'}。<button type="button" disabled={busy} onClick={()=>void recover()}>重新查詢生效進度</button></p>}
 </>}
 </section>
}
