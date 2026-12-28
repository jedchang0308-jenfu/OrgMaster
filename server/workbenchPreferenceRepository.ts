import { createHash, randomUUID } from 'node:crypto'
import { mkdir, open, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { WORKBENCH_LIST_WIDTH_MAX, workbenchListWidthMin } from '../src/workspace/workbenchWidthPolicy'

export function isValidWorkbenchDetailWidth(value: unknown): value is number { return Number.isInteger(value) && (value as number) >= 280 && (value as number) <= 760 }
export const WORKBENCH_PREFERENCE_MODULES = ['employees', 'positions', 'departments', 'levels', 'duties', 'processes', 'management-methods', 'role-risks'] as const
export type WorkbenchPreferenceModuleId = typeof WORKBENCH_PREFERENCE_MODULES[number]
export interface WorkbenchListWidthProjection { preferredPx: number; updatedAt: string }
export interface WorkbenchPreferenceDocument { version: 1; listWidths: Partial<Record<WorkbenchPreferenceModuleId, WorkbenchListWidthProjection>>; detailWidths?: Partial<Record<WorkbenchPreferenceModuleId, WorkbenchListWidthProjection>> }
export interface WorkbenchPreferenceCommand { commandId: string; requestId: string }
export interface WorkbenchPreferenceReceipt extends WorkbenchPreferenceCommand { moduleId: WorkbenchPreferenceModuleId; listWidthPx: number; listWidth: WorkbenchListWidthProjection }
type StoredDocument = WorkbenchPreferenceDocument & { commandReceipts?: WorkbenchPreferenceReceipt[] }
export class WorkbenchPreferenceCommandError extends Error { constructor(readonly code: 'PREFERENCE_COMMAND_CONFLICT' | 'PREFERENCE_COMMAND_INVALID') { super(code) } }
export const isPreferenceCommandId = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)

const moduleSet = new Set<string>(WORKBENCH_PREFERENCE_MODULES)
export function isWorkbenchPreferenceModuleId(value: string): value is WorkbenchPreferenceModuleId { return moduleSet.has(value) }
export function isValidWorkbenchListWidth(value: unknown, moduleId: WorkbenchPreferenceModuleId): value is number { return Number.isInteger(value) && (value as number) >= workbenchListWidthMin(moduleId) && (value as number) <= WORKBENCH_LIST_WIDTH_MAX }
export function workbenchPreferenceFilePath(root: string, principalId: string) {
  const digest = createHash('sha256').update(principalId).digest('hex')
  return resolve(root, 'data', 'user-preferences', 'workbench-list-widths', `${digest}.v1.json`)
}

function emptyDocument(): WorkbenchPreferenceDocument { return { version: 1, listWidths: {} } }
function sanitize(value: unknown): WorkbenchPreferenceDocument {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return emptyDocument()
  const candidate = value as { version?: unknown; listWidths?: unknown; detailWidths?: unknown }
  const listWidths: WorkbenchPreferenceDocument['listWidths'] = {}
  if (candidate.listWidths && typeof candidate.listWidths === 'object' && !Array.isArray(candidate.listWidths)) {
    for (const moduleId of WORKBENCH_PREFERENCE_MODULES) {
      const item = (candidate.listWidths as Record<string, unknown>)[moduleId]
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue
      const preferredPx = (item as Record<string, unknown>).preferredPx
      const updatedAt = (item as Record<string, unknown>).updatedAt
      if (isValidWorkbenchListWidth(preferredPx, moduleId) && typeof updatedAt === 'string' && !Number.isNaN(Date.parse(updatedAt))) listWidths[moduleId] = { preferredPx, updatedAt }
    }
  }
  const detailWidths: NonNullable<WorkbenchPreferenceDocument['detailWidths']> = {}
  if (candidate.detailWidths && typeof candidate.detailWidths === 'object' && !Array.isArray(candidate.detailWidths)) {
    for (const moduleId of WORKBENCH_PREFERENCE_MODULES) {
      const item = (candidate.detailWidths as Record<string, unknown>)[moduleId]
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue
      const { preferredPx, updatedAt } = item as Record<string, unknown>
      if (isValidWorkbenchDetailWidth(preferredPx) && typeof updatedAt === 'string' && Number.isFinite(Date.parse(updatedAt))) detailWidths[moduleId] = { preferredPx, updatedAt }
    }
  }
  return { version: 1, listWidths, detailWidths }
}

