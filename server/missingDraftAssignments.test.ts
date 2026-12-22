import { expect, it } from 'vitest'
import type { GovernanceDocumentV3, GovernanceOrgSource } from '../src/governance/types'
import { checkedMissingDraftAssignments, withoutMissingDraftAssignments } from './orgmasterGovernanceStore'

const source = { state: { employees: [{ id: 'keep' }] } } as GovernanceOrgSource
const assignments = ['a','a','b','keep','b'].map((employeeId, id) => ({ employeeId, id: String(id) }))
const doc = { activePolicyVersionId: 'v', publishedVersions: [{ id: 'v' }], auditEvents: [],
  draft: { roleAssignments: assignments } } as unknown as GovernanceDocumentV3

it('isolates stale draft rows without changing published authority or the stored document', () => {
  const copy = structuredClone(doc)
  const result = checkedMissingDraftAssignments(doc, source, ['b','a'], 4)
  expect(result.draft.roleAssignments).toEqual([assignments[3]])
  expect(result.publishedVersions).toBe(doc.publishedVersions)
  expect(doc).toEqual(copy)
  expect(withoutMissingDraftAssignments(result, source)).toBe(result)
  expect(() => checkedMissingDraftAssignments(result, source, ['a','b'], 4)).toThrow()
})
it('rejects mismatched references, counts and an empty employee source', () => {
  expect(() => checkedMissingDraftAssignments(doc, source, ['a','c'], 4)).toThrow()
  expect(() => checkedMissingDraftAssignments(doc, source, ['a','b'], 3)).toThrow()
  expect(() => checkedMissingDraftAssignments(doc, { ...source, state: { ...source.state, employees: [] } }, ['a','b'], 4)).toThrow()
})
