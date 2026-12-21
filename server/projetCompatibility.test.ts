import { expect, it } from 'vitest'
import { adminAt, administrationFixture } from '../src/governance/administration.fixtures'
import { administrationRequestHash, applyAdministrativeGrantBatchCommand, hasAdministrativeGrant } from '../src/governance/administration'
import { fullAccessDefinitionBindings as catalog } from '../src/governance/administrativeDefinitions'
import { checkProjetSession, parseProjetCommand, projetDirectory, projetPolicy, projetPublication } from './projetCompatibility'
import samples from '../contracts/projet-principal/v2/samples.json'

import batch from '../contracts/orgmaster-administration/v6/batch.sample.json'
const target = batch.target
const legacy = {...batch,contractVersion:'orgmaster.administration-batch-command.v2',
  applications:['projed'],catalogBindings:{projed:catalog.projed}}

it('shares request hash and grant id across upgrade and rollback',()=>{
  const {policy,source} = administrationFixture()
  const next = parseProjetCommand(batch), old = parseProjetCommand(legacy)
  expect(next).toEqual(old)
  expect(administrationRequestHash(next,'actor','test')).toBe(administrationRequestHash(old,'actor','test'))
  const actor = {kind:'principal' as const,id:'p-a'}
  const first = applyAdministrativeGrantBatchCommand(policy,source,next,actor,catalog,adminAt)
  policy.administration = first.administration
  const replay = applyAdministrativeGrantBatchCommand(policy,source,old,actor,catalog,adminAt)
  expect(replay.noChange).toBe(true)
  expect(replay.grantIds).toEqual(first.grantIds)
  expect(hasAdministrativeGrant(policy,'p-a','e-a','projed',adminAt)).toBe(true)
  expect(hasAdministrativeGrant(policy,'other','e-a','projed',adminAt)).toBe(false)
  const grant = first.administration.grants.find(g=>g.applicationId==='projed')!
  grant.status='revoked'
  expect(projetPolicy(first.administration).grants.filter(g=>g.applicationId==='projet'))
    .toEqual([{...grant,applicationId:'projet'}])
  expect(hasAdministrativeGrant(policy,'p-a','e-a','projed',adminAt)).toBe(true)
  first.administration.grants.find(g=>g.roleCode==='platform_super_admin')!.status='revoked'
  expect(hasAdministrativeGrant(policy,'p-a','e-a','projed',adminAt)).toBe(false)
})
it('maps only application fields on single commands',()=>{
  const {applications,...single}=batch
  expect(parseProjetCommand({...single,operation:'grant_application_administrator',
    contractVersion:'orgmaster.administration-command.v2',target:{...target,applicationId:applications[0]}}))
    .toMatchObject({target:{applicationId:'projed'},reason:'keep projed',catalogBindings:legacy.catalogBindings})
})
it('rejects duplicate, mixed and wrong-version applications or bindings',()=>{
  for(const bad of [{applications:['projet','projet']},{applications:['projed','projet']},
    {catalogBindings:{...batch.catalogBindings,...legacy.catalogBindings}},{contractVersion:legacy.contractVersion}])
    expect(()=>parseProjetCommand({...batch,...bad})).toThrow()
})
it('preserves publication identity and exact bigint across generations',()=>{
  const old = {...samples.publication,principalKind:'employee' as const,contractVersion:'orgmaster.projed-principal.v1' as const}
  expect(projetPublication(old)).toEqual(samples.publication)
  expect(()=>projetPublication({...old,employeeId:null})).toThrow()
  expect(projetPublication({...old,principalKind:'personal',employeeId:null}).principalKind).toBe('personal')
  for(const mappingRevision of ['0','9223372036854775808']) expect(()=>projetPublication({...old,mappingRevision})).toThrow()
})
it.each(samples.cases)('$name uses one live authority',async ({override,allow})=>{
  const current = {...samples.session,admissionValid:true,sessionValid:true,loginEligible:true,...override}
  for(const app of ['projet','projed']) {
    expect(await checkProjetSession(app,samples.session,async (key,id)=>{
      expect([key,id]).toEqual(['projed','p-a'])
      return current
    })).toBe(allow)
    expect(await checkProjetSession(app,samples.session,async()=>null)).toBe(false)
  }
})
it('keeps directory status, user text and account revisions unchanged',()=>{
  const account = {googleSubject:'google-a',principalId:'p-a',accountId:'original',email:null,displayName:'projed',
    kind:'external',enabled:false,revision:'2:7',identityStatus:'INACTIVE',loginEligible:false,externalStatus:'WITHDRAWN'} as const
  const row = {applicationId:'projed',status:'DISABLED',projed:account} as const
  const user = {id:'a',kind:'nonemployee' as const,displayName:'projed',email:null,principalId:'p-a',systems:[row]}
  const snapshot = {contractVersion:'orgmaster.users.v1' as const,systems:[],users:[user]}
  expect(projetDirectory(snapshot).users[0]).toEqual({...user,systems:[{applicationId:'projet',status:'DISABLED',projet:account}]})
  user.systems.push(row)
  expect(()=>projetDirectory(snapshot)).toThrow()
})
