/** @vitest-environment jsdom */
import {act} from 'react'
import {createRoot} from 'react-dom/client'
import {afterEach,beforeEach,expect,it,vi} from 'vitest'
import {GovernanceUsers, startOpeningDirectory, type UserIdentityLink} from './GovernanceUsers'
import {USER_SYSTEMS,type UsersSnapshot} from '../governance/users'
import type {ProjedUserRecord} from '../governance/projedUsers'
;(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true
const employeeRelationship={status:'ACTIVE' as const,employeeId:'employee-1',observedAt:'2026-12-06T10:00:00.000Z'}
const noEmployeeRelationship={status:'NONE' as const,employeeId:null,observedAt:'2026-12-06T10:00:00.000Z'}
const account:ProjedUserRecord={googleSubject:'google-subject',accountId:'account-1',principalId:'person-1',email:'same@example.invalid',displayName:'測試員工',kind:'external',enabled:true,revision:'3:2',identityStatus:'ACTIVE',loginEligible:true,externalStatus:'ACTIVE',employeeRelationship}
const data=():UsersSnapshot=>({contractVersion:'orgmaster.users.v1',systems:USER_SYSTEMS.map(app=>({applicationId:app.id,state:'READY'})),users:[
 {id:'principal:person-1',principalId:'person-1',displayName:'測試員工',email:'same@example.invalid',kind:'employee',employeeRelationship,systems:[{applicationId:'orgmaster',status:'ELIGIBLE'},{applicationId:'projed',status:'ELIGIBLE',projed:account}]},
 {id:'projed:second',principalId:null,displayName:'獨立非員工',email:'same@example.invalid',kind:'nonemployee',employeeRelationship:noEmployeeRelationship,systems:[{applicationId:'projed',status:'DISABLED',projed:{...account,googleSubject:'second',employeeRelationship:noEmployeeRelationship,enabled:false,loginEligible:false,externalStatus:'NONE'}}]},
]})
let root:ReturnType<typeof createRoot>,host:HTMLElement
const callbacks={onExternal:vi.fn(),onRoles:vi.fn()}
beforeEach(()=>{host=document.createElement('div');document.body.append(host);root=createRoot(host);vi.clearAllMocks();Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value(){this.open=true}});Object.defineProperty(HTMLDialogElement.prototype,'close',{configurable:true,value(){this.open=false}})})
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals()})
async function render(canManage=true,principalId='admin'){await act(async()=>root.render(<GovernanceUsers canManage={canManage} principalId={principalId} {...callbacks}/>))}
async function click(label:string,scope:ParentNode=host){const button=[...scope.querySelectorAll('button')].find(node=>node.textContent===label);expect(button).toBeDefined();await act(async()=>button!.click())}
async function select(index:number,value:string){const node=host.querySelectorAll('select')[index];Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value')!.set!.call(node,value);await act(async()=>node.dispatchEvent(new Event('change',{bubbles:true})))}

it('keeps every row and every column across layout blocks and searches the last employee',async()=>{
 const snapshot=data()
 const seed=snapshot.users[0]
 snapshot.users=Array.from({length:101},(_,i)=>({...seed,id:'principal:'+i,principalId:'id-'+i,displayName:'員工 '+i,
   systems:[{applicationId:'ai-pdm',status:i===100?'ELIGIBLE':'INELIGIBLE'}]}))
 vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json(snapshot)))
 await render()
 const rows=()=>host.querySelectorAll('tbody tr')
 expect(host.querySelectorAll('tbody').length).toBeGreaterThan(1)
 expect(rows()).toHaveLength(101)
 expect([...rows()].every(row=>row.children.length===5)).toBe(true)
 expect(rows()[0].children[3].textContent).toBe('無已確認資格')
 expect(rows()[100].children[3].querySelector('button')?.textContent).toBe('AI-PDM')
 const last=rows()[100].querySelector<HTMLButtonElement>('button[aria-label="查看 員工 100"]')!
 expect(last.tabIndex).toBe(0)
 await act(async()=>{last.focus();last.click()})
 expect(host.querySelector('dialog[open] h2')?.textContent).toBe('員工 100')
 await click('關閉')
 expect(document.activeElement).toBe(last)
 const search=host.querySelector('input[type=search]')!
 for(const [value,count] of [['id-100',1],['unmatched',0],['',101]] as const){
   Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(search,value)
   await act(async()=>search.dispatchEvent(new Event('input',{bubbles:true})))
   expect(rows()).toHaveLength(count)
 }
 await select(1,'ELIGIBLE')
 expect(rows()).toHaveLength(1)
 expect(rows()[0].textContent).toContain('員工 100')
})

