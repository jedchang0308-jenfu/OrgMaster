import pg from 'pg'
import { describe, expect, it, vi } from 'vitest'
import { createOrgmasterSessionRepository } from './orgmasterSessionRepository'

describe('OrgMaster Principal session authenticatedAt persistence', () => {
  it('reads the local admission proof and live Principal epoch together and rejects partial or malformed data',async()=>{
    const query=vi.fn().mockResolvedValue({rows:[{admission_valid:true,login_active:true,principal_id:'principal-1',auth_epoch:'7',revoked_before:null}]})
    const repository=createOrgmasterSessionRepository({query,end:vi.fn()} as any)
    expect(await repository.readAdmissionState!('session-1')).toEqual({admissionValid:true,principalId:'principal-1',authEpoch:7,revokedBefore:null})
    expect(query).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("platform_contract.login_active_v1(a.principal_id,a.principal_auth_epoch,'portal')"),['session-1'])
    const proof={admission_valid:true,principal_id:'principal-1',auth_epoch:'7',revoked_before:null}
    query.mockResolvedValueOnce({rows:[{...proof,login_active:false}]})
    await expect(repository.readAdmissionState!('session-1')).resolves.toMatchObject({admissionValid:false})
    for(const login_active of [null,undefined,'true',1]) {
      query.mockResolvedValueOnce({rows:[{...proof,login_active}]})
      await expect(repository.readAdmissionState!('session-1')).rejects.toThrow('invalid session admission state')
    }
    for(const rows of [[],[{admission_valid:true,login_active:true,principal_id:'principal-1',auth_epoch:null,revoked_before:null}],[{admission_valid:true,login_active:true,principal_id:'principal-1',auth_epoch:'9007199254740992',revoked_before:null}]]) {
      query.mockResolvedValueOnce({rows});await expect(repository.readAdmissionState!('session-1')).rejects.toThrow('invalid session admission state')
    }
  })
  it.each([
    [true, 7, null, 'ROLLBACK', false],
    [true, 7, null, 'COMMIT'], [false, 7, null, 'ROLLBACK'],
    [true, 8, null, 'ROLLBACK'], [true, 7, '2026-09-02T12:00:00Z', 'ROLLBACK'],
  ] as const)('issues the callback and proof atomically, admitted %s epoch %s revoked %s', async (valid, epoch, revoked, finish, active=true) => {
    const issuedAt = '2026-09-02T12:00:00.000Z', expiresAt = new Date(Date.now() + 60000).toISOString()
    const client = {
      release: vi.fn(),
      query: vi.fn(async (sql: string) => ({ rowCount: 1, rows: [sql.includes('read_session_admission') ?
        { admission_valid: valid, login_active: active, principal_id: 'principal-1', auth_epoch: epoch, revoked_before: revoked } :
        { id: 'session-1', principal_id: 'principal-1', employee_id: 'employee-1', identity_issuer: 'issuer', identity_subject: 'subject',
          session_schema_version: 2, epoch_kind: 'principal', principal_auth_epoch: 7, auth_epoch: 0,
          issued_at: issuedAt, authenticated_at: issuedAt, expires_at: expiresAt, revoked_at: null, assurance_level: 'aal2' }] })),
    }
    const pool = Object.assign(Object.create(pg.Pool.prototype), { connect: vi.fn().mockResolvedValue(client) })
    const result = createOrgmasterSessionRepository(pool).createFromHandoff!({
      sessionIdHash: 'a'.repeat(64), identityIssuer: 'issuer', identitySubject: 'subject', principalId: 'principal-1', employeeId: 'employee-1',
      authEpoch: 0, sessionSchemaVersion: 2, epochKind: 'principal', principalAuthEpoch: 7, authenticatedAt: issuedAt, issuedAt, expiresAt, assuranceLevel: 'aal2',
    })
    if (finish === 'COMMIT') await expect(result).resolves.toMatchObject({ id: 'session-1' })
    else await expect(result).rejects.toThrow('stale handoff')
    expect(client.query.mock.calls.map(([sql]) => sql)).toEqual([
      'BEGIN', expect.stringMatching(/INSERT INTO/i), expect.stringContaining('read_session_admission_snapshot'), finish,
    ])
    expect(client.release).toHaveBeenCalledExactlyOnceWith(false)
  })
  it('writes and reads provider-authenticated time independently from issuedAt', async () => {
    const authenticatedAt = '2026-09-02T11:55:00.000Z'
    const issuedAt = '2026-09-02T12:00:00.000Z'
    const query = vi.fn(async (sql: string, values: unknown[]) => ({
      rowCount: 1,
      rows: [{
        id: 'session-1', identity_issuer: 'issuer', identity_subject: 'subject', principal_id: 'principal-1', employee_id: 'employee-1',
        auth_epoch: 0, session_schema_version: 2, epoch_kind: 'principal', principal_auth_epoch: 7,
        authenticated_at: authenticatedAt, issued_at: issuedAt, expires_at: '2026-09-02T20:00:00.000Z',
        revoked_at: null, assurance_level: 'aal2',
      }],
      sql,
      values,
    }))
    const repository = createOrgmasterSessionRepository({ query, end: vi.fn() } as any)
    const session = await repository.create({
      sessionIdHash: 'a'.repeat(64), identityIssuer: 'issuer', identitySubject: 'subject', principalId: 'principal-1', employeeId: 'employee-1',
      authEpoch: 0, sessionSchemaVersion: 2, epochKind: 'principal', principalAuthEpoch: 7, authenticatedAt, issuedAt, expiresAt: '2026-09-02T20:00:00.000Z', assuranceLevel: 'aal2',
    })
    expect(session.sessionSchemaVersion).toBe(2)
    expect(session.principalAuthEpoch).toBe(7)
    expect(session.authenticatedAt).toBe(authenticatedAt)
    expect(session.issuedAt).toBe(issuedAt)
    expect(query.mock.calls[0][0]).toContain('authenticated_at')
    expect(query.mock.calls[0][1]).toContain(authenticatedAt)
    expect(query.mock.calls[0][1]).toHaveLength(15)
    await repository.findByHash('a'.repeat(64))
    for (const [sql] of query.mock.calls) expect(sql).not.toMatch(/local_persistent|local_policy_version/)
  })

  it('rejects a provider-pair session insert before touching the database', async () => {
    const query = vi.fn()
    const repository = createOrgmasterSessionRepository({ query, end: vi.fn() } as any)
    await expect(repository.create({
      sessionIdHash: 'a'.repeat(64), identityIssuer: 'issuer', identitySubject: 'subject',
      principalId: 'principal-1', employeeId: 'employee-1', authEpoch: 0,
      sessionSchemaVersion: 1, epochKind: 'provider_pair', principalAuthEpoch: null,
      authenticatedAt: '2026-09-02T11:55:00.000Z', issuedAt: '2026-09-02T12:00:00.000Z',
      expiresAt: '2026-09-02T20:00:00.000Z', assuranceLevel: 'aal1',
    } as never)).rejects.toThrow('invalid principal session epoch binding')
    expect(query).not.toHaveBeenCalled()
  })

  it('stores the explicit local-unbounded policy without changing the session database expiry', async () => {
    const query = vi.fn(async (sql: string, values: unknown[]) => ({ rowCount: 1, rows: [{
      id: 'session-local', identity_issuer: 'urn:orgmaster:standalone', identity_subject: 'administrator',
      principal_id: 'principal-local', employee_id: 'employee-local', auth_epoch: 1, session_schema_version: 2,
      epoch_kind: 'principal', principal_auth_epoch: 1, issued_at: '2026-12-10T00:00:00.000Z',
      authenticated_at: '2026-12-10T00:00:00.000Z', expires_at: '2026-12-10T08:00:00.000Z',
      revoked_at: null, assurance_level: 'aal1', local_persistent: true,
      local_policy_version: 'jenfu.local-session-policy.v1',
    }], sql, values }))
    const repository = createOrgmasterSessionRepository({ query, end: vi.fn() } as any, { localSessionPolicy: true })
    const session = await repository.create({
      sessionIdHash: 'b'.repeat(64), identityIssuer: 'urn:orgmaster:standalone', identitySubject: 'administrator',
      principalId: 'principal-local', employeeId: 'employee-local', authEpoch: 1, sessionSchemaVersion: 2,
      epochKind: 'principal', principalAuthEpoch: 1, issuedAt: '2026-12-10T00:00:00.000Z',
      authenticatedAt: '2026-12-10T00:00:00.000Z', expiresAt: '2026-12-10T08:00:00.000Z',
      assuranceLevel: 'aal1', localPersistent: true, localPolicyVersion: 'jenfu.local-session-policy.v1',
    })
    expect(session.localPersistent).toBe(true)
    expect(session.localPolicyVersion).toBe('jenfu.local-session-policy.v1')
    expect(session.expiresAt).toBe('2026-12-10T08:00:00.000Z')
    expect(query.mock.calls[0][0]).toContain('local_policy_version')
  })

  it('rejects a local-unbounded row with an unbound or non-local policy before database write', async () => {
    const query = vi.fn()
    const repository = createOrgmasterSessionRepository({ query, end: vi.fn() } as any)
    await expect(repository.create({
      sessionIdHash: 'c'.repeat(64), identityIssuer: 'issuer', identitySubject: 'subject',
      principalId: 'principal', employeeId: 'employee', authEpoch: 1, sessionSchemaVersion: 2,
      epochKind: 'principal', principalAuthEpoch: 1, issuedAt: '2026-12-10T00:00:00.000Z',
      authenticatedAt: '2026-12-10T00:00:00.000Z', expiresAt: '2026-12-10T08:00:00.000Z',
      assuranceLevel: 'aal1', localPersistent: true, localPolicyVersion: 'jenfu.local-session-policy.v1',
    })).rejects.toThrow('invalid local session policy binding')
    expect(query).not.toHaveBeenCalled()
  })
})
