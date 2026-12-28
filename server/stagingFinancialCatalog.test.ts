import { expect, test, vi, afterEach } from 'vitest'
import { rm } from 'node:fs/promises'
import type { IncomingMessage } from 'node:http'
import { setupCatalogInitializationFixture, initializationOperationId } from './financialCatalogInitializationAdoption.fixture'
import { issuerFingerprintSha256, principalFingerprintSha256 } from '../src/governance/identityAdmission'
import { publicationSnapshotHash } from '../src/governance/commands'
import { validateDocumentV3 } from '../src/governance/validation'
import { GoogleAuth } from 'google-auth-library'
import * as store from './orgmasterGovernanceStore'
import * as db from './orgmasterPersistenceRepository'
import * as writer from './orgmasterGovernanceWriteActor'
import * as owner from './stagingFinancialCatalogOwner'
import { stagingFinancialCatalog } from './stagingFinancialCatalog'
import { stagingFmsMarker, assertFreshStagingGoogle } from './stagingFinancialCatalogGate'
import { sessionCookie } from './orgmasterAuthCookies'
import { setVerifiedRequestIdentity, setTrustedRequestIdentityRevalidator } from './orgmasterRequestIdentity'
import { STAGING_ORGMASTER_LIFECYCLE_ORIGIN as origin } from './orgmasterStagingLifecycleTarget'

const fms='financial-management-system'
const environment={
  ORGMASTER_DEPLOYMENT_ENV:'staging',GOOGLE_CLOUD_PROJECT:'jenfu-platform-nonprod',GOOGLE_CLOUD_REGION:'asia-east1',
  ORGMASTER_CLOUD_SQL_INSTANCE:'jenfu-platform-nonprod-pg',ORGMASTER_CLOUD_SQL_CONNECTION_NAME:'jenfu-platform-nonprod:asia-east1:jenfu-platform-nonprod-pg',
  ORGMASTER_POSTGRES_DATABASE:'jenfu_stg',ORGMASTER_POSTGRES_IAM_LOGIN:'dev010-stg-orgmaster-runtime@jenfu-platform-nonprod.iam',
  ORGMASTER_PUBLIC_BASE_URL:origin,ORGMASTER_JENFU_SSO_BROKER_ORIGIN:'https://jenfu-platform-stg-1055054506544.asia-east1.run.app',
  ORGMASTER_PERSISTENCE_MODE:'cloud-sql', ORGMASTER_POSTGRES_URL:'postgresql://dev010-stg-orgmaster-runtime%40jenfu-platform-nonprod.iam@127.0.0.1:5432/jenfu_stg?sslmode=disable',
  NODE_ENV:'production',K_SERVICE:'orgmaster-stg',ORGMASTER_SESSION_HASH_PEPPER:'fixture'
}
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllEnvs();vi.useRealTimers()})

test('the owner request deadline includes waiting for Google ID credentials',async()=>{
  vi.useFakeTimers()
  Object.entries(environment).forEach(([key,value])=>vi.stubEnv(key,value))
  vi.stubEnv('ORGMASTER_STAGING_FMS_ROOT_SHA256','a'.repeat(64))
  const controller=new AbortController()
  vi.spyOn(AbortSignal,'timeout').mockImplementation(ms=>{
    setTimeout(()=>controller.abort(),ms)
    return controller.signal
  })
  vi.spyOn(GoogleAuth.prototype,'getIdTokenClient').mockImplementation(()=>new Promise(()=>{}))
  const denied=expect(owner.previewStagingCatalog({})).rejects.toThrow()
  await vi.advanceTimersByTimeAsync(8000)
  await denied
})

