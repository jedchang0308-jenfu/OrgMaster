import { createServer } from 'node:http'
import { once } from 'node:events'
import {
  createProjedExternalMiddleware,
  GREASE_TRAP_MANAGEMENT_PATH,
} from './orgmasterProjedExternalApi'
import { setVerifiedRequestIdentity } from './orgmasterRequestIdentity'
import { describe, it, expect, vi } from 'vitest'
import { createGreaseTrapQualificationService } from './orgmasterGreaseTrap'
import { createOrgmasterAuthRuntime } from './orgmasterAuthApi'
const actor = {
  principalId: 'trusted-principal',
  sessionId: 'trusted-session',
  principalAuthEpoch: 4,
  authenticatedAt: new Date().toISOString(),
  assuranceLevel: 'aal1',
} as never
const command = {
  contractVersion: 'orgmaster.grease-trap-command.v1',
  commandId: '11111111-1111-4111-8111-111111111111',
  principalId: 'target-principal',
  employeeId: 'target-employee',
  expectedRevision: '0',
  status: 'active',
  validFrom: '2026-01-01T00:00:00.000Z',
  validUntil: null,
  reason: '明示任用',
}
describe('grease-trap qualification verified session boundary', () => {
  it('enriches only authorized exact Principal/Employee pairs and keeps email out of the command', async () => {
    const person = { principalId: 'daily', employeeId: 'same-employee' }
    const privileged = { principalId: 'privileged', employeeId: 'same-employee' }
    const stale = { principalId: 'daily', employeeId: 'former-employee' }
    const query = vi.fn().mockResolvedValueOnce({ rows: [{ result: { users: [person, stale], administrators: [privileged] } }] })
      .mockResolvedValueOnce({ rows: [
        { ...person, issuer: 'issuer', subject: 'uid-daily' },
        { ...privileged, issuer: 'issuer', subject: 'uid-privileged' },
      ] })
    const readEmails = vi.fn(async () => ['daily@example.test', 'privileged@example.test'])
    const result = await createGreaseTrapQualificationService({ query }, undefined, readEmails).manage(actor, command)
    expect(result.users.map(person => person.email)).toEqual(['daily@example.test', null])
    expect(result.administrators![0].email).toBe('privileged@example.test')
    expect(JSON.parse(query.mock.calls[0][1][1])).toEqual(command)
    expect(query.mock.calls[1][1]).toEqual([['daily', 'privileged']])
    expect(readEmails).toHaveBeenCalledOnce()
  })
  it('does not perform account lookups after authorization failure or fail a completed write for missing email metadata', async () => {
    const readEmails = vi.fn().mockRejectedValue(new Error('metadata unavailable'))
    const query = vi.fn().mockRejectedValueOnce(new Error('GREASE_TRAP_ADMIN_REQUIRED'))
    const service = createGreaseTrapQualificationService({ query }, undefined, readEmails)
    await expect(service.manage(actor, command)).rejects.toMatchObject({ status: 403 })
    expect(readEmails).not.toHaveBeenCalled()
    expect(query).toHaveBeenCalledOnce()
    query.mockResolvedValueOnce({ rows: [{ result: { users: [{ principalId: 'p', employeeId: 'e' }] } }] })
      .mockResolvedValueOnce({ rows: [{ principalId: 'p', employeeId: 'e', issuer: 'issuer', subject: 'uid' }] })
    expect((await service.manage(actor, command)).users[0].email).toBeNull()
  })
  it.each([undefined, '', '   '])('accepts an omitted or blank reason and records that it was not supplied (%s)', async reason => {
    const query = vi.fn().mockResolvedValue({ rows: [{ result: { users: [] } }] })
    const service = createGreaseTrapQualificationService({ query })
    for (const assignmentRole of [undefined, 'administrator']) {
      for (const status of ['active', 'retired']) {
        await service.manage(actor, { ...command, reason, assignmentRole, status })
        const sent = JSON.parse(query.mock.calls.at(-1)![1][1])
        expect(sent.reason).toBe('未填寫變更原因')
        expect(sent.status).toBe(status)
        expect(sent.assignmentRole).toBe(assignmentRole)
      }
    }
  })
  it('passes the trusted actor separately and rejects browser-supplied actor fields before SQL', async () => {
    const query = vi
      .fn()
      .mockResolvedValue({ rows: [{ result: { users: [] } }] })
    const service = createGreaseTrapQualificationService({ query })
    await service.manage(actor, command)
    expect(query.mock.calls[0][0]).toBe(
      'SELECT orgmaster_core.manage_grease_trap_qualification_v1($1::jsonb,$2::jsonb) AS result',
    )
    expect(JSON.parse(query.mock.calls[0][1][0])).toMatchObject({
      kind: 'principal',
      principalId: 'trusted-principal',
      sessionId: 'trusted-session',
      principalAuthEpoch: 4,
    })
    expect(JSON.parse(query.mock.calls[0][1][1])).toEqual(command)
    for (const invalid of [
      { ...command, actor },
      { ...command, reason: 'a'.repeat(241) },
      { ...command, reason: 123 },
      { ...command, expectedRevision: '-1' },
      { ...command, status: 'administrator' },
      { ...command, validUntil: '2025-01-01T00:00:00.000Z' },
    ])
      await expect(service.manage(actor, invalid)).rejects.toMatchObject({
        status: 400,
      })
    expect(query).toHaveBeenCalledOnce()
  })
  it('runs the existing local identity guard and maps only named owner errors', async () => {
    const query = vi
        .fn()
        .mockRejectedValue(new Error('GREASE_TRAP_ADMIN_REQUIRED')),
      guard = vi.fn()
    await expect(
      createGreaseTrapQualificationService({ query }, guard).manage(actor),
    ).rejects.toMatchObject({ status: 403, code: 'GREASE_TRAP_ADMIN_REQUIRED' })
    expect(guard).toHaveBeenCalledOnce()
    query.mockRejectedValue(new Error('private_database_message'))
    await expect(
      createGreaseTrapQualificationService({ query }).manage(actor),
    ).rejects.toMatchObject({
      status: 503,
      code: 'GREASE_TRAP_QUALIFICATION_UNAVAILABLE',
    })
  })
  it('installs the service in verified local scope and fails closed outside that scope', async () => {
    const runtime = createOrgmasterAuthRuntime({
      NODE_ENV: 'development',
      JENFU_LOCAL_SANDBOX_ENABLED: '1',
    })
    try {
      expect(runtime.greaseTrapQualifications).toBeDefined()
      await expect(
        runtime.greaseTrapQualifications!.manage(actor),
      ).rejects.toMatchObject({ status: 503 })
    } finally {
      await runtime.localSandbox?.close()
    }
  })
})

