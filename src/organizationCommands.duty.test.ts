import { describe, expect, it } from 'vitest'
import { screenshotOrganizationState } from './screenshotData'
import { executeOrganizationCommand } from './organizationCommands'
import { deriveDutyAnomalies } from './duties'

// organizationCommands.duty
{
  function baseState() {
    return {
      ...screenshotOrganizationState,
      duties: [{ id: 'duty-invoice', title: '發票審核', description: '確認發票與付款資料' }],
      dutyPositionRelations: [],
      processes: [],
      processNodes: [],
      processEdges: [],
      processNodeDutyLinks: [],
    }
  }

  describe('duty organization commands', () => {
    it('creates an explicit duty relation without inferring the supervisor', () => {
      const state = baseState()
      const source = state.positions.find((position) => position.status === 'active')!
      const result = executeOrganizationCommand(state, {
        type: 'UPSERT_DUTY_RELATION',
        relation: { id: 'rel-invoice', dutyId: 'duty-invoice', relationType: 'execute', target: { kind: 'position', positionId: source.id }, isPrimaryExecutor: true, order: 0 },
      })
      expect(result.status).toBe('applied')
      if (result.status !== 'applied') return
      expect(result.state.dutyPositionRelations[0].target).toEqual({ kind: 'position', positionId: source.id })
      expect(deriveDutyAnomalies(result.state)).toEqual([])
    })

    it('transfers only the primary execute relation', () => {
      const state = baseState()
      const [source, target] = state.positions.filter((position) => position.status === 'active')
      const withRelations = { ...state, dutyPositionRelations: [
        { id: 'rel-primary', dutyId: 'duty-invoice', relationType: 'execute' as const, target: { kind: 'position' as const, positionId: source.id }, isPrimaryExecutor: true, order: 0 },
        { id: 'rel-review', dutyId: 'duty-invoice', relationType: 'review' as const, target: { kind: 'position' as const, positionId: target.id }, isPrimaryExecutor: false, order: 0 },
      ] }
      const result = executeOrganizationCommand(withRelations, { type: 'TRANSFER_PRIMARY_DUTY_EXECUTOR', dutyId: 'duty-invoice', sourceRelationId: 'rel-primary', targetPositionId: target.id, targetRelationId: 'rel-target' })
      expect(result.status).toBe('applied')
      if (result.status !== 'applied') return
      expect(result.state.dutyPositionRelations.find((relation) => relation.id === 'rel-primary')).toBeUndefined()
      expect(result.state.dutyPositionRelations.find((relation) => relation.id === 'rel-target')?.isPrimaryExecutor).toBe(true)
      expect(result.state.dutyPositionRelations.find((relation) => relation.id === 'rel-review')?.relationType).toBe('review')
    })

    it('keeps relations as pending reassignment when a position is deleted', () => {
      const state = baseState()
      const source = state.positions.find((position) => position.status === 'active')!
      const withRelation = { ...state, dutyPositionRelations: [{ id: 'rel-pending', dutyId: 'duty-invoice', relationType: 'execute' as const, target: { kind: 'position' as const, positionId: source.id }, isPrimaryExecutor: true, order: 0 }] }
      const result = executeOrganizationCommand(withRelation, { type: 'DELETE_POSITION', positionId: source.id, mode: 'branch', asOf: '2026-08-18' })
      expect(result.status).toBe('applied')
      if (result.status !== 'applied') return
      expect(result.state.dutyPositionRelations[0].target).toMatchObject({ kind: 'pending-reassignment', formerPositionId: source.id, formerPositionTitle: source.title })
      expect(deriveDutyAnomalies(result.state).some((anomaly) => anomaly.type === 'pending-reassignment')).toBe(true)
    })

    it('commits one planning interaction directly to the organization state', () => {
      const state = baseState()
      const [source, target] = state.positions.filter((position) => position.status === 'active')
      const withRelation = {
        ...state,
        dutyPositionRelations: [{
          id: 'rel-direct',
          dutyId: 'duty-invoice',
          relationType: 'execute' as const,
          target: { kind: 'position' as const, positionId: source.id },
          isPrimaryExecutor: false,
          order: 0,
        }],
      }

      const result = executeOrganizationCommand(withRelation, {
        type: 'COMMIT_DUTY_PLANNING_CHANGE',
        intent: {
          planItemId: 'plan-direct',
          kind: 'place-relation',
          dutyId: 'duty-invoice',
          sourceRelationId: 'rel-direct',
          sourcePositionId: source.id,
          relationType: 'execute',
          sourceIsPrimaryExecutor: false,
          resolution: { mode: 'move', targetPositionId: target.id, newRelationId: null },
        },
      })

      expect(result.status).toBe('applied')
      if (result.status !== 'applied') return
      expect(result.state.dutyPositionRelations).toHaveLength(1)
      expect(result.state.dutyPositionRelations[0].target).toEqual({ kind: 'position', positionId: target.id })
      expect(withRelation.dutyPositionRelations[0].target).toEqual({ kind: 'position', positionId: source.id })
    })
  })
}

