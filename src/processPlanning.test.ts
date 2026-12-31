import { describe, expect, it } from 'vitest'
import { screenshotOrganizationState } from './screenshotData'
import { normalizeProcessPlanningState, resolveProcessPlanningHighlights, validateProcessPlanningState } from './processPlanning'
import { buildProcessPlanningUrl, normalizeProcessPlanningLocation, readProcessPlanningLocation } from './processPlanningRoute'
import { layoutProcessPlanningGraph } from './processPlanningLayout'
import { canMutateProcessPlanning } from './processPlanningCapability'

// processPlanning
function stateWithPlanning(overrides: Partial<typeof screenshotOrganizationState> = {}) {
  return {
    ...screenshotOrganizationState,
    processes: [{ id: 'p1', title: '  出貨流程  ', description: '  依訂單出貨  ', order: 0 }],
    processNodes: [
      { id: 'n1', processId: 'p1', title: '  確認訂單 ', parentNodeId: null, order: 0 },
      { id: 'n2', processId: 'p1', title: '備料', parentNodeId: 'n1', order: 0 },
    ],
    processEdges: [{ id: 'e1', processId: 'p1', fromNodeId: 'n1', toNodeId: 'n2' }],
    processNodeDutyLinks: [{ id: 'l1', processNodeId: 'n1', dutyId: 'duty-shipping', order: 0 }],
    duties: [{ id: 'duty-shipping', title: '出貨處理', description: null }],
    dutyPositionRelations: [],
    ...overrides,
  }
}

describe('process planning domain', () => {
  it('normalizes titles and deterministic sibling ordering without changing relationships', () => {
    const state = stateWithPlanning()
    const before = structuredClone(state)
    const normalized = normalizeProcessPlanningState(state)
    expect(state).toEqual(before)
    expect(normalized.processNodeDutyLinks[0]).not.toBe(state.processNodeDutyLinks[0])
    expect(normalized.processes[0]).toMatchObject({ title: '出貨流程', description: '依訂單出貨', order: 0 })
    expect(normalized.processNodes.find((node) => node.id === 'n1')?.order).toBe(0)
    expect(normalized.processNodes.find((node) => node.id === 'n2')?.parentNodeId).toBe('n1')
    expect(validateProcessPlanningState(normalized)).toEqual({ ok: true })
  })

  it('rejects cross-process edges and parent cycles', () => {
    const invalidEdge = stateWithPlanning({
      processes: [
        { id: 'p1', title: '流程一', description: null, order: 0 },
        { id: 'p2', title: '流程二', description: null, order: 1 },
      ],
      processEdges: [{ id: 'e1', processId: 'p1', fromNodeId: 'n1', toNodeId: 'n3' }],
      processNodes: [
        { id: 'n1', processId: 'p1', title: 'A', parentNodeId: null, order: 0 },
        { id: 'n3', processId: 'p2', title: 'B', parentNodeId: null, order: 0 },
      ],
    })
    expect(validateProcessPlanningState(invalidEdge)).toMatchObject({ ok: false, issue: { code: 'PROCESS_EDGE_ENDPOINT_INVALID' } })
    const cycle = stateWithPlanning({ processNodes: [
      { id: 'n1', processId: 'p1', title: 'A', parentNodeId: 'n2', order: 0 },
      { id: 'n2', processId: 'p1', title: 'B', parentNodeId: 'n1', order: 0 },
    ] })
    expect(validateProcessPlanningState(cycle)).toMatchObject({ ok: false, issue: { code: 'PROCESS_NODE_CYCLE' } })
  })

  it('resolves the process-node-duty-position highlight bridge', () => {
    const state = stateWithPlanning({
      dutyPositionRelations: [{ id: 'r1', dutyId: 'duty-shipping', relationType: 'execute', target: { kind: 'position', positionId: 'ceo' }, isPrimaryExecutor: true, order: 0 }],
    })
    expect(resolveProcessPlanningHighlights(state, { processId: 'p1', processNodeId: 'n1', dutyId: null, positionId: null })).toEqual({
      processNodeIds: new Set(['n1']),
      dutyIds: new Set(['duty-shipping']),
      positionIds: new Set(['ceo']),
    })
  })
})

// processPlanningRoute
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