it('binds the new HTTP route to verified server identity and same-origin writes', async () => {
  const manage = vi
    .fn()
    .mockResolvedValue({
      contractVersion: 'orgmaster.grease-trap-qualifications.v1',
      users: [],
    })
  let authenticated = false
  const history = vi.fn().mockResolvedValue({ contractVersion: 'orgmaster.grease-trap-changes.v1', items: [], nextCursor: null })
  const middleware = createProjedExternalMiddleware(
    { manage, history },
    undefined,
    'grease-trap',
  )
  const server = createServer((request, response) => {
    if (authenticated)
      setVerifiedRequestIdentity(request, {
        id: 'session-from-server',
        principalId: 'server-principal',
        identityIssuer: 'verified-issuer',
        identitySubject: 'verified-subject',
        employeeId: 'employee',
        principalAuthEpoch: 4,
        assuranceLevel: 'aal1',
        authenticatedAt: new Date().toISOString(),
      } as never)
    middleware(request, response, () => {
      response.statusCode = 404
      response.end()
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin =
      'http://127.0.0.1:' + (server.address() as { port: number }).port,
    url = origin + GREASE_TRAP_MANAGEMENT_PATH
  try {
    expect(
      (await fetch(url, { headers: { 'x-principal-id': 'forged' } })).status,
    ).toBe(401)
    expect(manage).not.toHaveBeenCalled()
    authenticated = true
    expect((await fetch(url + '/changes?cursor=100')).status).toBe(200)
    expect(history).toHaveBeenCalledWith(expect.objectContaining({principalId:'server-principal',sessionId:'session-from-server'}),100)
    expect((await fetch(url + '/changes?cursor=bad')).status).toBe(400)
    expect((await fetch(url + '/changes',{method:'POST'})).status).toBe(405)
    expect(
      (
        await fetch(url, {
          method: 'POST',
          headers: {
            Origin: 'https://forged.invalid',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(command),
        })
      ).status,
    ).toBe(403)
    expect(manage).not.toHaveBeenCalled()
    const result = await fetch(url, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify(command),
    })
    expect(result.status).toBe(200)
    expect(result.headers.get('cache-control')).toBe('private, no-store')
    expect(manage).toHaveBeenCalledWith(
      expect.objectContaining({
        principalId: 'server-principal',
        sessionId: 'session-from-server',
      }),
      command,
    )
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})
