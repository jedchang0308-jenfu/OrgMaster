import {afterEach,expect,it,vi} from 'vitest'
import {loadGovernanceWriteSource} from './orgmasterGovernanceStore'
import * as persistence from './orgmasterPersistenceRepository'
import * as workspace from './orgmasterWorkspaceStore'

afterEach(()=>vi.restoreAllMocks())
function sourceMocks(cloud=true){
 vi.spyOn(persistence,'usesCloudSqlPersistence').mockReturnValue(cloud)
 vi.spyOn(workspace,'getWorkspaceIndex').mockResolvedValue({currentVersionId:'current'} as never)
 vi.spyOn(workspace,'getWorkspaceVersion').mockResolvedValue({version:{revision:'workspace-revision'},document:{savedAt:'2026-12-11T00:00:00.000Z',state:{employees:[],departments:[],roles:[],positions:[],assignments:[]}}} as never)
}
it('keeps an empty native authority explicit instead of restoring legacy eligibility',async()=>{
 sourceMocks()
 const query=vi.fn().mockResolvedValue({rows:[]})
 vi.spyOn(persistence,'currentPersistenceTransactionDatabase').mockReturnValue({query} as never)
 const source=await loadGovernanceWriteSource('unused')
 expect(source.administrativePrincipals).toEqual([])
 expect(source.workspaceRevision).toBe('workspace-revision')
 expect(query).toHaveBeenCalledTimes(1)
})
it('propagates unavailable native authority without falling back to legacy policy',async()=>{
 sourceMocks()
 const failure=new Error('native authority unavailable')
 vi.spyOn(persistence,'currentPersistenceTransactionDatabase').mockReturnValue({query:vi.fn().mockRejectedValue(failure)} as never)
 await expect(loadGovernanceWriteSource('unused')).rejects.toBe(failure)
})
it('requires the existing writer transaction rather than borrowing a separate connection',async()=>{
 sourceMocks()
 const failure=new Error('PERSISTENCE_WRITE_FAILED')
 vi.spyOn(persistence,'currentPersistenceTransactionDatabase').mockImplementation(()=>{throw failure})
 await expect(loadGovernanceWriteSource('unused')).rejects.toBe(failure)
})
it('keeps file-only legacy development independent of native database authority',async()=>{
 sourceMocks(false)
 const transaction=vi.spyOn(persistence,'currentPersistenceTransactionDatabase')
 const source=await loadGovernanceWriteSource('unused')
 expect(source.administrativePrincipals).toBeUndefined()
 expect(source.workspaceVersionId).toBe('current')
 expect(transaction).not.toHaveBeenCalled()
})
