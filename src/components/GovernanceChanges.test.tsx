/** @vitest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { GovernanceChanges } from './GovernanceChanges'
import { createSeedDocumentV2 } from '../governance/migrateGovernanceV1ToV2'
import type { GovernanceApiSnapshot } from '../governance/apiClient'
const { readAudit } = vi.hoisted(()=>({readAudit:vi.fn()}))
vi.mock('../governance/apiClient',()=>({loadGovernanceAudit:readAudit}))
;(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true
let host:HTMLElement,root:ReturnType<typeof createRoot>
afterEach(async()=>{if(root) await act(async()=>root.unmount());host?.remove();vi.unstubAllGlobals();vi.clearAllMocks()})
const event={id:'event',occurredAt:'2026-12-02T04:00:00Z',action:'UPSERT_ROLE_ASSIGNMENT',actorPrincipalId:'principal-internal',reason:'調整指派',
  commandResult:{change:{applicationId:'ai-pdm',employeeId:'employee-1',roleName:'研發人員'}}}
const oil={id:'oil',occurredAt:'2026-12-02T04:01:00Z',action:'設定',applicationId:'grease-trap',roleName:'管理員',employeeName:'王小明',actorName:'李小華',reason:'指定管理員'}
async function render(){
  host=document.createElement('div');document.body.append(host);root=createRoot(host)
  const snapshot={document:createSeedDocumentV2(),catalogs:[],versions:[],revision:'r',activeVersionId:null} as unknown as GovernanceApiSnapshot
  await act(async()=>root.render(<GovernanceChanges snapshot={snapshot} employees={[{id:'employee-1',name:'王小明'}] as never} principalId="root"/>))
}
it('combines role and grease-trap history using names and retains no publish or rollback actions',async()=>{
  readAudit.mockResolvedValue({payload:{items:[event],nextCursor:null}})
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({contractVersion:'orgmaster.grease-trap-changes.v1',items:[oil],nextCursor:null})))
  await render()
  expect(host.querySelectorAll('tbody tr')).toHaveLength(2)
  const rows=host.querySelectorAll('tbody tr')
  expect(rows[0].querySelectorAll('td')[1].textContent).toBe('油脂截留器')
  expect(rows[0].querySelectorAll('td')[2].textContent).toBe('管理員')
  expect(rows[1].querySelectorAll('td')[1].textContent).toBe('AI-PDM')
  expect(rows[1].querySelectorAll('td')[2].textContent).toBe('研發人員')
  expect(host.textContent).toContain('王小明');expect(host.textContent).toContain('李小華')
  expect(host.textContent).not.toContain('principal-internal')
  expect(host.textContent).not.toContain('發布新版本');expect(host.textContent).not.toContain('改用第')
})
it('keeps successful history visible when the other source is unavailable',async()=>{
  readAudit.mockResolvedValue({payload:{items:[event],nextCursor:null}})
  vi.stubGlobal('fetch',vi.fn(async()=>new Response('{}',{status:503})))
  await render()
  expect(host.querySelectorAll('tbody tr')).toHaveLength(1)
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('油脂截留器變更紀錄載入失敗')
  expect(host.textContent).not.toContain('尚無變更紀錄')
})
it('continues both source cursors without replacing previously read records',async()=>{
  readAudit.mockResolvedValueOnce({payload:{items:[event],nextCursor:'100'}}).mockResolvedValueOnce({payload:{items:[{...event,id:'event2'}],nextCursor:null}})
  const fetch=vi.fn().mockResolvedValueOnce(Response.json({contractVersion:'orgmaster.grease-trap-changes.v1',items:[oil],nextCursor:'100'}))
    .mockResolvedValueOnce(Response.json({contractVersion:'orgmaster.grease-trap-changes.v1',items:[{...oil,id:'oil2'}],nextCursor:null}))
  vi.stubGlobal('fetch',fetch)
  await render()
  await act(async()=>[...host.querySelectorAll('button')].find(button=>button.textContent==='載入更多')!.click())
  expect(readAudit).toHaveBeenLastCalledWith(100,'100')
  expect(fetch.mock.calls[1][0]).toContain('?cursor=100')
  expect(host.querySelectorAll('tbody tr')).toHaveLength(4)
  expect(host.textContent).not.toContain('載入更多')
})

it('names platform administrator grant and revoke events inside the shared change history',async()=>{
 readAudit.mockResolvedValue({payload:{items:[{...event,id:'root-grant',action:'grant_platform_administrator',commandResult:undefined,applicationId:'platform',roleName:'平台超級管理員'},{...event,id:'root-revoke',action:'revoke_platform_administrator',commandResult:undefined,applicationId:'platform',roleName:'平台超級管理員'}],nextCursor:null}})
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({contractVersion:'orgmaster.grease-trap-changes.v1',items:[],nextCursor:null})))
 await render()
 expect(host.textContent).toContain('指定平台超級管理員');expect(host.textContent).toContain('撤銷平台超級管理員')
 expect(host.querySelector('tbody td:nth-child(2)')?.textContent).toBe('平台')
 expect(host.querySelector('tbody td:nth-child(3)')?.textContent).toBe('平台超級管理員')
})
