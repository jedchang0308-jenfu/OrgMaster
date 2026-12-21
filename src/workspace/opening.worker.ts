import { buildDutyAuditIndex } from '../dutyPlanningPresentation'
import { buildEdgePaths, buildMiniMap } from './edgePaths'
import { parseOpening } from './opening'
import { buildHierarchyNodes } from '../organizationHierarchy'
import { buildPositionViews } from '../organization'
import { layoutOrganization, getOrgNodeHeight } from '../layout'
import { buildDepartmentGroups } from '../departmentGroups'

self.onmessage = (event: MessageEvent<string>) => {
  const result = parseOpening(JSON.parse(event.data), 'private-json')
  if (result.status === 'loaded' && result.opening && result.opening.document.state.members.length > 200) {
    const state = result.opening.document.state
    // Reuse the existing worker and its validated input. No second clone
    // of thousands of duties and relations during the first interaction.
    if (state.duties.length >= 300) result.opening.audit = buildDutyAuditIndex(state)
    const nodes = buildHierarchyNodes(state)
    const views = buildPositionViews(state.members, state.positions, state.assignments)
    const nodeHeights: Record<string, number> = Object.create(null)
    for (const view of views) nodeHeights[view.id] = getOrgNodeHeight(view.activeAssignments.length)
    const { mode, positionYOverrides } = state.organizationLayout
    const layout = layoutOrganization(nodes, nodeHeights, {
      mode, levels: state.organizationLevels, positionYOverrides: mode === 'levels' ? undefined : positionYOverrides,
    })
    const departments = state.departments
    const labels = new Map(departments.map(d => [d.id, d.name]))
    const groups = buildDepartmentGroups({ nodes, layout, departments, nodeHeights,
      getDepartmentName: id => labels.get(id ?? '') ?? '未設定部門' })
    const visible = views.filter(view => layout.visibleIds.has(view.id)).map(member => ({
      id: member.id, position: layout.positions[member.id], measured: { height: nodeHeights[member.id] }, data: { member },
    }))
    result.opening.chart = { layout, groups, miniMap: visible.length > 12 ? buildMiniMap(visible) : undefined,
      edges: { paths: buildEdgePaths(visible), heights: nodeHeights } }
  }
  self.postMessage(result)
}
