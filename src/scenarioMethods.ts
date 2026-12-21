import { orgMasterPermissionFetch } from './auth/permissionInvalidation'
import type { DutyMapTarget } from './dutyMap'
import type { EditorDocumentV1 } from './managementMethods/types'
import type { OrgDirectoryState } from './types'

export interface ScenarioMethodContent {
  title: string
  body: EditorDocumentV1
  revision: string
}

export interface ScenarioMethod {
  id: string
  code: string
  /** A method created inside this family of drafts has no shared document. */
  scenarioOnly: boolean
  baseline: ScenarioMethodContent | null
  scenario: ScenarioMethodContent
  current: ScenarioMethodContent | null
  baselineRetired: boolean
  retired: boolean
  baselineLinks: DutyMapTarget[]
  links: DutyMapTarget[]
  canEdit: boolean
}

export interface ScenarioMethodsView {
  versionId: string
  versionName: string
  revision: string
  baselineStatus: 'missing' | 'fixed'
  baselineAt: string | null
  /** Null for pre-DEV-073 drafts whose original organization cannot be recovered. */
  orgBaseline: OrgDirectoryState | null
  canInitialize: boolean
  canCreate: boolean
  methods: ScenarioMethod[]
}

export type ScenarioMethodCommand =
  | { type: 'initialize' }
  | { type: 'create'; title: string; body: EditorDocumentV1; links?: DutyMapTarget[] }
  | { type: 'edit'; methodId: string; title: string; body: EditorDocumentV1; links?: DutyMapTarget[] }
  | { type: 'retire'; methodId: string; retired: boolean }
  | { type: 'links'; methodId: string; links: DutyMapTarget[] }

export function scenarioErrorMessage(reason: unknown) {
  if (reason instanceof ScenarioMethodsError) {
    if (reason.status === 409) return '另一個視窗已更新草稿。請先保留輸入，再重新載入比較。'
    if (reason.status === 401 || reason.status === 403) return '目前權限無法執行這項操作。'
  }
  return '無法完成操作，請重試。'
}

export class ScenarioMethodsError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code) }
}
function path(versionId: string) {
  return '/api/orgmaster/scenario-methods/' + encodeURIComponent(versionId)
}
async function requestJson(url: string, init: RequestInit) {
  const response = await orgMasterPermissionFetch(url, { ...init, credentials: 'same-origin', cache: 'no-store' })
  const payload = await response.json().catch(() => null)
  if (!response.ok) throw new ScenarioMethodsError(response.status, payload?.error ?? 'SCENARIO_UNAVAILABLE')
  return payload
}
function checkedView(value: ScenarioMethodsView | null, versionId: string): ScenarioMethodsView {
  if (!value || value.versionId !== versionId || !Array.isArray(value.methods)) throw new ScenarioMethodsError(502, 'SCENARIO_INVALID_RESPONSE')
  return value
}
async function request(versionId: string, init: RequestInit) {
  return checkedView(await requestJson(path(versionId), init), versionId)
}
export const scenarioMethodsClient = {
  get: (versionId: string, signal?: AbortSignal) => request(versionId, { signal }),
  compare: async (versionId: string, signal?: AbortSignal): Promise<{ view: ScenarioMethodsView; current: OrgDirectoryState }> => {
    const data = await requestJson(path(versionId) + '?compare=1', { signal })
    if (!Array.isArray(data?.current?.duties)) throw new ScenarioMethodsError(502, 'SCENARIO_INVALID_RESPONSE')
    return { view: checkedView(data.view, versionId), current: data.current }
  },
  mutate: (versionId: string, expectedRevision: string, command: ScenarioMethodCommand) =>
    request(versionId, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expectedRevision, command }) }),
  /** For baseline and scenario bodies. Current bodies use the shared readable-media endpoint. */
  mediaUrl: (versionId: string, methodId: string, mediaId: string) =>
    path(versionId) + '/media/' + encodeURIComponent(methodId) + '/' + encodeURIComponent(mediaId),
}
