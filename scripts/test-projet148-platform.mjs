// Run with tsx and an explicit Platform checkout. No provider calls or real tokens.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { readFile } from 'node:fs/promises'
import { createOrgmasterProjedPrincipalMiddleware } from '../server/orgmasterProjedPrincipalApi.ts'
import { createProjedPrincipalService } from '../server/orgmasterProjedPrincipalService.ts'

const root = process.env.ORGMASTER_DEV057_PLATFORM_ROOT
assert.ok(root)
const { createProjedPrincipalOwnerClient } = await import(pathToFileURL(resolve(root,'src/lib/auth/projed-principal-owner-client.ts')).href)
const { publication } = JSON.parse(await readFile('contracts/projet-principal/v2/samples.json','utf8'))
const original = {...publication,contractVersion:'orgmaster.projed-principal.v1'}
const expectedIdentity = {issuer:original.identityIssuer,subject:original.identitySubject,googleSubject:original.googleSubject}
const requestId = '82b4d57e-ec70-4dc7-95c3-79c94ca028b8'
const calls = []
let revoked = false
const service = createProjedPrincipalService({
  firebase:{async verifyIdToken(){
    return {...expectedIdentity,googleUserId:original.googleSubject,authenticatedAt:original.publishedAt,
      signInProvider:'google.com',emailVerified:true,assuranceLevel:'aal1'}
  }},
  repository:{async enroll(input){
    calls.push(input)
    if (revoked) throw Error('unavailable')
    return original
  }},
  now:()=>new Date(original.publishedAt),
})
const middleware = createOrgmasterProjedPrincipalMiddleware(service,{async verify(value){assert.equal(value,'synthetic')}})
const versions = []
const server = createServer((req,res)=>{
  const end = res.end.bind(res)
  res.end = body => { versions.push(JSON.parse(body).contractVersion); return end(body) }
  middleware(req,res,()=>{throw Error('unexpected URL')})
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
try {
  const origin = 'http://127.0.0.1:'+server.address().port
  const enroll = principalV2 => createProjedPrincipalOwnerClient({
    origin,environment:{NODE_ENV:'test'},principalV2,tokenProvider:async()=>'synthetic',
  }).enroll({requestId,idToken:'fixture',expectedIdentity})
  for(const flag of [false,true,false]) assert.deepEqual(await enroll(flag),original)
  revoked = true
  for(const flag of [true,false]) await assert.rejects(enroll(flag))
  assert.deepEqual(versions,[original.contractVersion,publication.contractVersion,original.contractVersion,publication.contractVersion,original.contractVersion])
  assert.equal(calls.length,5)
  for (const input of calls) assert.deepEqual(input,{requestId,...expectedIdentity,authenticatedAt:original.publishedAt})
  console.log('PASS Platform client v1 / v2 / rollback and both owner errors, one call per request')
} finally {
  await new Promise(done=>server.close(done))
}
