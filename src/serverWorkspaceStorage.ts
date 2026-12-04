import { parseOrgDocument, type OrgDocumentFile } from './documentStorage'
import type {
  OrgWorkspaceIndex,
  OrgWorkspaceVersionSummary,
  WorkspaceDocumentResult,
} from './versionWorkspace'
import { validateWorkspaceIndex, validateWorkspaceVersionSummary } from './versionWorkspace'

export const SERVER_WORKSPACE_API = '/api/orgmaster/workspace'

export type WorkspaceClientResult<T> =
  | { status: 'loaded'; value: T }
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

export async function loadWorkspaceIndex(signal?: AbortSignal): Promise<WorkspaceClientResult<OrgWorkspaceIndex>> {
  try {
    const response = await fetch(SERVER_WORKSPACE_API, { cache: 'no-store', signal })
    const payload = await readJson(response)
    if (!response.ok) return failure(response, payload, 'WORKSPACE_READ_FAILED')
    const parsed = validateWorkspaceIndex(payload)
    return parsed.ok
      ? { status: 'loaded', value: parsed.value }
      : { status: 'failed', message: `版本工作區索引驗證失敗：${parsed.code}`, code: parsed.code }
  } catch {
    return { status: 'failed', message: '無法連線到本機版本工作區' }
  }
}

export async function loadWorkspaceVersion(versionId: string, signal?: AbortSignal): Promise<WorkspaceClientResult<WorkspaceDocumentResult>> {
  try {
    const response = await fetch(`${SERVER_WORKSPACE_API}/versions/${encodeURIComponent(versionId)}`, { cache: 'no-store', signal })
    const payload = await readJson(response)
    if (!response.ok) return failure(response, payload, 'VERSION_READ_FAILED')
    const documentResult = parseOrgDocument(payload.document)
    if (!documentResult.ok) return { status: 'failed', message: `版本文件驗證失敗：${documentResult.code}`, code: documentResult.code }
    const versionResult = validateWorkspaceVersionSummary(payload.version)
    if (!versionResult.ok) return { status: 'failed', message: `版本摘要驗證失敗：${versionResult.code}`, code: versionResult.code }
    return { status: 'loaded', value: { version: versionResult.value, document: documentResult.document } }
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
    const response = await fetch(`${SERVER_WORKSPACE_API}/versions`, {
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

export async function saveWorkspaceDocument(
  versionId: string,
  document: OrgDocumentFile,
  expectedVersionRevision: string,
  mode: 'draft-edit' | 'current-maintenance',
): Promise<WorkspaceClientResult<WorkspaceDocumentResult>> {
  try {
    const response = await fetch(`${SERVER_WORKSPACE_API}/versions/${encodeURIComponent(versionId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-OrgMaster-Revision': expectedVersionRevision },
      body: JSON.stringify({ document, expectedVersionRevision, mode }),
    })
    const payload = await readJson(response)
    if (!response.ok) return failure(response, payload, 'VERSION_SAVE_FAILED')
    const parsed = parseOrgDocument(payload.document)
    if (!parsed.ok) return { status: 'failed', message: `保存後版本驗證失敗：${parsed.code}`, code: parsed.code }
    const versionResult = validateWorkspaceVersionSummary(payload.version)
    if (!versionResult.ok) return { status: 'failed', message: `保存後版本摘要驗證失敗：${versionResult.code}`, code: versionResult.code }
    return { status: 'loaded', value: { version: versionResult.value, document: parsed.document } }
  } catch {
    return { status: 'failed', message: '無法保存組織版本' }
  }
}

export async function updateWorkspaceEntryClient(
  versionId: string,
  action: 'rename' | 'archive' | 'restore',
  expectedManifestRevision: string,
  name?: string,
): Promise<WorkspaceClientResult<OrgWorkspaceIndex>> {
  try {
    const response = await fetch(`${SERVER_WORKSPACE_API}/versions/${encodeURIComponent(versionId)}`, {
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
