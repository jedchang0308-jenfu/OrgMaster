import {expect,it,vi} from 'vitest'
import {legacyExpenses,erpExpenseRoles,erpRoleVersion} from '../src/governance/erpExpenses'
import {erpExpenseCatalogReady} from './erpExpenseCatalog'

const {query}=vi.hoisted(()=>({query:vi.fn()}))
vi.mock('./orgmasterPersistenceRepository',()=>({
  usesCloudSqlPersistence:()=>true,
  withPersistenceTransaction:(run:()=>unknown)=>run(),
  currentPersistenceTransactionDatabase:()=>({query}),
}))
const rows=erpExpenseRoles.map(r=>({application_id:'erp-hcm',catalog_version:erpRoleVersion(r.id),
  stable_role_id:r.id,role_code:r.code,display_name:r.name}))
function read(items:unknown[],role:string,ready=true){
  query.mockReset().mockResolvedValueOnce({rows:[{ready}]}).mockResolvedValueOnce({rows:items})
  return erpExpenseCatalogReady(role)
}
it('old catalog remains usable only for its own rows',async()=>{
  const old=rows.slice(0,legacyExpenses.length)
  expect(await read(old,'role-erp-applicant')).toBe(true)
  expect(await read(old,'role-erp-rd')).toBe(false)
  expect(await read(rows,'role-erp-rd')).toBe(true)
  expect(await read(rows,'role-erp-administrator')).toBe(false)
})
it('incomplete or stale catalogs and missing publication hooks fail closed',async()=>{
  expect(await read(rows.slice(0,-1),'role-erp-rd')).toBe(false)
  expect(await read([...rows.slice(0,-1),rows[0]],'role-erp-rd')).toBe(false)
  expect(await read(rows.map(r=>({...r,catalog_version:'other'})),'role-erp-rd')).toBe(false)
  expect(await read(rows,'role-erp-rd',false)).toBe(false)
})
