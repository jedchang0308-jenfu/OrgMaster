import type { Connect, Plugin } from 'vite'
import { GoogleAuth } from 'google-auth-library'
import { randomUUID } from 'node:crypto'
import { AI_APP, AI_CONTRACT, AiAppError, type AiHandoff } from './aiAppContract'
import { createAiAppMiddleware, type AiAppRuntime, type AiAuthority } from './aiAppApi'
import { createAiPostgresStore, isSelfSession, selfVersion, type AiSession } from './aiAppStore'
import { aiOrgmasterAuthorizationVersion, legacyAiAuthorizationVersion } from './aiAuthorizationVersion'
import { createNativeCall, type NativeOperation } from './aiNativeOperations'
import { createOrgmasterApiMiddleware } from './orgmasterApi'
import { createOrgmasterGovernanceMiddleware } from './orgmasterGovernanceApi'
import { createOrgmasterManagementMethodMiddleware } from './managementMethodApi'
import { createUsersMiddleware } from './orgmasterUsersApi'
import { createProjedExternalMiddleware } from './orgmasterProjedExternalApi'
import { createOrgmasterManagedIdentityMiddleware } from './orgmasterManagedIdentityApi'
import { createWorkbenchPreferenceMiddleware } from './workbenchPreferenceApi'
import { createManagedIdentityService } from './orgmasterManagedIdentityService'
import { createPostgresManagedIdentityRepository } from './orgmasterManagedIdentityRepository'
import type { OrgmasterAuthRuntime } from './orgmasterAuthApi'
import { createGoogleManagedLoginCallerVerifier } from './orgmasterManagedLoginApi'
import { readStoredGovernanceDocument } from './orgmasterGovernanceStore'
import { evaluateVerifiedPrincipalPermission, hasEffectiveOrgmasterWorkspaceRole } from '../src/governance/evaluatePermission'
import { assertFinancialAuthority, canManageFinancialAssignments } from './applicationEntitlementCommon'
import { hasCrossAppOverride } from '../src/governance/privilegedAssignments'
import { publishedAdministrationPolicy, hasAdministrativeGrant, hasPlatformAppointment } from '../src/governance/administration'
import { createUsersService } from './orgmasterUsers'
import { createProjedUsersService } from './orgmasterProjedUsers'
import { createProjedExternalService } from './orgmasterProjedExternal'
import { createGreaseTrapQualificationService } from './orgmasterGreaseTrap'
import type { OrgmasterDatabase } from './orgmasterDatabase'
import { createPrincipalAdmissionRepository } from './orgmasterPrincipalAdmissionRepository'
import { createOrgmasterLocalSandboxDatabase, isOrgmasterLocalSandboxDatabaseTarget } from './orgmasterDatabase'
import { withPersistenceTransaction, currentPersistenceTransactionDatabase, withOrgmasterLocalSandboxPersistenceTarget } from './orgmasterPersistenceRepository'
import { signLocalAiRequest, verifyLocalAiRequest } from '../contracts/ai-app/v1/local-workload.mjs'
import { assertAiDeploymentConfiguration } from './aiProductionConfig'

function origin(value:string|undefined,local:boolean) {
  try{const url=new URL(value!);if(url.origin!==value||url.username||url.password||url.hash||url.search||
    (local?url.protocol!=='http:'||!['127.0.0.1','localhost','[::1]'].includes(url.hostname):url.protocol!=='https:'))throw Error();return url.origin}
  catch{throw new Error('ORGMASTER_AI_ORIGIN_INVALID')}
}

export function allowsCurrentSelf(operation:NativeOperation, identity:{principalId:string;employeeId:string}, active:boolean) {
  return Boolean(active && identity.principalId && identity.employeeId && operation.permission==='self_current' &&
    operation.kind==='query' && (operation.name==='employment.current.mine'||operation.name==='duties.current.mine'))
}