it('requests the selected App directly and displays an authorized empty directory',async()=>{
 const fetcher=vi.fn().mockResolvedValue(Response.json({contractVersion:'orgmaster.users.v1',systems:[{applicationId:'ai-pdm',state:'READY'}],users:[]}))
 vi.stubGlobal('fetch',fetcher)
 await act(async()=>root.render(<GovernanceUsers canManage principalId="admin" initialSystem="ai-pdm" {...callbacks}/>))
 expect(fetcher.mock.calls[0][0]).toBe('/api/orgmaster/users/v1?applicationId=ai-pdm')
 expect(host.textContent).toContain('尚無使用者。')
 expect(host.querySelector('[role=alert]')).toBeNull()
 expect(host.textContent).not.toContain('無法取得資格資料')
 await click('重新載入');expect(fetcher.mock.calls[1][0]).toBe('/api/orgmaster/users/v1?applicationId=ai-pdm')
})

it('keeps the latest scoped tab after an older App read or failure finishes',async()=>{
 let oldApp!:(value:Response)=>void
 const pdm={...data(),systems:[{applicationId:'ai-pdm' as const,state:'READY' as const}],users:[{...data().users[0],displayName:'PDM目前資料',systems:[{applicationId:'ai-pdm' as const,status:'ELIGIBLE' as const}]}]}
 const fetcher=vi.fn().mockResolvedValueOnce(response()).mockReturnValueOnce(new Promise<Response>(done=>{oldApp=done})).mockResolvedValueOnce(Response.json(pdm))
 vi.stubGlobal('fetch',fetcher);await render()
 await click('OrgMaster',host.querySelector('[role=tablist]')!)
 await click('AI-PDM',host.querySelector('[role=tablist]')!)
 await act(async()=>oldApp(new Response('{}',{status:503})))
 expect(fetcher.mock.calls.map(call=>call[0])).toEqual(['/api/orgmaster/users/v1','/api/orgmaster/users/v1?applicationId=orgmaster','/api/orgmaster/users/v1?applicationId=ai-pdm'])
 expect(host.querySelector('tbody')?.textContent).toContain('PDM目前資料')
 expect(host.querySelector('tbody tr')?.children[3].textContent).toBe('具登入資格')
 expect(host.querySelector('[role=alert]')).toBeNull()
 await select(1,'ELIGIBLE');expect(host.querySelectorAll('tbody tr')).toHaveLength(1)
 await select(0,'nonemployee');expect(host.textContent).toContain('沒有符合條件的使用者')
})

