import { bindActiveFixture } from '../effectiveGovernance.fixture'
// Pure synthetic documents for native AI adapter tests; no provider or database effects.
import { createHash } from 'node:crypto'
import { createOrgDocumentFile, parseOrgDocument } from '../../src/documentStorage'
import { screenshotOrganizationState } from '../../src/screenshotData'
import { createWorkspaceManifest } from '../../src/versionWorkspace'
import { createSeedDocumentV2 } from '../../src/governance/migrateGovernanceV1ToV2'
import { migrateGovernanceV2ToV3 } from '../../src/governance/migrateGovernanceV2ToV3'
import { validateAndNormalizeFinancialCatalogRelease } from '../financialCatalogReleaseStore'
import { GOVERNANCE_APPLICATIONS, ORGMASTER_WORKSPACE_VIEWER_ROLE } from '../../src/governance/aiPdmCatalog'
import { canonicalJson, publicationSnapshotHash } from '../../src/governance/commands'
import { buildOrganizationSnapshot, validateDocumentV3 } from '../../src/governance/validation'
import { principalFingerprintSha256, issuerFingerprintSha256 } from '../../src/governance/identityAdmission'
import { administrativeDefinitionBindings } from '../../src/governance/administrativeDefinitions'
import type { GovernancePolicyDataV3, GovernanceOrgSource, GovernanceAssignmentVersionV3 } from '../../src/governance/types'
const hash=(value:string|Buffer)=>createHash('sha256').update(value).digest('hex')
export const aiFixtureIdentities=[
  {principalId:'principal-legacy',employeeId:'employee-legacy',identityIssuer:'issuer-legacy',identitySubject:'subject-legacy',label:'隔離測試 CEO',administrator:true},
  {principalId:'principal-dev074-employee',employeeId:'employee-dev074-employee',identityIssuer:'urn:jenfu:dev023:isolated',identitySubject:'employee',label:'隔離測試員工',administrator:false},
]
export function buildAiOwnerFixture(fmsRelease?:unknown) {
  const at='2026-12-04T00:00:00.000Z',state=structuredClone(screenshotOrganizationState)
  state.employees=aiFixtureIdentities.map(person=>({id:person.employeeId,name:person.label,status:'active',departmentIds:['department-dev074'],primaryAssignmentId:'assignment-'+person.employeeId,administrativeApproverOverrideEmployeeId:null}))
  state.departments=[{id:'department-dev074',name:'隔離測試部門',parentId:null}]
  state.roles=[{id:'role-dev074',name:'隔離職位'}]
  state.positions=aiFixtureIdentities.map(person=>({id:'position-'+person.employeeId,roleId:'role-dev074',departmentId:'department-dev074',parentPositionId:null,organizationLevelId:'level-dev074',title:person.label,status:'active',allowMultipleAssignees:false}))
  state.assignments=aiFixtureIdentities.map(person=>({id:'assignment-'+person.employeeId,employeeId:person.employeeId,positionId:'position-'+person.employeeId,assignmentType:'regular',validFrom:'2020-01-01',validTo:null}))
  state.members=state.positions.map((position,order)=>({id:position.id,order,childrenAxis:'vertical'}))
  state.roleCombinationRiskRules=[];state.organizationLevels=[{id:'level-dev074',name:'隔離層級',order:0}];state.organizationLayout={mode:'tree',showLevelGuides:false}
  state.duties=aiFixtureIdentities.flatMap(person=>['weekly-purchase','improvement-tracking','supplier-followup'].map((suffix,index)=>({id:'duty-'+person.employeeId+'-'+suffix,title:['每週核對在途採購單','追蹤待改善項目','追蹤供應商改善'][index],description:'DEV-074 合成測試職掌；非正式公司職掌。'})))
  state.dutyPositionRelations=state.duties.map((duty,index)=>({id:'relation-dev074-'+index,dutyId:duty.id,relationType:'execute',isPrimaryExecutor:true,order:0,target:{kind:'position',positionId:'position-'+aiFixtureIdentities[Math.floor(index/3)].employeeId}}))
  state.processes=[];state.processNodes=[];state.processEdges=[];state.processNodeDutyLinks=[];state.dutyMap=undefined
  const document=createOrgDocumentFile(state,'document',at),revision=hash(canonicalJson(document))
  const native=parseOrgDocument(document);if(!native.ok)throw Error('FIXTURE_DOCUMENT_INVALID:'+native.code)
  const source:GovernanceOrgSource={workspaceVersionId:'current',workspaceRevision:revision,state,sourceDataAt:at}
  const governance=migrateGovernanceV2ToV3(createSeedDocumentV2(at),'0'.repeat(64),undefined,at)
  const policy=structuredClone(governance.draft) as GovernancePolicyDataV3
  policy.identityLinks=aiFixtureIdentities.map(person=>({id:'link-'+person.employeeId,employeeId:person.employeeId,issuer:person.identityIssuer,subject:person.identitySubject,principalId:person.principalId,status:'active',validFrom:at,validTo:null}))
  policy.principalAdmissions=policy.identityLinks.map(link=>({id:'admission-'+link.employeeId,identityLinkId:link.id,accountType:'human_personal',status:'active',sharedRetirementState:'not_applicable',recordedAt:at,evidenceRefSha256:hash('DEV074_ISOLATED_SYNTHETIC'),issuerFingerprintSha256:issuerFingerprintSha256(link.issuer),principalFingerprintSha256:principalFingerprintSha256(link.issuer,link.subject)}))
  policy.applicationRoles.push({...ORGMASTER_WORKSPACE_VIEWER_ROLE})
  policy.roleAssignments=aiFixtureIdentities.filter(person=>!person.administrator).map(person=>({id:'reader-'+person.employeeId,employeeId:person.employeeId,applicationId:'orgmaster',roleId:ORGMASTER_WORKSPACE_VIEWER_ROLE.id,roleCodeSnapshot:ORGMASTER_WORKSPACE_VIEWER_ROLE.code,roleNameSnapshot:ORGMASTER_WORKSPACE_VIEWER_ROLE.name,catalogVersion:null,scope:{kind:'global'},status:'active',validFrom:at,validTo:'2026-12-31T00:00:00.000Z',effectState:'orgmaster-enforced',basis:'manual',subjectKind:'employee',targetPrincipalId:null,sources:[],
    metadata:{sponsorEmployeeId:null,reviewDueAt:null},createdByPrincipalId:aiFixtureIdentities[0].principalId,createdReason:'DEV074 isolated workspace reader'}))
  const ceo=aiFixtureIdentities[0]
  policy.administration={contractVersion:'orgmaster.administration-policy.v1',version:1,initializedByCommandId:'74000000-0000-4000-8000-000000000001',grants:[
    {id:'74000000-0000-4000-8000-000000000002',principalId:ceo.principalId,employeeId:ceo.employeeId,roleCode:'platform_super_admin',applicationId:null,subjectKind:'principal',basis:'manual',scope:{kind:'platform'},status:'active',validFrom:at,validTo:null,createdBy:{kind:'owner_workload',id:'DEV074_ISOLATED_FIXTURE'},reason:'合成測試 CEO，非真人正式任用',catalogBinding:null},
    {id:'74000000-0000-4000-8000-000000000003',principalId:ceo.principalId,employeeId:ceo.employeeId,roleCode:'application_system_admin',applicationId:'orgmaster',subjectKind:'principal',basis:'manual',scope:{kind:'global'},status:'active',validFrom:at,validTo:null,createdBy:{kind:'owner_workload',id:'DEV074_ISOLATED_FIXTURE'},reason:'合成測試 OrgMaster 全權，非真人正式任用',catalogBinding:administrativeDefinitionBindings.orgmaster},
  ]}
  const externalRoleCatalogs=[]
  if(fmsRelease!==undefined){
    const catalog=validateAndNormalizeFinancialCatalogRelease(fmsRelease,{
      principalId:ceo.principalId,employeeId:ceo.employeeId,issuer:ceo.identityIssuer,subject:ceo.identitySubject,bootstrap:false,
      sessionId:'74000000-0000-4000-8000-000000000004',assuranceLevel:'aal1',principalAuthEpoch:0,authenticatedAt:at})
    const app=GOVERNANCE_APPLICATIONS.find(item=>item.id===catalog.applicationId)
    const role=catalog.roles.find(item=>item.stableRoleId==='role-procurement')
    if(!app||!role?.assignable||catalog.catalogVersion!=='financial-management-system.catalog.dev023-fixture-v1')throw Error('DEV023_FMS_SOURCE_INVALID')
    if(!policy.applications.some(item=>item.id===app.id))policy.applications.push({...app})
    externalRoleCatalogs.push(catalog)
    policy.roleAssignments.push({id:'dev023-procurement',employeeId:aiFixtureIdentities[1].employeeId,
      applicationId:app.id,roleId:role.stableRoleId,roleCodeSnapshot:role.code,roleNameSnapshot:role.displayName,
      catalogVersion:catalog.catalogVersion,scope:{kind:'workspace',value:'company-jenfu'},status:'active',validFrom:at,
      validTo:null,effectState:'not-synchronized',basis:'manual',subjectKind:'employee',targetPrincipalId:null,sources:[],
      metadata:{sponsorEmployeeId:null,reviewDueAt:null},createdByPrincipalId:ceo.principalId,createdReason:'DEV023 isolated procurement'})
  }
  const payload={kind:'assignment-governance-v3' as const,policy,externalRoleCatalogs,organizationSnapshot:buildOrganizationSnapshot(source,at),effectState:'not-synchronized' as const}
  const publication:GovernanceAssignmentVersionV3={...payload,id:'dev074-ai-current-policy-v1',versionNumber:1,publishedAt:at,publishedByPrincipalId:ceo.principalId,publishReason:'DEV074_ISOLATED_SYNTHETIC',snapshotHash:publicationSnapshotHash(payload),hashFormat:'orgmaster.sorted-json.v1'}
  governance.activePolicyVersionId=publication.id;governance.publishedVersions=[publication];governance.draft={...policy,basePolicyVersionId:publication.id,updatedAt:at}
  bindActiveFixture(governance)
  const issues=validateDocumentV3(governance,source,externalRoleCatalogs)
  if(issues.length)throw new Error('FIXTURE_INVALID:'+JSON.stringify(issues.map(({code,path})=>({code,path}))))
  const manifest=createWorkspaceManifest('current',at)
  manifest.entries.push({id:'dev074-draft',name:'DEV074 隔離未發布草稿',kind:'draft',status:'active',basedOnVersionId:'current',createdAt:at,archivedAt:null})
  const draft=structuredClone(document);draft.kind='draft';draft.state.duties[0].title='未發布草稿職掌，不列入首題'
  return {identities:aiFixtureIdentities,artifacts:[
    ['orgmaster-workspace.v1.json','workspace-manifest',manifest],['orgmaster-versions/current.json','workspace-version',document],
    ['orgmaster-versions/dev074-draft.json','workspace-version',draft],['orgmaster-governance.v3.json','governance',governance],
    ['orgmaster-management-methods.v1.json','management-methods',{app:'OrgMasterManagementMethods',schemaVersion:1,nextMethodNumber:1,methods:[],mediaAssets:[],commandReceipts:[]}],
  ] as const,source}
}
