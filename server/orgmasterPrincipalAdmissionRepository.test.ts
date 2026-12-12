import { describe, expect, it, vi } from 'vitest'
import { createPrincipalAdmissionRepository, PrincipalAdmissionError } from './orgmasterPrincipalAdmissionRepository'

describe('OrgMaster session principal admission', () => {
  it('uses the canonical provider-pair reader while retaining its original v2 contract', async () => {
    const query = vi.fn(async (_sql: string, _values?: unknown[]) => ({ rows: [{ contract_version: 'orgmaster.session-principal.v2', principal_issuer: 'issuer', principal_subject: 'subject', principal_id: 'principal', employee_id: 'employee', employee_status: 'active', mapping_version: '42', published_at: '2026-09-17T00:00:00.000Z' }] }))
    const result = await createPrincipalAdmissionRepository({ query, end: vi.fn() }).resolveActivePrincipal('issuer', 'subject')
    expect(query.mock.calls[0][0]).toContain('read_orgmaster_session_principals_for_identity_v1($1,$2)')
    expect(query.mock.calls[0][0]).toContain('FETCH FIRST 2 ROWS ONLY')
    expect(query.mock.calls[0][1]).toEqual(['issuer', 'subject'])
    expect(result).toMatchObject({ principalId: 'principal', employeeId: 'employee', mappingVersion: 42 })
  })

  it('rejects the shared or malformed contract instead of falling back', async () => {
    const query = vi.fn(async (_sql: string, _values?: unknown[]) => ({ rows: [{ contract_version: 'orgmaster.session-principal.v1', principal_issuer: 'issuer', principal_subject: 'subject', principal_id: 'principal', employee_id: 'employee', employee_status: 'active', mapping_version: '42', published_at: '2026-09-17T00:00:00.000Z' }] }))
    await expect(createPrincipalAdmissionRepository({ query, end: vi.fn() }).resolveActivePrincipal('issuer', 'subject')).rejects.toMatchObject({ code: 'auth_contract_mismatch' } satisfies Partial<PrincipalAdmissionError>)
  })
  it('does not hide a second Principal sharing the provider pair', async () => {
    const row = { contract_version: 'orgmaster.session-principal.v2', principal_issuer: 'issuer', principal_subject: 'subject', principal_id: 'first', employee_id: 'employee', employee_status: 'active', mapping_version: '42', published_at: '2026-09-17T00:00:00.000Z' }
    const query = vi.fn(async (_sql: string, _values?: unknown[]) => ({ rows: [row, { ...row, principal_id: 'second' }] }))
    await expect(createPrincipalAdmissionRepository({ query }).resolveActivePrincipal('issuer', 'subject')).rejects.toMatchObject({ code: 'principal_ambiguous' })
  })
  it('retains missing admission, exact pair and dependency failure decisions without fallback', async () => {
    const query = vi.fn().mockResolvedValueOnce({rows:[]}).mockResolvedValueOnce({rows:[{contract_version:'orgmaster.session-principal.v2',principal_issuer:'other',principal_subject:'subject',principal_id:'first',employee_id:'employee',employee_status:'active',mapping_version:'1',published_at:'2026-09-17T00:00:00.000Z'}]}).mockRejectedValueOnce(new Error('source unavailable'))
    const repository=createPrincipalAdmissionRepository({query})
    await expect(repository.resolveActivePrincipal('issuer','subject')).rejects.toMatchObject({ code: 'principal_not_active' })
    await expect(repository.resolveActivePrincipal('issuer','subject')).rejects.toMatchObject({ code: 'auth_contract_mismatch' })
    await expect(repository.resolveActivePrincipal('issuer','subject')).rejects.toMatchObject({ code: 'principal_directory_unavailable' })
    expect(query).toHaveBeenCalledTimes(3)
    expect(query.mock.calls.every(([sql])=>!sql.includes('FROM orgmaster_contract.v_orgmaster_session_principals_v2'))).toBe(true)
  })
})