it.each([['CENTRAL','中央員工關係'],['CONFIRMED_LINK','管理員確認連結']] as const)('shows effective employment consistently with %s source only in details',async(source,sourceLabel)=>{
 const snapshot=data(),person=snapshot.users[0]
 person.employeeRelationship={...employeeRelationship,source}
 person.systems.find(app=>app.projed)!.projed={...account,employeeLink:{employeeId:'employee-1',employeeName:'測試員工',employeeNumber:'JFS0001',revision:'1',status:source==='CENTRAL'?'AVAILABLE':'ACTIVE'}}
 const fetcher=vi.fn().mockResolvedValue({ok:true,json:async()=>snapshot});vi.stubGlobal('fetch',fetcher)
 await render();expect(host.querySelector('tbody tr')?.children[2].textContent).toBe('員工關係有效')
 expect(host.querySelector('tbody')?.textContent).not.toContain(sourceLabel)
 await click('查看');expect(host.querySelector('dialog')?.textContent).toContain('員工關係來源：'+sourceLabel)
 expect(host.querySelector('.users-account-identifiers')?.textContent).toContain('ProJet UUID · '+account.accountId)
 expect(host.querySelector('.users-account-identifiers')?.textContent).toContain('Principal · '+account.principalId)
 if(source==='CENTRAL')expect(host.querySelector('dialog')?.textContent).toContain('登入自動套用，無需重複確認')
 expect(host.querySelector('dialog')?.textContent).not.toContain('確認員工關係')
 expect(fetcher.mock.calls.every((args:unknown[])=>!args[1]||(args[1] as RequestInit).method!=='POST')).toBe(true)
})

it('confirms the verified employee candidate and preserves the original account identifiers in the command and readback',async()=>{
 const before=data();before.users[0].kind='nonemployee'
 const existing={...account,kind:'personal' as const,externalStatus:'NONE' as const,
  employeeLink:{employeeId:'employee-existing',employeeName:'測試員工',employeeNumber:'JFS0004',revision:'0',status:'AVAILABLE' as const}}
 before.users[0].systems=[{applicationId:'projed',status:'ELIGIBLE',projed:existing}]
 const fetcher=vi.fn().mockResolvedValueOnce({ok:true,json:async()=>before})
  .mockResolvedValueOnce({ok:true,json:async()=>({contractVersion:'orgmaster.projed-users.v1',users:[{...existing,employeeLink:{...existing.employeeLink,revision:'1',status:'ACTIVE'}}]})})
 vi.stubGlobal('fetch',fetcher)
 await render();await click('查看',host.querySelector('tbody tr')!)
 expect(host.querySelector('.users-account-identifiers')?.textContent).toContain('ProJet UUID · '+account.accountId)
 await click('確認員工關係')
 expect(host.querySelector('.users-confirm')?.textContent).toContain('原帳號、成員角色與資料保留')
 const confirmButton=[...host.querySelectorAll('.users-confirm button')][0] as HTMLButtonElement
 await act(async()=>confirmButton.click())
 const request=JSON.parse(fetcher.mock.calls[1][1].body)
 expect(request).toMatchObject({googleSubject:account.googleSubject,employeeId:'employee-existing',expectedRevision:account.revision,linkRevision:'0',action:'link-employee'})
 expect(request).not.toHaveProperty('email');expect(request).not.toHaveProperty('accountId')
 expect(host.querySelector('dialog')?.textContent).toContain('關係有效')
 expect(host.querySelector('tbody tr')?.children[2].textContent).toBe('員工關係有效')
})
const response=(path?:string)=>Response.json(path==='/api/orgmaster/projed-users/v1'
 ? {contractVersion:'orgmaster.projed-users.v1',users:data().users.flatMap(user=>user.systems.flatMap(app=>app.projed?[app.projed]:[]))}:data())
