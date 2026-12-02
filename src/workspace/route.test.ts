import { describe, expect, it } from 'vitest'
import { screenshotOrganizationState } from '../screenshotData'
import { WORKSPACE_MODULE_ORDER } from './moduleRegistry'
import { readLegacyWorkspaceIntent, readWorkspaceRoute, writeWorkspaceRoute } from './route'
import type { WorkspaceRouteState } from './types'
import { DEFAULT_DUTY_MAP_VIEW } from '../dutyMap'
import { getWorkspaceModule } from './moduleRegistry'

const state = {
  ...screenshotOrganizationState,
  duties: [{ id: 'duty-1', title: '繪圖', description: null }],
  processes: [{ id: 'process-1', title: '出貨', description: null, order: 0 }],
  processNodes: [{ id: 'node-1', processId: 'process-1', title: '審核', parentNodeId: null, order: 0 }],
  processNodeDutyLinks: [{ id: 'link-1', processNodeId: 'node-1', dutyId: 'duty-1', order: 0 }],
}

describe('workspace route', () => {
  it('normalizes the old account-governance bookmark and saved panel to users', () => {
    const { route } = readWorkspaceRoute(new URL('/?panels=governance&governanceSection=identity', 'http://localhost'), state)
    expect(route.contexts.governance?.section).toBe('users')
    expect(writeWorkspaceRoute(route)).toContain('governanceSection=users')
    expect(getWorkspaceModule('governance').sanitizeContext({ section: 'identity' }, state).section).toBe('users')
    expect(getWorkspaceModule('governance').defaultContext.section).toBe('users')
  })

  it.each(['grease-trap','catalog','administrators','check'] as const)('opens role assignments from an old %s bookmark or saved panel', section => {
    const url = new URL('/?panels=governance&governanceSection='+section, 'http://localhost')
    const { route } = readWorkspaceRoute(url, state)
    expect(route.contexts.governance?.section).toBe('assignments')
    expect(writeWorkspaceRoute(route)).toContain('governanceSection=assignments')
    expect(getWorkspaceModule('governance').sanitizeContext({ section }, state).section).toBe('assignments')
  })
  it.each(['', '&dutyView=configuration', '&dutyView=map'])('normalizes the default and old configuration workspace URL to map: %s', suffix => {
    const route = readWorkspaceRoute(new URL('/?panels=duties&duty=duty-1' + suffix, 'http://localhost'), state).route
    expect(route.contexts.duties).toMatchObject({ view: 'map', dutyId: 'duty-1' })
    expect(writeWorkspaceRoute(route)).toContain('dutyView=map')
    expect(getWorkspaceModule('duties').defaultContext.view).toBe('map')
  })

  it('retains mapState through audit URL round trips and old configuration normalization', () => {
    const context = { ...getWorkspaceModule('duties').defaultContext, mapState: { ...DEFAULT_DUTY_MAP_VIEW, departmentIds: [state.departments[0].id], showMethods: false, level: 'duties' as const } }
    const route: WorkspaceRouteState = { openPanels: ['duties'], focusedPanel: 'duties', selection: null, openDetails: [], contexts: { duties: { ...context, view: 'audit' } } }
    const parsed = readWorkspaceRoute(new URL(writeWorkspaceRoute(route), 'http://localhost'), state).route
    expect(parsed.contexts.duties).toMatchObject({ view: 'audit', mapState: context.mapState })
    const legacy = readLegacyWorkspaceIntent({ pathname: '/', search: `?mode=duty-config&duty=duty-1&dutyMapMethods=0&dutyDepartment=${state.departments[0].id}` }, state)
    expect(legacy).toMatchObject({ context: { view: 'map', dutyId: 'duty-1', mapState: { showMethods: false, departmentIds: [state.departments[0].id] } } })
  })

  it('carries a legacy position-only entry to its department and preserves position context', () => {
    const position = state.positions.find(position => position.status === 'active' && position.departmentId)!
    for (const location of [
      { pathname: '/', search: `?mode=duty-config&position=${position.id}` },
      { pathname: '/duty-planning/matrix', search: `?position=${position.id}` },
    ]) expect(readLegacyWorkspaceIntent(location, state)).toMatchObject({ moduleId: 'duties', context: { view: 'map', focusPositionId: position.id, dutyId: null, mapState: { departmentIds: [position.departmentId], selectedNode: { kind: 'department', id: position.departmentId } } } })
    const explicit = readWorkspaceRoute(new URL(`/?panels=duties&dutyPosition=${position.id}`, 'http://localhost'), state)
    expect(explicit.route.contexts.duties?.mapState?.departmentIds).toEqual([position.departmentId])
    const normal = readWorkspaceRoute(new URL('/?panels=organization', 'http://localhost'), state)
    expect(normal.route.contexts).toEqual({ organization: {} })
  })

  it('resolves pending relation links to their duty and discards invalid position context', () => {
    const relation = { id: 'pending', dutyId: 'duty-1', relationType: 'execute' as const, isPrimaryExecutor: true, order: 0, target: { kind: 'pending-reassignment' as const, formerPositionId: 'removed', formerPositionTitle: 'removed', formerDepartmentId: null, formerDepartmentName: null } }
    const linkedState = { ...state, dutyPositionRelations: [relation] }
    expect(readLegacyWorkspaceIntent({ pathname: '/', search: '?mode=duty-config&sourceRelation=pending&position=missing' }, linkedState)).toMatchObject({ context: { dutyId: 'duty-1', view: 'map', sourceRelationId: 'pending', focusPositionId: null } })
    expect(readLegacyWorkspaceIntent({ pathname: '/', search: '?mode=duty-config&duty=missing&position=missing' }, state)).toMatchObject({ context: { dutyId: null, view: 'map', focusPositionId: null } })
  })

  it.each(['/duty-planning', '/duty-planning/matrix', '/duty-planning/anomalies'])('keeps legacy audit links and their filters usable: %s', pathname => {
    expect(readLegacyWorkspaceIntent({ pathname, search: '?q=繪&status=no-executor' }, state)).toMatchObject({ context: { view: 'audit', query: '繪', statusFilters: ['no-executor'] } })
    expect(readLegacyWorkspaceIntent({ pathname, search: '?duty=duty-1' }, state)).toMatchObject({ context: { view: 'map', dutyId: 'duty-1' } })
  })

  it('round-trips the exact ten-module semantic context and ignores unknown panels', () => {
    const route: WorkspaceRouteState = {
      openPanels: [...WORKSPACE_MODULE_ORDER],
      focusedPanel: 'duties',
      selection: { kind: 'duty', id: 'duty-1' },
      openDetails: ['employees', 'positions', 'departments', 'duties', 'management-methods'],
      contexts: {
        employees: { employeeId: state.employees[0].id, query: '張' },
        positions: { positionId: state.positions[0].id, query: '總經理' },
        departments: { departmentId: state.departments[0].id },
        levels: { levelId: state.organizationLevels[0].id },
        duties: { dutyId: 'duty-1', lane: 'review', view: 'audit', query: '圖', statusFilters: ['no-executor'], focusPositionId: state.positions[0].id, sourceRelationId: null, attentionOnly: true },
        processes: { processId: 'process-1', processNodeId: 'node-1', dutyId: 'duty-1', view: 'flow' },
        'management-methods': { methodId: 'method-1', view: 'readable', query: '人員', chapter: '目的' },
        'role-risks': { ruleId: null, employeeId: state.employees[0].id },
        governance: { section: 'audit' },
      },
    }
    const url = new URL(writeWorkspaceRoute(route), 'http://localhost')
    url.searchParams.append('panels', 'unknown')
    const parsed = readWorkspaceRoute(url, state).route
    expect(parsed.openPanels).toEqual(WORKSPACE_MODULE_ORDER)
    expect(parsed.focusedPanel).toBe('duties')
    expect(parsed.selection).toEqual({ kind: 'duty', id: 'duty-1' })
    expect(parsed.contexts.duties).toMatchObject({ dutyId: 'duty-1', lane: 'review', view: 'audit', attentionOnly: true })
    expect(parsed.contexts.processes).toEqual({ processId: 'process-1', processNodeId: 'node-1', dutyId: 'duty-1', view: 'flow' })
    expect(parsed.contexts['management-methods']).toMatchObject({ methodId: 'method-1', view: 'readable', chapter: '目的' })
  })

  it('supports explicit zero panels and sanitizes stale entity IDs', () => {
    expect(readWorkspaceRoute({ pathname: '/', search: '?panels=none&select=employee:missing' }, state)).toEqual({
      explicitPanels: true,
      route: { openPanels: [], focusedPanel: null, selection: null, openDetails: [], contexts: {} },
    })
  })

  it('distinguishes an explicit details=none from legacy detail inference', () => {
    const legacy = readWorkspaceRoute({
      pathname: '/',
      search: `?panels=employees&employee=${encodeURIComponent(state.employees[0].id)}`,
    }, state).route
    expect(legacy.openDetails).toEqual(['employees'])

    const explicitNone = readWorkspaceRoute({
      pathname: '/',
      search: `?panels=employees&employee=${encodeURIComponent(state.employees[0].id)}&details=none`,
    }, state).route
    expect(explicitNone.openDetails).toEqual([])
  })

  it('accepts an explicit detail token without a selected entity for empty/create detail', () => {
    const route = readWorkspaceRoute({ pathname: '/', search: '?panels=employees&details=employees' }, state).route
    expect(route.openDetails).toEqual(['employees'])
  })

  it('maps legacy duty, process and management-method routes into workspace intents', () => {
    expect(readLegacyWorkspaceIntent({ pathname: '/', search: '?mode=duty-config&duty=duty-1&lane=review' }, state)).toMatchObject({ moduleId: 'duties', source: 'legacy-route', context: { dutyId: 'duty-1', lane: 'review' } })
    expect(readLegacyWorkspaceIntent({ pathname: '/process-planning', search: '?view=flow&process=process-1&node=node-1&duty=duty-1' }, state)).toMatchObject({ moduleId: 'processes', context: { processId: 'process-1', processNodeId: 'node-1', dutyId: 'duty-1', view: 'flow' } })
    expect(readLegacyWorkspaceIntent({ pathname: '/management-methods/method-1', search: '?view=readable', hash: '#目的' }, state)).toMatchObject({ moduleId: 'management-methods', context: { methodId: 'method-1', view: 'readable', chapter: '目的' } })
  })
})
