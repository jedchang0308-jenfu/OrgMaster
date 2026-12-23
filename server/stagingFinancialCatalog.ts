import type { IncomingMessage } from 'node:http'
import { randomUUID } from 'node:crypto'
import { GOVERNANCE_APPLICATIONS } from '../src/governance/aiPdmCatalog'
import { publicationSnapshotHash, GOVERNANCE_PUBLICATION_HASH_FORMAT } from '../src/governance/commands'
import type { GovernanceActorContext, GovernanceDocumentV3, GovernanceOrgSource, GovernancePolicyDataV3 } from '../src/governance/types'
import { buildOrganizationSnapshot } from '../src/governance/validation'
import { ApplicationEntitlementError, assertExpectedRevisions, FINANCIAL_APPLICATION_ID as FMS } from './applicationEntitlementCommon'
import { catalogInitializationRoot } from './financialCatalogInitializationAdoption'
import { appendGovernanceAudit, commitGovernanceMutation, readExistingGovernanceStore, loadGovernanceWriteSource } from './orgmasterGovernanceStore'
import { currentPersistenceTransactionDatabase, withPersistenceTransaction, usesCloudSqlPersistence } from './orgmasterPersistenceRepository'
import { assertCurrentGovernanceWriteActor } from './orgmasterGovernanceWriteActor'
import { revalidateVerifiedRequestIdentity, verifiedGovernanceActor } from './orgmasterRequestIdentity'
import { assertFreshStagingGoogle, assertStagingCatalogTarget } from './stagingFinancialCatalogGate'
import { operationUuid, previewStagingCatalog, confirmStagingCatalog } from './stagingFinancialCatalogOwner'

const action = 'financial_catalog_staging_first'
const reason = 'STG 首次採用 JF-FMS 六角色基線，無人員任用'
const app = GOVERNANCE_APPLICATIONS.find(item=>item.id===FMS)!
type Receipt = Awaited<ReturnType<typeof confirmStagingCatalog>>
type Expected = { expectedGovernanceRevision:string; expectedOrganizationRevision:string }
function conflict():never { throw new ApplicationEntitlementError('CATALOG_BINDING_CONFLICT') }
function invalid():never { throw new ApplicationEntitlementError('INVALID_COMMAND') }

function emptyPolicy(policy:GovernancePolicyDataV3) {
  if ([...policy.roleAssignments,...policy.managementGrants,...(policy.administration?.grants??[])]
    .some(row=>row.applicationId===FMS)) conflict()
}
function initial(document:GovernanceDocumentV3) {
  const before=document.publishedVersions.find(version=>version.id===document.activePolicyVersionId)
  if (before?.kind!=='assignment-governance-v3' || document.draft.basePolicyVersionId!==before.id ||
    before.policy.applications.some(entry=>entry.id===FMS) ||
    document.draft.applications.some(entry=>entry.id===FMS && publicationSnapshotHash(entry)!==publicationSnapshotHash(app)) ||
    document.publishedVersions.some(version=>version.kind==='assignment-governance-v3' &&
      version.externalRoleCatalogs.some(entry=>entry.applicationId===FMS)) ||
    document.auditEvents.some(event=>event.action===action)) conflict()
  emptyPolicy(before.policy)
  emptyPolicy(document.draft)
  return before
}

function authorize(document:GovernanceDocumentV3,source:GovernanceOrgSource,actor:GovernanceActorContext) {
  const at=new Date().toISOString()
  const grant=catalogInitializationRoot(document,source,actor,at)
  const {policy}=initial(document)
  const direct=policy.administration?.grants.filter(row=>row.principalId===actor.principalId &&
    row.employeeId===actor.employeeId && row.roleCode==='platform_super_admin' && row.applicationId===null &&
    row.status==='active' && row.validFrom<=at && (row.validTo===null || row.validTo>at))
  if (direct?.length!==1) conflict()
  grant.rootGrantId=direct[0].id
  return { ...grant, principalId:actor.principalId, employeeId:actor.employeeId, identityIssuer:actor.issuer,
    identitySubject:actor.subject, authenticatedAt:actor.authenticatedAt, authEpoch:actor.principalAuthEpoch,
    aal:actor.assuranceLevel==='aal2'?2:1 }
}

async function verifyTarget(actor:GovernanceActorContext) {
  const db=currentPersistenceTransactionDatabase()
  await assertCurrentGovernanceWriteActor(db,actor,false)
  const result=await db.query(`SELECT current_database()='jenfu_stg'
    AND SESSION_USER::text='dev010-stg-orgmaster-runtime@jenfu-platform-nonprod.iam'
    AND shobj_description(oid,'pg_database')='JENFU_ENVIRONMENT=staging;DEV=DEV-010;SLICE=N1C'
    AND EXISTS (SELECT FROM pg_catalog.pg_proc p
      WHERE p.oid=to_regprocedure('orgmaster_core.fms_login_admin_v1(text,timestamptz)')
        AND p.proowner='jenfu_orgmaster_migrator'::regrole AND p.prosecdef
        AND NOT has_function_privilege('jenfu_orgmaster_runtime',p.oid,'EXECUTE')
        AND NOT has_function_privilege(SESSION_USER,p.oid,'EXECUTE'))
    AND NOT orgmaster_core.fms_session_publication_enabled_v1() AS ready
    FROM pg_database WHERE datname=current_database()`)
  if (result.rows[0]?.ready!==true) conflict()
}