it('loads ProJet independently while the aggregate reader stalls and rejects its late response',async()=>{
 let finishAggregate!:(value:Response)=>void
 const linked={...account,employeeLink:{employeeId:'employee-existing',employeeName:'測試員工',employeeNumber:'JFS0004',revision:'1',status:'ACTIVE' as const}}
 const second={...account,googleSubject:'second',principalId:'person-2',accountId:'account-2',enabled:false,loginEligible:false}
 const fetcher=vi.fn().mockReturnValueOnce(new Promise<Response>(done=>{finishAggregate=done}))
  .mockResolvedValueOnce(Response.json({contractVersion:'orgmaster.projed-users.v1',users:[linked,second]}))
  .mockResolvedValueOnce(new Response('{}',{status:503}))
 vi.stubGlobal('fetch',fetcher);await render()
 await click('ProJet',host.querySelector('[role=tablist]')!)
 expect(fetcher.mock.calls[1]).toEqual(['/api/orgmaster/projed-users/v1',{credentials:'same-origin',cache:'no-store'}])
 expect(host.querySelectorAll('tbody tr')).toHaveLength(2)
 expect(host.querySelector('tbody tr')!.children[2].textContent).toBe('員工關係有效')
 await act(async()=>finishAggregate(Response.json({...data(),users:[]})))
 expect(host.querySelectorAll('tbody tr')).toHaveLength(2)
 await click('查看',host.querySelector('tbody tr')!)
 expect(host.querySelector('.users-account-identifiers')!.textContent).toContain('ProJet UUID · account-1')
 expect(host.querySelector('dialog')!.textContent).toContain('OrgMaster無法取得')
 await click('關閉');await click('全部',host.querySelector('[role=tablist]')!)
 expect(fetcher.mock.calls[2][0]).toBe('/api/orgmaster/users/v1')
 expect(host.querySelectorAll('tbody tr')).toHaveLength(0)
 expect(host.querySelector('[role=alert]')!.textContent).toContain('無法讀取清單')
})
it('uses only the existing ProJet reader for a direct ProJet entry and fails closed on denial',async()=>{
 const fetcher=vi.fn().mockResolvedValue(new Response('{}',{status:403}));vi.stubGlobal('fetch',fetcher)
 await act(async()=>root.render(<GovernanceUsers canManage principalId="admin" initialSystem="projed" {...callbacks}/>))
 expect(fetcher).toHaveBeenCalledOnce()
 expect(fetcher.mock.calls[0][0]).toBe('/api/orgmaster/projed-users/v1')
 expect(host.querySelectorAll('tbody tr')).toHaveLength(0)
 expect(host.querySelector('[role=alert]')!.textContent).toContain('管理員權限')
})
it('shows all systems and central classification filters without merging equal emails',async()=>{const fetch=vi.fn().mockImplementation(response);vi.stubGlobal('fetch',fetch);await render();expect(fetch).toHaveBeenCalledWith('/api/orgmaster/users/v1',{credentials:'same-origin',cache:'no-store',signal:expect.any(AbortSignal)});expect(host.querySelectorAll('tbody tr')).toHaveLength(2);expect([...host.querySelectorAll('[role=tab]')].map(node=>node.textContent)).toEqual(['全部','OrgMaster','AI-PDM','JF-FMS','ProJet']);expect([...host.querySelectorAll('select')[0].options].map(node=>node.textContent)).toEqual(['全部類型','員工','非員工','待確認']);await select(0,'nonemployee');expect(host.querySelectorAll('tbody tr')).toHaveLength(1);expect(host.querySelector('tbody')!.textContent).toContain('獨立非員工')})

it('keeps Jed, Dani, Peter and Han classified by the same central relationship after tab changes and ProJet reload',async()=>{
 const accounts=['Jed','Dani','Peter','Han'].map((name,index)=>({...account,displayName:name,googleSubject:'google-'+name,
  principalId:'principal-'+name,accountId:'original-uuid-'+name,kind:'personal' as const,
  employeeRelationship:{...employeeRelationship,employeeId:'employee-'+name,source:index===3?'CONFIRMED_LINK' as const:'CENTRAL' as const},
  employeeLink:{employeeId:'employee-'+name,employeeName:name,employeeNumber:'JFS000'+index,revision:'1',status:index===3?'ACTIVE' as const:'AVAILABLE' as const}}))
 const aggregate:UsersSnapshot={...data(),users:accounts.map(item=>({id:'principal:'+item.principalId,principalId:item.principalId,displayName:item.displayName,email:item.email,
  kind:'nonemployee',employeeRelationship:item.employeeRelationship,systems:[{applicationId:'projed',status:'ELIGIBLE',projed:item}]}))}
 const fetcher=vi.fn().mockResolvedValueOnce(Response.json(aggregate)).mockImplementation(async()=>Response.json({contractVersion:'orgmaster.projed-users.v1',users:accounts}))
 vi.stubGlobal('fetch',fetcher);await render()
 const classifications=()=>[...host.querySelectorAll('tbody tr')].map(row=>[row.children[1].textContent,row.children[2].textContent])
 const expected=accounts.map(()=>['員工','員工關係有效'])
 expect(classifications()).toEqual(expected)
 await click('ProJet',host.querySelector('[role=tablist]')!);expect(classifications()).toEqual(expected)
 await click('重新載入');expect(classifications()).toEqual(expected)
 await click('查看',host.querySelector('tbody tr')!)
 expect(host.querySelector('dialog')?.textContent).toContain('中央員工身分：員工')
 expect(host.querySelector('dialog')?.textContent).not.toContain('未設定 OrgMaster 帳號綁定')
 expect(host.querySelector('.users-account-identifiers')?.textContent).toContain('original-uuid-Jed')
 expect(fetcher.mock.calls.map(call=>call[0])).toEqual(['/api/orgmaster/users/v1','/api/orgmaster/projed-users/v1','/api/orgmaster/projed-users/v1'])
})