// organizationCommands.process
{
  function baseState() {
    return {
      ...screenshotOrganizationState,
      processes: [{ id: 'p1', title: '出貨流程', description: null, order: 0 }],
      processNodes: [{ id: 'n1', processId: 'p1', title: '確認訂單', parentNodeId: null, order: 0 }],
      processEdges: [],
      processNodeDutyLinks: [],
      duties: [{ id: 'd1', title: '出貨處理', description: null }],
      dutyPositionRelations: [],
    }
  }

  describe('process planning organization commands', () => {
    it('creates, moves and deletes a process leaf atomically', () => {
      const state = baseState()
      const created = executeOrganizationCommand(state, { type: 'CREATE_PROCESS_NODE', node: { id: 'n2', processId: 'p1', title: '備料', parentNodeId: 'n1', order: 0 } })
      expect(created.status).toBe('applied')
      const moved = executeOrganizationCommand(created.status === 'applied' ? created.state : state, { type: 'MOVE_PROCESS_NODE', nodeId: 'n2', parentNodeId: null, insertIndex: 1 })
      expect(moved.status).toBe('applied')
      const deleted = executeOrganizationCommand(moved.status === 'applied' ? moved.state : state, { type: 'DELETE_PROCESS_LEAF_NODE', nodeId: 'n2' })
      expect(deleted.status).toBe('applied')
      expect(deleted.status === 'applied' ? deleted.state.processNodes.map((node) => node.id) : []).toEqual(['n1'])
    })

    it('does not delete a duty referenced by a process node and does not partially mutate', () => {
      const state = { ...baseState(), processNodeDutyLinks: [{ id: 'l1', processNodeId: 'n1', dutyId: 'd1', order: 0 }] }
      const result = executeOrganizationCommand(state, { type: 'DELETE_DUTY', dutyId: 'd1' })
      expect(result).toMatchObject({ status: 'rejected', issue: { code: 'DUTY_PROCESS_LINK_IN_USE', dutyIds: ['d1'], processIds: ['p1'], processNodeIds: ['n1'] } })
      expect(result.state).toBe(state)
    })

    it('creates a duty and its process link in one command', () => {
      const state = baseState()
      const result = executeOrganizationCommand(state, { type: 'CREATE_DUTY_AND_LINK_PROCESS_NODE', duty: { id: 'd2', title: '包裝', description: null }, link: { id: 'l2', processNodeId: 'n1', dutyId: 'd2', order: 0 } })
      expect(result.status).toBe('applied')
      if (result.status === 'applied') {
        expect(result.state.duties.some((duty) => duty.id === 'd2')).toBe(true)
        expect(result.state.processNodeDutyLinks).toContainEqual({ id: 'l2', processNodeId: 'n1', dutyId: 'd2', order: 0 })
      }
    })
  })
}