test('STG only, same revalidated Google root, CAS and one baseline without changing other catalogs or assignments',async()=>{
  const {root,actor}=await setupCatalogInitializationFixture()
  try {
    const observed=await store.readGovernanceStore(root)
    const source=await store.loadOrganizationSource(root)
    const doc=observed.document
    const previous=doc.publishedVersions.at(-1)!
    if(previous.kind!=='assignment-governance-v3') throw Error()
    doc.publishedVersions=[previous]
    const catalog=previous.externalRoleCatalogs.find(row=>row.applicationId===fms)!
    previous.externalRoleCatalogs=previous.externalRoleCatalogs.filter(row=>row.applicationId!==fms)
    actor.issuer='https://securetoken.google.com/jenfu-platform-nonprod'
    for(const policy of [previous.policy,doc.draft]){
      policy.applications=policy.applications.filter(row=>row.id!==fms)
      policy.identityLinks[0].issuer=actor.issuer
      Object.assign(policy.principalAdmissions![0],{issuerFingerprintSha256:issuerFingerprintSha256(actor.issuer),
        principalFingerprintSha256:principalFingerprintSha256(actor.issuer,actor.subject)})
    }
    doc.draft.permissions.reverse()
    const pendingPermissions=structuredClone(doc.draft.permissions)
    const identity={principalId:actor.principalId,employeeId:actor.employeeId!,identityIssuer:actor.issuer,identitySubject:actor.subject}
    const authentication={authenticatedAt:actor.authenticatedAt!,signInProvider:'google.com',emailVerified:true}
    const session={...identity,id:actor.sessionId!,authenticatedAt:actor.authenticatedAt!,assuranceLevel:'aal1',principalAuthEpoch:0,
      authEpoch:0,sessionSchemaVersion:2,epochKind:'principal',expiresAt:new Date(Date.now()+120000).toISOString(),revokedAt:null}
    const token='x'.repeat(43)
    Object.entries(environment).forEach(([key,value])=>vi.stubEnv(key,value))
    vi.stubEnv('ORGMASTER_STAGING_FMS_ROOT_SHA256',publicationSnapshotHash(Object.values(identity)))
    const marker=(provider:string)=>stagingFmsMarker(process.env,token,{identity,authentication:{...authentication,signInProvider:provider}},Date.now())
    expect(marker('password')).toHaveLength(0)
    const cookie=sessionCookie(token,true,300,origin).split(';')[0]+'; '+marker('google.com')[0].split(';')[0]
    const request={headers:{origin,cookie}} as IncomingMessage
    setVerifiedRequestIdentity(request,session as Parameters<typeof setVerifiedRequestIdentity>[1])
    setTrustedRequestIdentityRevalidator(request,async()=>session as Parameters<typeof setVerifiedRequestIdentity>[1])
    expect(()=>assertFreshStagingGoogle(request,actor,Date.parse(authentication.authenticatedAt)+300000)).toThrow()
    expect(()=>assertFreshStagingGoogle(request,{...actor,subject:'other'})).toThrow()
    vi.stubEnv('K_SERVICE','orgmaster-prod')
    const preview=()=>stagingFinancialCatalog(root,request,{},false)
    await expect(preview()).rejects.toThrow()
    vi.stubEnv('K_SERVICE','orgmaster-stg')
    vi.spyOn(db,'usesCloudSqlPersistence').mockReturnValue(true)
    vi.spyOn(db,'withPersistenceTransaction').mockImplementation(run=>run())
    const query=vi.fn().mockResolvedValue({rows:[{ready:true}]})
    vi.spyOn(db,'currentPersistenceTransactionDatabase').mockReturnValue({query} as unknown as ReturnType<typeof db.currentPersistenceTransactionDatabase>)
    vi.spyOn(writer,'assertCurrentGovernanceWriteActor').mockResolvedValue(undefined)
    vi.spyOn(store,'readExistingGovernanceStore').mockResolvedValue(observed)
    vi.spyOn(store,'loadGovernanceWriteSource').mockResolvedValue(source)
    vi.spyOn(store,'commitGovernanceMutation').mockImplementation(async(_root,rev,mutate,_actor,authorize)=>{
      expect(rev).toBe(observed.revision)
      authorize(observed.document)
      const result=await mutate(observed,source)
      authorize(observed.document)
      observed.document=result.document
      return observed
    })
    vi.spyOn(owner,'previewStagingCatalog').mockResolvedValue({operationId:initializationOperationId,contentSha256:catalog.contentSha256,roles:catalog.roles})
    const confirm=vi.spyOn(owner,'confirmStagingCatalog').mockResolvedValue({operationId:initializationOperationId,publishReceiptId:'a'.repeat(64),receiptBodySha256:'b'.repeat(64),catalog})
    const result=await preview()
    if(!('roles' in result)) throw Error()
    const {roles,...body}=result
    const activate=(change:object)=>stagingFinancialCatalog(root,request,{...body,...change},true)
    await expect(activate({release:{}})).rejects.toThrow()
    await expect(activate({expectedGovernanceRevision:'old'})).rejects.toThrow()
    await expect(activate({expectedOrganizationRevision:'old'})).rejects.toThrow()
    await expect(activate({previewHash:'other'})).rejects.toThrow()
    query.mockResolvedValueOnce({rows:[{ready:false}]})
    await expect(activate({})).rejects.toThrow()
    doc.draft.roleAssignments.push({applicationId:fms} as typeof doc.draft.roleAssignments[number])
    await expect(activate({})).rejects.toThrow()
    doc.draft.roleAssignments.pop()
    expect(confirm).not.toHaveBeenCalled()
    // FMS has issued a receipt but the session is revoked before OrgMaster commits.
    const expiresAt=session.expiresAt
    confirm.mockImplementationOnce(async()=>{
      session.expiresAt=new Date(Date.now()-1).toISOString()
      return {operationId:initializationOperationId,publishReceiptId:'a'.repeat(64),receiptBodySha256:'b'.repeat(64),catalog}
    })
    await expect(activate({})).rejects.toThrow()
    expect(store.commitGovernanceMutation).not.toHaveBeenCalled()
    session.expiresAt=expiresAt
    session.id='renewed'
    setVerifiedRequestIdentity(request,session as Parameters<typeof setVerifiedRequestIdentity>[1])
    setTrustedRequestIdentityRevalidator(request,async()=>session as Parameters<typeof setVerifiedRequestIdentity>[1])
    await expect(activate({})).rejects.toThrow()
    const grant=previous.policy.administration!.grants[0]
    const from=grant.validFrom
    grant.validFrom='2099-01-01T00:00:00.000Z'
    await expect(preview()).rejects.toThrow()
    grant.validFrom=from
    const renewed=await preview()
    expect(renewed.operationId).toBe(body.operationId)
    if(!('roles' in renewed)) throw Error()
    const {roles:again,...verified}=renewed
    // FMS already issued and read back the receipt. A failed OrgMaster write
    // must leave no adoption, and a new session must re-preview the same release.
    const beforeFailure=structuredClone(observed.document)
    vi.mocked(store.commitGovernanceMutation).mockImplementationOnce(async(_root,_rev,mutate,_actor,authorize,publication)=>{
      expect(publication?.commandId).toBe(verified.operationId)
      authorize(observed.document)
      const staged=await mutate(observed,source)
      expect(staged.document.publishedVersions).toHaveLength(beforeFailure.publishedVersions.length+1)
      throw new Error('PDM_PUBLICATION_WRITER_REQUIRED')
    })
    await expect(activate(verified)).rejects.toThrow('PDM_PUBLICATION_WRITER_REQUIRED')
    expect(observed.document).toEqual(beforeFailure)
    expect(confirm).toHaveBeenCalledTimes(2)
    session.id='after-rollback'
    setVerifiedRequestIdentity(request,session as Parameters<typeof setVerifiedRequestIdentity>[1])
    setTrustedRequestIdentityRevalidator(request,async()=>session as Parameters<typeof setVerifiedRequestIdentity>[1])
    await expect(activate(verified)).rejects.toThrow()
    expect(confirm).toHaveBeenCalledTimes(2)
    const recovery=await preview()
    if(!('roles' in recovery)) throw Error()
    expect(recovery.operationId).toBe(verified.operationId)
    expect(recovery.contentSha256).toBe(verified.contentSha256)
    expect(recovery.previewHash).not.toBe(verified.previewHash)
    const {roles:recoveredRoles,...recoveryBody}=recovery
    expect(recoveredRoles).toEqual(catalog.roles)
    const adopted=await activate(recoveryBody)
    expect(adopted.operationId).toBe(verified.operationId)
    expect(observed.document.publishedVersions).toHaveLength(beforeFailure.publishedVersions.length+1)
    expect(observed.document.auditEvents.filter(e=>e.action==='financial_catalog_staging_first')).toHaveLength(1)
    const active=observed.document.publishedVersions.at(-1)!
    if(active.kind!=='assignment-governance-v3') throw Error()
    expect(active.externalRoleCatalogs).toEqual([...previous.externalRoleCatalogs,catalog])
    expect(active.policy).toEqual(previous.policy)
    expect(observed.document.draft.applications).toEqual(beforeFailure.draft.applications)
    expect(observed.document.draft.permissions).toEqual(pendingPermissions)
    expect(validateDocumentV3(observed.document,undefined,active.externalRoleCatalogs)).toEqual([])
    await expect(preview()).rejects.toThrow()
    await expect(activate(recoveryBody)).rejects.toThrow()
    expect(confirm).toHaveBeenCalledTimes(3)
    expect(confirm.mock.calls.slice(-2).map(call=>call.slice(1,3))).toEqual([
      [verified.operationId,verified.contentSha256],[verified.operationId,verified.contentSha256],
    ])
  }finally{await rm(root,{recursive:true,force:true})}
})

test('first adoption must enter PDM publication even when FMS session publication is disabled',async()=>{
  const {root,actor}=await setupCatalogInitializationFixture()
  try{
    vi.stubEnv('ORGMASTER_FMS_SESSION_REVOCATION_ENABLED','false')
    vi.spyOn(db,'orgmasterPdmPublicationEnabled').mockReturnValue(true)
    const fence=vi.spyOn(db,'withOrgmasterPdmPublication').mockRejectedValue(new Error('publication stopped'))
    const transaction=vi.spyOn(db,'withPersistenceTransaction').mockRejectedValue(new Error('uncoordinated write'))
    const mutate=vi.fn(()=>{throw new Error('unexpected mutation')})
    const publication={commandId:initializationOperationId,request:{operationId:initializationOperationId}}
    await expect(store.commitGovernanceMutation(root,'test',mutate,actor,()=>{},publication))
      .rejects.toThrow('publication stopped')
    expect(fence).toHaveBeenCalledWith(actor.principalId,publication.commandId,publication.request,
      expect.any(Function),expect.any(Function),{assignmentPublication:false})
    expect(transaction).not.toHaveBeenCalled()
    expect(mutate).not.toHaveBeenCalled()
  }finally{await rm(root,{recursive:true,force:true})}
})