it('does not infer employment from a draft binding, a personal account kind or a stale active ProJet link',async()=>{
 const centralNone={...account,employeeRelationship:noEmployeeRelationship,employeeLink:{employeeId:'employee-1',employeeName:'測試員工',employeeNumber:'JFS0001',revision:'1',status:'ACTIVE' as const}}
 vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json({contractVersion:'orgmaster.projed-users.v1',users:[centralNone]})))
 await act(async()=>root.render(<GovernanceUsers canManage principalId="admin" initialSystem="projed" {...callbacks} identityLinks={[link]}/>))
 const cells=host.querySelector('tbody tr')!.children
 expect(cells[1].textContent).toBe('非員工');expect(cells[2].textContent).toBe('無有效員工關係')
 await select(0,'employee');expect(host.querySelectorAll('tbody tr')).toHaveLength(0)
})

it('keeps unavailable and conflicting central relationships out of employee/nonemployee filters',async()=>{
 const value=data();delete value.users[0].employeeRelationship
 value.users[1].employeeRelationship={status:'CONFLICT',employeeId:null,observedAt:employeeRelationship.observedAt}
 vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json(value)))
 await act(async()=>root.render(<GovernanceUsers canManage principalId="admin" {...callbacks} identityLinks={[link]}/>))
 expect([...host.querySelectorAll('tbody tr')].map(row=>row.children[1].textContent)).toEqual(['待確認','待確認'])
 expect([...host.querySelectorAll('tbody tr')].map(row=>row.children[2].textContent)).toEqual(['無法確認','關係衝突'])
 expect(host.textContent).toContain('中央員工關係目前無法確認')
 expect(host.textContent).toContain('中央員工關係有衝突')
 await select(0,'nonemployee');expect(host.querySelectorAll('tbody tr')).toHaveLength(0)
 await select(0,'unknown');expect(host.querySelectorAll('tbody tr')).toHaveLength(2)
})

