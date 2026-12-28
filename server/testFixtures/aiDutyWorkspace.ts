import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { AiAppError } from '../aiAppContract'
import type { AiAppStore, AiSession, AiReceipt } from '../aiAppStore'
import { createOrgDocumentFile } from '../../src/documentStorage'
import { createWorkspaceManifest } from '../../src/versionWorkspace'
import { screenshotOrganizationState } from '../../src/screenshotData'

const now=()=>new Date().toISOString()
/** Test double only. Production uses the transactional native PG store. */
export function isolatedStore():AiAppStore {
  const sessions=new Map<string,AiSession>(),barriers=new Map<string,string>(),receipts=new Map<string,AiReceipt>()
  const key=(id:string,generation:number)=>id+':'+generation
  let tail=Promise.resolve()
  const locked=async<T>(run:()=>Promise<T>)=>{const before=tail;let release!:()=>void;tail=new Promise<void>(resolve=>release=resolve);await before;try{return await run()}finally{release()}}
  return {
    async create(proof,authorizationVersion){return locked(async()=>{if(barriers.has(key(proof.connectionId,proof.connectionGeneration)))throw new AiAppError(401,'connection_revoked')
      const sessionToken=Buffer.from(randomUUID()+randomUUID()).toString('base64url').slice(0,43)
      const native={id:randomUUID(),...proof.principal,authEpoch:0,sessionSchemaVersion:2 as const,epochKind:'principal' as const,principalAuthEpoch:proof.authEpoch,issuedAt:now(),authenticatedAt:proof.authentication.authenticatedAt,expiresAt:proof.expiresAt,revokedAt:null,assuranceLevel:proof.authentication.assuranceLevel}
      sessions.set(sessionToken,{loginSource:proof.loginSource,tokenHash:sessionToken,connectionId:proof.connectionId,generation:proof.connectionGeneration,authorizationVersion,native})
      return {sessionToken,expiresAt:proof.expiresAt,authorizationVersion}})},
    async session(token){const session=sessions.get(token);if(!session)throw new AiAppError(401,'unauthenticated');return session},
    async guard(session,run){return locked(async()=>{if(barriers.has(key(session.connectionId,session.generation)))throw new AiAppError(401,'connection_revoked');if(Date.parse(session.native.expiresAt)<=Date.now())throw new AiAppError(401,'session_expired');return run()})},
    async revoke(connection,generation){return locked(async()=>{const id=key(connection,generation),receipt=barriers.get(id)??randomUUID();barriers.set(id,receipt);return receipt})},
    async receipt(p,id){return receipts.get(p+':'+id)??null},async commit(p,id,receipt){receipts.set(p+':'+id,receipt)},
  }
}
export async function dutyWorkspace(closes:Array<()=>Promise<void>>,employeeId='employee-one') {
  const root=await mkdtemp(join(tmpdir(),'orgmaster-ai-'));closes.push(()=>rm(root,{recursive:true,force:true}))
  const state=structuredClone(screenshotOrganizationState)
  state.employees=[{id:employeeId,name:'同名員工',status:'active',departmentIds:[],primaryAssignmentId:null,administrativeApproverOverrideEmployeeId:null},
    {id:'employee-other',name:'同名員工',status:'active',departmentIds:[],primaryAssignmentId:null,administrativeApproverOverrideEmployeeId:null}]
  const position={...state.positions[0],id:'position-one',status:'active' as const}
  state.positions=[position,{...position,id:'position-expired'},{...position,id:'position-other'}]
  state.members=state.positions.map((p,index)=>({id:p.id,order:index,childrenAxis:'vertical'}))
  state.assignments=[{id:'assignment-one',employeeId,positionId:'position-one',assignmentType:'regular',validFrom:'2020-01-01',validTo:null},
    {id:'assignment-expired',employeeId,positionId:'position-expired',assignmentType:'acting',validFrom:'2020-01-01',validTo:'2025-01-01'},
    {id:'assignment-other',employeeId:'employee-other',positionId:'position-other',assignmentType:'regular',validFrom:'2020-01-01',validTo:null}]
  state.duties=['duty-one','duty-two','duty-expired','duty-other'].map(id=>({id,title:id,description:'完整職掌說明'}))
  state.dutyPositionRelations=state.duties.map((d,index)=>({id:'relation-'+index,dutyId:d.id,relationType:'execute',isPrimaryExecutor:true,order:0,target:{kind:'position',positionId:index<2?'position-one':index===2?'position-expired':'position-other'}}))
  state.dutyMap=undefined;state.processes=[];state.processNodes=[];state.processEdges=[];state.processNodeDutyLinks=[]
  const manifest=createWorkspaceManifest('current',now())
  manifest.entries.push({id:'draft',kind:'draft',status:'active',name:'未發布草稿',basedOnVersionId:'current',createdAt:now(),archivedAt:null})
  await mkdir(join(root,'data','orgmaster-versions'),{recursive:true})
  await writeFile(join(root,'data','orgmaster-workspace.v1.json'),JSON.stringify(manifest))
  await writeFile(join(root,'data','orgmaster-versions','current.json'),JSON.stringify(createOrgDocumentFile(state,'document',now())))
  const draft=structuredClone(state);draft.duties[0].title='草稿不得當現行'
  await writeFile(join(root,'data','orgmaster-versions','draft.json'),JSON.stringify(createOrgDocumentFile(draft,'draft',now())))
  return {root,state}
}
