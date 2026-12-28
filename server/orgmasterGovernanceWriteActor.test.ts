import { describe, expect, it, vi, afterEach } from 'vitest'
import { assertCurrentGovernanceWriteActor } from './orgmasterGovernanceWriteActor'
import type { OrgmasterDatabase } from './orgmasterDatabase'
import { loadGovernanceWriteSource } from './orgmasterGovernanceStore'
import * as persistence from './orgmasterPersistenceRepository'
import * as workspace from './orgmasterWorkspaceStore'

// orgmasterGovernanceWriteActor
const actor = { principalId: 'P', employeeId: 'E', issuer: 'issuer', subject: 'subject', bootstrap: false,
  sessionId: '00000000-0000-4000-8000-000000000057', principalAuthEpoch: 3,
  authenticatedAt: '2026-10-05T00:00:00.000Z', assuranceLevel: 'aal1' as const }
const session = { principal_id: 'P', employee_id: 'E', identity_issuer: 'issuer', identity_subject: 'subject',
  session_schema_version: 2, epoch_kind: 'principal', principal_auth_epoch: 3,
  authenticated_at: actor.authenticatedAt, expires_at: '2099-01-01T00:00:00.000Z', assurance_level: 'aal1', current_session: true }
const principal = { contract_version: 'orgmaster.session-principal.v2', principal_issuer: 'issuer',
  principal_subject: 'subject', principal_id: 'P', employee_id: 'E', employee_status: 'active',
  mapping_version: 1, published_at: actor.authenticatedAt }
const admission = {admission_valid:true,login_active:true,principal_id:'P',auth_epoch:3,revoked_before:null}
function database(rows = [[session], [admission]]) {
  const query = vi.fn(async (_sql: string, _params?: unknown[]) => ({ rows: rows.shift() ?? [] }))
  return { query, db: { query } as unknown as Pick<OrgmasterDatabase, 'query'> }
}

describe('governance native write actor recheck', () => {
  it.each(['urn:orgmaster:standalone','urn:jenfu:local-principal-sandbox'])('accepts an expired-record local policy for a verified writer but preserves epoch withdrawal (%s)',async issuer=>{
    const localActor={...actor,issuer}
    const localSession={...session,identity_issuer:issuer,expires_at:'2020-01-01T00:00:00.000Z',local_persistent:true,local_policy_version:'jenfu.local-session-policy.v1'}
    const localPrincipal={...principal,principal_issuer:issuer}
    const good=database([[localSession],[localPrincipal],[{principal_id:'P',auth_epoch:3,revoked_before:null}]])
    await expect(assertCurrentGovernanceWriteActor(good.db,localActor,true)).resolves.toBeUndefined()
    expect(good.query.mock.calls[0][0]).toContain("local_policy_version='jenfu.local-session-policy.v1'")
    const revoked=database([[localSession],[localPrincipal],[{principal_id:'P',auth_epoch:4,revoked_before:null}]])
    await expect(assertCurrentGovernanceWriteActor(revoked.db,localActor,true)).rejects.toMatchObject({code:'IDENTITY_CONTEXT_REQUIRED'})
  })
  it('rejects an expired formal writer even when a local flag is supplied',async()=>{
    const {db}=database([[{...session,expires_at:'2020-01-01T00:00:00.000Z',local_persistent:true,local_policy_version:'jenfu.local-session-policy.v1'}],[principal],[{principal_id:'P',auth_epoch:3,revoked_before:null}]])
    await expect(assertCurrentGovernanceWriteActor(db,actor,true)).rejects.toMatchObject({code:'IDENTITY_CONTEXT_REQUIRED'})
  })

  it('binds the exact session row and uses only own identity plus the existing epoch contract', async () => {
    const { query, db } = database()
    await assertCurrentGovernanceWriteActor(db, actor, true)
    expect(query.mock.calls[0][0]).toContain('FOR SHARE')
    expect(query.mock.calls[0][1]).toEqual([actor.sessionId])
    expect(query.mock.calls[1][0]).toContain('read_session_admission_snapshot_v1')
    expect(query).toHaveBeenCalledTimes(2)
    expect(query.mock.calls[0][0]).not.toMatch(/local_persistent|local_policy_version/)
  })
  it.each([
    { sessionId: undefined }, { sessionId: 'not-uuid' }, { principalId: '' }, { employeeId: null },
    { principalAuthEpoch: null }, { principalAuthEpoch: -1 }, { authenticatedAt: null }, { bootstrap: true },
  ])('rejects an untrusted actor before issuing any query (%j)', async mutation => {
    const { query, db } = database()
    await expect(assertCurrentGovernanceWriteActor(db, { ...actor, ...mutation }, true)).rejects.toMatchObject({ code: 'IDENTITY_CONTEXT_REQUIRED' })
    expect(query).not.toHaveBeenCalled()
  })
  it.each([
    { current_session: false }, { expires_at: '2026-01-01T00:00:00.000Z' }, { session_schema_version: 1 }, { epoch_kind: 'provider_pair' },
    { principal_auth_epoch: 2 }, { employee_id: 'other' }, { principal_id: 'other' },
    { identity_issuer: 'other' }, { identity_subject: 'other' }, { assurance_level: 'aal2' },
    { authenticated_at: '2026-10-04T00:00:00.000Z' },
  ])('rejects withdrawn or mismatched persisted session (%j)', async mutation => {
    const { db } = database([[{ ...session, ...mutation }]])
    await expect(assertCurrentGovernanceWriteActor(db, actor, true)).rejects.toMatchObject({ code: 'IDENTITY_CONTEXT_REQUIRED' })
  })
  it('rejects a current native mapping that resolves to another canonical Principal', async () => {
    const { db } = database([[session], [{ ...admission, principal_id: 'other' }]])
    await expect(assertCurrentGovernanceWriteActor(db, actor, true)).rejects.toMatchObject({ code: 'IDENTITY_CONTEXT_REQUIRED' })
  })
  it.each([{admission_valid:false},{login_active:false}])('rejects withdrawal with an unchanged session (%j)', async mutation => {
    const { db } = database([[session], [{...admission,...mutation}]])
    await expect(assertCurrentGovernanceWriteActor(db, actor, true)).rejects.toMatchObject({ code: 'IDENTITY_CONTEXT_REQUIRED' })
  })
  it('fails closed on ambiguous mappings or contract faults', async () => {
    for (const rows of [[admission, admission], [{...admission,login_active:undefined}], [{ ...admission, admission_valid: undefined }]]) {
      const { db } = database([[session], rows])
      await expect(assertCurrentGovernanceWriteActor(db, actor, true)).rejects.toMatchObject({ code: 'IDENTITY_AUTHORITY_UNAVAILABLE' })
    }
  })
  it.each([{ auth_epoch: 4, revoked_before: null }, { auth_epoch: 3, revoked_before: actor.authenticatedAt }])(
    'rejects a principal epoch or revoked-before withdrawal (%j)', async mutation => {
      const { db } = database([[session], [{...admission, ...mutation}]])
      await expect(assertCurrentGovernanceWriteActor(db, actor, true)).rejects.toMatchObject({ code: 'IDENTITY_CONTEXT_REQUIRED' })
    })
  it('fails closed on a missing or unavailable epoch authority', async () => {
    const { db } = database([[session], []])
    await expect(assertCurrentGovernanceWriteActor(db, actor, true)).rejects.toMatchObject({ code: 'IDENTITY_AUTHORITY_UNAVAILABLE' })
    await expect(assertCurrentGovernanceWriteActor({ query: vi.fn().mockRejectedValue(new Error('offline')) } as unknown as Pick<OrgmasterDatabase, 'query'>, actor, true)).rejects.toMatchObject({ code: 'IDENTITY_AUTHORITY_UNAVAILABLE' })
  })
})