it('discards an independent ProJet response after switching back to another subsystem while it is still loading',async()=>{
 let oldAggregate!:(value:Response)=>void,oldProjed!:(value:Response)=>void
 const current=data();current.users[0].employeeRelationship=noEmployeeRelationship
 const fetcher=vi.fn().mockReturnValueOnce(new Promise<Response>(done=>{oldAggregate=done}))
  .mockReturnValueOnce(new Promise<Response>(done=>{oldProjed=done})).mockResolvedValueOnce(Response.json(current))
 vi.stubGlobal('fetch',fetcher);await render()
 await click('ProJet',host.querySelector('[role=tablist]')!)
 await click('AI-PDM',host.querySelector('[role=tablist]')!)
 expect(fetcher.mock.calls.map(call=>call[0])).toEqual(['/api/orgmaster/users/v1','/api/orgmaster/projed-users/v1','/api/orgmaster/users/v1?applicationId=ai-pdm'])
 await act(async()=>{oldProjed(Response.json({contractVersion:'orgmaster.projed-users.v1',users:[account]}));oldAggregate(Response.json(data()))})
 expect(host.querySelector('[role=tab][aria-selected=true]')?.textContent).toBe('AI-PDM')
 expect(host.querySelector('[role=alert]')).toBeNull()
})
it('filters by subsystem and status and retains the external qualification route',async()=>{vi.stubGlobal('fetch',vi.fn().mockImplementation(response));await render();await click('ProJet',host.querySelector('[role=tablist]')!);await select(1,'DISABLED');expect(host.querySelectorAll('tbody tr')).toHaveLength(1);await click('外部協作資格審核 →');expect(callbacks.onExternal).toHaveBeenCalledOnce();await select(1,'all');await click('OrgMaster',host.querySelector('[role=tablist]')!);expect(host.querySelectorAll('tbody tr')).toHaveLength(1)})
it('distinguishes unavailable metadata from disabled accounts and retains other systems',async()=>{const value=data();value.systems.find(app=>app.applicationId==='projed')!.state='UNAVAILABLE';vi.stubGlobal('fetch',vi.fn().mockResolvedValue(Response.json(value)));await render();expect(host.textContent).toContain('ProJet：無法取得資格資料');expect(host.querySelector('tbody')!.textContent).not.toContain('已停用');await click('查看',host.querySelector('tbody tr')!);expect(host.querySelector('dialog')!.textContent).toContain('無法取得');expect(host.querySelector('dialog')!.textContent).not.toContain('外部協作資格')})
it('keeps writes limited to the original ProJet CAS endpoint and updates the displayed current state',async()=>{const disabled={...account,enabled:false,loginEligible:false,revision:'4:2'};const fetch=vi.fn().mockResolvedValueOnce(response()).mockResolvedValueOnce(Response.json({contractVersion:'orgmaster.projed-users.v1',users:[disabled]}));vi.stubGlobal('fetch',fetch);await render();await click('查看',host.querySelector('tbody tr')!);await click('停用');expect(host.querySelector('[aria-label="確認 ProJet 操作"]')!.textContent).toContain('其他子系統不受影響');await click('確認停用');expect(fetch.mock.calls[1][0]).toBe('/api/orgmaster/projed-users/v1');expect(JSON.parse(fetch.mock.calls[1][1].body)).toMatchObject({googleSubject:account.googleSubject,expectedRevision:'3:2',action:'disable'});expect(host.querySelector('dialog')!.textContent).toContain('ProJet 已停用');expect(host.querySelector('tbody')!.textContent).toContain('OrgMaster');expect(fetch.mock.calls.every(call=>!String(call[0]).includes('workspace'))).toBe(true)})
it('reads unknown outcomes before replaying the same immutable command even after switching tabs',async()=>{const restored={...account,enabled:true,revision:'5:2'};const fetch=vi.fn().mockResolvedValueOnce(response()).mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce(response()).mockResolvedValueOnce(Response.json({contractVersion:'orgmaster.projed-users.v1',users:[restored]})).mockResolvedValueOnce(Response.json({contractVersion:'orgmaster.projed-users.v1',users:[restored]}));vi.stubGlobal('fetch',fetch);await render();await click('查看',host.querySelector('tbody tr')!);await click('停用');await click('確認停用');const sent=JSON.parse(fetch.mock.calls[1][1].body);await click('關閉');await click('AI-PDM',host.querySelector('[role=tablist]')!);await click('查詢並重送原操作');expect(fetch.mock.calls[2][0]).toBe('/api/orgmaster/users/v1?applicationId=ai-pdm');expect(fetch.mock.calls[3]).toEqual(['/api/orgmaster/projed-users/v1',{credentials:'same-origin',cache:'no-store'}]);expect(JSON.parse(fetch.mock.calls[4][1].body)).toEqual(sent);expect(host.textContent).not.toContain('已停用；其他');expect(host.textContent).toContain('ProJet 已啟用')})
it('uses a fresh confirmation for restore and does not revive external qualification',async()=>{const fetch=vi.fn().mockImplementation(response);vi.stubGlobal('fetch',fetch);await render();await click('查看',host.querySelectorAll('tbody tr')[1]);await click('恢復');expect(fetch).toHaveBeenCalledTimes(1);expect(host.querySelector('[aria-label="確認 ProJet 操作"]')!.textContent).toContain('協作資格不會恢復');await click('取消');expect(fetch).toHaveBeenCalledTimes(1)})
it('suppresses mutations after permission loss while preserving read-only details',async()=>{vi.stubGlobal('fetch',vi.fn().mockImplementation(response));await render();await click('查看',host.querySelector('tbody tr')!);await click('停用');await render(false);expect(host.querySelector('[aria-label="確認 ProJet 操作"]')).toBeNull();expect([...host.querySelectorAll('dialog button')].some(node=>node.textContent==='停用')).toBe(false);expect(host.querySelector('dialog')!.textContent).toContain('外部協作資格')})
it('discards delayed results and account details after a principal switch',async()=>{let resolve!:(value:Response)=>void;const fetch=vi.fn().mockReturnValueOnce(new Promise<Response>(done=>{resolve=done})).mockResolvedValueOnce(Response.json({...data(),users:[]}));vi.stubGlobal('fetch',fetch);await render();await render(true,'different-admin');await act(async()=>resolve(response()));expect(host.textContent).not.toContain('same@example.invalid');expect(host.querySelector('dialog')!.open).toBe(false);expect(host.textContent).toContain('尚無使用者')})
it('clears stale directory rows when refresh fails',async()=>{const fetch=vi.fn().mockResolvedValueOnce(response()).mockResolvedValueOnce(new Response('{}',{status:403}));vi.stubGlobal('fetch',fetch);await render();await click('重新載入');expect(host.querySelectorAll('tbody tr')).toHaveLength(0);expect(host.querySelector('[role=alert]')!.textContent).toContain('管理員權限')})
it('does not retry a rejected CAS conflict or report it as a successful disable',async()=>{const fetch=vi.fn().mockResolvedValueOnce(response()).mockResolvedValueOnce(new Response('{}',{status:409}));vi.stubGlobal('fetch',fetch);await render();await click('查看',host.querySelector('tbody tr')!);await click('停用');await click('確認停用');expect(host.querySelector('[role=alert]')!.textContent).toContain('資料已更新');expect(host.textContent).not.toContain('操作結果尚未確認');expect(host.textContent).not.toContain('ProJet 已停用；');expect(fetch).toHaveBeenCalledTimes(2)})

