import { createHash, randomUUID } from 'node:crypto'
import { AiAppError, type AiHandoff } from './aiAppContract'
import { createOrgmasterSessionRepository, type OrgmasterSession } from './orgmasterSessionRepository'
import { createOpaqueSessionToken, hashSessionToken } from './orgmasterAuthCookies'
import { ORGMASTER_SESSION_MAX_AGE_SECONDS } from './orgmasterAuthConfig'
import { currentPersistenceTransactionDatabase, withPersistenceTransaction } from './orgmasterPersistenceRepository'

export type AiSession = { loginSource: AiHandoff['loginSource']; tokenHash: string; connectionId: string; generation: number; authorizationVersion: string; native: OrgmasterSession }
export type AiReceipt = { operation: string; intentHash: string; result: unknown }
export interface AiAppStore {
  create(handoff: AiHandoff, authorizationVersion: string): Promise<{sessionToken:string;expiresAt:string;authorizationVersion:string}>
  session(token: string): Promise<AiSession>
  guard<T>(session: AiSession, run:()=>Promise<T>): Promise<T>
  revoke(connectionId:string,generation:number):Promise<string>
  receipt(principalId:string,operationId:string):Promise<AiReceipt|null>
  commit(principalId:string,operationId:string,receipt:AiReceipt):Promise<void>
}
export const intentHash = (value: unknown): string => {
  const canonical=(v:any):any=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(key=>[key,canonical(v[key])])):v
  return createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex')
}

type EmployeeIdentity = Pick<OrgmasterSession,'principalId'|'employeeId'|'identityIssuer'|'identitySubject'>
export const isSelfSession = (version:string) => version.startsWith('self-v1:')
export async function selfVersion(identity:EmployeeIdentity, epoch:number, database=currentPersistenceTransactionDatabase()) {
  const {rows}=await database.query(`SELECT contract_version,principal_id,employee_id,employee_status,mapping_version
    FROM orgmaster_contract.v_active_principal_mappings_v1
    WHERE principal_issuer=$1 AND principal_subject=$2 FETCH FIRST 2 ROWS ONLY`,[identity.identityIssuer,identity.identitySubject])
  const row=rows[0]
  if(rows.length!==1 || !identity.employeeId || row.employee_status!=='active' ||
    row.contract_version!=='organization.active-principal.v1' || row.principal_id!==identity.principalId ||
    row.employee_id!==identity.employeeId || !/^[1-9][0-9]*$/.test(String(row.mapping_version))) throw new AiAppError(403,'identity_unmapped')
  return 'self-v1:'+intentHash({principalId:identity.principalId,employeeId:identity.employeeId,epoch,
    issuer:identity.identityIssuer,subject:identity.identitySubject,mapping:String(row.mapping_version)})
}
async function requireSelf(identity:EmployeeIdentity,epoch:number,version:string) {
  if(await selfVersion(identity,epoch)!==version) throw new AiAppError(401,'unauthenticated')
}

function requireLogin(active:unknown) {
  if(active===false)throw new AiAppError(401,'unauthenticated')
  if(active!==true)throw new AiAppError(503,'source_unavailable')
}

