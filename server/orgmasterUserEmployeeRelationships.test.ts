import { describe, expect, it, vi } from 'vitest'
import type { EmployeeRelationship } from '../src/governance/employeeRelationship'
import { projectUserEmployeeRelationships, USER_EMPLOYEE_RELATIONSHIPS_SQL } from './orgmasterUserEmployeeRelationships'
import { createUsersService } from './orgmasterUsers'
import { createProjedUsersService } from './orgmasterProjedUsers'

const observed = '2026-12-06T10:00:00.000Z'
const active = (principal: string, employee = 'employee-' + principal) => ({ contract_version:'orgmaster.principal-employee-relationship.v1', principal_id: principal, employee_id: employee, status:'ACTIVE', relationship_source:'CENTRAL', observed_at: new Date(observed) })
const actor = { principalId: 'verified-admin', sessionId: '11111111-1111-4111-8111-111111111111', principalAuthEpoch: 3 } as never
const accounts = ['jed', 'dani', 'peter', 'han'].map(id => ({ principalId: id, googleSubject: 'google-' + id,
  accountId: 'original-uuid-' + id, email: id + '@example.invalid', kind: 'personal',
  enabled: true, loginEligible: true, employeeLink: { status: id === 'han' ? 'ACTIVE' : 'AVAILABLE' },
}))

