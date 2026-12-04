import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { withLocalPublicationPause, withLocalPdmPublicationPause } from './orgmasterLocalPublicationPause'
import { fmsRevocationCommand } from '../scripts/lib/orgmaster-fms-revocation-wire.mts'
import { pdmRevocationCommand } from '../scripts/lib/orgmaster-pdm-revocation-wire.mts'

const command = fmsRevocationCommand({ operationId: '00000000-0000-4000-8000-000000000001',
  prepareEventId: '00000000-0000-4000-8000-000000000002', terminalEventId: '00000000-0000-4000-8000-000000000003',
  baselineVersion: 'a'.repeat(64), targetVersion: 'b'.repeat(64), principalIds: ['test-target'] }, 'prepare', null)
const receipt = { contractVersion: 'jf-fms.session-revocation-receipt.v1' as const, eventId: command.eventId,
  operationId: command.operationId, phase: 'prepare' as const, digest: command.digest,
  receiptId: '00000000-0000-4000-8000-000000000004', appliedAt: '2026-12-03T00:00:00.000Z' }
const client = () => ({ dispatch: vi.fn(async () => receipt), readback: vi.fn(async () => null) })
const roots: string[] = []
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }) })
async function fixture(targetApp?: 'ai-pdm') {
  const root = await mkdtemp(path.join(os.tmpdir(), 'orgmaster-publication-pause-')); roots.push(root)
  const filename = path.join(root, 'binding.json'), ackFile = path.join(root, 'ack.json')
  await writeFile(filename, JSON.stringify({ format: 'orgmaster.local-publication-pause.v1', commandId: 'test-command',
    database: 'jenfu_local_test', principalId: 'test-target', ackFile, ...(targetApp ? { targetApp } : {}), expiresAt: new Date(Date.now() + 60000).toISOString() }))
  return { root, ackFile, environment: { NODE_ENV: 'development', JENFU_LOCAL_HOST_MODE: 'integrated',
    ORGMASTER_LOCAL_PUBLICATION_PAUSE_FILE: filename, ORGMASTER_PUBLIC_BASE_URL: 'http://localhost:12010',
    ORGMASTER_POSTGRES_URL: 'postgres://runtime:local-only@127.0.0.1:15432/jenfu_local_test' } }
}
describe('private local publication observation adapter', () => {
  it('ordinary runtimes use the original client without filesystem configuration', async () => {
    const source = client(); expect(await withLocalPublicationPause('test-command', source, {})).toBe(source)
  })
  it.each([{ NODE_ENV: 'production' }, { K_SERVICE: 'cloud-service' }, { JENFU_LOCAL_HOST_MODE: 'standalone' },
    { ORGMASTER_POSTGRES_URL: 'postgres://runtime@remote.invalid/jenfu_local_test' }])('rejects non-local binding %j', async override => {
    const f = await fixture(); await expect(withLocalPublicationPause('test-command', client(), { ...f.environment, ...override })).rejects.toThrow('LOCAL_PUBLICATION_PAUSE_FORBIDDEN')
  })
  it('does not pause an unrelated command', async () => {
    const f = await fixture(), source = client(); expect(await withLocalPublicationPause('another-command', source, f.environment)).toBe(source)
  })
  it('waits after the real receipt and accepts only the exact observation acknowledgement', async () => {
    const f = await fixture(), source = client(), wrapped = await withLocalPublicationPause('test-command', source, f.environment)
    let completed = false
    const result = wrapped.dispatch(command).then(value => { completed = true; return value })
    let frozen: Record<string, string> | undefined
    for (let i = 0; i < 100 && !frozen; i++) {
      try { frozen = JSON.parse(await readFile(path.join(f.root, 'prepared.json'), 'utf8')) }
      catch { await new Promise(resolve => setTimeout(resolve, 10)) }
    }
    expect(source.dispatch).toHaveBeenCalledExactlyOnceWith(command); expect(frozen?.receiptId).toBe(receipt.receiptId)
    await writeFile(f.ackFile, JSON.stringify({ ...frozen, receiptId: 'wrong-receipt', observedBlocked: true }))
    await new Promise(resolve => setTimeout(resolve, 150)); expect(completed).toBe(false)
    await writeFile(f.ackFile, JSON.stringify({ ...frozen, observedBlocked: true }))
    expect(await result).toBe(receipt)
  })
  it('refuses unexpected targets after receipt without issuing a publication', async () => {
    const f = await fixture(), wrapped = await withLocalPublicationPause('test-command', client(), f.environment)
    await expect(wrapped.dispatch({ ...command, principalIds: ['other-target'] })).rejects.toThrow('LOCAL_PUBLICATION_PAUSE_TARGET_MISMATCH')
  })
  it('holds the selected PDM typed prepare and leaves FMS on the same command untouched', async () => {
    const f = await fixture('ai-pdm'), fms = client()
    expect(await withLocalPublicationPause('test-command', fms, f.environment)).toBe(fms)
    const pdmCommand = pdmRevocationCommand({ operationId: command.operationId, baselineVersion: '1', publicationVersion: '2', principalIds: ['test-target'] }, command.eventId, 'prepare')
    const pdmReceipt = { ...receipt, contractVersion: 'ai-pdm.session-revocation-receipt.v1' as const, digest: pdmCommand.digest }
    const source = { dispatch: vi.fn(async () => pdmReceipt), readback: vi.fn(async () => null) }
    const wrapped = await withLocalPdmPublicationPause('test-command', source, f.environment)
    let completed = false
    const result = wrapped.dispatch(pdmCommand).then(value => { completed = true; return value })
    let frozen
    for (let i = 0; i < 100 && !frozen; i++) {
      try { frozen = JSON.parse(await readFile(path.join(f.root, 'prepared.json'), 'utf8')) } catch { await new Promise(resolve => setTimeout(resolve, 10)) }
    }
    expect(frozen.targetApp).toBe('ai-pdm'); expect(completed).toBe(false)
    await writeFile(f.ackFile, '{'); await new Promise(resolve => setTimeout(resolve, 120)); expect(completed).toBe(false)
    await writeFile(f.ackFile, JSON.stringify({ ...frozen, observedBlocked: true }))
    expect(await result).toBe(pdmReceipt); expect(source.dispatch).toHaveBeenCalledExactlyOnceWith(pdmCommand)
  })
  it('does not hold PDM for an existing FMS-only binding', async () => {
    const f = await fixture(), source = { dispatch: vi.fn(), readback: vi.fn() }
    expect(await withLocalPdmPublicationPause('test-command', source, f.environment)).toBe(source)
  })
})
