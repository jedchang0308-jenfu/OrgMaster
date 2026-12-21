import { setTimeout as delay } from 'node:timers/promises'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'

const locks = new Map<string, Promise<void>>()

export class OrgMasterFileStoreError extends Error {
  constructor(public readonly code: 'ATOMIC_WRITE_FAILED' | 'INVALID_TEMP_FILE' | 'FILE_REPLACE_BLOCKED' | 'REVISION_CHANGED', message: string = code) {
    super(message)
    this.name = 'OrgMasterFileStoreError'
  }
}

export function hashFileContent(raw: string) {
  return createHash('sha256').update(raw).digest('hex')
}

export async function fileExists(path: string) {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

export async function withOrgMasterRootLock<T>(rootDirectory: string, operation: () => Promise<T>) {
  const key = resolve(rootDirectory)
  const previous = locks.get(key) ?? Promise.resolve()
  let release!: () => void
  const current = new Promise<void>((resolveRelease) => { release = resolveRelease })
  const queued = previous.then(() => current)
  locks.set(key, queued)
  await previous
  try {
    return await operation()
  } finally {
    release()
    if (locks.get(key) === queued) locks.delete(key)
  }
}

export async function writeVerifiedAtomicFile(path: string, raw: string, expectedRevision?: string) {
  await mkdir(dirname(path), { recursive: true })
  const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`
  try {
    await writeFile(temporary, raw, 'utf8')
    const verified = await readFile(temporary, 'utf8')
    if (verified !== raw) throw new OrgMasterFileStoreError('INVALID_TEMP_FILE')
    // Windows readers can briefly deny replacement. Retry only the failed
    // rename inside the existing writer lock, never the business operation.
    const waits = [20, 40, 80, 160, 320, 480]
    for (let attempt = 0; ; attempt++) {
      try {
        await rename(temporary, path)
        return
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code
        if (process.platform !== 'win32' || !expectedRevision ||
            (code !== 'EPERM' && code !== 'EACCES' && code !== 'EBUSY')) throw error
        if (attempt >= waits.length) throw new OrgMasterFileStoreError('FILE_REPLACE_BLOCKED')
        await delay(waits[attempt])
        if (await readFile(temporary, 'utf8') !== raw) throw new OrgMasterFileStoreError('INVALID_TEMP_FILE')
        const current = await readFile(path, 'utf8').catch(cause => {
          if (cause.code === 'ENOENT') throw new OrgMasterFileStoreError('REVISION_CHANGED')
          throw cause
        })
        if (hashFileContent(current) !== expectedRevision) throw new OrgMasterFileStoreError('REVISION_CHANGED')
      }
    }
  } catch (error) {
    try { await unlink(temporary) } catch { /* best-effort cleanup; recovery uses journal when applicable */ }
    if (error instanceof OrgMasterFileStoreError) throw error
    throw new OrgMasterFileStoreError('ATOMIC_WRITE_FAILED', error instanceof Error ? error.message : 'atomic write failed')
  }
}
