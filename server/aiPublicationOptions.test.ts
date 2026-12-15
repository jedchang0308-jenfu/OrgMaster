import { expect, it } from 'vitest'
import { aiPublicationOptions } from './aiPublicationOptions'

it('keeps native employee-link lifecycle publication on both AI link actions', () => {
  for (const action of ['link-employee', 'unlink-employee']) {
    expect(aiPublicationOptions('projed.users.command', { action }))
      .toEqual({ advanceLifecycleVersion: true, assignmentPublication: false })
  }
})
it('keeps status-only and unrelated commands off the relationship lifecycle path', () => {
  for (const [operation, input] of [
    ['projed.users.command', { action: 'disable' }],
    ['projed.users.command', { action: 'restore' }],
    ['preferences.update', { action: 'link-employee' }],
    ['identity.candidate.confirm', {}],
  ] as const) expect(aiPublicationOptions(operation, input))
    .toEqual({ advanceLifecycleVersion: false, assignmentPublication: false })
})
it('retains native assignment publication selection without classifying other governance writes', () => {
  expect(aiPublicationOptions('governance.changes.apply', {}))
    .toEqual({ advanceLifecycleVersion: false, assignmentPublication: true })
  for (const operation of ['governance.draft.update', 'administration.command', 'governance.version.publish']) {
    expect(aiPublicationOptions(operation, {}))
      .toEqual({ advanceLifecycleVersion: false, assignmentPublication: false })
  }
})
