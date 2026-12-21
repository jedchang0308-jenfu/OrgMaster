import type { OrgDirectoryState } from './types'
import type { EditorNodeV1 } from './managementMethods/types'
import { canonicalizeEditorDocument } from './managementMethods/canonicalize'
import type { ScenarioMethod, ScenarioMethodContent, ScenarioMethodsView } from './scenarioMethods'
import type { ScenarioComparisonInput, ScenarioMethodDifference } from './scenarioComparison'

function contentKey(content: ScenarioMethodContent | null) {
  return content && JSON.stringify([content.title, canonicalizeEditorDocument(content.body)])
}

function textOf(node: EditorNodeV1): string {
  if (node.type === 'text') return node.text ?? ''
  if (node.type === 'hardBreak') return '\n'
  if (node.type === 'methodImage') return String(node.attrs?.caption || node.attrs?.altText || '圖片')
  const inline = node.type === 'paragraph' || node.type === 'heading'
  return (node.content ?? []).map(textOf).join(inline ? '' : '\n')
}

function summary(content: ScenarioMethodContent | null) {
  return content && content.title + '\n' + textOf(content.body)
}

function methodChanges(method: ScenarioMethod, versionId: string): ScenarioMethodDifference[] {
  const rows: ScenarioMethodDifference[] = []
  const baseKey = contentKey(method.baseline)
  const common = { methodId: method.id, title: method.scenario.title }
  if (baseKey !== contentKey(method.scenario)) {
    const drift = !method.scenarioOnly && baseKey !== contentKey(method.current)
    rows.push({
      ...common, kind: method.baseline ? 'body' : 'added',
      baseline: summary(method.baseline), draft: summary(method.scenario),
      ...(drift && { current: summary(method.current) }),
      documents: { versionId, baseline: method.baseline, draft: method.scenario, ...(drift && { current: method.current }) },
    })
  }
  if (method.retired !== method.baselineRetired) {
    rows.push({ ...common, kind: 'retirement', retired: method.retired,
      baseline: method.baselineRetired ? '擬停用' : '有效', draft: method.retired ? '擬停用' : '有效' })
  }
  return rows
}

function overlayLinks(state: OrgDirectoryState, methods: readonly ScenarioMethod[], side: 'links' | 'baselineLinks'): OrgDirectoryState {
  if (!state.dutyMap) return state
  const methodLinks = methods.flatMap(m => m[side].map(target => ({
    id: JSON.stringify([m.id, target.kind, target.id]), methodId: m.id, target,
  })))
  return { ...state, dutyMap: { ...state.dutyMap, methodLinks } }
}

/** The caller supplies current organization state from the current version, even for derived drafts. */
export function buildScenarioComparisonInput(
  view: ScenarioMethodsView, draft: OrgDirectoryState, current: OrgDirectoryState,
): ScenarioComparisonInput {
  const methods = view.baselineStatus === 'fixed' ? view.methods : []
  // Legacy initialization freezes method content and links only. A neutral
  // organization suppresses invented historical moves, preserving sidecar deltas.
  return {
    baseline: overlayLinks(view.orgBaseline ?? draft, methods, 'baselineLinks'),
    draft: overlayLinks(draft, methods, 'links'),
    current, readableMethods: methods.map(m => ({ id: m.id, title: m.scenario.title })),
    methodDifferences: methods.flatMap(method => methodChanges(method, view.versionId)),
    methodBaselineMissing: view.baselineStatus === 'missing',
    orgBaselineMissing: view.orgBaseline === null,
  }
}
