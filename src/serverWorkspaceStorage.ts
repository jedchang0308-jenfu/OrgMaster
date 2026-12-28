import { maintenanceResponse, writesBlocked } from './continuity'
import { orgMasterPermissionFetch } from './auth/permissionInvalidation'
import { validTags, sectionHeader, selectSections, restoreSections, type SectionDocument } from './workspace/sections'
import { parseOrgDocument, type OrgDocumentFile } from './documentStorage'
import type {
  OrgWorkspaceIndex,
  OrgWorkspaceVersionSummary,
  WorkspaceDocumentResult,
} from './versionWorkspace'
import { parseOpening, type Opening } from './workspace/opening'
import { isValidWorkspaceId, validateWorkspaceVersionSummary } from './versionWorkspace'

export const SERVER_WORKSPACE_API = '/api/orgmaster/workspace'

export type WorkspaceClientResult<T> =
  | { status: 'loaded'; value: T; recovered?: boolean }
  | { status: 'failed'; message: string; statusCode?: number; code?: string }

async function readJson(response: Response) {
  try {
    return await response.json() as Record<string, unknown>
  } catch {
    return {}
  }
}

function failure(response: Response, payload: Record<string, unknown>, fallback: string): WorkspaceClientResult<never> {
  const code = typeof payload.error === 'string' ? payload.error : fallback
  if (code === 'WORKSPACE_ACCESS_FORBIDDEN') {
    return { status: 'failed', message: '目前帳號沒有有效的 OrgMaster 工作區權限。', statusCode: response.status, code }
  }
  if (code === 'WORKSPACE_WRITE_FORBIDDEN') {
    return { status: 'failed', message: '目前帳號只能查看 OrgMaster 工作區。', statusCode: response.status, code }
  }
  const reason = typeof payload.reason === 'string' && payload.reason.trim() ? payload.reason.trim() : code
  return { status: 'failed', message: `版本工作區無法完成操作：${reason}`, statusCode: response.status, code }
}

function openingWorker() {
  if (typeof Worker !== 'undefined') {
    try { return new Worker(new URL('./workspace/opening.worker.ts', import.meta.url), { type: 'module' }) }
    catch { /* CSP or unsupported module worker. */ }
  }
}

export async function loadWorkspaceIndex(signal?: AbortSignal, preferred?: string | null): Promise<WorkspaceClientResult<OrgWorkspaceIndex> & { opening?: Opening }> {
  const worker = preferred !== undefined && openingWorker()
  let unavailable = false
  if (worker) worker.onerror = () => { unavailable = true }
  try {
    const headers = preferred === undefined ? undefined : { [sectionHeader]: 'v1', 'X-OrgMaster-Open': preferred && isValidWorkspaceId(preferred) ? preferred : '*' }
    const response = await orgMasterPermissionFetch(SERVER_WORKSPACE_API, { cache: 'no-store', signal, headers })
    if (!response.ok) return failure(response, await readJson(response), 'WORKSPACE_READ_FAILED')
    if (!worker) return parseOpening(await readJson(response))
    const text = await response.text()
    if (!unavailable && !signal?.aborted) {
      try {
        return await new Promise<ReturnType<typeof parseOpening>>((resolve, reject) => {
          const cancel = () => reject(new Error('Opening canceled'))
          const cleanup = () => signal?.removeEventListener('abort', cancel)
          signal?.addEventListener('abort', cancel, { once: true })
          worker.onmessage = event => { cleanup(); resolve(event.data) }
          worker.onerror = worker.onmessageerror = () => { cleanup(); cancel() }
          worker.postMessage(text)
        })
      } catch (error) {
        if (signal?.aborted) throw error
      }
    }
    return parseOpening(JSON.parse(text))
  } catch {
    return { status: 'failed', message: '無法連線到本機版本工作區' }
  } finally {
    if (worker) worker.terminate()
  }
}

