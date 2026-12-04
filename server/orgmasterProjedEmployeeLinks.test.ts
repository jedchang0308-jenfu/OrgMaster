import { describe, expect, it, vi } from 'vitest'
import { manageProjedEmployeeLink, parseProjedEmployeeLinkCommand } from './orgmasterProjedEmployeeLinks'
import type { ManagedDirectoryPortV1 } from './orgmasterManagedDirectoryPort'
import type { GovernanceActorContext } from '../src/governance/types'

const command = { commandId: '11111111-1111-4111-8111-111111111111', googleSubject: 'immutable-google-id',
  employeeId: 'employee-existing', expectedRevision: '1:2', linkRevision: '0', action: 'link-employee' as const }
const actor = { principalId: 'verified-admin', employeeId: 'employee-admin' } as GovernanceActorContext
const target = { replay: false, directoryCustomerId: 'verified-customer', directoryUserId: command.googleSubject }
const result = { contractVersion: 'orgmaster.projed-users.v1', users: [] }
function database() { return { query: vi.fn().mockResolvedValueOnce({ rows: [{ target }] }).mockResolvedValueOnce({ rows: [{ result }] }) } }
function directory(userId = command.googleSubject, directoryState = 'present') {
  return { readByDirectoryKey: vi.fn().mockResolvedValue({ ok: true, observedAt: new Date().toISOString(),
    user: { customerId: target.directoryCustomerId, userId, directoryState } }) } as unknown as ManagedDirectoryPortV1
}
describe('verified existing ProJED account / employee relationship', () => {
  it('rejects email linking, caller supplied Directory proof, malformed and oversized revisions', () => {
    expect(parseProjedEmployeeLinkCommand(command)).toEqual(command)
    for (const invalid of [{ ...command, email: 'same@example.invalid' }, { ...command, observation: {} },
      { ...command, googleSubject: '' }, { ...command, employeeId: ' employee' }, { ...command, linkRevision: '9223372036854775808' }]) {
      expect(() => parseProjedEmployeeLinkCommand(invalid)).toThrow('PROJED_USER_REQUEST_INVALID')
    }
  })
  it('loads the authorized immutable target, verifies Directory and repeats database checks before publication', async () => {
    const db = database(), provider = directory()
    expect(await manageProjedEmployeeLink(db as never, actor, command, provider)).toEqual(result)
    expect(provider.readByDirectoryKey).toHaveBeenCalledWith(target.directoryCustomerId, command.googleSubject)
    expect(db.query.mock.calls[1][0]).toContain('manage_projed_employee_link_v1')
    expect(JSON.parse(db.query.mock.calls[1][1][2])).toMatchObject({ userId: command.googleSubject, directoryState: 'present' })
  })
  it('mismatched immutable ID or suspended account never reaches the mutation', async () => {
    for (const provider of [directory('another-user'), directory(command.googleSubject, 'suspended')]) {
      const db = database()
      await expect(manageProjedEmployeeLink(db as never, actor, command, provider)).rejects.toMatchObject({ status: 409 })
      expect(db.query).toHaveBeenCalledTimes(1)
    }
  })
  it('missing Directory credentials fails closed; unlink does not require Directory to be available', async () => {
    const db = database()
    await expect(manageProjedEmployeeLink(db as never, actor, command)).rejects.toMatchObject({ status: 503 })
    expect(db.query).toHaveBeenCalledTimes(1)
    expect(await manageProjedEmployeeLink(database() as never, actor, { ...command, action: 'unlink-employee' })).toEqual(result)
  })
  it('a readback-confirmed replay can return after response loss without re-verifying or reapplying', async () => {
    const db = database(); db.query.mockReset().mockResolvedValueOnce({ rows: [{ target: { replay: true } }] }).mockResolvedValueOnce({ rows: [{ result }] })
    expect(await manageProjedEmployeeLink(db as never, actor, command)).toEqual(result)
    expect(db.query.mock.calls[1][1][2]).toBeNull()
  })
  it('respects the existing Directory read budget before contacting Google', async () => {
    const db = database(), provider = directory(), budget = vi.fn().mockRejectedValue(new Error('DIRECTORY_BUDGET_EXHAUSTED'))
    await expect(manageProjedEmployeeLink(db as never, actor, command, provider, budget)).rejects.toThrow('DIRECTORY_BUDGET_EXHAUSTED')
    expect(provider.readByDirectoryKey).not.toHaveBeenCalled(); expect(db.query).toHaveBeenCalledTimes(1)
  })
})