describe('orgmasterGovernanceWriteSource', () => {
  afterEach(()=>vi.restoreAllMocks())
  function sourceMocks(cloud=true){
   vi.spyOn(persistence,'usesCloudSqlPersistence').mockReturnValue(cloud)
   vi.spyOn(workspace,'getCurrentWorkspaceSource').mockResolvedValue({version:{id:'current',revision:'workspace-revision'},document:{savedAt:'2026-12-11T00:00:00.000Z',state:{employees:[],departments:[],roles:[],positions:[],assignments:[]}}} as never)
  }
  it('keeps an empty native authority explicit instead of restoring legacy eligibility',async()=>{
   sourceMocks()
   const query=vi.fn().mockResolvedValue({rows:[]})
   vi.spyOn(persistence,'currentPersistenceTransactionDatabase').mockReturnValue({query} as never)
   const source=await loadGovernanceWriteSource('unused')
   expect(source.administrativePrincipals).toEqual([])
   expect(source.workspaceRevision).toBe('workspace-revision')
   expect(query).toHaveBeenCalledTimes(1)
  })
  it('propagates unavailable native authority without falling back to legacy policy',async()=>{
   sourceMocks()
   const failure=new Error('native authority unavailable')
   vi.spyOn(persistence,'currentPersistenceTransactionDatabase').mockReturnValue({query:vi.fn().mockRejectedValue(failure)} as never)
   await expect(loadGovernanceWriteSource('unused')).rejects.toBe(failure)
  })
  it('requires the existing writer transaction rather than borrowing a separate connection',async()=>{
   sourceMocks()
   const failure=new Error('PERSISTENCE_WRITE_FAILED')
   vi.spyOn(persistence,'currentPersistenceTransactionDatabase').mockImplementation(()=>{throw failure})
   await expect(loadGovernanceWriteSource('unused')).rejects.toBe(failure)
  })
  it('keeps file-only legacy development independent of native database authority',async()=>{
   sourceMocks(false)
   const transaction=vi.spyOn(persistence,'currentPersistenceTransactionDatabase')
   const source=await loadGovernanceWriteSource('unused')
   expect(source.administrativePrincipals).toBeUndefined()
   expect(source.workspaceVersionId).toBe('current')
   expect(transaction).not.toHaveBeenCalled()
  })
})
