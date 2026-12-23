import { describe, expect, it } from 'vitest'
import { buildProcessPlanningUrl, normalizeProcessPlanningLocation, readProcessPlanningLocation } from './processPlanningRoute'
import { screenshotOrganizationState } from './screenshotData'
import { layoutProcessPlanningGraph } from './processPlanningLayout'
import { canMutateProcessPlanning } from './processPlanningCapability'

describe('process planning route', () => {
  it('keeps view and selection in a shareable URL', () => {
    const location = readProcessPlanningLocation({ pathname: '/process-planning', search: '?view=flow&process=p1&node=n1&duty=d1' })
    expect(location).toMatchObject({ active: true, view: 'flow', processId: 'p1', processNodeId: 'n1', dutyId: 'd1' })
    expect(buildProcessPlanningUrl(location)).toBe('/process-planning?view=flow&process=p1&node=n1&duty=d1')
  })

  it('drops stale node and duty selections during canonicalization', () => {
    const state = { ...screenshotOrganizationState, processes: [{ id: 'p1', title: '流程', description: null, order: 0 }], processNodes: [{ id: 'n1', processId: 'p1', title: '節點', parentNodeId: null, order: 0 }], processEdges: [], processNodeDutyLinks: [], duties: [], dutyPositionRelations: [] }
    expect(normalizeProcessPlanningLocation({ active: true, view: 'mindmap', processId: 'p1', processNodeId: 'missing', dutyId: 'missing' }, state)).toEqual({ active: true, view: 'mindmap', processId: 'p1', processNodeId: null, dutyId: null })
  })
})

describe('process planning layout', () => {
  it('renders deterministic mindmap and marks flow feedback edges', () => {
    const nodes = [
      { id: 'a', processId: 'p', title: 'A', parentNodeId: null, order: 0 },
      { id: 'b', processId: 'p', title: 'B', parentNodeId: 'a', order: 0 },
      { id: 'c', processId: 'p', title: 'C', parentNodeId: 'a', order: 1 },
    ]
    const mindmap = layoutProcessPlanningGraph({ nodes, edges: [], mode: 'mindmap' })
    expect(mindmap.nodes).toHaveLength(3)
    expect(mindmap.edges.map((edge) => edge.id)).toEqual(['parent:b', 'parent:c'])
    const flow = layoutProcessPlanningGraph({ nodes, edges: [{ id: 'e1', processId: 'p', fromNodeId: 'a', toNodeId: 'b' }, { id: 'e2', processId: 'p', fromNodeId: 'b', toNodeId: 'a' }], mode: 'flow' })
    expect(flow.edges.some((edge) => edge.feedback)).toBe(true)
  })
})

describe('process planning capability gate', () => {
  const base = { editingEnabled: true, serverReady: true, recoveryOpen: false, mobileReadOnly: false, viewportWidth: 1280, hoverCapable: true, finePointer: true }
  it('allows desktop draft editing only when all gates pass', () => expect(canMutateProcessPlanning(base)).toBe(true))
  it('keeps mobile, read-only and touch contexts safe', () => {
    expect(canMutateProcessPlanning({ ...base, mobileReadOnly: true })).toBe(false)
    expect(canMutateProcessPlanning({ ...base, editingEnabled: false })).toBe(false)
    expect(canMutateProcessPlanning({ ...base, finePointer: false })).toBe(false)
  })
})
