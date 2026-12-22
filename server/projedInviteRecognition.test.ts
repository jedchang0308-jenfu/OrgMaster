import { expect, it } from 'vitest'
import { recognizeInvites } from './projedInviteRecognition'
import type { UsersSnapshot } from '../src/governance/users'
import type { ProjedExternalRecord } from '../src/governance/projedExternal'
const row = { contactEmail:'qa@example.invalid', status:'PENDING', decision:'APPROVED', principalId:null, googleSubject:null } as ProjedExternalRecord
const account = { principalId:'p', googleSubject:'s', email:'QA@example.invalid', displayName:'QA', enabled:true, loginEligible:true, identityStatus:'ACTIVE' }
const sys = { applicationId:'projed', status:'ELIGIBLE', projed:account }
const user = {principalId:'p', systems:[sys]}
function read(users: unknown[], state='READY', request=row) {
  return recognizeInvites([request], {users, systems:[{applicationId:'projed',state}]} as UsersSnapshot)[0]
}
it('recognizes without binding or changing the original request',()=>{
  expect(read([user])).toEqual({...row,recognizedAccount:{name:'QA'}})
  expect(row).not.toHaveProperty('recognizedAccount')
})
it('never guesses across disabled, duplicated, mismatched or missing accounts',()=>{
  for(const changes of [{enabled:false},{loginEligible:false},{identityStatus:'INACTIVE'},{principalId:'other'},{googleSubject:null},{email:'other@example.invalid'}])
    expect(read([{...user, systems:[{...sys,projed:{...account,...changes}}]}])).toBe(row)
  for(const users of [[],[user,user],[{...user,systems:[sys,sys]}]]) expect(read(users)).toBe(row)
  expect(read([user],'UNAVAILABLE')).toBe(row)
})
it('does not relabel a bound or withdrawn invitation',()=>{
  for(const r of [{...row,principalId:'existing',googleSubject:'existing'}, {...row,status:'WITHDRAWN' as const}])
    expect(read([user],'READY',r)).toBe(r)
})
