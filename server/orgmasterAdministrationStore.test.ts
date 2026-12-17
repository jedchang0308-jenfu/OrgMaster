import batch from '../contracts/orgmaster-administration/v6/batch.sample.json'
import {describe,expect,it,vi} from 'vitest'
import {createAdministrationStore} from './orgmasterAdministrationStore'
import {administrationFixture,adminAt} from '../src/governance/administration.fixtures'
import type {AdministrationCommand} from '../src/governance/administration'
import type {GovernanceDocumentV3} from '../src/governance/types'
import {administrativeDefinitionBindings} from '../src/governance/administrativeDefinitions'
describe('administration store',()=>{
 const setup=()=>{const {policy,source,actor}=administrationFixture();const document={draft:policy,activePolicyVersionId:'published',publishedVersions:[{kind:'assignment-governance-v3',id:'published',policy}]} as GovernanceDocumentV3;const database={query:vi.fn().mockResolvedValue({rows:[{principalId:'p-a',employeeId:'e-a',accountType:'human_personal',mappingVersion:'1'}]})};const store=createAdministrationStore({database:database as never,now:()=>adminAt,readSnapshot:async()=>({document,source,revision:'r1',environmentKey:'isolated',catalogBindings:{orgmaster:policy.administration!.grants[1].catalogBinding!}})});return {store,database,actor,policy}}
 const command=(policy:ReturnType<typeof setup>['policy']):AdministrationCommand=>({contractVersion:'orgmaster.administration-command.v1',commandId:'00000000-0000-4000-8000-000000000005',operation:'grant_application_administrator',target:{principalId:'p-a',employeeId:'e-a',applicationId:'orgmaster',validFrom:'2026-01-01T00:00:00.000Z',validTo:null},grantId:null,reason:'明示管理資格',expected:{governanceRevision:'r1',organizationRevision:'org-r1',administrationVersion:1},catalogBindings:{orgmaster:policy.administration!.grants[1].catalogBinding!}})
 it('binds preview to source revisions and authentication time',async()=>{const {store,actor,policy}=setup();const result=await store.preview(actor,command(policy));expect(result.previewHash).toMatch(/^[a-f0-9]{64}$/);expect(result.expiresAt).toBe('2026-11-05T01:05:00.000Z');await expect(store.preview(actor,{...command(policy),expected:{...command(policy).expected,administrationVersion:0}})).rejects.toThrow('ADMINISTRATION_CONFLICT')})
 it('previews all app administrators as one batch without requiring a fresh five-minute login',async()=>{const {policy,source,actor}=administrationFixture();policy.administration!.grants[1].catalogBinding=administrativeDefinitionBindings.orgmaster;const document={draft:policy,activePolicyVersionId:'published',publishedVersions:[{kind:'assignment-governance-v3',id:'published',policy}]} as GovernanceDocumentV3;const database={query:vi.fn().mockResolvedValue({rows:[{principalId:'p-a',employeeId:'e-a',accountType:'human_personal',mappingVersion:'1'}]})};const store=createAdministrationStore({database:database as never,now:()=>adminAt,readSnapshot:async()=>({document,source,revision:'r1',environmentKey:'isolated',catalogBindings:administrativeDefinitionBindings})});const result=await store.preview({...actor,authenticatedAt:'2026-11-04T01:00:00.000Z'},{contractVersion:'orgmaster.administration-batch-command.v2',commandId:'00000000-0000-4000-8000-000000000006',operation:'grant_application_administrators_batch',target:{principalId:'p-a',employeeId:'e-a',applicationId:null,validFrom:adminAt,validTo:null},grantId:null,applications:['orgmaster','ai-pdm','financial-management-system'],reason:'一次授予應用系統管理資格',expected:{governanceRevision:'r1',organizationRevision:'org-r1',administrationVersion:1},catalogBindings:administrativeDefinitionBindings});expect(result.diff.applicationIds).toEqual(['orgmaster','ai-pdm','financial-management-system']);expect(result.diff.grantIds).toHaveLength(3)})
 it('denies same Employee another Principal',async()=>{const {store,actor,policy}=setup();await expect(store.preview({...actor,principalId:'other'},command(policy))).rejects.toThrow('PLATFORM_ADMIN_REQUIRED')})
 it('uses only the private fenced DB command; transport failure remains unknown',async()=>{const {store,database,actor,policy}=setup();database.query.mockRejectedValueOnce(new Error('connection terminated'));await expect(store.commit(actor,{...command(policy),previewHash:'a'.repeat(64)})).rejects.toThrow('ADMINISTRATION_DEPENDENCY_UNAVAILABLE');expect(database.query.mock.calls).toHaveLength(1);expect(database.query.mock.calls[0][0]).toContain('apply_administration_command_v1')})
})

it('previews both generations against one catalog, then sends only the original binding to the fenced writer',async()=>{
 const {policy,source,actor}=administrationFixture()
 const document={draft:policy,activePolicyVersionId:'published',publishedVersions:[{kind:'assignment-governance-v3',id:'published',policy}]} as GovernanceDocumentV3
 const database={query:vi.fn().mockResolvedValue({rows:[{principalId:'p-a',employeeId:'e-a',receipt:{result:'applied'}}]})}
 const catalogBindings={projed:batch.catalogBindings.projet}
 const store=createAdministrationStore({database:database as never,now:()=>adminAt,readSnapshot:async()=>({document,source,revision:'g',environmentKey:'isolated',catalogBindings})})
 const next={...batch,expected:{...batch.expected,organizationRevision:source.workspaceRevision}}
 const old={...next,contractVersion:'orgmaster.administration-batch-command.v2',applications:['projed'],catalogBindings}
 const preview=await store.preview(actor,next)
 expect((await store.preview(actor,old)).previewHash).toBe(preview.previewHash)
 await store.commit(actor,{...next,previewHash:preview.previewHash})
 expect(JSON.parse(database.query.mock.calls.at(-1)![1][0])).toEqual({...old,previewHash:preview.previewHash})
 await expect(store.commit(actor,{...next,applications:['projed','projet']})).rejects.toThrow('ADMIN_TARGET_INVALID')
})