it('replays a lost employee-link response without claiming a subsequently revoked relation is active',async()=>{
 const initial=data(),existing={...account,employeeLink:{employeeId:'employee-existing',employeeName:'測試員工',employeeNumber:'JFS0004',revision:'0',status:'AVAILABLE' as const}}
 initial.users[0].systems=[{applicationId:'projed',status:'ELIGIBLE',projed:existing}]
 const inactive={...existing,employeeLink:{...existing.employeeLink,revision:'2',status:'INACTIVE'}}
 const readback=()=>Response.json({contractVersion:'orgmaster.projed-users.v1',users:[inactive]})
 const fetcher=vi.fn().mockResolvedValueOnce(Response.json(initial)).mockRejectedValueOnce(new Error('lost response'))
  .mockImplementationOnce(readback).mockImplementationOnce(readback)
 vi.stubGlobal('fetch',fetcher)
 await render();await click('查看',host.querySelector('tbody tr')!);await click('確認員工關係');await click('確認連結員工關係')
 await click('查詢並重送原操作')
 expect(JSON.parse(fetcher.mock.calls[3][1].body)).toEqual(JSON.parse(fetcher.mock.calls[1][1].body))
 expect(host.textContent).toContain('原操作已確認；目前員工關係未生效。')
 expect(host.textContent).not.toContain('員工關係已確認。請重新登入')
 expect(host.querySelector('dialog')?.textContent).toContain('關係已停用')
})