function publish(document:GovernanceDocumentV3,source:GovernanceOrgSource,actor:GovernanceActorContext,receipt:Receipt,previewHash:string) {
  const before=initial(document)
  const at=new Date().toISOString()
  const policy={...before.policy,applications:[...before.policy.applications,app]}
  const catalogs=[...before.externalRoleCatalogs,receipt.catalog]
  const payload={kind:'assignment-governance-v3' as const,policy,externalRoleCatalogs:catalogs,
    organizationSnapshot:buildOrganizationSnapshot(source,at),effectState:'not-synchronized' as const}
  const version={...payload,id:'assignment-policy-'+randomUUID(),publishedAt:at,versionNumber:document.publishedVersions.length+1,
    publishedByPrincipalId:actor.principalId,publishReason:reason,hashFormat:GOVERNANCE_PUBLICATION_HASH_FORMAT,snapshotHash:publicationSnapshotHash(payload)}
  const draft=document.draft
  let next:GovernanceDocumentV3={...document,activePolicyVersionId:version.id,publishedVersions:[...document.publishedVersions,version],
    draft:{...draft,basePolicyVersionId:version.id,updatedAt:at,applications:draft.applications.some(entry=>entry.id===FMS)?draft.applications:[...draft.applications,app]}}
  next=appendGovernanceAudit(next,{commandId:receipt.operationId,reason,type:action},actor,{
    action,entityType:'financialCatalogRelease',entityId:receipt.catalog.catalogVersion,beforeHash:before.snapshotHash,
    afterHash:publicationSnapshotHash({previewHash,receipt,published:version.snapshotHash})},at)
  next=appendGovernanceAudit(next,{commandId:randomUUID(),reason,type:'PUBLISH_ASSIGNMENTS'},actor,{
    action:'PUBLISH_ASSIGNMENTS',entityType:'assignmentVersion',entityId:version.id,beforeHash:before.snapshotHash,afterHash:version.snapshotHash},at)
  return {document:next,reasonCode:action,updatedBy:actor.principalId,validationCatalogs:catalogs}
}

async function authenticated(request:IncomingMessage) {
  const fresh=await revalidateVerifiedRequestIdentity(request)
  const actor=verifiedGovernanceActor(request)
  if (!actor || fresh.localPersistent || fresh.sessionSchemaVersion!==2 || fresh.epochKind!=='principal') throw new ApplicationEntitlementError('IDENTITY_REQUIRED')
  assertFreshStagingGoogle(request,actor)
  return actor
}

export async function stagingFinancialCatalog(root:string,request:IncomingMessage,body:Record<string,unknown>,activate:boolean) {
  assertStagingCatalogTarget()
  if (!usesCloudSqlPersistence() || !body || Object.getPrototypeOf(body)!==Object.prototype ||
    Object.keys(body).sort().join(',')!==(activate?'contentSha256,expectedGovernanceRevision,expectedOrganizationRevision,operationId,previewHash':'')) invalid()
  const actor=await authenticated(request)
  const {identity,expected}=await withPersistenceTransaction(async()=>{
    await verifyTarget(actor)
    const current=await readExistingGovernanceStore(root)
    const source=await loadGovernanceWriteSource(root)
    return {identity:authorize(current.document,source,actor),expected:{expectedGovernanceRevision:current.revision,expectedOrganizationRevision:source.workspaceRevision}}
  })
  const binding=(operationId:string,contentSha256:string)=>publicationSnapshotHash({action,identity,expected,operationId,contentSha256,session:actor.sessionId})
  if (!activate) {
    const {operationId,contentSha256,roles}=await previewStagingCatalog(identity)
    return {...expected,operationId,contentSha256,roles,previewHash:binding(operationId,contentSha256)}
  }
  const {operationId,contentSha256,previewHash}=body
  if (typeof operationId!=='string' || !operationUuid.test(operationId) || typeof contentSha256!=='string' || !/^[a-f0-9]{64}$/.test(contentSha256)) invalid()
  assertExpectedRevisions(body as Expected,expected.expectedGovernanceRevision,expected.expectedOrganizationRevision)
  if (previewHash!==binding(operationId,contentSha256)) throw new ApplicationEntitlementError('PREVIEW_HASH_CONFLICT')
  assertFreshStagingGoogle(request,actor)
  const receipt=await confirmStagingCatalog(identity,operationId,contentSha256,actor)
  await authenticated(request)
  const readAt=Date.now()
  let checkedSource:GovernanceOrgSource
  const committed=await commitGovernanceMutation(root,expected.expectedGovernanceRevision,async(current,source)=>{
    await verifyTarget(actor)
    checkedSource=source
    assertExpectedRevisions(expected,current.revision,source.workspaceRevision)
    if (publicationSnapshotHash(authorize(current.document,source,actor))!==publicationSnapshotHash(identity)) conflict()
    return publish(current.document,source,actor,receipt,previewHash)
  },actor,document=>{
    assertFreshStagingGoogle(request,actor)
    if (Date.now()-readAt>10000) conflict()
    if (checkedSource && publicationSnapshotHash(authorize(document,checkedSource,actor))!==publicationSnapshotHash(identity)) conflict()
  },{commandId:operationId,request:body})
  return {operationId,catalogVersion:receipt.catalog.catalogVersion,contentSha256,assignmentVersion:committed.document.activePolicyVersionId}
}