function versionResponse(payload: Record<string, unknown>, id: string, base?: WorkspaceDocumentResult): WorkspaceClientResult<WorkspaceDocumentResult> {
  const version = validateWorkspaceVersionSummary(payload.version)
  if (!version.ok) return { status: 'failed', message: `版本摘要驗證失敗：${version.code}`, code: version.code }
  const tags = payload.sectionTags
  const prior = base?.sectionTags
  const document = payload.partial === undefined ? payload.document
    : payload.partial === 'v1' && validTags(tags) && base && prior && base.version.id === id && version.value.id === id
      ? restoreSections(payload.document as SectionDocument, base.document, key => tags[key] === prior[key])
      : undefined
  const parsed = parseOrgDocument(document)
  if (!parsed.ok) return { status: 'failed', message: `版本文件驗證失敗：${parsed.code}`, code: parsed.code }
  if (version.value.id !== id) return { status: 'failed', message: '回傳版本與選取的版本不符' }
  return { status: 'loaded', value: { version: version.value, document: parsed.document, ...(validTags(tags) ? { sectionTags: tags } : {}) } }
}

export async function loadWorkspaceVersion(versionId: string, signal?: AbortSignal, base?: WorkspaceDocumentResult): Promise<WorkspaceClientResult<WorkspaceDocumentResult>> {
  try {
    const response = await orgMasterPermissionFetch(`${SERVER_WORKSPACE_API}/versions/${encodeURIComponent(versionId)}`, {
      cache: 'no-store', signal,
      headers: { [sectionHeader]: base?.version.id === versionId && base.sectionTags ? JSON.stringify(base.sectionTags) : 'v1' },
    })
    const payload = await readJson(response)
    if (!response.ok) return failure(response, payload, 'VERSION_READ_FAILED')
    return versionResponse(payload, versionId, base)
  } catch {
    return { status: 'failed', message: '無法載入選取的組織版本' }
  }
}