export interface WorkbenchPreferenceRepository {
  read(principalId: string): Promise<WorkbenchPreferenceDocument>
  upsert(principalId: string, moduleId: WorkbenchPreferenceModuleId, listWidthPx: number, command?: WorkbenchPreferenceCommand): Promise<WorkbenchListWidthProjection>
  upsertDetailWidth(principalId: string, moduleId: WorkbenchPreferenceModuleId, width: number): Promise<WorkbenchListWidthProjection>
  command?(principalId: string, commandId: string): Promise<WorkbenchPreferenceReceipt | undefined>
}

export function createWorkbenchPreferenceRepository(root: string): WorkbenchPreferenceRepository {
  const queues = new Map<string, Promise<unknown>>()
  const enqueue = <T>(path: string, operation: () => Promise<T>) => {
    const previous = queues.get(path) ?? Promise.resolve()
    const next = previous.catch(() => undefined).then(operation)
    queues.set(path, next)
    return next.finally(() => { if (queues.get(path) === next) queues.delete(path) })
  }
  async function stored(principalId: string): Promise<StoredDocument> {
    const path = workbenchPreferenceFilePath(root, principalId)
    try {
      const value = JSON.parse(await readFile(path, 'utf8'))
      const document = sanitize(value)
      if (value.commandReceipts !== undefined && (!Array.isArray(value.commandReceipts) || value.commandReceipts.some((row: WorkbenchPreferenceReceipt) =>
        !row || !isPreferenceCommandId(row.commandId) || !isPreferenceCommandId(row.requestId) || !isWorkbenchPreferenceModuleId(row.moduleId) || !isValidWorkbenchListWidth(row.listWidthPx, row.moduleId) || row.listWidth?.preferredPx !== row.listWidthPx || !Number.isFinite(Date.parse(row.listWidth?.updatedAt))))) throw Error('PREFERENCE_RECEIPTS_INVALID')
      return { ...document, commandReceipts: value.commandReceipts ?? [] }
    }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return emptyDocument()
      throw error
    }
  }
  async function read(principalId: string) { return sanitize(await stored(principalId)) }
  async function command(principalId: string, commandId: string) { return (await stored(principalId)).commandReceipts?.find(row => row.commandId === commandId) }
  async function upsert(principalId: string, moduleId: WorkbenchPreferenceModuleId, listWidthPx: number, intent?: WorkbenchPreferenceCommand, detail = false) {
    if (intent && (!isPreferenceCommandId(intent.commandId) || !isPreferenceCommandId(intent.requestId))) throw new WorkbenchPreferenceCommandError('PREFERENCE_COMMAND_INVALID')
    const path = workbenchPreferenceFilePath(root, principalId)
    return enqueue(path, async () => {
      await mkdir(dirname(path), { recursive: true })
      // All native writers share a bounded cross-process lock. A stale lock is
      // an unavailable source, never permission to remove another writer's lock.
      let lock: Awaited<ReturnType<typeof open>> | undefined
      const deadline = Date.now() + 2000
      while (!lock) {
        try { lock = await open(path + '.lock', 'wx', 0o600) }
        catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST' || Date.now() >= deadline) throw error; await new Promise(resolve => setTimeout(resolve, 20)) }
      }
      const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`
      try {
      const current = await stored(principalId)
      const existing = intent && current.commandReceipts?.find(row => row.commandId === intent.commandId)
      if (existing) {
        if (existing.moduleId !== moduleId || existing.listWidthPx !== listWidthPx) throw new WorkbenchPreferenceCommandError('PREFERENCE_COMMAND_CONFLICT')
        return existing.listWidth
      }
      const projection = { preferredPx: listWidthPx, updatedAt: new Date().toISOString() }
      // Intent, effect and authoritative result occupy one atomic file rename.
      const next: StoredDocument = { version: 1, listWidths: detail ? current.listWidths : { ...current.listWidths, [moduleId]: projection }, detailWidths: detail ? { ...current.detailWidths, [moduleId]: projection } : current.detailWidths, commandReceipts: [ ...(current.commandReceipts ?? []), ...(intent ? [{ ...intent, moduleId, listWidthPx, listWidth: projection }] : []) ] }
      await writeFile(temporary, `${JSON.stringify(next)}\n`, { encoding: 'utf8', mode: 0o600 })
      await rename(temporary, path)
      return projection
      } finally {
        await unlink(temporary).catch(() => undefined)
        await lock.close()
        await unlink(path + '.lock')
      }
    })
  }
  const upsertDetailWidth = (principalId: string, moduleId: WorkbenchPreferenceModuleId, width: number) => upsert(principalId, moduleId, width, undefined, true)
  return { read, upsert, upsertDetailWidth, command }
}