/** Same runtime transaction as native v3 writers; no owner/migrator credentials. */
export function createAiPostgresStore(pepper: string, environment: string): AiAppStore {
  const db=()=>currentPersistenceTransactionDatabase()
  const lock=async(connection:string,generation:number)=>{await db().query("SELECT pg_advisory_xact_lock(hashtext('orgmaster-ai-connection'),hashtext($1))",[connection+':'+generation])}
  const barrier=async(connection:string,generation:number,principal:string,epoch:number,source:AiHandoff['loginSource'])=>{
    const result=await db().query(`SELECT EXISTS(SELECT FROM orgmaster_core.ai_connection_barriers_v1
      WHERE connection_id=$1 AND generation=$2) AS revoked,
      platform_contract.login_active_v1($3,$4,$5) AS active`,[connection,generation,principal,epoch,source])
    if(result.rows[0]?.revoked===true)throw new AiAppError(401,'connection_revoked')
    if(result.rows.length!==1 || result.rows[0]?.revoked!==false)throw new AiAppError(503,'source_unavailable')
    requireLogin(result.rows[0].active)
  }
  const load=async(tokenHash:string):Promise<AiSession>=>{
    const result=await db().query(`SELECT ai.*,platform_contract.login_active_v1(a.principal_id,a.principal_auth_epoch,
      split_part(ai.authorization_version,':',1)) AS active
      FROM orgmaster_core.ai_app_sessions_v1 ai JOIN orgmaster_core.app_sessions a
        ON a.id=ai.native_session_id AND a.session_id_hash=ai.token_hash AND a.app_id='orgmaster'
      WHERE ai.token_hash=$1 AND ai.environment=$2`,[tokenHash,environment])
    const row=result.rows[0]
    if(!row)throw new AiAppError(401,'unauthenticated')
    // Only the server writes this binding. Legacy short sessions must re-exchange.
    const [loginSource,...parts]=String(row.authorization_version).split(':')
    const version=parts.join(':')
    if((loginSource!=='portal'&&loginSource!=='projed')||!version)throw new AiAppError(401,'session_expired')
    requireLogin(row.active)
    const native=await createOrgmasterSessionRepository(db()).findByHash(tokenHash,true)
    if(!native||native.id!==row.native_session_id||native.revokedAt)throw new AiAppError(401,'unauthenticated')
    if(native.sessionSchemaVersion!==2||native.epochKind!=='principal'||native.principalAuthEpoch===null||!native.authenticatedAt)throw new AiAppError(401,'unauthenticated')
    if(!Number.isFinite(Date.parse(native.expiresAt))||Date.parse(native.expiresAt)<=Date.now())throw new AiAppError(401,'session_expired')
    // Login validity never substitutes for native mapping and authorization.
    if(isSelfSession(version)) {
      await requireSelf(native,native.principalAuthEpoch,version)
    } else {
      const mapping=await db().query(`SELECT principal_id,employee_id FROM orgmaster_contract.v_orgmaster_session_principals_v2
      WHERE principal_issuer=$1 AND principal_subject=$2`,[native.identityIssuer,native.identitySubject])
      if(mapping.rows.length!==1||mapping.rows[0].principal_id!==native.principalId||mapping.rows[0].employee_id!==native.employeeId)throw new AiAppError(401,'unauthenticated')
    }
    return {tokenHash,connectionId:row.connection_id,generation:Number(row.generation),authorizationVersion:version,loginSource,native}
  }
  return {
    create:async(handoff,authorizationVersion)=>withPersistenceTransaction(async()=>{
      if(handoff.environment!==environment)throw new AiAppError(409,'contract_mismatch')
      await lock(handoff.connectionId,handoff.connectionGeneration);await barrier(handoff.connectionId,handoff.connectionGeneration,handoff.principal.principalId,handoff.authEpoch,handoff.loginSource)
      if(isSelfSession(authorizationVersion)) await requireSelf(handoff.principal,handoff.authEpoch,authorizationVersion)
      const sessionToken=createOpaqueSessionToken(),tokenHash=hashSessionToken(pepper,sessionToken),now=new Date().toISOString()
      const native=await createOrgmasterSessionRepository(db()).create({sessionIdHash:tokenHash,...handoff.principal,authEpoch:0,
        sessionSchemaVersion:2,epochKind:'principal',principalAuthEpoch:handoff.authEpoch,issuedAt:now,
        authenticatedAt:handoff.authentication.authenticatedAt,assuranceLevel:handoff.authentication.assuranceLevel,expiresAt:new Date(Math.min(Date.parse(handoff.expiresAt),Date.now()+ORGMASTER_SESSION_MAX_AGE_SECONDS*1000)).toISOString()})
      await db().query(`INSERT INTO orgmaster_core.ai_app_sessions_v1(token_hash,native_session_id,connection_id,generation,environment,authorization_version)
        VALUES($1,$2,$3,$4,$5,$6)`,[tokenHash,native.id,handoff.connectionId,handoff.connectionGeneration,environment,handoff.loginSource+':'+authorizationVersion])
      return {sessionToken,expiresAt:native.expiresAt,authorizationVersion}
    }),
    session:async(token)=>withPersistenceTransaction(()=>load(hashSessionToken(pepper,token))),
    guard:async(session,run)=>withPersistenceTransaction(async()=>{
      // Native SQL can verify this exact transaction entered the guard before
      // taking authority/session locks. The helper owns the same advisory lock.
      try{
        await db().query('SELECT orgmaster_core.begin_ai_connection_guard_v1($1,$2::uuid,$3,$4)',[session.tokenHash,session.connectionId,session.generation,environment])
      }catch(error){
        const failure=error as {code?:string;message?:string}
        if(failure.code==='P0001'&&failure.message==='AI_CONNECTION_REVOKED')throw new AiAppError(401,'connection_revoked')
        if(failure.code==='P0001'&&failure.message==='IDENTITY_CONTEXT_REQUIRED')throw new AiAppError(401,'unauthenticated')
        throw error
      }
      const fresh=await load(session.tokenHash)
      if(fresh.loginSource!==session.loginSource || fresh.authorizationVersion!==session.authorizationVersion || intentHash(fresh.native)!==intentHash(session.native))throw new AiAppError(401,'unauthenticated')
      const result=await run()
      await barrier(fresh.connectionId,fresh.generation,fresh.native.principalId,fresh.native.principalAuthEpoch!,fresh.loginSource)
      if(isSelfSession(session.authorizationVersion)) await load(session.tokenHash)
      return result
    }),
    revoke:async(connection,generation)=>withPersistenceTransaction(async()=>{
      await lock(connection,generation)
      const receipt=randomUUID()
      await db().query('INSERT INTO orgmaster_core.ai_connection_barriers_v1(connection_id,generation,receipt_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[connection,generation,receipt])
      const result=await db().query('SELECT receipt_id FROM orgmaster_core.ai_connection_barriers_v1 WHERE connection_id=$1 AND generation=$2',[connection,generation])
      await db().query(`UPDATE orgmaster_core.app_sessions SET revoked_at=coalesce(revoked_at,clock_timestamp()),revoke_reason=coalesce(revoke_reason,'ai_connection_revoked')
        WHERE id IN(SELECT native_session_id FROM orgmaster_core.ai_app_sessions_v1 WHERE connection_id=$1 AND generation=$2)`,[connection,generation])
      return result.rows[0].receipt_id
    }),
    receipt:async(principal,operationId)=>{
      // Intent scope is Principal, across its two connections and native entry.
      await db().query("SELECT pg_advisory_xact_lock(hashtext('orgmaster-ai-operation'),hashtext($1))",[principal+':'+operationId])
      const result=await db().query('SELECT operation,intent_hash,result FROM orgmaster_core.ai_operation_results_v1 WHERE principal_id=$1 AND operation_id=$2',[principal,operationId])
      return result.rows[0]?{operation:result.rows[0].operation,intentHash:result.rows[0].intent_hash,result:result.rows[0].result}:null
    },
    commit:async(principal,operationId,receipt)=>{await db().query('INSERT INTO orgmaster_core.ai_operation_results_v1(principal_id,operation_id,operation,intent_hash,result) VALUES($1,$2,$3,$4,$5::jsonb)',[principal,operationId,receipt.operation,receipt.intentHash,JSON.stringify(receipt.result)])},
  }
}