describe('central employee display metadata', () => {
  it('consumes the same-read owner rows once and never publishes the private companion', async () => {
    const linked = { ...active('jed'), observed_at: '2026-12-06T18:00:00.000123+08:00' }
    const query = vi.fn().mockResolvedValue({ rows: [{ result: {
      users: [{ principalId: 'jed', kind: 'nonemployee' }], _employeeRelationships: [linked],
    } }] })
    const result = await createUsersService({ query }).read(actor, 'ai-pdm')
    expect(query).toHaveBeenCalledOnce()
    expect(JSON.parse(query.mock.calls[0][1][0])).toMatchObject({ includeEmployeeRelationships: true })
    expect(result).toEqual({ users: [{ principalId: 'jed', kind: 'employee',
      employeeRelationship: { employeeId: 'employee-jed', status: 'ACTIVE', source: 'CENTRAL', observedAt: observed } }] })
  })
  it('looks up only the additional ProJED Principal and rejects duplicate or foreign rows', async () => {
    const snapshot: { users: Array<{ principalId: string; employeeRelationship?: EmployeeRelationship }> } =
      { users: [{ principalId: 'jed' }, { principalId: 'dani' }] }
    const query = vi.fn().mockResolvedValue({ rows: [active('dani')] })
    const result = await projectUserEmployeeRelationships({ query }, snapshot, [active('jed')])
    expect(query).toHaveBeenCalledExactlyOnceWith(USER_EMPLOYEE_RELATIONSHIPS_SQL, [['dani']])
    expect(result.users.map(row => row.employeeRelationship?.employeeId)).toEqual(['employee-jed','employee-dani'])
    for (const invalid of [[active('jed'), active('jed')], [active('unknown')], null, {}]) {
      const unavailable = await projectUserEmployeeRelationships({ query }, snapshot, invalid)
      expect(unavailable.users.every(row => row.employeeRelationship?.status === 'UNAVAILABLE')).toBe(true)
    }
    expect(query).toHaveBeenCalledOnce()
  })
  it('uses the same central classification for both directories without changing account, app or role facts', async () => {
    const direct = { contractVersion: 'orgmaster.projed-users.v1', users: structuredClone(accounts) }
    const aggregate = { contractVersion: 'orgmaster.users.v1', systems: [], users: accounts.map(account => ({
      id: 'principal:' + account.principalId, principalId: account.principalId,
      kind: account.principalId === 'han' ? 'nonemployee' : 'employee',
      systems: [{ applicationId: 'projed', status: 'ELIGIBLE', projed: account }],
    })) }
    const originals = structuredClone({ direct, aggregate })
    const query = vi.fn().mockImplementation(async (sql: string) => ({ rows: sql === USER_EMPLOYEE_RELATIONSHIPS_SQL
      ? accounts.map(account => active(account.principalId))
      : [{ result: sql.includes('read_user_directory_v2') ? aggregate : direct }] }))
    const all = await createUsersService({ query }).read(actor)
    const projed = await createProjedUsersService({ query }).manage(actor)
    expect(all.users.map(row => row.employeeRelationship)).toEqual(projed.users.map(row => row.employeeRelationship))
    expect(projed.users.map(row => row.employeeRelationship?.status)).toEqual(Array(4).fill('ACTIVE'))
    expect(projed.users.map(({ employeeRelationship: _relationship, ...row }) => row)).toEqual(originals.direct.users)
    expect(all.users.map(({ employeeRelationship: _relationship, ...row }) => row)).toEqual(originals.aggregate.users.map(row => ({ ...row, kind: 'employee' })))
    expect({ direct, aggregate }).toEqual(originals)
    const targets = query.mock.calls.filter(args => args[0] === USER_EMPLOYEE_RELATIONSHIPS_SQL)
    expect(targets).toHaveLength(2)
    expect(targets[0][1]).toEqual(targets[1][1])
    expect(targets[0][1][0]).toEqual(accounts.map(account => account.principalId))
  })

  it('sends unique Principals in one batch, preserving duplicate accounts and unknown identities', async () => {
    const query=vi.fn().mockResolvedValue({rows:[active('jed')]})
    const result=await projectUserEmployeeRelationships({query},{users:[accounts[0],accounts[0],{principalId:null}]})
    expect(query).toHaveBeenCalledExactlyOnceWith(USER_EMPLOYEE_RELATIONSHIPS_SQL,[['jed']])
    expect(result.users.map(row=>row.employeeRelationship?.status)).toEqual(['ACTIVE','ACTIVE','NONE'])
  })

  it('does not turn an old owner type, draft link or ProJED candidate into an active central relationship', async () => {
    const result = await projectUserEmployeeRelationships({ query: vi.fn().mockResolvedValue({ rows: [{ ...active('jed'), employee_id: null, status:'NONE', relationship_source:null, observed_at: observed }] }) },
      { users: [{ ...accounts[0], kind: 'employee' }] })
    expect(result.users[0].employeeRelationship).toEqual({ status: 'NONE', employeeId: null, observedAt: observed })
    expect(result.users[0].kind).toBe('nonemployee')
    expect(result.users[0].employeeLink.status).toBe('AVAILABLE')
  })

  it('retains unknown and conflicting relationships instead of inventing nonemployee or picking an arbitrary employee', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [
      { ...active('jed'), employee_id:null, status:'CONFLICT', relationship_source:null, observed_at: observed }, active('han'),
    ] })
    const result = await projectUserEmployeeRelationships({ query }, { users: accounts })
    expect(result.users.map(row => row.employeeRelationship?.status)).toEqual(['CONFLICT', 'UNAVAILABLE', 'UNAVAILABLE', 'ACTIVE'])
    expect(result.users[0].employeeRelationship?.employeeId).toBeNull()
    query.mockRejectedValueOnce(new Error('private database detail'))
    const failed = await projectUserEmployeeRelationships({ query }, { users: accounts })
    expect(failed.users.every(row => row.employeeRelationship?.status === 'UNAVAILABLE')).toBe(true)
    expect(JSON.stringify(failed)).not.toContain('private database detail')
  })

  it('rejects malformed or duplicate central metadata without falling back to cached employment', async () => {
    for (const rows of [[active('jed'), active('jed')], [{ ...active('jed'), employee_id: null }], [{ ...active('jed'), observed_at: null }]]) {
      const result = await projectUserEmployeeRelationships({ query: vi.fn().mockResolvedValue({ rows }) }, { users: accounts })
      expect(result.users.every(row => row.employeeRelationship?.status === 'UNAVAILABLE')).toBe(true)
    }
  })

  it('never reads metadata after an administrator denial', async () => {
    const query = vi.fn().mockRejectedValue(new Error('USER_DIRECTORY_ADMIN_REQUIRED'))
    await expect(createUsersService({ query }).read(actor)).rejects.toMatchObject({ status: 403 })
    expect(query).toHaveBeenCalledOnce()
  })

  it('preserves a committed command result when only the subsequent central metadata read is unavailable', async () => {
    const result = { users: [{ ...accounts[0], enabled: false, employeeLink: { status: 'INACTIVE' } }] }
    const query = vi.fn().mockResolvedValueOnce({ rows: [{ result }] }).mockRejectedValueOnce(new Error('metadata unavailable'))
    const value = await createProjedUsersService({ query }).manage(actor, {
      commandId: '11111111-1111-4111-8111-111111111111', action: 'disable', googleSubject: accounts[0].googleSubject, expectedRevision: '1:2',
    })
    expect(value.users[0]).toMatchObject({ accountId: accounts[0].accountId, enabled: false, employeeLink: { status: 'INACTIVE' }, employeeRelationship: { status: 'UNAVAILABLE' } })
    expect(query).toHaveBeenCalledTimes(2)
  })
})
