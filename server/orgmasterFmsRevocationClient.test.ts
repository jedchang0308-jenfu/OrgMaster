import { describe, expect, it, vi } from 'vitest'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { fmsRevocationCommand, parseFmsRevocationReceipt } from '../scripts/lib/orgmaster-fms-revocation-wire.mts'
import { createOrgmasterFmsRevocationClient } from './orgmasterFmsRevocationClient'

const origin = 'http://localhost:1000'
const path = '/api/internal/fms-session-revocation/v1'
const operation = { operationId: 'bcafa699-835b-4798-9462-85415bfb1211', prepareEventId: 'da47c265-177b-4da5-ab49-19449884eb66',
  terminalEventId: '5bda1553-a463-457e-95d2-ad7614dd0fe2', baselineVersion: 'a'.repeat(64),
  targetVersion: 'b'.repeat(64), principalIds: ['principal-1'] }
const command = fmsRevocationCommand(operation, 'prepare', null)
const receipt = { contractVersion: 'jf-fms.session-revocation-receipt.v1', receiptId: '57bb43b0-38cc-46af-8584-29a96849d482',
  operationId: operation.operationId, eventId: operation.prepareEventId, phase: 'prepare', digest: command.digest,
  appliedAt: '2026-11-15T00:00:00.000Z' }

describe('OrgMaster FMS revocation client', () => {
  it('pins each local relay path and preserves typed receipt readback', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'orgmaster-local-relay-'))
    const filename = join(directory, 'relay.json')
    const token = 't'.repeat(43)
    const tokenHash = createHash('sha256').update(token).digest('hex')
    writeFileSync(filename, JSON.stringify({
      contractVersion: 'jenfu.local-host-relay.v1',
      bindings: [path, path + '/readback'].map(endpoint => ({
        sourceApp: 'orgmaster', sourceOrigin: 'http://localhost:12010', targetApp: 'platform',
        targetOrigin: 'http://localhost:12000', path: endpoint, token, tokenHash,
      })),
    }))
    vi.stubEnv('NODE_ENV', 'development')
    vi.stubEnv('JENFU_LOCAL_HOST_MODE', 'integrated')
    vi.stubEnv('JENFU_LOCAL_HOST_RELAY_FILE', filename)
    vi.stubEnv('ORGMASTER_PUBLIC_BASE_URL', 'http://localhost:12010')
    vi.stubEnv('ORGMASTER_JENFU_SSO_BROKER_ORIGIN', 'http://localhost:12000')
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json(receipt))
    const google = vi.fn(async () => { throw new Error('unexpected Google caller') })
    try {
      const client = createOrgmasterFmsRevocationClient({ fetch: request, tokenProvider: google })
      await expect(client.dispatch(command)).resolves.toEqual(receipt)
      expect(google).not.toHaveBeenCalled()
      expect(request.mock.calls[1][0]).toBe('http://localhost:12000' + path)
      expect(request.mock.calls[1][1]?.headers).toMatchObject({
        Authorization: 'Bearer ' + token, 'X-Jenfu-Local-Relay': 'jenfu.local-host-relay.v1',
      })
      vi.stubEnv('NODE_ENV', 'production')
      await expect(client.readback(command)).rejects.toThrow()
      expect(request).toHaveBeenCalledTimes(2)
    } finally {
      vi.unstubAllEnvs()
      rmSync(directory, { recursive: true, force: true })
    }
  })
  it('recovers the original receipt after a lost dispatch response without another dispatch', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockRejectedValueOnce(new Error('response lost')).mockResolvedValueOnce(Response.json(receipt))
    const tokenProvider = vi.fn(async () => 'orgmaster-oidc-fixture')
    const client = createOrgmasterFmsRevocationClient({ local: true, fetch: request, tokenProvider })
    await expect(client.dispatch(command)).resolves.toEqual(receipt)
    expect(request.mock.calls.map(([url, init]) => [url, init?.method, init?.body])).toEqual([
      [`${origin}${path}/readback`, 'POST', JSON.stringify(command)],
      [`${origin}${path}`, 'POST', JSON.stringify(command)],
      [`${origin}${path}/readback`, 'POST', JSON.stringify(command)],
    ])
    expect(tokenProvider.mock.calls).toEqual([[origin], [origin], [origin]])
    expect(request.mock.calls[1][1]).toMatchObject({ redirect: 'error', headers: { Authorization: 'Bearer orgmaster-oidc-fixture' } })
  })

  it('accepts only a receipt that matches the same event, decision and command fingerprint', () => {
    const published = fmsRevocationCommand(operation, 'published', receipt.receiptId)
    const cancelled = fmsRevocationCommand(operation, 'cancelled', receipt.receiptId)
    expect(published.eventId).toBe(operation.terminalEventId)
    expect(published.digest).not.toBe(cancelled.digest)
    expect(published.prepareReceiptId).toBe(receipt.receiptId)
    expect(() => parseFmsRevocationReceipt(receipt, published)).toThrow('FMS_REVOCATION_RECEIPT_INVALID')
    expect(() => parseFmsRevocationReceipt({ ...receipt, digest: 'c'.repeat(64) }, command)).toThrow('FMS_REVOCATION_RECEIPT_INVALID')
    expect(() => fmsRevocationCommand(operation, 'published', null)).toThrow('FMS_REVOCATION_COMMAND_INVALID')
    expect(() => fmsRevocationCommand({ ...operation, principalIds: ['principal-2', 'principal-1'] }, 'prepare', null))
      .toThrow('FMS_REVOCATION_COMMAND_INVALID')
  })
})
