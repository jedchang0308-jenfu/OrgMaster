import { vi } from 'vitest'
import type { ManagementMethodV1 } from '../src/managementMethods/types'
import type { WorkspaceDocumentResult } from '../src/versionWorkspace'
import * as scenarios from './scenarioMethodStore'

/** Isolated persisted baseline for the pre-existing map authorization fixtures. */
export function mockMapScenario(version: WorkspaceDocumentResult, catalog: ManagementMethodV1[]) {
  const methods = catalog.flatMap(method => {
    const snapshot = method.readableSnapshot
    if (!snapshot) return []
    return [{ id: method.id, code: method.code, scenarioOnly: false, baselineRetired: false, retired: false, media: [],
      baseline: { title: snapshot.title, body: snapshot.body, revision: snapshot.sourceDraftRevision },
      baselineLinks: version.document.state.dutyMap?.methodLinks.filter(link => link.methodId === method.id) ?? [] }]
  })
  return vi.spyOn(scenarios, 'readScenario').mockResolvedValue({ revision: 'scenario-r1',
    store: { schemaVersion: 1, orgBaseline: null, baselineAt: version.version.createdAt, methods } })
}