const link: UserIdentityLink = {id:'link-1',principalId:'person-1',employeeId:'employee-1',employeeName:'測試員工',employeeActive:true,subjectHint:'exact-account@example.invalid',issuer:'https://issuer.invalid',status:'active',accountType:'日常帳號',canChangeStatus:true}
it('merges account governance into exact Principal details and leaves role editing at the role route',async()=>{
 vi.stubGlobal('fetch',vi.fn().mockImplementation(response))
 const onOpenEmployee=vi.fn(),onIdentityStatus=vi.fn()
 await act(async()=>root.render(<GovernanceUsers canManage principalId="admin" {...callbacks} identityLinks={[link]} onOpenEmployee={onOpenEmployee} onIdentityStatus={onIdentityStatus}/>))
 expect(host.querySelector('h2')?.textContent).toBe('使用者管理')
 expect(host.querySelectorAll('tbody tr')).toHaveLength(2)
 await click('查看',host.querySelector('tbody tr')!)
 expect(host.querySelector('dialog')?.textContent).toContain('日常帳號')
 await click('停用身分連結');expect(onIdentityStatus).toHaveBeenCalledWith(link)
 expect(fetch).toHaveBeenCalledTimes(1)
 await click('查看角色');expect(callbacks.onRoles).toHaveBeenCalledOnce()
 await click('查看',host.querySelector('tbody tr')!)
 await click('測試員工',host.querySelector('.users-account-detail')!);expect(onOpenEmployee).toHaveBeenCalledWith('employee-1')
})
it('retains identity-only accounts and protected read-only bindings in the same directory',async()=>{
 vi.stubGlobal('fetch',vi.fn().mockImplementation(response));const protectedLink={...link,principalId:'identity-only',employeeName:'尚未准入員工',canChangeStatus:false,status:'inactive' as const}
 await act(async()=>root.render(<GovernanceUsers canManage principalId="admin" {...callbacks} identityLinks={[protectedLink]} onIdentityStatus={vi.fn()}/>))
 expect(host.querySelectorAll('tbody tr')).toHaveLength(3)
 await click('查看',host.querySelectorAll('tbody tr')[2]);expect(host.querySelector('dialog')?.textContent).toContain('停用')
 expect([...host.querySelectorAll('dialog button')].some(button=>button.textContent==='重新啟用身分連結')).toBe(false)
 expect(host.querySelector('dialog')?.textContent).toContain('未登錄')
})
it('retains independently loaded account bindings when subsystem directory fails without inventing eligibility',async()=>{
 vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response('{}',{status:503})))
 await act(async()=>root.render(<GovernanceUsers canManage principalId="admin" {...callbacks} identityLinks={[link]}/>))
 expect(host.querySelector('[role=alert]')?.textContent).toContain('無法讀取清單')
 expect(host.querySelectorAll('tbody tr')).toHaveLength(1)
 await click('查看',host.querySelector('tbody tr')!);expect(host.querySelector('dialog')?.textContent).toContain('無法取得')
 expect([...host.querySelectorAll('dialog button')].some(button=>button.textContent==='查看角色')).toBe(false)
})

it('consumes the opening request once and refetches after permission invalidation',async()=>{
 const fetcher=vi.fn().mockImplementation(response)
 vi.stubGlobal('fetch',fetcher)
 const projection={}
 const dispose=startOpeningDirectory(projection)
 await act(async()=>root.render(<GovernanceUsers canManage principalId="admin" projection={projection} {...callbacks}/>))
 dispose()
 expect(fetcher).toHaveBeenCalledTimes(1)
 expect(host.querySelectorAll('tbody tr')).toHaveLength(2)
 await act(async()=>root.render(<GovernanceUsers canManage principalId="admin" projection={{}} {...callbacks}/>))
 expect(fetcher).toHaveBeenCalledTimes(2)
 await click('重新載入')
 expect(fetcher).toHaveBeenCalledTimes(3)
})