export function createAiAppRuntime(root:string,auth:OrgmasterAuthRuntime,environment:NodeJS.ProcessEnv=process.env):AiAppRuntime|undefined {
  if(environment.ORGMASTER_AI_ENABLED!=='1')return undefined
  assertAiDeploymentConfiguration(environment)
  const local=environment.PORTAL_AI_ENVIRONMENT==='local'
  if(local&&(environment.NODE_ENV!=='development'||environment.K_SERVICE||environment.K_REVISION))throw new Error('ORGMASTER_AI_LOCAL_DISABLED')
  const appOrigin=origin(environment.ORGMASTER_AI_ORIGIN,local),platformOrigin=origin(environment.ORGMASTER_AI_PLATFORM_ORIGIN,local)
  const deploymentEnvironment=environment.PORTAL_AI_ENVIRONMENT
  if(!deploymentEnvironment)throw new Error('ORGMASTER_AI_ENVIRONMENT_REQUIRED')
  const localDb=local?environment.ORGMASTER_AI_LOCAL_DATABASE_URL:undefined
  if(localDb&&!isOrgmasterLocalSandboxDatabaseTarget(localDb))throw new Error('ORGMASTER_AI_LOCAL_DATABASE_INVALID')
  const database=localDb?createOrgmasterLocalSandboxDatabase(localDb):undefined
  const principals=database?createPrincipalAdmissionRepository(database):auth.principals
  const pepper=environment.ORGMASTER_SESSION_HASH_PEPPER
  if(!principals||!pepper||pepper.length<32)throw new Error('ORGMASTER_AI_NATIVE_AUTH_REQUIRED')
  const publicKeys=local?JSON.parse(environment.JENFU_AI_LOCAL_WORKLOAD_PUBLIC_KEYS_JSON??'{}'):{}
  const privateKey=environment.JENFU_AI_LOCAL_WORKLOAD_PRIVATE_KEY
  if(local&&(!privateKey||typeof publicKeys.platform!=='string'))throw new Error('ORGMASTER_AI_LOCAL_KEYS_REQUIRED')
  const verifier=local?undefined:createGoogleManagedLoginCallerVerifier({audience:appOrigin,
    expectedEmail:environment.ORGMASTER_AI_PLATFORM_SERVICE_EMAIL??'',expectedSubject:environment.ORGMASTER_AI_PLATFORM_SERVICE_SUBJECT??''})
  const transactional={query:(...args:unknown[])=>
    (currentPersistenceTransactionDatabase().query as (...args:unknown[])=>unknown)(...args)} as Pick<OrgmasterDatabase,'query'>
  const managedIdentity=auth.managedIdentity??(database?createManagedIdentityService({root,devEnabled:false,repository:createPostgresManagedIdentityRepository(database)}):undefined)
  const native:Connect.NextHandleFunction[]=[createUsersMiddleware(auth.users??createUsersService(transactional)),createProjedExternalMiddleware(auth.projedExternal??createProjedExternalService(transactional)),
    createProjedExternalMiddleware(auth.projedUsers??createProjedUsersService(transactional),undefined,'users'),createProjedExternalMiddleware(auth.greaseTrapQualifications??createGreaseTrapQualificationService(transactional),undefined,'grease-trap'),
    ...(managedIdentity?[createOrgmasterManagedIdentityMiddleware(root,false,managedIdentity)]:[]),
    createWorkbenchPreferenceMiddleware(root),
    createOrgmasterApiMiddleware(root),createOrgmasterGovernanceMiddleware(root,false,false,{},
      {lifecycle:auth.administrationLifecycle,verifyRuntime:auth.administrationLocalGuard}),createOrgmasterManagementMethodMiddleware(root,false)]
  const authority=async(identity:{principalId:string;employeeId:string;identityIssuer:string;identitySubject:string},nativeSession?:AiSession,epoch=0,selfOnly=false):Promise<AiAuthority>=>{
    const {document}=await readStoredGovernanceDocument(root),now=new Date().toISOString()
    const actor={principalId:identity.principalId,employeeId:identity.employeeId,issuer:identity.identityIssuer,subject:identity.identitySubject,bootstrap:false,
      ...(nativeSession?{sessionId:nativeSession.native.id,principalAuthEpoch:nativeSession.native.principalAuthEpoch,authenticatedAt:nativeSession.native.authenticatedAt,assuranceLevel:nativeSession.native.assuranceLevel}:{})}
    if(!document.activePolicyVersionId)throw new AiAppError(403,'forbidden')
    const policy=publishedAdministrationPolicy(document)
    const rootAccess=Boolean(policy&&hasPlatformAppointment(policy,identity.principalId,identity.employeeId,now))
    const financialAllowed=(operation:NativeOperation)=>{
      if(['financial.initial_authority.command.read','financial.management_grants.command.read'].includes(operation.name))return true
      if(operation.name.startsWith('financial.management_grants.')||operation.name.startsWith('financial.initial_authority.'))return hasCrossAppOverride(document,actor,now)
      if(operation.name.startsWith('financial.catalog.')){
        if(rootAccess)return true
        try{assertFinancialAuthority(document,actor,operation.kind==='query'&&!operation.name.endsWith('.preview')?'financial-management-system.catalog.read':'financial-management-system.catalog.import',now);return true}catch{return false}
      }
      if(operation.name.endsWith('.publish')){try{assertFinancialAuthority(document,actor,'financial-management-system.role_assignment.publish',now);return true}catch{return false}}
      return canManageFinancialAssignments(document,actor,now)
    }
    const allowed=(operation:NativeOperation)=>operation.name.startsWith('financial.')?financialAllowed(operation):
      operation.name==='administration.read'?(rootAccess||evaluateVerifiedPrincipalPermission(document,actor,'orgmaster.governance.manage',{now}).status==='allowed'):
      operation.name.startsWith('privileged_assignments.')&&operation.name!=='privileged_assignments.command.read'?hasCrossAppOverride(document,actor,now):
      operation.permission==='authenticated'?true:operation.permission==='platform_admin'?rootAccess:
      operation.permission==='native_admin'?Boolean(policy&&hasAdministrativeGrant(policy,identity.principalId,identity.employeeId,'orgmaster',now)):
      operation.permission==='self_current'?allowsCurrentSelf(operation,identity,Boolean(policy?.applications.some(app=>app.id==='orgmaster' && app.status==='active'))):
      operation.permission==='workspace'?hasEffectiveOrgmasterWorkspaceRole(document,actor,now):
      operation.permission==='method_attachment'?['orgmaster.management_method.read_readable','orgmaster.management_method.read_draft'].some(code=>evaluateVerifiedPrincipalPermission(document,actor,code,{now}).status==='allowed'):
      evaluateVerifiedPrincipalPermission(document,actor,operation.permission,{now}).status==='allowed'
    // A different person's publication must not invalidate an unchanged native
    // appointment. Bind this Principal's actual role/grant definitions instead
    // of the global policy ID; resource rules are still evaluated live below.
    if(!policy)throw new AiAppError(403,'forbidden')
    const principalEpoch=nativeSession?.native.principalAuthEpoch??epoch
    if(selfOnly || (nativeSession && isSelfSession(nativeSession.authorizationVersion))) {
      if (!policy.applications.some(app=>app.id==='orgmaster' && app.status==='active')) throw new AiAppError(403,'forbidden')
      // The store compares the exact mapping before and after each guarded query.
      const version=nativeSession?.authorizationVersion ?? await withPersistenceTransaction(()=>selfVersion(identity,principalEpoch))
      return {version,allowed:operation=>allowsCurrentSelf(operation,identity,true)}
    }
    const version=aiOrgmasterAuthorizationVersion(policy,identity,principalEpoch)
    const equivalentVersions=document.publishedVersions.flatMap(previous=>previous.kind==='assignment-governance-v3'&&aiOrgmasterAuthorizationVersion(previous.policy,identity,principalEpoch)===version
      ?[previous.id,legacyAiAuthorizationVersion(previous.policy,identity,principalEpoch)]:[])
    return {version,equivalentVersions,allowed}
  }
  return {
    root,origin:appOrigin,environment:deploymentEnvironment,store:createAiPostgresStore(pepper,deploymentEnvironment),native:createNativeCall(native,appOrigin),
    async scope(run){
      if(!database||!localDb)return run()
      // Reuse the established disposable local target and least-privilege rules.
      const result=await database.query(`SELECT current_database() AS database_name,host(inet_server_addr()) AS host,
        (SELECT shobj_description(oid,'pg_database') FROM pg_database WHERE datname=current_database()) AS marker,
        rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls OR rolreplication AS elevated,
        pg_has_role(rolname,'jenfu_orgmaster_runtime','MEMBER') AS runtime,
        pg_has_role(rolname,'jenfu_orgmaster_migrator','MEMBER') AS migrator FROM pg_roles WHERE rolname=session_user`)
      const row=result.rows[0]
      if(!row||row.elevated||row.migrator||!row.runtime||row.host!=='127.0.0.1'||row.database_name!==new URL(localDb).pathname.slice(1)||!row.marker?.startsWith('jenfu.local-principal-bootstrap.v1:'))throw new AiAppError(503,'source_unavailable')
      return withOrgmasterLocalSandboxPersistenceTarget(localDb,run)
    },
    async verifyWorkload(request,raw){
      try{
        const header=request.headers.authorization??''
        if(local){if(!header.startsWith('JenfuLocal ')||request.headers.host!==new URL(appOrigin).host||request.headers.forwarded||request.headers['x-forwarded-host']||!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(request.socket.remoteAddress??''))throw Error();verifyLocalAiRequest({proof:header.slice(11),publicKey:publicKeys.platform,subject:'platform',audience:appOrigin,method:request.method??'GET',url:new URL(request.url??'/',appOrigin).href,body:raw})}
        else{if(!header.startsWith('Bearer '))throw Error();await verifier!.verify(header.slice(7))}
      }catch{throw new AiAppError(401,'unauthenticated')}
    },
    async exchange(handoffCode){
      const url=platformOrigin+'/api/ai/v1/handoffs/exchange',body=JSON.stringify({contractVersion:AI_CONTRACT,appKey:AI_APP,handoffCode,loginSourceVersion:1})
      const proof=local?'JenfuLocal '+signLocalAiRequest({privateKey:privateKey!,subject:AI_APP,audience:platformOrigin,method:'POST',url,body}):
        'Bearer '+await (await new GoogleAuth().getIdTokenClient(platformOrigin)).idTokenProvider.fetchIdToken(platformOrigin)
      const response=await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),headers:{authorization:proof,'content-type':'application/json','x-request-id':randomUUID()},body})
      if(!response.ok){
        // Only an explicit rejection from the handoff endpoint is an authentication failure.
        const failure=response.status===400 ? await response.json().catch(()=>null) as {contractVersion?:unknown;error?:{code?:unknown}}|null : null;
        if(response.status===401 || (failure?.contractVersion===AI_CONTRACT && failure?.error?.code==='invalid_grant'))
          throw new AiAppError(401,'unauthenticated');
        throw new AiAppError(503,'source_unavailable');
      }
      return response.json()
    },
    async resolve(handoff:AiHandoff){
      const principal=await principals.resolveActivePrincipal(handoff.principal.identityIssuer,handoff.principal.identitySubject)
        .catch(error=>{
          if ((error as {code?:string})?.code==='principal_not_active') return null
          throw (error as {code?:string})?.code==='principal_directory_unavailable'?new AiAppError(503,'source_unavailable'):
          (error as {code?:string})?.code==='auth_contract_mismatch'?new AiAppError(409,'contract_mismatch'):new AiAppError(403,'identity_unmapped')})
      if(!principal) return authority(handoff.principal,undefined,handoff.authEpoch,true)
      if(principal.principalId!==handoff.principal.principalId||principal.employeeId!==handoff.principal.employeeId)throw new AiAppError(403,'identity_unmapped')
      // The verified exchange supplies the epoch. The native writer still validates
      // it against the existing session fence, including central revocation.
      return authority(handoff.principal,undefined,handoff.authEpoch)
    },
    authority:session=>authority(session.native,session),
  }
}

export function aiAppPlugin(runtime:()=>OrgmasterAuthRuntime):Plugin {
  return {name:'orgmaster-ai-app-v1',configureServer(server){server.middlewares.use(createAiAppMiddleware(createAiAppRuntime(server.config.root,runtime())))},
    configurePreviewServer(server){server.middlewares.use(createAiAppMiddleware(createAiAppRuntime(server.config.root,runtime())))}}
}
