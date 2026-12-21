import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { hashFileContent, writeVerifiedAtomicFile } from './orgmasterFileStore'

vi.mock('node:fs/promises', () => ({
  mkdir: vi.fn(), readFile: vi.fn(), rename: vi.fn(), unlink: vi.fn(), writeFile: vi.fn(),
}))
vi.mock('node:timers/promises', () => ({ setTimeout: vi.fn() }))

const revision = hashFileContent('old')
const blocked = Object.assign(new Error('sharing violation'), { code: 'EPERM' })
beforeEach(() => {
  vi.stubGlobal('process', Object.create(process, { platform: { value: 'win32' } }))
  vi.mocked(readFile).mockImplementation(async path => path === 'version' ? 'old' : 'new')
})
afterEach(() => {
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

it('retries only the same verified rename after transient Windows contention', async () => {
  vi.mocked(rename).mockRejectedValueOnce(blocked).mockRejectedValueOnce(blocked)
  await writeVerifiedAtomicFile('version', 'new', revision)
  expect(writeFile).toHaveBeenCalledOnce()
  expect(rename).toHaveBeenCalledTimes(3)
  for (const args of vi.mocked(rename).mock.calls) expect(args).toEqual([vi.mocked(writeFile).mock.calls[0][0], 'version'])
  expect(unlink).not.toHaveBeenCalled()
})

it('does not replace a newer version after waiting', async () => {
  vi.mocked(rename).mockRejectedValueOnce(blocked)
  vi.mocked(readFile).mockImplementation(async path => path === 'version' ? 'changed' : 'new')
  await expect(writeVerifiedAtomicFile('version', 'new', revision)).rejects.toMatchObject({ code: 'REVISION_CHANGED' })
  expect(rename).toHaveBeenCalledOnce()
  expect(unlink).toHaveBeenCalledWith(vi.mocked(writeFile).mock.calls[0][0])
})

it('bounds the wait and cleans up only its temporary file', async () => {
  vi.mocked(rename).mockRejectedValue(blocked)
  await expect(writeVerifiedAtomicFile('version', 'new', revision)).rejects.toMatchObject({ code: 'FILE_REPLACE_BLOCKED' })
  expect(delay).toHaveBeenCalledTimes(6)
  expect(unlink).toHaveBeenCalledOnce()
  expect(unlink).toHaveBeenCalledWith(vi.mocked(writeFile).mock.calls[0][0])
})

it('does not retry an unrelated write failure', async () => {
  vi.mocked(rename).mockRejectedValueOnce(Object.assign(new Error(), { code: 'ENOSPC' }))
  await expect(writeVerifiedAtomicFile('version', 'new', revision)).rejects.toMatchObject({ code: 'ATOMIC_WRITE_FAILED' })
  expect(delay).not.toHaveBeenCalled()
})
