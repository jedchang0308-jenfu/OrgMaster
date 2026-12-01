import { expect, it } from 'vitest'
import { appEntryRoute } from './appEntryRoute'

it('keeps an old v1 projection on its original workspace entry', () => {
  expect(appEntryRoute('/', { crossAppOverride: false })).toBe('workspace')
})

it('opens only the appointment page for an isolated platform administrator', () => {
  expect(appEntryRoute('/', { crossAppOverride: false, administrationAccess: true, workspaceAccess: false })).toBe('administration')
  expect(appEntryRoute('/administrators', { crossAppOverride: false, administrationAccess: true, workspaceAccess: false })).toBe('administration')
})

it('keeps independent FMS application entries ahead of appointment fallback', () => {
  const management = { crossAppOverride: false, administrationAccess: true, workspaceAccess: false }
  expect(appEntryRoute('/fms/role-assignments', management)).toBe('fms-role-assignments')
  expect(appEntryRoute('/fms/catalog-activation', management)).toBe('fms-catalog-activation')
})
