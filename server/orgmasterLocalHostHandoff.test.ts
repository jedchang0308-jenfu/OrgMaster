import { describe,it,expect } from 'vitest'
import { parseOrgmasterLocalHostHandoff } from './orgmasterLocalHostHandoff'
const now=Date.parse('2026-12-03T01:00:10.000Z')
const issuer='http://localhost:12000/api/sso'
const environment={NODE_ENV:'development',JENFU_LOCAL_HOST_MODE:'integrated'}
const handoff=()=>({
 contractVersion:'jenfu.local-host-handoff.v1',issuer,audience:'orgmaster',source:'central-test',
 identity:{identityIssuer:'urn:jenfu:local-principal-sandbox',identitySubject:'central-admin',principalId:'central-admin',employeeId:'central-employee'},
 mappingRevision:'1',authState:{authEpoch:1,revokedBefore:null},
 authenticatedAt:'2026-12-03T01:00:00.000Z',issuedAt:'2026-12-03T01:00:05.000Z',expiresAt:'2026-12-03T01:01:05.000Z',
 sourceSessionExpiresAt:'2026-12-03T09:00:00.000Z',authorization:{applicationId:'orgmaster',assignmentVersion:1},
})
describe('OrgMaster central test callback boundary',()=>{
 it('accepts a bound integrated central test handoff',()=>expect(parseOrgmasterLocalHostHandoff(handoff(),issuer,now,environment,'http://localhost:12010').source).toBe('central-test'))
 it('accepts exact v2 local-unbounded source policy while preserving the exchange deadline',()=>{
  const value={...handoff(),contractVersion:'jenfu.local-host-handoff.v2',sourceSessionExpiresAt:null,sessionPolicy:{policyVersion:'jenfu.local-session-policy.v1',persistence:'local-unbounded'}}
  expect(parseOrgmasterLocalHostHandoff(value,issuer,now,environment,'http://localhost:12010').sessionPolicy).toEqual(value.sessionPolicy)
 })
 it.each([null,'totp'] as const)('accepts verified Google local proof with existing second-factor value %s',secondFactor=>{
  const value={...handoff(),contractVersion:'jenfu.local-google-handoff.v1',source:'google',sourceSessionExpiresAt:null,
   sessionPolicy:{policyVersion:'jenfu.local-session-policy.v1',persistence:'local-unbounded'},
   googleProof:{email:'person@example.invalid',emailVerified:true,signInProvider:'google.com',secondFactor}}
  expect(parseOrgmasterLocalHostHandoff(value,issuer,now,environment,'http://localhost:12010').googleProof?.secondFactor).toBe(secondFactor)
 })
 it.each([
  {audience:'ai-pdm'},{source:'google'},{mappingRevision:'0'},{authorization:null},
  {authorization:{applicationId:'orgmaster',assignmentVersion:0}},
  {identity:{...handoff().identity,identityIssuer:'https://securetoken.google.com/anything'}},
  {expiresAt:'2026-12-03T01:02:05.000Z'},
  {authState:{authEpoch:1,revokedBefore:'2026-12-03T01:00:00.000Z'}},
  {roles:['admin']},
 ])('rejects invalid or expanded claims %j',patch=>expect(()=>parseOrgmasterLocalHostHandoff({...handoff(),...patch},issuer,now,environment,'http://localhost:12010')).toThrow())
 it.each([
  {sourceSessionExpiresAt:'2026-12-03T09:00:00.000Z'},
  {sessionPolicy:{policyVersion:'jenfu.local-session-policy.v2',persistence:'local-unbounded'}},
  {sessionPolicy:{policyVersion:'jenfu.local-session-policy.v1',persistence:'local-unbounded',extra:true}},
  {expiresAt:'2026-12-03T01:02:05.000Z'},
 ])('rejects invalid v2 local session policy %j',patch=>{
  const value={...handoff(),contractVersion:'jenfu.local-host-handoff.v2',sourceSessionExpiresAt:null,sessionPolicy:{policyVersion:'jenfu.local-session-policy.v1',persistence:'local-unbounded'},...patch}
  expect(()=>parseOrgmasterLocalHostHandoff(value,issuer,now,environment,'http://localhost:12010')).toThrow()
 })
 it('fails closed for v2 when the owner origin is not loopback',()=>expect(()=>parseOrgmasterLocalHostHandoff({...handoff(),contractVersion:'jenfu.local-host-handoff.v2',sourceSessionExpiresAt:null,sessionPolicy:{policyVersion:'jenfu.local-session-policy.v1',persistence:'local-unbounded'}},issuer,now,environment,'https://orgmaster.example')).toThrow())
 it('rejects Google persistent policy outside a loopback owner origin',()=>{
  const value={...handoff(),contractVersion:'jenfu.local-google-handoff.v1',source:'google',sourceSessionExpiresAt:null,
   sessionPolicy:{policyVersion:'jenfu.local-session-policy.v1',persistence:'local-unbounded'},
   googleProof:{email:'person@example.invalid',emailVerified:true,signInProvider:'google.com',secondFactor:null}}
  expect(()=>parseOrgmasterLocalHostHandoff(value,issuer,now,environment,'https://orgmaster.example')).toThrow()
 })
 it.each([
  {emailVerified:false},{signInProvider:'password'},{secondFactor:'unknown'},{extra:true},
 ])('rejects malformed Google local proof %j',patch=>{
  const value={...handoff(),contractVersion:'jenfu.local-google-handoff.v1',source:'google',sourceSessionExpiresAt:null,
   sessionPolicy:{policyVersion:'jenfu.local-session-policy.v1',persistence:'local-unbounded'},
   googleProof:{email:'person@example.invalid',emailVerified:true,signInProvider:'google.com',secondFactor:null,...patch}}
  expect(()=>parseOrgmasterLocalHostHandoff(value,issuer,now,environment,'http://localhost:12010')).toThrow()
 })
 it.each([{NODE_ENV:'production',JENFU_LOCAL_HOST_MODE:'integrated'},{NODE_ENV:'development',JENFU_LOCAL_HOST_MODE:'standalone'},{...environment,K_SERVICE:'orgmaster-prod'}])('rejects another runtime %j',env=>expect(()=>parseOrgmasterLocalHostHandoff(handoff(),issuer,now,env)).toThrow())
})
