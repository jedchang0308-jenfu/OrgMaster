import { maintenanceResponse, writesBlocked } from './continuity'
import { orgMasterPermissionFetch } from './auth/permissionInvalidation'
import type { DutyMapMethodLinkResult, DutyMapProjection } from './dutyMap'

export class DutyMapApiError extends Error {
  constructor(public readonly status: number, public readonly code: string) { super(code); this.name = 'DutyMapApiError' }
}
async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (init.method === 'POST' && writesBlocked()) throw new DutyMapApiError(503, 'SERVICE_MAINTENANCE')
  const response = await orgMasterPermissionFetch('/api/orgmaster/duty-map' + path, { ...init, credentials: 'same-origin', cache: 'no-store' })
  if (response.status === 503 && await maintenanceResponse(response.clone())) throw new DutyMapApiError(503, 'SERVICE_MAINTENANCE')
  // Provider error bodies may contain untrusted details; retain only a bounded machine code.
  let payload: unknown
  try { payload = await response.json() } catch { throw new DutyMapApiError(response.status, 'DUTY_MAP_INVALID_RESPONSE') }
  if (!response.ok) {
    const code = payload && typeof payload === 'object' && 'error' in payload && typeof payload.error === 'string' && /^[A-Z0-9_]{1,100}$/.test(payload.error) ? payload.error : 'DUTY_MAP_REQUEST_FAILED'
    throw new DutyMapApiError(response.status, code)
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new DutyMapApiError(response.status, 'DUTY_MAP_INVALID_RESPONSE')
  return payload as T
}
export const dutyMapClient = {
  get: (versionId: string | null, signal?: AbortSignal) => request<DutyMapProjection>(versionId ? '?versionId=' + encodeURIComponent(versionId) : '', { signal }),
  methodLinks: (versionId: string, methodId: string, signal?: AbortSignal) => request<DutyMapMethodLinkResult>('/method-links?versionId=' + encodeURIComponent(versionId) + '&methodId=' + encodeURIComponent(methodId), { signal }),
}
