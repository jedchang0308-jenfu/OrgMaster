import { randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile, unlink, rmdir } from 'node:fs/promises'
import path from 'node:path'
import { snapshotWindowsTree } from '../dev-local-processes.mjs'

export const sameOwner = (a, b) => Boolean(a && b && a.pid === b.pid && a.startToken === b.startToken && a.executable === b.executable)
export async function createHostControl(options) {
  if (options.command) return createControl(options)
  const directory = path.join(options.root, '.codex-tmp', 'local-host')
  await mkdir(directory, { recursive: true })
  const lock = path.join(directory, options.mode + '.start-lock')
  await mkdir(lock).catch(error => { if (error.code === 'EEXIST') throw new Error('LOCAL_HOST_CONTROL_BUSY: another startup is registering; inspect the existing owner before retrying'); throw error })
  try { return await createControl(options) } finally { await rmdir(lock) }
}
async function createControl({ root, mode, origin, signal, abort, command, snapshot = snapshotWindowsTree }) {
  const directory = path.join(root, '.codex-tmp', 'local-host')
  const filename = path.join(directory, mode + '.json')
  const read = () => readFile(filename, 'utf8').then(JSON.parse, error => { if (error.code !== 'ENOENT') throw error; return null })
  const matches = record => record && record.worktree === root && record.mode === mode && record.origin === origin &&
    sameOwner(record.owner, snapshot([record.owner.pid]).find(row => row.pid === record.owner.pid))
  const previous = await read()
  const running = matches(previous)
  if (command) {
    if (command === 'status') console.log(JSON.stringify({ worktree: root, mode, origin, running: Boolean(running), pid: running ? previous.owner.pid : null }))
    if (command === 'stop' && running) {
      await writeFile(path.join(directory, previous.runId + '.stop'), previous.runId, { flag: 'wx' }).catch(error => { if (error.code !== 'EEXIST') throw error })
      const deadline = Date.now() + 45000
      while (matches(previous)) {
        if (Date.now() > deadline) throw new Error('LOCAL_HOST_STOP_TIMEOUT: owner did not finish cleanup; no unrelated process was stopped')
        await new Promise(resolve => setTimeout(resolve, 300))
      }
    }
    return null
  }
  if (running) throw new Error(`LOCAL_HOST_ALREADY_RUNNING: ${origin}, PID ${previous.owner.pid}; use --status or --stop`)
  await mkdir(directory, { recursive: true })
  if (previous) await unlink(filename)
  const owner = snapshot([process.pid]).find(row => row.pid === process.pid)
  if (!owner) throw new Error('LOCAL_HOST_OWNER_UNAVAILABLE')
  const record = { worktree: root, mode, origin, owner, runId: randomUUID() }
  await writeFile(filename, JSON.stringify(record), { flag: 'wx' })
  const stopFile = path.join(directory, record.runId + '.stop')
  let polling = false
  const timer = setInterval(async () => {
    if (polling || signal.aborted) return
    polling = true
    try { if (await readFile(stopFile, 'utf8').catch(error => { if (error.code !== 'ENOENT') throw error; return null }) === record.runId) abort() }
    catch (error) { console.error(error.message); abort() }
    finally { polling = false }
  }, 300)
  return async () => {
    clearInterval(timer)
    if ((await read())?.runId === record.runId) await unlink(filename)
    await unlink(stopFile).catch(error => { if (error.code !== 'ENOENT') throw error })
  }
}