export async function createWorkspaceDraft(
  sourceVersionId: string,
  name: string,
  expectedManifestRevision: string,
  creationRequestId?: string,
): Promise<WorkspaceClientResult<{ workspace: OrgWorkspaceIndex; createdVersionId: string }>> {
  try {
    const response = await orgMasterPermissionFetch(`${SERVER_WORKSPACE_API}/versions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-OrgMaster-Manifest-Revision': expectedManifestRevision },
      body: JSON.stringify({ sourceVersionId, name, expectedManifestRevision, ...(creationRequestId ? { creationRequestId } : {}) }),
    })
    const payload = await readJson(response)
    if (!response.ok) return failure(response, payload, 'DRAFT_CREATE_FAILED')
    return { status: 'loaded', value: payload as unknown as { workspace: OrgWorkspaceIndex; createdVersionId: string } }
  } catch {
    return { status: 'failed', message: '無法建立組織草稿' }
  }
}

async function sha256(text: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

function pendingSave(digest: string) {
  return { status: 'failed' as const, code: 'SAVE_PENDING', message: '儲存結果待確認，請從儲存選單再次查詢。追蹤碼 ' + digest.slice(0, 12) }
}

// Only an opaque command hash survives closing a tab. Keep legacy session-only receipts readable.
async function receiptKey(actor: string, id: string) {
  return 'orgmaster.save.' + await sha256(JSON.stringify([actor, id]))
}

function receiptStorage() {
  return typeof localStorage === 'undefined' ? sessionStorage : localStorage
}

function pendingDigest(key: string) {
  return receiptStorage().getItem(key) || sessionStorage.getItem(key)
}

function clearReceipt(key: string, digest: string) {
  for (const store of [receiptStorage(), sessionStorage]) {
    if (store.getItem(key) === digest) store.removeItem(key)
  }
}

export async function workspaceSaveTracking(id: string, actor: string) {
  try {
    const digest = pendingDigest(await receiptKey(actor, id))
    return digest ? pendingSave(digest).message : ''
  } catch { return '' }
}

// An absent receipt never proves failure. Only a clean, explicitly reviewed,
// same-revision page can stop local tracking. Never replay a PUT or infer success.
export async function stopSaveTracking(id: string, actor: string, revision: string, message: string, stillClean: () => boolean) {
  try {
    const key = await receiptKey(actor, id)
    const digest = pendingDigest(key)
    if (!digest || !/^[a-f0-9]{64}$/.test(digest) || pendingSave(digest).message !== message || !globalThis.navigator?.locks) return false
    return await navigator.locks.request(key, { ifAvailable: true }, async lock => {
      if (!lock || !stillClean() || writesBlocked()) return false
      const response = await orgMasterPermissionFetch(`${SERVER_WORKSPACE_API}/versions/${encodeURIComponent(id)}`, {
        cache: 'no-store', headers: { 'X-OrgMaster-Save-Check': digest, 'X-OrgMaster-Expected-Actor': encodeURIComponent(actor) }, signal: AbortSignal.timeout(30000),
      })
      if (!response.ok || response.headers.has('X-OrgMaster-Save-Confirmed') || response.headers.has('X-OrgMaster-Save-Superseded')) return false
      const result = versionResponse(await readJson(response), id)
      if (result.status !== 'loaded' || result.value.version.revision !== revision || !stillClean() ||
          writesBlocked() || pendingDigest(key) !== digest) return false
      clearReceipt(key, digest)
      return !pendingDigest(key)
    })
  } catch { return false }
}

export async function checkPendingWorkspaceSave(id: string, actor: string) {
  try {
    const key = await receiptKey(actor, id)
    const digest = pendingDigest(key)
    if (digest) return checkSave(id, actor, key, digest)
  } catch {
    return { status: 'failed' as const, code: 'SAVE_STORAGE', message: '無法讀取待查紀錄，請保留輸入。' }
  }
}

async function checkSave(id: string, actor: string, key: string, digest: string): Promise<WorkspaceClientResult<WorkspaceDocumentResult>> {
  try {
    const response = await orgMasterPermissionFetch(`${SERVER_WORKSPACE_API}/versions/${encodeURIComponent(id)}`, {
      cache: 'no-store', headers: { 'X-OrgMaster-Save-Check': digest, 'X-OrgMaster-Expected-Actor': encodeURIComponent(actor) }, signal: AbortSignal.timeout(30000),
    })
    if (response.ok && response.headers.get('X-OrgMaster-Save-Superseded') === digest) {
      clearReceipt(key, digest)
      return { status: 'failed', statusCode: 409, code: 'SAVE_SUPERSEDED',
        message: '上一筆已儲存，之後又有更新。請先保留目前輸入再重新載入。' }
    }
    if (response.ok && response.headers.get('X-OrgMaster-Save-Confirmed') === digest) {
      const result = versionResponse(await readJson(response), id)
      if (result.status === 'loaded') {
        clearReceipt(key, digest)
        return { ...result, recovered: true }
      }
    }
  } catch { /* An unavailable receipt cannot establish non-commit. */ }
  return pendingSave(digest)
}

export async function saveWorkspaceDocument(
  versionId: string,
  document: OrgDocumentFile,
  expectedVersionRevision: string,
  mode: 'draft-edit' | 'current-maintenance',
  base?: WorkspaceDocumentResult,
  actor?: string,
): Promise<WorkspaceClientResult<WorkspaceDocumentResult>> {
  try {
    const key = actor ? await receiptKey(actor, versionId) : ''
    const save = () => submit(key)
    return key && globalThis.navigator?.locks
      ? await navigator.locks.request(key, { ifAvailable: true }, async (lock): Promise<WorkspaceClientResult<WorkspaceDocumentResult>> =>
        lock ? save() : { status: 'failed', code: 'SAVE_BUSY', message: '另一視窗正在儲存，請保留輸入。' })
      : await save()
  } catch {
    return { status: 'failed', code: 'SAVE_STORAGE', message: '無法記錄儲存操作，未送出。請保留輸入。' }
  }

  async function submit(key: string): Promise<WorkspaceClientResult<WorkspaceDocumentResult>> {
    let digest = ''
    if (writesBlocked()) return { status: 'failed', code: 'WRITE_PAUSED', message: '暫停儲存，請保留輸入。' }
    const pending = key && pendingDigest(key)
    if (pending && actor) return checkSave(versionId, actor, key, pending)
    const prior = base?.version.id === versionId && base.version.revision === expectedVersionRevision && base.sectionTags ? base : undefined
    const json = JSON.stringify(prior ? {
      delta: selectSections(document, key => document.state[key] === prior.document.state[key] ||
        JSON.stringify(document.state[key]) === JSON.stringify(prior.document.state[key])),
      partial: 'v1', expectedVersionRevision, mode,
    } : { document, expectedVersionRevision, mode })
    let body: string | Blob = json
    if (json.length >= 65536 && typeof CompressionStream !== 'undefined') {
      const plain = new Blob([json])
      if (plain.size <= 32 * 1024 * 1024) {
        const compressed = await new Response(plain.stream().pipeThrough(new CompressionStream('gzip'))).blob()
        if (compressed.size < plain.size) body = compressed
      }
    }
    if (writesBlocked()) return { status: 'failed', code: 'WRITE_PAUSED', message: '暫停儲存，請保留輸入。' }
    if (key) {
      digest = await sha256(json)
      const existing = pendingDigest(key)
      if (existing && actor) return checkSave(versionId, actor, key, existing)
      receiptStorage().setItem(key, digest)
    }
    try {
      const response = await orgMasterPermissionFetch(`${SERVER_WORKSPACE_API}/versions/${encodeURIComponent(versionId)}`, {
        method: 'PUT', ...(key && { signal: AbortSignal.timeout(45000) }),
        headers: { 'Content-Type': 'application/json', 'X-OrgMaster-Revision': expectedVersionRevision,
          ...(digest && actor && { 'X-OrgMaster-Save-Digest': digest, 'X-OrgMaster-Expected-Actor': encodeURIComponent(actor) }),
          ...(prior ? { [sectionHeader]: JSON.stringify(prior.sectionTags) } : {}),
          ...(typeof body === 'string' ? {} : { 'Content-Encoding': 'gzip' }) },
        body,
      })
      if (response.status === 503 && await maintenanceResponse(response.clone())) {
        if (digest) clearReceipt(key, digest)
        return { status: 'failed', code: 'WRITE_PAUSED', message: '暫停儲存，請保留輸入。' }
      }
      const payload = await readJson(response)
      const result = response.ok ? versionResponse(payload, versionId, prior) : failure(response, payload, 'VERSION_SAVE_FAILED')
      if (digest) {
        if (result.status === 'failed' && ![400,401,403,409,422].includes(response.status) &&
            !['EMPLOYEE_REKEY_IN_PROGRESS', 'SERVICE_MAINTENANCE'].includes(String(payload.code ?? payload.error))) {
          return checkSave(versionId, actor!, key, digest)
        }
        clearReceipt(key, digest)
      }
      return result
    } catch {
      if (digest) return checkSave(versionId, actor!, key, digest)
      return { status: 'failed', message: '無法保存組織版本' }
    }
  }
}

export async function updateWorkspaceEntryClient(
  versionId: string,
  action: 'rename' | 'archive' | 'restore',
  expectedManifestRevision: string,
  name?: string,
): Promise<WorkspaceClientResult<OrgWorkspaceIndex>> {
  try {
    const response = await orgMasterPermissionFetch(`${SERVER_WORKSPACE_API}/versions/${encodeURIComponent(versionId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-OrgMaster-Manifest-Revision': expectedManifestRevision },
      body: JSON.stringify({ action, name, expectedManifestRevision }),
    })
    const payload = await readJson(response)
    if (!response.ok) return failure(response, payload, 'VERSION_ACTION_FAILED')
    return { status: 'loaded', value: payload as unknown as OrgWorkspaceIndex }
  } catch {
    return { status: 'failed', message: '無法更新組織版本清單' }
  }
}
