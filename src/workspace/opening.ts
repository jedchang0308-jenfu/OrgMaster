import type { buildMiniMap } from './edgePaths'
import type { AuditIndex } from '../dutyPlanningPresentation'
import { validTags } from './sections'
import type { LayoutResult, OrgDirectoryState } from '../types'
import type { DepartmentGroupView } from '../departmentGroups'
import { createSnapshotSigner, parseOrgDocument } from '../documentStorage'
import { validateWorkspaceIndex, validateWorkspaceVersionSummary, type WorkspaceDocumentResult } from '../versionWorkspace'

export type InitialChart = {
  layout: LayoutResult
  groups: DepartmentGroupView[]
  miniMap?: ReturnType<typeof buildMiniMap>
  edges?: { heights: Record<string, number>; paths: Record<'horizontal' | 'vertical', string> }
}
export type Opening = WorkspaceDocumentResult & { signature: string; lengths?: number[]; audit?: AuditIndex; chart?: InitialChart }

// A chart belongs only to the exact immutable state received from the worker.
export const initialCharts = new WeakMap<OrgDirectoryState, InitialChart>()

export function parseOpening(payload: Record<string, unknown>, ownership?: 'private-json') {
  const { opening, sectionTags, ...metadata } = payload
  const index = validateWorkspaceIndex(metadata)
  if (!index.ok) return { status: 'failed' as const, message: `版本工作區索引驗證失敗：${index.code}`, code: index.code }
  const result: { status: 'loaded'; value: typeof index.value; opening?: Opening } = { status: 'loaded', value: index.value }
  const candidate = opening as Record<string, unknown> | undefined
  if (!candidate) return result
  const summary = validateWorkspaceVersionSummary(candidate.version)
  if (!summary.ok) return result
  const version = index.value.versions.find(entry => entry.id === summary.value.id)
  if (!version || version.revision !== summary.value.revision || version.kind !== summary.value.kind ||
      version.status !== summary.value.status || version.loadStatus === 'failed') return result
  const parsed = parseOrgDocument(candidate.document, ownership)
  if (parsed.ok && parsed.document.kind === (version.kind === 'current' ? 'document' : 'draft')) {
    const lengths: number[] = []
    result.opening = { version, document: parsed.document, signature: createSnapshotSigner()(parsed.document.state, undefined, lengths), lengths }
  }
  if (result.opening && validTags(sectionTags)) result.opening.sectionTags = sectionTags
  return result
}
